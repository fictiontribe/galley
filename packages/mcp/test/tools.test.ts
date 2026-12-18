/**
 * The MCP server driven through the SDK's own client (in-memory transport)
 * against a real, git-initialised copy of the starter site.
 */
import { readFileSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toolByName, type ToolContext } from "@galley/core/ai";
import { PRODUCT } from "@galley/core/brand";
import { createMcpServer, singleSite, toolCatalog } from "../src/index";
import { officeFile } from "../../core/test/workspace/office-files";
import { callTool, connect, git, makeSite, openEngine, tempDir, type Engine } from "./helpers";

const HOME_PAGE = "src/content/pages/index.md";
const HERO_HEADING = "Make more of the *home you already have*.";
/** 1×1 transparent PNG. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

async function names(engine: Engine, overrides: Parameters<typeof connect>[1] = {}): Promise<string[]> {
  const { client, close } = await connect(engine, overrides);
  const list = await client.listTools();

  await close();
  return list.tools.map((tool) => tool.name);
}

describe("which tools a connection offers", () => {
  let engine: Engine;

  beforeAll(async () => {
    engine = await openEngine(makeSite());
  });
  afterAll(() => engine.site.dispose());

  it("content mode: content, proof, publish and preview — no source files", async () => {
    const list = await names(engine);

    expect(list).toEqual(
      expect.arrayContaining(["get_site", "list_entries", "read_entry", "search_content", "find_text", "update_entry", "create_entry", "delete_entry", "list_media", "add_media", "validate", "get_changes", "get_diff", "discard_changes", "publish", "publish_post", "get_history", "undo_publish", "start_preview", "stop_preview"])
    );
    for (const name of ["write_file", "edit_file", "read_file", "list_files", "run_build", "save_site_config", "list_sites", "ask_user", "list_collections", "generate_image"]) {
      expect(list).not.toContain(name);
    }
    expect(list[0]).toBe("get_site");
  });

  it("build mode adds the source-file tools from the shared registry", async () => {
    const list = await names(engine, { mode: "build" });

    expect(list).toEqual(expect.arrayContaining(["list_files", "read_file", "write_file", "edit_file", "run_build", "save_site_config"]));
  });

  it("read-only offers only list, read, search and proof tools", async () => {
    const list = await names(engine, { readOnly: true, mode: "build" });

    expect(list.sort()).toEqual(
      [
        "audit_entry",
        "audit_site",
        "check_brand",
        "check_redirects",
        "entry_for_url",
        "find_text",
        "get_brand",
        "get_changes",
        "get_diff",
        "get_history",
        "get_site",
        "git_status",
        "list_entries",
        "list_files",
        "list_forms",
        "list_glossary",
        "list_languages",
        "list_media",
        "list_redirects",
        "list_schedules",
        "media_usage",
        "read_entry",
        "read_file",
        "read_form",
        "search_content",
        "translation_status",
        "validate",
      ].sort()
    );
  });

  it("with publishing off, publish, publish_post, undo_publish, schedule_publish, schedule_post and cancel_schedule are not listed (history, git_status and list_schedules are)", async () => {
    const list = await names(engine, { allowPublish: false });

    expect(list).not.toContain("publish");
    expect(list).not.toContain("publish_post");
    expect(list).not.toContain("undo_publish");
    expect(list).not.toContain("schedule_publish");
    expect(list).not.toContain("schedule_post");
    expect(list).not.toContain("cancel_schedule");
    expect(list).toContain("get_history");
    expect(list).toContain("git_status");
    expect(list).toContain("list_schedules");
  });

  it("generate_image only with an image provider", async () => {
    expect(await names(engine, { images: engine.images })).toContain("generate_image");
  });

  it("several sites: list_sites, and an optional site argument everywhere", async () => {
    const { client, close } = await connect(engine, { sites: { ...singleSite(engine.site), kind: "many" }, transport: "http" });
    const { tools } = await client.listTools();

    expect(tools.map((t) => t.name)).toContain("list_sites");
    const read = tools.find((t) => t.name === "read_entry")!;

    expect(Object.keys(read.inputSchema.properties ?? {})).toContain("site");
    expect(read.inputSchema.required).not.toContain("site");
    const add = tools.find((t) => t.name === "add_media")!;

    expect(Object.keys(add.inputSchema.properties ?? {})).toEqual(expect.arrayContaining(["data", "filename"]));
    await close();
  });

  it("annotations are set on every tool, truthfully", async () => {
    const { client, close } = await connect(engine, { mode: "build", images: engine.images });
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((t) => [t.name, t]));

    for (const tool of tools) {
      expect(tool.title, tool.name).toBeTruthy();
      expect(tool.annotations, tool.name).toMatchObject({
        readOnlyHint: expect.any(Boolean),
        destructiveHint: expect.any(Boolean),
        idempotentHint: expect.any(Boolean),
        openWorldHint: tool.name === "generate_image",
      });
    }
    expect(byName.get("read_entry")!.annotations).toMatchObject({ readOnlyHint: true });
    expect(byName.get("update_entry")!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(byName.get("create_entry")!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(byName.get("discard_changes")!.annotations).toMatchObject({ destructiveHint: true });
    expect(byName.get("publish")!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true, idempotentHint: false });
    expect(byName.get("publish")!.description).toContain("only when the person has asked to publish");
    expect(byName.get("get_changes")!.outputSchema).toBeDefined();
    expect(byName.get("get_site")!.outputSchema).toBeDefined();
    await close();
  });

  it("the registry tools are the assistant's own definitions", async () => {
    const { client, close } = await connect(engine);
    const { tools } = await client.listTools();

    for (const name of ["list_entries", "read_entry", "update_entry", "validate"]) {
      expect(tools.find((t) => t.name === name)!.description).toBe(toolByName(name)!.description);
    }
    await close();
  });
});

describe("orientation", () => {
  it("get_site returns the site card, the content guide, and structured detail", async () => {
    const engine = await openEngine(makeSite());
    const { client, close } = await connect(engine);
    const site = await callTool(client, "get_site");
    const structured = site.result.structuredContent as Record<string, any>;

    expect(site.isError).toBe(false);
    expect(site.text).toContain("# The site: Lowfield Studio");
    expect(site.text).toContain("Section types for sections");
    expect(site.text).toContain('<instructions file="CONTENT-GUIDE.md">');
    expect(site.text).toContain("only when the person asks you to");
    expect(site.text).not.toContain("you never publish");
    expect(structured.name).toBe("Lowfield Studio");
    expect(structured.pendingChanges).toBe(0);
    const pages = structured.collections.find((c: { id: string }) => c.id === "pages");
    const sections = pages.fields.find((f: { key: string }) => f.key === "sections");

    expect(sections.type).toBe("blocks");
    expect(sections.sections.map((s: { type: string }) => s.type)).toContain("hero");
    const instructions = (await client.getServerVersion(), client.getInstructions());

    expect(instructions).toContain("Call get_site first");
    expect(instructions).toContain(PRODUCT.name);
    expect(instructions).toContain("content mode");
    await close();
    await engine.site.dispose();
  });
});

describe("secrets files and the version history's own files", () => {
  it("are never read or shown: not by the source-file tools, not as a file's changes, and a search says nothing of them", async () => {
    const root = makeSite();
    const secret = "TOKEN=not-for-any-client";

    writeFileSync(join(root, ".env"), `${secret}\n`);
    writeFileSync(join(root, ".envrc"), `export ${secret}\n`);
    writeFileSync(join(root, ".env-production"), `${secret}\n`);
    // A link named like a page that leads to one of them, as a repository could bring in.
    symlinkSync("../../../.env", join(root, "src/content/pages/notes.md"));
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "A link");
    const engine = await openEngine(root);
    const { client, close } = await connect(engine, { mode: "build" });

    for (const path of [".env", ".envrc", ".env-production"]) {
      const read = await callTool(client, "read_file", { path });

      expect(read.isError, path).toBe(true);
      expect(read.text, path).toBe("That is a secrets file, so it isn't read here. Ask the person for what you need from it.");
      const diff = await callTool(client, "get_diff", { path });

      expect(diff.isError, path).toBe(true);
      expect(diff.text, path).toBe("That is a secrets file, so it isn't read here. Ask the person for what you need from it.");
    }
    for (const tool of ["read_file", "get_diff"]) {
      const history = await callTool(client, tool, { path: ".git/config" });

      expect(history.isError, tool).toBe(true);
      expect(history.text, tool).toBe("That is one of the version history's own files, so it isn't read here. Ask for the site's history instead.");
    }
    // The link is no page: not listed, not read, and its lines are in no search.
    expect((await callTool(client, "list_entries", { collection: "pages" })).text).not.toContain("notes.md");
    expect((await callTool(client, "read_entry", { path: "src/content/pages/notes.md" })).isError).toBe(true);
    expect((await callTool(client, "read_file", { path: "src/content/pages/notes.md" })).text).not.toContain("not-for-any-client");
    // What the files hold reaches no answer: a search for it, where a text lives, the proof.
    for (const [tool, args] of [
      ["search_content", { query: "not-for-any-client" }],
      ["find_text", { text: secret }],
      ["get_changes", {}],
      ["get_site", {}],
    ] as const) {
      expect((await callTool(client, tool, args)).text, tool).not.toContain("not-for-any-client");
    }
    await close();
    await engine.site.dispose();
  });
});

describe("prompt → proof → publish, end to end", () => {
  let engine: Engine;
  let root: string;

  beforeAll(async () => {
    root = makeSite();
    engine = await openEngine(root);
  });
  afterAll(() => engine.site.dispose());

  it("edits the hero heading surgically, proofs it, publishes, and undoes the publish", async () => {
    const { client, close } = await connect(engine);
    const read = await callTool(client, "read_entry", { path: HOME_PAGE });
    const entry = read.json();

    expect(entry.data.sections[0].heading).toBe(HERO_HEADING);
    const update = await callTool(client, "update_entry", {
      path: HOME_PAGE,
      baseHash: entry.hash,
      ops: [{ op: "set", path: "sections.0.heading", value: "Make more of the home you already love." }],
    });

    expect(update.isError).toBe(false);
    expect(update.json().applied).toBe(1);

    // Exactly one line changed on disk.
    const diff = git(root, "diff", "--unified=0", "--", HOME_PAGE);
    const changed = diff.split("\n").filter((line) => /^[+-](?![+-])/.test(line));

    expect(changed).toEqual([`-    heading: ${HERO_HEADING}`, "+    heading: Make more of the home you already love."]);
    expect(git(root, "status", "--porcelain")).toBe(` M ${HOME_PAGE}\n`);

    // The proof, in plain terms and structured.
    const changes = await callTool(client, "get_changes");
    const set = changes.result.structuredContent as Record<string, any>;

    expect(set.files).toHaveLength(1);
    expect(set.files[0]).toMatchObject({ path: HOME_PAGE, status: "modified", kind: "content" });
    expect(set.files[0].fieldChanges).toEqual([
      expect.objectContaining({ field: "sections.0.heading", kind: "changed", before: HERO_HEADING, after: "Make more of the home you already love." }),
    ]);
    expect(changes.text).toContain("1 file changed on main");
    expect(changes.text).toContain(`“${HERO_HEADING}” → “Make more of the home you already love.”`);

    const fileDiff = await callTool(client, "get_diff", { path: HOME_PAGE });

    expect(fileDiff.text).toContain(`-    heading: ${HERO_HEADING}`);
    expect(fileDiff.text).toContain("+    heading: Make more of the home you already love.");

    // The edit went through the engine as the agent's.
    expect(engine.events.events).toContainEqual(expect.objectContaining({ type: "changes.updated", origin: "agent", paths: [HOME_PAGE] }));

    // Publish. A page goes live on its own, never with the site's other changes.
    expect((await callTool(client, "publish", {})).text).toBe("Only pages and posts are waiting. Publish each with publish_post.");
    expect((await callTool(client, "publish", { paths: [HOME_PAGE] })).text).toBe(`Pages and posts go live one at a time with publish_post, so nothing was published: ${HOME_PAGE}.`);
    const published = await callTool(client, "publish_post", { path: HOME_PAGE });

    expect(published.isError).toBe(false);
    expect(published.text).toContain("no remote");
    const commit = (published.result.structuredContent as Record<string, any>).commit as string;

    expect(commit).toMatch(/^[0-9a-f]{40}$/);
    const log = git(root, "log", "-1", "--format=%H%n%B");

    expect(log).toContain(commit);
    expect(log).toContain(`${PRODUCT.commitTrailer}: 1`);
    expect(log).toContain("Update Home page");
    expect(git(root, "status", "--porcelain")).toBe("");

    const history = (await callTool(client, "get_history", { limit: 5 })).json() as unknown as Array<Record<string, unknown>>;

    expect(history[0]).toMatchObject({ commit, files: 1, viaThisApp: true });

    const undone = await callTool(client, "undo_publish", { commit });

    expect(undone.isError).toBe(false);
    expect(undone.text).toContain("Undid that version");
    expect(readFileSync(join(root, HOME_PAGE), "utf8")).toContain(`heading: ${HERO_HEADING}`);
    expect(git(root, "log", "--format=%s", "-2").split("\n")[0]).toMatch(/^Undo “Update/);

    expect((await callTool(client, "publish", {})).text).toBe("There's nothing waiting to be published.");
    await close();
  });

  it("publish leaves pages and posts waiting, and publish_post puts one live with the new image it uses", async () => {
    const root = makeSite("split");
    const about = "src/content/pages/about.md";

    writeFileSync(join(root, "public/robots.txt"), "User-agent: *\n");
    writeFileSync(join(root, "public/images/new-roof.png"), "png");
    writeFileSync(join(root, about), `${readFileSync(join(root, about), "utf8")}\n![The new roof](/images/new-roof.png)\n`);
    const split = await openEngine(root);

    try {
      const { client, close } = await connect(split);
      const committed = () => git(root, "show", "--name-only", "--format=", "HEAD").trim().split("\n").sort();

      expect((await callTool(client, "publish", {})).isError).toBe(false);
      expect(committed()).toEqual(["public/robots.txt"]);
      expect((await callTool(client, "publish_post", { path: "public/robots.txt" })).text).toContain("isn't a page or post with a change waiting");
      expect((await callTool(client, "publish_post", { path: about })).isError).toBe(false);
      expect(committed()).toEqual(["public/images/new-roof.png", about]);
      await close();
    } finally {
      await split.site.dispose();
    }
  });

  it("publish and schedule_publish refuse a form's deletion while a live page uses it, as Proof does", async () => {
    const root = makeSite("form-gone");
    const scheduledAt = new Date(Date.now() + 86_400_000).toISOString();
    const refused = "It can't be deleted yet: “Contact”, “Pricing” still link to it on the live site. Publish them without the link first.";

    rmSync(join(root, "src/content/forms/contact.json"));
    const engine = await openEngine(root);

    try {
      const { client, close } = await connect(engine);
      const published = await callTool(client, "publish", {});
      const scheduled = await callTool(client, "schedule_publish", { scheduledAt });

      expect([published.isError, scheduled.isError]).toEqual([true, true]);
      expect(published.text).toContain(refused);
      expect(scheduled.text).toContain(refused);
      expect(git(root, "status", "--porcelain")).toBe(" D src/content/forms/contact.json\n");
      expect((await callTool(client, "list_schedules", {})).text).not.toContain("contact.json");
      await close();
    } finally {
      await engine.site.dispose();
    }
  });

  it("schedule_publish leaves pages and posts waiting, and schedule_post schedules one with the new image it uses", async () => {
    const root = makeSite("split-schedule");
    const about = "src/content/pages/about.md";
    const scheduledAt = new Date(Date.now() + 86_400_000).toISOString();

    writeFileSync(join(root, "public/robots.txt"), "User-agent: *\n");
    writeFileSync(join(root, "public/images/new-roof.png"), "png");
    writeFileSync(join(root, about), `${readFileSync(join(root, about), "utf8")}\n![The new roof](/images/new-roof.png)\n`);
    const split = await openEngine(root);

    try {
      const { client, close } = await connect(split);
      const refused = await callTool(client, "schedule_publish", { scheduledAt, paths: [about] });

      expect(refused.isError).toBe(true);
      expect(refused.text).toBe(`Pages and posts are scheduled one at a time with schedule_post, so nothing was scheduled: ${about}.`);
      const site = (await callTool(client, "schedule_publish", { scheduledAt })).json().schedule;

      expect(site.files.map((file: { path: string }) => file.path)).toEqual(["public/robots.txt"]);
      expect((await callTool(client, "schedule_publish", { scheduledAt })).text).toBe("Only pages and posts are waiting. Schedule each with schedule_post.");
      expect((await callTool(client, "schedule_post", { path: "public/robots.txt", scheduledAt })).text).toContain("isn't a page or post with a change waiting");
      const post = await callTool(client, "schedule_post", { path: about, scheduledAt, timezone: "UTC" });

      expect(post.isError).toBe(false);
      expect(post.json().schedule).toMatchObject({ state: "scheduled", timezone: "UTC", files: [{ path: about }], entry: { path: about, media: [{ path: "public/images/new-roof.png" }] } });
      expect(git(root, "status", "--porcelain", "--", about).trim()).toBe(`M ${about}`);
      await close();
    } finally {
      await split.site.dispose();
    }
  });

  it("discard_changes with all: true leaves pages and posts waiting, which go only when named", async () => {
    const root = makeSite("split-discard");
    const about = "src/content/pages/about.md";
    const roof = "public/images/new-roof.png";

    writeFileSync(join(root, "public/robots.txt"), "User-agent: *\n");
    writeFileSync(join(root, roof), "png");
    writeFileSync(join(root, about), `${readFileSync(join(root, about), "utf8")}\n![The new roof](/images/new-roof.png)\n`);
    const split = await openEngine(root);

    try {
      const { client, close } = await connect(split);
      const all = await callTool(client, "discard_changes", { all: true });
      const waiting = async () => (await split.site.changes()).files.map((file) => file.path).sort();

      expect(all.text).toBe("Discarded the changes to 1 file. 2 files still have pending changes.");
      expect(await waiting()).toEqual([roof, about].sort());
      const again = await callTool(client, "discard_changes", { all: true });

      expect(again.isError).toBe(true);
      expect(again.text).toBe("Only pages and posts are waiting. Discard one by naming its file in paths.");
      expect((await callTool(client, "discard_changes", { paths: [about, roof] })).isError).toBe(false);
      expect(await waiting()).toEqual([]);
      await close();
    } finally {
      await split.site.dispose();
    }
  });

  it("publish_post and schedule_post take along the new author a post names, in together", async () => {
    const root = makeSite("together");
    const author = (name: string) => `---\nname: ${name}\nrole: Guest writer\nbio: ${name} writes about barns.\n---\n`;
    const post = (title: string, slug: string) => `---\ntitle: ${title}\ndescription: A short one.\ndate: 2026-12-10\nauthor: ${slug}\nimage: /images/blog/planning.webp\n---\n\nOak.\n`;
    const [barn, ana, kiln, lena] = ["src/content/blog/new-barn.md", "src/content/authors/ana-ruiz.md", "src/content/blog/new-kiln.md", "src/content/authors/lena-park.md"];

    writeFileSync(join(root, ana), author("Ana Ruiz"));
    writeFileSync(join(root, barn), post("A new barn", "ana-ruiz"));
    writeFileSync(join(root, lena), author("Lena Park"));
    writeFileSync(join(root, kiln), post("A new kiln", "lena-park"));
    const opened = await openEngine(root);

    try {
      const { client, close } = await connect(opened);
      const alone = await callTool(client, "publish_post", { path: barn });

      expect(alone.isError).toBe(true);
      expect(alone.text).toContain("It links to “Ana Ruiz” in Authors, which isn't published yet.");
      expect((await callTool(client, "publish_post", { path: barn, together: ["public/robots.txt"] })).text).toBe("public/robots.txt isn't a page or post with a change waiting, so nothing was published.");
      expect((await callTool(client, "publish_post", { path: barn, together: [ana] })).isError).toBe(false);
      expect(git(root, "show", "--name-only", "--format=", "HEAD").trim().split("\n").sort()).toEqual([ana, barn]);
      const scheduled = await callTool(client, "schedule_post", { path: kiln, together: [lena], scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });

      expect(scheduled.isError).toBe(false);
      expect(scheduled.json().schedule).toMatchObject({ files: [{ path: kiln }, { path: lena }], entry: { path: kiln }, together: [{ path: lena }] });
      await close();
    } finally {
      await opened.site.dispose();
    }
  });

  it("discard_changes needs paths or all, and puts files back", async () => {
    const { client, close } = await connect(engine);
    const entry = (await callTool(client, "read_entry", { path: "src/content/pages/about.md" })).json();

    await callTool(client, "update_entry", { path: entry.path, baseHash: entry.hash, ops: [{ op: "set", path: "title", value: "About us" }] });
    expect((await callTool(client, "discard_changes", {})).isError).toBe(true);
    expect((await callTool(client, "discard_changes", { paths: ["src/content/pages/nope.md"] })).text).toContain("no pending changes");
    const discarded = await callTool(client, "discard_changes", { paths: [entry.path] });

    expect(discarded.text).toContain("Discarded the changes to 1 file");
    expect(git(root, "status", "--porcelain")).toBe("");
    await close();
  });
});

describe("find_text never guesses", () => {
  let engine: Engine;

  beforeAll(async () => {
    engine = await openEngine(makeSite());
  });
  afterAll(() => engine.site.dispose());

  it("unique, ambiguous and none", async () => {
    const { client, close } = await connect(engine);
    const unique = (await callTool(client, "find_text", { text: "Four ways we usually help", url: "http://127.0.0.1:4611/" })).json();

    expect(unique.status).toBe("unique");
    expect(unique.matches[0]).toMatchObject({ path: HOME_PAGE, field: "sections.2.heading", editable: true });
    expect(unique.next).toContain('"set" at "sections.2.heading"');

    const ambiguous = (await callTool(client, "find_text", { text: "Book a free first visit" })).json();

    expect(ambiguous.status).toBe("ambiguous");
    expect(ambiguous.matches.length).toBeGreaterThan(1);
    expect(ambiguous.next).toContain("Ask the person");

    const none = (await callTool(client, "find_text", { text: "This sentence is on no page at all", url: "/" })).json();

    expect(none.status).toBe("none");
    await close();
  });

  it("with no page given favours none — not the home page", async () => {
    const { client, close } = await connect(engine);
    const homeHeading = (await engine.site.readEntry(HOME_PAGE)).data as { sections: Array<{ heading?: string }> };
    const text = homeHeading.sections.find((section) => section.heading)!.heading!;
    const onHome = (await callTool(client, "find_text", { text, url: "/" })).json();
    const anywhere = (await callTool(client, "find_text", { text })).json();
    const direct = await engine.site.resolveText({ urlPath: "", text });

    expect(onHome.status).toBe("unique");
    // The same answer as asking the engine with no page at all.
    expect(anywhere.status).toBe(direct.status);
    expect(anywhere.matches.map((match: { path: string }) => match.path)).toEqual(direct.matches.map((match) => match.path));
    await close();
  });
});

describe("add_media", () => {
  let engine: Engine;
  let root: string;

  beforeAll(async () => {
    root = makeSite();
    engine = await openEngine(root);
  });
  afterAll(() => engine.site.dispose());

  it("copies a local image into the media folder (stdio)", async () => {
    const dir = tempDir("pictures-");
    const file = join(dir, "Team Photo.png");

    writeFileSync(file, PNG);
    const { client, close } = await connect(engine);
    const added = await callTool(client, "add_media", { file });

    expect(added.isError).toBe(false);
    expect(added.json()).toMatchObject({ url: "/images/team-photo.png", path: "public/images/team-photo.png", width: 1, height: 1 });
    expect(readFileSync(join(root, "public/images/team-photo.png")).equals(PNG)).toBe(true);
    const again = await callTool(client, "add_media", { file, filename: "team-photo" });

    expect(again.json().path).toBe("public/images/team-photo-2.png");
    await close();
  });

  it("takes an Office file, and reads what it holds", async () => {
    const dir = tempDir("documents-");

    writeFileSync(join(dir, "Prices.xlsx"), officeFile("xlsx"));
    writeFileSync(join(dir, "fake.docx"), "not a document");
    writeFileSync(join(dir, "macros.xlsm"), officeFile("xlsx"));
    const { client, close } = await connect(engine);

    expect((await callTool(client, "add_media", { file: join(dir, "Prices.xlsx") })).json()).toMatchObject({ url: "/images/prices.xlsx", path: "public/images/prices.xlsx" });
    expect((await callTool(client, "add_media", { file: join(dir, "fake.docx") })).text).toContain("doesn't look like a valid Word document");
    expect((await callTool(client, "add_media", { file: join(dir, "macros.xlsm") })).text).toContain("Only images");
    await close();
  });

  it("refuses what isn't media, hidden folders, and relative paths", async () => {
    const dir = tempDir("pictures-");
    const fake = join(dir, "notes.png");
    const hidden = join(dir, ".secrets");

    writeFileSync(fake, "not an image at all");
    mkdirSync(hidden);
    writeFileSync(join(hidden, "key.png"), PNG);
    writeFileSync(join(dir, "id_rsa"), "-----BEGIN KEY-----");
    const { client, close } = await connect(engine);

    expect((await callTool(client, "add_media", { file: fake })).text).toContain("doesn't look like a valid image");
    expect((await callTool(client, "add_media", { file: join(hidden, "key.png") })).text).toContain("hidden folders");
    expect((await callTool(client, "add_media", { file: join(dir, "id_rsa"), filename: "photo.png" })).text).toContain("Only images");
    expect((await callTool(client, "add_media", { file: "photo.png" })).text).toContain("full location");
    expect((await callTool(client, "add_media", { file: join(dir, "notes.png"), filename: "x.pdf" })).text).toContain("keep the file's type");
    await close();
  });

  it("takes base64 data over HTTP", async () => {
    const { client, close } = await connect(engine, { transport: "http" });
    const added = await callTool(client, "add_media", { data: PNG.toString("base64"), filename: "dot.png" });

    expect(added.json().url).toBe("/images/dot.png");
    expect((await callTool(client, "add_media", { data: Buffer.from("<html>").toString("base64"), filename: "page.html" })).text).toContain("can't be added to the media library");
    await close();
  });
});

describe("guard rails", () => {
  let engine: Engine;
  let root: string;

  beforeAll(async () => {
    root = makeSite();
    engine = await openEngine(root);
  });
  afterAll(() => engine.site.dispose());

  it("a content-mode connection can't call build tools", async () => {
    const { client, close } = await connect(engine);
    const result = await callTool(client, "write_file", { path: "src/components/Evil.astro", content: "<p>x</p>" });

    expect(result.isError).toBe(true);
    expect(result.text).toContain("write_file");
    await close();
  });

  it("the engine refuses a content-mode source write even when the handler is called directly", async () => {
    const write = toolByName("write_file")!;
    const model = await engine.site.model();
    // Exactly the context a content-mode MCP call builds — skipping the tool list and the dispatcher.
    const ctx: ToolContext = { site: engine.site, siteId: engine.site.id, mode: "content", model, images: engine.images, signal: new AbortController().signal, titles: new Map(), question: null, askedLastTurn: false };
    const before = readFileSync(join(root, "astro.config.ts"), "utf8");

    await expect(write.run({ path: "astro.config.ts", content: "export default {};" }, ctx)).rejects.toMatchObject({ code: "forbidden" });
    await expect(write.run({ path: "src/components/Evil.astro", content: "<p>x</p>" }, ctx)).rejects.toMatchObject({ code: "forbidden" });
    expect(readFileSync(join(root, "astro.config.ts"), "utf8")).toBe(before);
    expect(git(root, "status", "--porcelain")).toBe("");
  });

  it("build mode works where the site allows it, and is refused where its settings turn it off", async () => {
    const { client, close } = await connect(engine, { mode: "build" });
    const wrote = await callTool(client, "write_file", { path: "src/components/Note.astro", content: "<p>Note</p>\n" });

    expect(wrote.isError).toBe(false);
    await engine.site.discard(["src/components/Note.astro"]);
    await close();

    const config = JSON.parse(readFileSync(join(root, "galley.config.json"), "utf8"));

    writeFileSync(join(root, "galley.config.json"), JSON.stringify({ ...config, ai: { ...config.ai, allowBuild: false } }));
    await engine.site.refresh();
    const locked = await connect(engine, { mode: "build" });
    const refused = await callTool(locked.client, "write_file", { path: "src/components/Note.astro", content: "<p>Note</p>\n" });

    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("turned off in this site's own settings");
    await locked.close();
    git(root, "checkout", "--", "galley.config.json");
    await engine.site.refresh();
  });

  it("the engine itself refuses build-mode work on a site that turns build mode off, whoever calls", async () => {
    const config = JSON.parse(readFileSync(join(root, "galley.config.json"), "utf8"));

    writeFileSync(join(root, "galley.config.json"), JSON.stringify({ ...config, ai: { ...config.ai, allowBuild: false } }));
    await engine.site.refresh();
    const model = await engine.site.model();
    // A build-mode context as a harness that skipped every check of its own would build it.
    const ctx: ToolContext = { site: engine.site, siteId: engine.site.id, mode: "build", model, images: engine.images, signal: new AbortController().signal, titles: new Map(), question: null, askedLastTurn: false };
    const message = "Build mode is turned off for this site, so only its content can be changed. The site's settings (ai.allowBuild) control it.";

    await expect(toolByName("write_file")!.run({ path: "src/components/Note.astro", content: "<p>x</p>" }, ctx)).rejects.toMatchObject({ code: "forbidden", message });
    await expect(toolByName("save_site_config")!.run({ config: { ...config, ai: { allowBuild: true } } }, ctx)).rejects.toMatchObject({ code: "forbidden", message });
    await expect(toolByName("run_build")!.run({}, ctx)).rejects.toMatchObject({ code: "forbidden", message });
    expect((await engine.site.model()).ai.allowBuild).toBe(false);
    git(root, "checkout", "--", "galley.config.json");
    await engine.site.refresh();
  });

  it("invalid arguments come back as a tool error, not a crash", async () => {
    const { client, close } = await connect(engine);
    const bad = await callTool(client, "update_entry", { path: HOME_PAGE, ops: [{ op: "explode" }] });

    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/Invalid arguments for tool update_entry/);
    const missing = await callTool(client, "read_entry", { path: "src/content/pages/missing.md" });

    expect(missing.isError).toBe(true);
    expect(missing.text).not.toMatch(/Error:|at .*\.ts/);
    // The connection is still usable.
    expect((await callTool(client, "list_entries", { collection: "pages" })).isError).toBe(false);
    await close();
  });

  it("a stale baseHash is refused instead of overwriting someone else's edit", async () => {
    const { client, close } = await connect(engine);
    const entry = (await callTool(client, "read_entry", { path: HOME_PAGE })).json();

    writeFileSync(join(root, HOME_PAGE), readFileSync(join(root, HOME_PAGE), "utf8").replace("Four ways", "Five ways"));
    const stale = await callTool(client, "update_entry", { path: HOME_PAGE, baseHash: entry.hash, ops: [{ op: "set", path: "title", value: "x" }] });

    expect(stale.isError).toBe(true);
    git(root, "checkout", "--", HOME_PAGE);
    await close();
  });
});

describe("resources and prompts", () => {
  it("serves the site card, the guide and entries by path; three prompts", async () => {
    const engine = await openEngine(makeSite());
    const { client, close } = await connect(engine);
    const { resources } = await client.listResources();
    const uris = resources.map((r) => r.uri);

    expect(uris).toEqual(expect.arrayContaining(["galley://site", "galley://guide", `galley://entry/${HOME_PAGE}`]));
    const { resourceTemplates } = await client.listResourceTemplates();

    expect(resourceTemplates.map((t) => t.uriTemplate)).toContain("galley://entry/{+path}");
    const card = await client.readResource({ uri: "galley://site" });

    expect((card.contents[0] as { text: string }).text).toContain("## Collections");
    const guide = await client.readResource({ uri: "galley://guide" });

    expect((guide.contents[0] as { text: string }).text).toContain("CONTENT-GUIDE.md");
    const page = await client.readResource({ uri: `galley://entry/${HOME_PAGE}` });

    expect((page.contents[0] as { text: string }).text).toContain(`heading: ${HERO_HEADING}`);
    const { prompts } = await client.listPrompts();

    expect(prompts.map((p) => p.name).sort()).toEqual(["edit_page", "review_and_publish", "write_post"]);
    const edit = await client.getPrompt({ name: "edit_page", arguments: { change: "Say we open on Saturdays" } });

    expect((edit.messages[0]!.content as { text: string }).text).toContain("read_entry");
    const review = await client.getPrompt({ name: "review_and_publish" });

    expect((review.messages[0]!.content as { text: string }).text).toContain("Only if I say yes");
    await close();
    await engine.site.dispose();
  });
});

describe("the catalog", () => {
  it("never offers a write in read-only mode", () => {
    for (const mode of ["content", "build"] as const) {
      const entries = toolCatalog({ mode, allowPublish: true, readOnly: true, images: true, transport: "stdio", sites: "many" });

      expect(entries.every((entry) => entry.effect.readOnly)).toBe(true);
    }
  });

  it("names every tool in snake_case and keeps them unique", () => {
    const entries = toolCatalog({ mode: "build", allowPublish: true, readOnly: false, images: true, transport: "http", sites: "many" });
    const all = entries.map((e) => e.name);

    expect(new Set(all).size).toBe(all.length);
    for (const name of all) expect(name).toMatch(/^[a-z]+(_[a-z]+)*$/);
    expect(createMcpServer).toBeTypeOf("function");
  });
});

describe("content, media & git utilities", () => {
  it("entry_for_url resolves live URL paths and full URLs", async () => {
    const engine = await openEngine(makeSite());
    const { client, close } = await connect(engine);

    const about = (await callTool(client, "entry_for_url", { url: "/about/" })).json();

    expect(about).toMatchObject({ found: true, path: "src/content/pages/about.md", collection: "pages" });

    const full = (await callTool(client, "entry_for_url", { url: "https://example.com/about/?utm_source=test" })).json();

    expect(full).toMatchObject({ found: true, path: "src/content/pages/about.md" });

    const missing = (await callTool(client, "entry_for_url", { url: "/does-not-exist/" })).json();

    expect(missing).toMatchObject({ found: false, entry: null });

    await close();
    await engine.site.dispose();
  });

  it("duplicate_entry clones fields and body with optional overrides", async () => {
    const engine = await openEngine(makeSite());
    const { client, close } = await connect(engine);

    const dup = await callTool(client, "duplicate_entry", {
      path: "src/content/pages/about.md",
      slug: "about-dup",
      overrides: { title: "About — Duplicate" },
    });

    expect(dup.isError).toBe(false);
    expect(dup.json()).toMatchObject({
      source: "src/content/pages/about.md",
      path: "src/content/pages/about-dup.md",
      title: "About — Duplicate",
    });

    const read = (await callTool(client, "read_entry", { path: "src/content/pages/about-dup.md" })).json();

    expect(read.title).toBe("About — Duplicate");
    expect(Array.isArray(read.data.sections)).toBe(true);
    expect(read.data.sections.length).toBeGreaterThan(0);

    await close();
    await engine.site.dispose();
  });

  it("media_usage finds referencing entries and delete_media protects used, non-media, and secret paths", async () => {
    const root = makeSite();

    writeFileSync(join(root, "public/images/unused.png"), PNG);
    writeFileSync(join(root, ".env"), "SECRET=1\n");
    git(root, "add", "public/images/unused.png");
    git(root, "commit", "-q", "-m", "Add unused image");
    const engine = await openEngine(root);
    const { client, close } = await connect(engine);

    // Find a media image that is actually referenced in the starter.
    const mediaList = (await callTool(client, "list_media", { limit: 100 })).json();
    const galleryItem = mediaList.items.find((item: { path: string }) => item.path.startsWith("public/images/gallery/")) as { path: string; url: string };

    expect(galleryItem).toBeDefined();
    const used = (await callTool(client, "media_usage", { media: galleryItem.path })).json();

    expect(used.used).toBe(true);
    expect(used.workingCount).toBeGreaterThan(0);

    // delete_media refuses to delete referenced media without force: true.
    const refused = await callTool(client, "delete_media", { path: galleryItem.path });

    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("still referenced");

    // Refuses paths outside media folders and secret files.
    expect((await callTool(client, "delete_media", { path: ".env" })).isError).toBe(true);
    expect((await callTool(client, "delete_media", { path: "galley.config.json" })).isError).toBe(true);
    expect((await callTool(client, "delete_media", { path: "../outside.png" })).isError).toBe(true);

    // Unused image deletes cleanly.
    const unusedUsage = (await callTool(client, "media_usage", { media: "/images/unused.png" })).json();

    expect(unusedUsage.used).toBe(false);
    const deleted = await callTool(client, "delete_media", { path: "public/images/unused.png" });

    expect(deleted.isError).toBe(false);
    expect(deleted.json()).toMatchObject({ deleted: "public/images/unused.png", url: "/images/unused.png" });

    // force: true allows deleting referenced media when explicitly requested.
    const forced = await callTool(client, "delete_media", { path: galleryItem.path, force: true });

    expect(forced.isError).toBe(false);
    expect(forced.json()).toMatchObject({ deleted: galleryItem.path, forced: true });

    await close();
    await engine.site.dispose();
  });

  it("git_status returns branch, remote, clean state and pending count", async () => {
    const engine = await openEngine(makeSite());
    const { client, close } = await connect(engine);

    const before = (await callTool(client, "git_status")).json();

    expect(before).toMatchObject({ branch: "main", detached: false, hasRemote: false, clean: true, pendingChanges: 0 });

    const entry = (await callTool(client, "read_entry", { path: "src/content/pages/about.md" })).json();

    await callTool(client, "update_entry", { path: entry.path, baseHash: entry.hash, ops: [{ op: "set", path: "title", value: "About edited" }] });
    const after = (await callTool(client, "git_status")).json();

    expect(after).toMatchObject({ branch: "main", clean: false, pendingChanges: 1 });

    await close();
    await engine.site.dispose();
  });
});

describe("scheduled publishing over MCP", () => {
  it("schedule_post, list_schedules, and cancel_schedule leave the files as they are", async () => {
    const root = makeSite();
    const engine = await openEngine(root);
    const { client, close } = await connect(engine);

    expect((await callTool(client, "list_schedules")).json()).toMatchObject({ count: 0, schedules: [] });

    const about = (await callTool(client, "read_entry", { path: "src/content/pages/about.md" })).json();

    await callTool(client, "update_entry", {
      path: about.path,
      baseHash: about.hash,
      ops: [{ op: "set", path: "title", value: "Scheduled About Title" }],
    });

    const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const scheduled = await callTool(client, "schedule_post", {
      path: about.path,
      scheduledAt: future,
      message: "Launch updated About page",
      timezone: "UTC",
    });

    expect(scheduled.isError).toBe(false);
    const sched = scheduled.json().schedule;

    expect(sched).toMatchObject({ state: "scheduled", message: "Launch updated About page", timezone: "UTC" });
    expect(sched.files[0]).toMatchObject({ path: "src/content/pages/about.md" });
    // Raw file snapshot bytes are never leaked over MCP.
    expect(sched.files[0].contentBase64).toBeUndefined();
    // Left in place, held by the release.
    expect(git(root, "status", "--porcelain").trim()).toBe("M src/content/pages/about.md");
    const again = await callTool(client, "schedule_publish", { scheduledAt: future, paths: ["src/content/pages/about.md"] });

    expect(again.isError).toBe(true);
    expect(again.text).toMatch(/^about\.md is already in a release scheduled for .+\. Unschedule that release first, or publish it now\.$/);

    const listed = (await callTool(client, "list_schedules", { state: "scheduled" })).json();

    expect(listed.count).toBe(1);
    expect(listed.schedules[0].id).toBe(sched.id);

    const cancelled = await callTool(client, "cancel_schedule", { id: sched.id, restoreToProof: true });

    expect(cancelled.isError).toBe(false);
    expect(cancelled.json()).toMatchObject({ cancelled: true });
    expect(git(root, "status", "--porcelain").trim()).toBe("M src/content/pages/about.md");
    expect(cancelled.json().schedule.state).toBe("cancelled");
    expect(readFileSync(join(root, "src/content/pages/about.md"), "utf8")).toContain("Scheduled About Title");

    await close();
    await engine.site.dispose();
  });

  it("get_changes names the files a release has, and whether each changed since it was scheduled", async () => {
    const root = makeSite();
    const engine = await openEngine(root);
    const { client, close } = await connect(engine);
    const path = "src/content/pages/about.md";
    const about = (await callTool(client, "read_entry", { path })).json();

    await callTool(client, "update_entry", { path, baseHash: about.hash, ops: [{ op: "set", path: "title", value: "Scheduled About Title" }] });
    const scheduledAt = new Date(Date.now() + 86_400_000).toISOString();
    const sched = (await callTool(client, "schedule_post", { path, scheduledAt, message: "Launch updated About page", timezone: "UTC" })).json().schedule;
    const waiting = await callTool(client, "get_changes");

    expect(waiting.result.structuredContent).toMatchObject({ files: [], held: [{ path, releaseId: sched.id, scheduledAt, timezone: "UTC", changed: false }] });
    expect(waiting.text).not.toContain("Nothing has changed");
    expect(waiting.text).toContain(`${path}: goes live`);
    expect(waiting.text).toContain("as it is now");
    const edited = (await callTool(client, "read_entry", { path })).json();

    await callTool(client, "update_entry", { path, baseHash: edited.hash, ops: [{ op: "set", path: "title", value: "Edited after scheduling" }] });
    const changed = await callTool(client, "get_changes");

    expect(changed.result.structuredContent).toMatchObject({ files: [], held: [{ path, releaseId: sched.id, changed: true }] });
    expect(changed.text).toContain("changed since it was scheduled");
    writeFileSync(join(engine.home, "state", "test-site", "releases.json"), "{ not json", "utf8");
    const unreadable = await callTool(client, "get_changes");
    const problem = (unreadable.result.structuredContent as Record<string, any>).heldProblem;

    expect(problem).toEqual(expect.any(String));
    expect(unreadable.text).toContain(problem);

    await close();
    await engine.site.dispose();
  });

  it("list_schedules shows a release's pull request and details", async () => {
    const root = makeSite();
    const engine = await openEngine(root);
    const { client, close } = await connect(engine);
    const about = (await callTool(client, "read_entry", { path: "src/content/pages/about.md" })).json();

    await callTool(client, "update_entry", { path: about.path, baseHash: about.hash, ops: [{ op: "set", path: "title", value: "Sent for review" }] });
    const sched = (await callTool(client, "schedule_post", { path: about.path, scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), message: "Sent for review" })).json().schedule;
    const file = join(engine.home, "state", "test-site", "releases.json");
    const stored = JSON.parse(readFileSync(file, "utf8")) as { schedules: Array<Record<string, unknown>> };
    const sent = { pullRequestUrl: "https://code.example.com/site/pull/7", detail: "The code host answered slowly." };

    Object.assign(stored.schedules.find((item) => item.id === sched.id)!, { state: "published", publishedAt: new Date().toISOString(), ...sent });
    writeFileSync(file, JSON.stringify(stored), "utf8");
    const listed = await callTool(client, "list_schedules");

    expect(listed.json().schedules[0]).toMatchObject({ id: sched.id, ...sent });
    expect((listed.result.structuredContent as Record<string, any>).schedules[0]).toMatchObject({ id: sched.id, ...sent });

    await close();
    await engine.site.dispose();
  });

  it("list_schedules never shows which process is taking a release live", async () => {
    const root = makeSite();
    const engine = await openEngine(root);
    const { client, close } = await connect(engine);
    const about = (await callTool(client, "read_entry", { path: "src/content/pages/about.md" })).json();

    await callTool(client, "update_entry", { path: about.path, baseHash: about.hash, ops: [{ op: "set", path: "title", value: "Going live elsewhere" }] });
    const sched = (await callTool(client, "schedule_post", { path: about.path, scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), message: "Going live elsewhere" })).json().schedule;
    const file = join(engine.home, "state", "test-site", "releases.json");
    const stored = JSON.parse(readFileSync(file, "utf8")) as { schedules: Array<Record<string, unknown>> };

    // On another machine, so it counts as running and stays publishing.
    Object.assign(stored.schedules.find((item) => item.id === sched.id)!, { state: "publishing", claimedBy: { id: "a claim made elsewhere", pid: 4242, hostname: "another-machine.invalid", space: null, claimedAt: new Date().toISOString() } });
    writeFileSync(file, JSON.stringify(stored), "utf8");
    const listed = (await callTool(client, "list_schedules")).json();

    expect(listed.schedules[0]).toMatchObject({ id: sched.id, state: "publishing" });
    expect(listed.schedules[0]).not.toHaveProperty("claimedBy");

    await close();
    await engine.site.dispose();
  });
});

describe("multilingual / i18n tools", () => {
  it("list_languages, translation_status, list_glossary, and set_glossary_term work end to end", async () => {
    const root = makeSite();
    const cfg = JSON.parse(readFileSync(join(root, "galley.config.json"), "utf8"));

    writeFileSync(
      join(root, "galley.config.json"),
      JSON.stringify(
        {
          ...cfg,
          i18n: {
            defaultLocale: "en",
            locales: [
              { code: "en", label: "English" },
              { code: "es", label: "Español" },
            ],
            strategy: "folder",
            prefixDefaultLocale: false,
            localizeSlugs: true,
          },
        },
        null,
        2
      )
    );
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "Enable Spanish");
    const engine = await openEngine(root);
    const { client, close } = await connect(engine);

    const langs = (await callTool(client, "list_languages")).json();

    expect(langs).toMatchObject({ configured: true, defaultLocale: "en", strategy: "folder" });
    expect(langs.languages.map((l: { code: string }) => l.code)).toEqual(["en", "es"]);
    expect(langs.languages.find((l: { code: string }) => l.code === "es").missing).toBeGreaterThan(0);

    const status = (await callTool(client, "translation_status", { locale: "es", collection: "pages" })).json();

    expect(status.configured).toBe(true);
    expect(status.totalItems).toBeGreaterThan(0);
    expect(status.items.every((item: { locale: string; state: string }) => item.locale === "es" && item.state === "missing")).toBe(true);

    // Unknown locale is refused cleanly.
    expect((await callTool(client, "translation_status", { locale: "zz" })).isError).toBe(true);

    // Glossary CRUD.
    expect((await callTool(client, "list_glossary")).json()).toMatchObject({ count: 0, terms: [] });
    const added = await callTool(client, "set_glossary_term", {
      term: "Lowfield Studio",
      doNotTranslate: true,
      note: "Brand name",
    });

    expect(added.isError).toBe(false);
    expect(added.json()).toMatchObject({ action: "added", totalTerms: 1 });

    const updated = await callTool(client, "set_glossary_term", {
      term: "Lowfield Studio",
      translations: { es: "Lowfield Studio" },
    });

    expect(updated.isError).toBe(false);
    expect(updated.json()).toMatchObject({ action: "updated", totalTerms: 1 });

    const glossary = (await callTool(client, "list_glossary", { search: "Lowfield" })).json();

    expect(glossary.count).toBe(1);
    expect(glossary.terms[0]).toMatchObject({ term: "Lowfield Studio", doNotTranslate: true, note: "Brand name" });

    await close();
    await engine.site.dispose();
  });
});

describe("redirects CRUD tools", () => {
  it("list_redirects, add_redirect, remove_redirect validate inputs and sync derived _redirects", async () => {
    const root = makeSite();
    const cfg = JSON.parse(readFileSync(join(root, "galley.config.json"), "utf8"));

    writeFileSync(join(root, "galley.config.json"), JSON.stringify({ ...cfg, redirects: { file: "src/data/redirects.json", host: "cloudflare" } }, null, 2));
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "Configure cloudflare redirects");
    const engine = await openEngine(root);
    const { client, close } = await connect(engine);

    expect((await callTool(client, "list_redirects")).json()).toMatchObject({ total: 0, redirects: [] });

    // Self-loop refused.
    const selfLoop = await callTool(client, "add_redirect", { from: "/about/", to: "/about/" });

    expect(selfLoop.isError).toBe(true);
    expect(selfLoop.text).toContain("redirect to itself");

    // Add valid redirect and verify public/_redirects synced.
    const added = await callTool(client, "add_redirect", { from: "/old-about/", to: "/about/", status: 301, note: "Moved" });

    expect(added.isError).toBe(false);
    expect(added.json()).toMatchObject({ action: "added", count: 1, derivedFile: "public/_redirects" });
    expect(readFileSync(join(root, "public/_redirects"), "utf8")).toMatch(/\/old-about\/\s+\/about\/\s+301/);

    // Duplicate refused without replace: true; accepted with replace: true.
    expect((await callTool(client, "add_redirect", { from: "/old-about/", to: "/contact/" })).isError).toBe(true);
    const replaced = await callTool(client, "add_redirect", { from: "/old-about/", to: "/contact/", status: 302, replace: true });

    expect(replaced.isError).toBe(false);
    expect(replaced.json()).toMatchObject({ action: "updated", count: 1 });

    // Circular chain refused.
    expect((await callTool(client, "add_redirect", { from: "/contact/", to: "/old-about/" })).isError).toBe(true);

    const listed = (await callTool(client, "list_redirects", { search: "old-about" })).json();

    expect(listed.filtered).toBe(1);
    expect(listed.redirects[0]).toMatchObject({ from: "/old-about/", to: "/contact/", status: 302 });

    // Remove redirect and verify derived file updated.
    const removed = await callTool(client, "remove_redirect", { from: "/old-about/" });

    expect(removed.isError).toBe(false);
    expect(removed.json()).toMatchObject({ count: 0, derivedFile: "public/_redirects" });
    expect(readFileSync(join(root, "public/_redirects"), "utf8")).not.toContain("/old-about/");

    await close();
    await engine.site.dispose();
  });
});

describe("forms tools", () => {
  it("list_forms and read_form return form definitions and redact sensitive destination settings", async () => {
    const root = makeSite();
    const formPath = join(root, "src/content/forms/contact.json");
    const form = JSON.parse(readFileSync(formPath, "utf8"));

    form.destinations.push({
      provider: "webhook",
      settings: {
        url: "https://user:superpass@hooks.example.com/submit?api_key=topsecret123",
        apiKey: "sk-live-never-expose",
        webhookSecret: "whsec_123456",
      },
    });
    writeFileSync(formPath, JSON.stringify(form, null, 2));
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "Add webhook destination to test redaction");
    const engine = await openEngine(root);
    const { client, close } = await connect(engine);

    const listed = (await callTool(client, "list_forms")).json();

    expect(listed.count).toBe(1);
    expect(listed.forms[0]).toMatchObject({ id: "contact", capturesInGalley: true });

    const read = await callTool(client, "read_form", { id: "contact" });

    expect(read.isError).toBe(false);
    expect(read.text).not.toContain("sk-live-never-expose");
    expect(read.text).not.toContain("whsec_123456");
    expect(read.text).not.toContain("topsecret123");
    expect(read.text).not.toContain("superpass");
    const parsed = read.json();

    expect(parsed.fields.length).toBeGreaterThan(0);
    const webhook = parsed.destinations.find((d: { provider: string }) => d.provider === "webhook");

    expect(webhook.settings.apiKey).toBe("[redacted]");
    expect(webhook.settings.webhookSecret).toBe("[redacted]");

    expect((await callTool(client, "read_form", { id: "missing-form" })).isError).toBe(true);

    await close();
    await engine.site.dispose();
  });
});
