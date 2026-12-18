/**
 * Publishing and scheduling one post over HTTP, on a real repository.
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROUTE_ACCESS, roleMayCall } from "@galley/core/install/route-access";
import type { RouteResponse } from "@galley/core/api";
import type { ScheduledReleaseResponse } from "@galley/core/schedules/types";
import type { PendingResponse } from "@galley/core/workflow/types";
import type { SiteDetail } from "@galley/core/types";
import { startServer } from "../src/server";
import type { RunningServer } from "../src/types";

const starter = fileURLToPath(new URL("../../../starters/astro-starter", import.meta.url));
const ROOF = "src/content/blog/new-roof.md";
const LOFT = "src/content/blog/new-loft.md";

function post(title: string, body: string): string {
  return `---\ntitle: ${title}\ndescription: A short one.\ndate: 2026-12-10\nauthor: tomas-reyes\nimage: /images/blog/planning.webp\ndraft: true\n---\n\n${body}\n`;
}

describe("one post at a time over HTTP", () => {
  let tmp = "";
  let root = "";
  let server: RunningServer;
  let siteId = "";

  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

  async function api<T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
    const response = await fetch(`${server.url}${path}`, {
      method,
      headers: { authorization: `Bearer ${server.token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();

    return { status: response.status, body: (text ? JSON.parse(text) : null) as T };
  }

  const version = (entry: string) => api<RouteResponse<"GET /api/sites/:siteId/entries/version">>("GET", `/api/sites/${siteId}/entries/version?entry=${encodeURIComponent(entry)}`);

  beforeAll(async () => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), "galley-srv-entries-")));
    root = join(tmp, "site");
    cpSync(starter, root, { recursive: true, filter: (src) => !["node_modules", ".astro", "dist"].includes(basename(src)) });
    git("init", "-q");
    git("symbolic-ref", "HEAD", "refs/heads/main");
    git("config", "user.name", "Entries Server Test");
    git("config", "user.email", "entries@example.invalid");
    git("add", "-A");
    git("commit", "-q", "-m", "Initial");
    server = await startServer({ port: 0, home: join(tmp, "home"), webDir: join(tmp, "no-ui"), env: { PATH: process.env.PATH, HOME: tmp }, notice: () => {} });
    siteId = (await api<SiteDetail>("POST", "/api/sites/open", { path: root })).body.id;
  }, 60_000);

  afterAll(async () => {
    await server?.close();
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  it("lets editors and owners publish or schedule a post, and refuses a contributor", () => {
    expect(ROUTE_ACCESS["GET /api/sites/:siteId/entries/version"]).toBe("edit");
    expect(roleMayCall("contributor", "GET /api/sites/:siteId/entries/version")).toBe(true);
    for (const route of ["POST /api/sites/:siteId/entries/publish", "POST /api/sites/:siteId/entries/schedule"] as const) {
      expect(ROUTE_ACCESS[route]).toBe("publish");
      expect(roleMayCall("contributor", route)).toBe(false);
      expect(roleMayCall("editor", route)).toBe(true);
      expect(roleMayCall("owner", route)).toBe(true);
    }
  });

  it("publishes one of two waiting posts, its draft field off there and where it waits, and leaves the other waiting", async () => {
    writeFileSync(join(root, ROOF), post("A new roof", "Slates."));
    writeFileSync(join(root, LOFT), post("A new loft", "Wool."));
    const read = await version(ROOF);

    expect(read).toMatchObject({ status: 200, body: { title: "A new roof", files: [ROOF] } });
    const published = await api<{ ok: boolean }>("POST", `/api/sites/${siteId}/entries/publish`, { entry: ROOF, expect: read.body.version });

    expect(published).toMatchObject({ status: 200, body: { ok: true } });
    expect(git("show", "--name-only", "--format=", "HEAD")).toBe(ROOF);
    expect(git("show", `HEAD:${ROOF}`)).toContain("draft: false");
    expect(readFileSync(join(root, ROOF), "utf8")).toContain("draft: false");
    expect(git("status", "--porcelain", "--", LOFT)).toBe(`?? ${LOFT}`);
  });

  it("answers 409 for a version the person wasn't looking at, and commits nothing", async () => {
    const read = await version(LOFT);
    const head = git("rev-parse", "HEAD");

    writeFileSync(join(root, LOFT), post("A new loft", "Wool, and more wool."));
    const refused = await api<{ error: { code: string } }>("POST", `/api/sites/${siteId}/entries/publish`, { entry: LOFT, expect: read.body.version });

    expect(refused).toMatchObject({ status: 409, body: { error: { code: "conflict" } } });
    expect(git("rev-parse", "HEAD")).toBe(head);
  });

  it("schedules a post as an entry release", async () => {
    const read = await version(LOFT);
    const scheduled = await api<ScheduledReleaseResponse>("POST", `/api/sites/${siteId}/entries/schedule`, {
      entry: LOFT,
      expect: read.body.version,
      scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
      timezone: "Europe/London",
    });

    expect(scheduled).toMatchObject({ status: 200, body: { state: "scheduled", entry: { path: LOFT, version: read.body.version, media: [] } } });
    expect(scheduled.body.files.every((file) => !("contentBase64" in file))).toBe(true);
    expect(await version(LOFT)).toMatchObject({ status: 409 });
  });

  it("splits pending work by post, and Proof's publish puts live only what isn't a post", async () => {
    const publish = `/api/sites/${siteId}/publish`;

    writeFileSync(join(root, "public/hello.txt"), "Hello.\n");
    writeFileSync(join(root, ROOF), post("A new roof", "Slates, and more slates."));
    const pending = await api<PendingResponse>("GET", `/api/sites/${siteId}/pending`);

    expect(pending.body.posts.map((item) => [item.entry, item.title, item.file.kind])).toEqual([
      [LOFT, "A new loft", "held"],
      [ROOF, "A new roof", "waiting"],
    ]);
    expect(pending.body.site.files.map((file) => file.path)).toEqual(["public/hello.txt"]);
    expect(await api("POST", publish, { paths: [ROOF] })).toMatchObject({ status: 400, body: { error: { message: "Posts publish from their own page." } } });
    expect(await api("POST", publish, { paths: [`./${ROOF}`] })).toMatchObject({ status: 400 });
    expect(await api("POST", publish, { message: "Say hello" })).toMatchObject({ status: 200, body: { ok: true } });
    expect(git("show", "--name-only", "--format=", "HEAD")).toBe("public/hello.txt");
    expect(git("status", "--porcelain", "--", ROOF)).toBe(`M ${ROOF}`);
    expect(await api("POST", publish, {})).toMatchObject({ status: 409, body: { error: { message: "Nothing but posts is waiting. Posts publish from their own page." } } });
  });

  it("schedules from Proof only what isn't a post, and refuses a post's path", async () => {
    const schedules = `/api/sites/${siteId}/schedules`;
    const scheduledAt = new Date(Date.now() + 2 * 86_400_000).toISOString();

    writeFileSync(join(root, "public/later.txt"), "Later.\n");
    expect(git("status", "--porcelain", "--", ROOF)).toBe(`M ${ROOF}`);
    expect(await api("POST", schedules, { paths: [ROOF], scheduledAt })).toMatchObject({ status: 400, body: { error: { message: "Posts are scheduled from their own page." } } });
    const made = await api<ScheduledReleaseResponse>("POST", schedules, { scheduledAt, message: "Later" });

    expect(made).toMatchObject({ status: 200 });
    expect(made.body.files.map((file) => file.path)).toEqual(["public/later.txt"]);
    expect(await api("POST", schedules, { scheduledAt })).toMatchObject({ status: 409, body: { error: { message: "Nothing but posts is waiting. Posts are scheduled from their own page." } } });
  });

  it("offers the new author a post names, and publishes or schedules the two together", async () => {
    const author = (name: string) => `---\nname: ${name}\nrole: Guest writer\nbio: ${name} writes about barns.\n---\n`;
    const [barn, ana, kiln, lena] = ["src/content/blog/new-barn.md", "src/content/authors/ana-ruiz.md", "src/content/blog/new-kiln.md", "src/content/authors/lena-park.md"];

    writeFileSync(join(root, ana), author("Ana Ruiz"));
    writeFileSync(join(root, barn), post("A new barn", "Oak.").replace("author: tomas-reyes", "author: ana-ruiz"));
    const read = await version(barn);
    const anas = await version(ana);

    expect(read.body).toMatchObject({ files: [barn], together: [{ entry: ana, version: anas.body.version, title: "Ana Ruiz", files: [ana] }] });
    expect(read.body).not.toHaveProperty("blocked");
    const scheduled = await api<ScheduledReleaseResponse>("POST", `/api/sites/${siteId}/entries/schedule`, {
      entry: barn,
      expect: read.body.version,
      together: [{ entry: ana, expect: anas.body.version }],
      scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
    });

    expect(scheduled).toMatchObject({ status: 200, body: { entry: { path: barn }, together: [{ path: ana, version: anas.body.version }] } });
    expect(scheduled.body.files.map((file) => file.path)).toEqual([barn, ana]);

    writeFileSync(join(root, lena), author("Lena Park"));
    writeFileSync(join(root, kiln), post("A new kiln", "Clay.").replace("author: tomas-reyes", "author: lena-park"));
    const kilns = await version(kiln);
    const published = await api<{ ok: boolean }>("POST", `/api/sites/${siteId}/entries/publish`, { entry: kiln, expect: kilns.body.version, together: [{ entry: lena, expect: kilns.body.together[0]!.version }] });

    expect(published).toMatchObject({ status: 200, body: { ok: true } });
    expect(git("show", "--name-only", "--format=", "HEAD").split("\n").sort()).toEqual([lena, kiln]);
    expect(git("log", "-1", "--format=%s")).toBe("Publish “A new kiln”, “Lena Park”");
  });

  it("treats a page written on disk a moment ago as a page, in Proof's publish and in what waits", async () => {
    // A site whose folders each hold one page: a second page makes a folder a collection, which the app learns a moment after the file lands.
    const harbour = join(tmp, "harbour");
    const inHarbour = (...args: string[]) => execFileSync("git", args, { cwd: harbour, encoding: "utf8" }).trim();

    for (const folder of ["pages", "notes"]) {
      mkdirSync(join(harbour, "src/content", folder), { recursive: true });
      writeFileSync(join(harbour, "src/content", folder, "index.md"), `---\ntitle: ${folder}\n---\nHello\n`);
    }
    writeFileSync(join(harbour, "galley.config.json"), `${JSON.stringify({ name: "Harbour Notes" })}\n`);
    inHarbour("init", "-q");
    inHarbour("symbolic-ref", "HEAD", "refs/heads/main");
    inHarbour("add", "-A");
    inHarbour("-c", "user.name=Harbour", "-c", "user.email=harbour@example.invalid", "commit", "-q", "-m", "Initial");
    const id = (await api<SiteDetail>("POST", "/api/sites/open", { path: harbour })).body.id;
    const head = inHarbour("rev-parse", "HEAD");

    writeFileSync(join(harbour, "src/content/pages/sams.md"), "---\ntitle: Sam's page\ndraft: true\n---\nNot yet.\n");
    const published = await api<{ error?: { message: string } }>("POST", `/api/sites/${id}/publish`, {});

    expect(published).toMatchObject({ status: 409, body: { error: { message: "Nothing but posts is waiting. Posts publish from their own page." } } });
    expect(inHarbour("rev-parse", "HEAD")).toBe(head);
    writeFileSync(join(harbour, "src/content/notes/tides.md"), "---\ntitle: Tides\n---\nTwice a day.\n");
    const pending = await api<PendingResponse>("GET", `/api/sites/${id}/pending`);

    // Each is described as a page of its collection, with its title.
    expect(pending.body.posts.map((item) => [item.entry, item.title])).toEqual([
      ["src/content/notes/tides.md", "Tides"],
      ["src/content/pages/sams.md", "Sam's page"],
    ]);
    expect(pending.body.site.files).toEqual([]);
  });

  it("discards with no paths named only what isn't a post, and a post only when named", async () => {
    const discard = `/api/sites/${siteId}/discard`;
    const shed = "src/content/blog/new-shed.md";

    writeFileSync(join(root, "public/stray.txt"), "Stray.\n");
    writeFileSync(join(root, shed), post("A new shed", "Someone else's, half done."));
    expect(await api("POST", discard, {})).toMatchObject({ status: 200 });
    expect(git("status", "--porcelain", "--", "public/stray.txt")).toBe("");
    expect(git("status", "--porcelain", "--", shed)).toBe(`?? ${shed}`);
    expect(await api("POST", discard, { paths: [shed] })).toMatchObject({ status: 200 });
    expect(git("status", "--porcelain", "--", shed)).toBe("");
  });

  it("treats a new folder of pages in an Eleventy site's input folder as a collection of pages", async () => {
    // Eleventy reads its pages from src/ here, a folder the usual content folders don't include.
    const bakery = join(tmp, "bakery");
    const inBakery = (...args: string[]) => execFileSync("git", args, { cwd: bakery, encoding: "utf8" }).trim();
    const page = (title: string) => `---\ntitle: ${title}\n---\nFresh.\n`;

    mkdirSync(join(bakery, "src/posts"), { recursive: true });
    writeFileSync(join(bakery, "package.json"), `${JSON.stringify({ name: "bakery", devDependencies: { "@11ty/eleventy": "^3.0.0" } })}\n`);
    writeFileSync(join(bakery, "eleventy.config.js"), 'export default function (eleventyConfig) {\n  eleventyConfig.setInputDirectory("src");\n}\n');
    writeFileSync(join(bakery, "src/posts/rye.md"), page("Rye"));
    writeFileSync(join(bakery, "src/posts/spelt.md"), page("Spelt"));
    inBakery("init", "-q");
    inBakery("symbolic-ref", "HEAD", "refs/heads/main");
    inBakery("add", "-A");
    inBakery("-c", "user.name=Bakery", "-c", "user.email=bakery@example.invalid", "commit", "-q", "-m", "Initial");
    const id = (await api<SiteDetail>("POST", "/api/sites/open", { path: bakery })).body.id;
    const head = inBakery("rev-parse", "HEAD");

    mkdirSync(join(bakery, "src/notes"));
    writeFileSync(join(bakery, "src/notes/starter.md"), page("Starter"));
    writeFileSync(join(bakery, "src/notes/proving.md"), page("Proving"));
    const published = await api<{ error?: { message: string } }>("POST", `/api/sites/${id}/publish`, {});

    expect(published).toMatchObject({ status: 409, body: { error: { message: "Nothing but posts is waiting. Posts publish from their own page." } } });
    expect(inBakery("rev-parse", "HEAD")).toBe(head);
    const pending = await api<PendingResponse>("GET", `/api/sites/${id}/pending`);

    expect(pending.body.posts.map((item) => [item.entry, item.title])).toEqual([
      ["src/notes/proving.md", "Proving"],
      ["src/notes/starter.md", "Starter"],
    ]);
    expect(pending.body.site.files).toEqual([]);
  });

  it("keeps a post a post when its collection's folder moves, so Proof's publish can't take the old pages off the site", async () => {
    const quay = join(tmp, "quay");
    const inQuay = (...args: string[]) => execFileSync("git", args, { cwd: quay, encoding: "utf8" }).trim();
    const page = (title: string) => `---\ntitle: ${title}\n---\nAt the quay.\n`;

    for (const folder of ["pages", "journal"]) mkdirSync(join(quay, "src/content", folder), { recursive: true });
    writeFileSync(join(quay, "src/content/pages/index.md"), page("Home"));
    writeFileSync(join(quay, "src/content/pages/about.md"), page("About"));
    writeFileSync(join(quay, "src/content/journal/nets.md"), page("Mending nets"));
    writeFileSync(join(quay, "src/content/journal/tides.md"), page("Spring tides"));
    writeFileSync(join(quay, "galley.config.json"), `${JSON.stringify({ name: "Quay Journal" })}\n`);
    inQuay("init", "-q");
    inQuay("symbolic-ref", "HEAD", "refs/heads/main");
    inQuay("add", "-A");
    inQuay("-c", "user.name=Quay", "-c", "user.email=quay@example.invalid", "commit", "-q", "-m", "Initial");
    const id = (await api<SiteDetail>("POST", "/api/sites/open", { path: quay })).body.id;
    const head = inQuay("rev-parse", "HEAD");

    expect((await api<PendingResponse>("GET", `/api/sites/${id}/pending`)).body.posts).toEqual([]);
    // The journal moves to a folder of its own name: its old pages are deleted, its new ones added.
    mkdirSync(join(quay, "src/content/notes"));
    for (const name of ["nets.md", "tides.md"]) renameSync(join(quay, "src/content/journal", name), join(quay, "src/content/notes", name));
    const pending = await api<PendingResponse>("GET", `/api/sites/${id}/pending`);

    expect(pending.body.posts.map((item) => [item.entry, item.file.kind === "waiting" ? item.file.change.status : "held"])).toEqual([
      ["src/content/journal/nets.md", "deleted"],
      ["src/content/journal/tides.md", "deleted"],
      ["src/content/notes/nets.md", "added"],
      ["src/content/notes/tides.md", "added"],
    ]);
    expect(pending.body.site.files).toEqual([]);
    expect(await api("POST", `/api/sites/${id}/publish`, {})).toMatchObject({ status: 409, body: { error: { message: "Nothing but posts is waiting. Posts publish from their own page." } } });
    expect(inQuay("rev-parse", "HEAD")).toBe(head);
    // Its own screen opens it as it is live, deleted, and its Publish takes it off the site.
    const nets = "src/content/journal/nets.md";

    expect(await api("GET", `/api/sites/${id}/entry?path=${encodeURIComponent(nets)}`)).toMatchObject({ status: 200, body: { status: "deleted", title: "Mending nets" } });
    const read = await api<{ version: string; refused?: string }>("GET", `/api/sites/${id}/entries/version?entry=${encodeURIComponent(nets)}`);

    expect(read.body.refused).toBeUndefined();
    expect(await api("POST", `/api/sites/${id}/entries/publish`, { entry: nets, expect: read.body.version })).toMatchObject({ status: 200, body: { ok: true } });
    expect(inQuay("show", "--name-status", "--format=", "HEAD")).toBe(`D\t${nets}`);
  });

  it("refuses an entry outside the site", async () => {
    expect(await api("POST", `/api/sites/${siteId}/entries/publish`, { entry: "../outside.md", expect: "ab".repeat(32) })).toMatchObject({ status: 400 });
  });
});
