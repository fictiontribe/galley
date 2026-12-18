// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, renderApp, startServer, until, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

function topBar(): HTMLElement {
  const bar = document.querySelector<HTMLElement>("header.app-toolbar");
  if (!bar) throw new Error("No top bar");
  return bar;
}

async function openSite(path = ""): Promise<string> {
  const server = await startServer({ mode: "local" });
  const site = [...server.backend.sites.values()][0];
  if (!site) throw new Error("The local mock has no sites");
  page = await renderApp(server, `/sites/${site.id}${path}`);
  await until(() => expect(byText(topBar(), "button", "Publish")).not.toBeNull());
  return site.id;
}

describe("the top bar inside a site", () => {
  it("has Proof with the count beside Publish, and no Discard", async () => {
    await openSite();
    await until(() => expect(byText(topBar(), "button", /^Proof/)).not.toBeNull());
    expect(byText(topBar(), "button", "Discard")).toBeNull();
  });

  it("leaves out the Proof button on Proof itself", async () => {
    await openSite("/proof");
    expect(byText(topBar(), "button", /^Proof/)).toBeNull();
  });

  it("counts pending changes in the sidebar as quietly as a collection's entries", async () => {
    const siteId = await openSite();
    const proof = document.querySelector(`nav.app-sidebar a[href="/sites/${siteId}/proof"]`);
    await until(() => expect(proof?.querySelector(".g-nav__meta")).not.toBeNull());
    expect(proof?.querySelector(".g-count")).toBeNull();
  });
});

const POST = "src/content/blog/notes-from-a-site-visit.md";
const IMAGE = "public/images/projects/loft-dormer.svg";

interface MockFiles {
  id: string;
  read(path: string): Buffer | null;
  write(path: string, bytes: Buffer | null): void;
  history: Array<{ files: string[]; message: string }>;
}

async function openPost(role?: "contributor", before?: (site: MockFiles, server: Awaited<ReturnType<typeof startServer>>) => Promise<void>): Promise<void> {
  const server = await startServer(role ? { mode: "hosted", setup: "done", role } : { mode: "local" });
  const id = role ? server.install?.site.id : [...server.backend.sites.values()][0]?.id;
  if (!id) throw new Error("The mock has no site");
  await before?.(server.backend.sites.get(id) as unknown as MockFiles, server);
  page = await renderApp(server, `/sites/${id}/edit?path=${encodeURIComponent(POST)}`);
}

const ANA = "src/content/team/ana-ruiz.md";

/** A new team member, not live yet, whom the waiting post names as its author. */
async function namesAna(site: MockFiles): Promise<void> {
  site.write(ANA, Buffer.from("---\nname: Ana Ruiz\nrole: Site lead\nphoto: /images/team/nell-okafor.svg\n---\n\nAna runs the site visits.\n"));
  site.write(POST, Buffer.from(site.read(POST)!.toString("utf8").replace("author: nell-okafor", "author: ana-ruiz")));
}

describe("the top bar on a post's own screen", () => {
  it("publishes that post with the image it uses, and nothing else that waits", async () => {
    await openPost();
    await until(() => expect(byText(topBar(), "button", "Schedule…")).not.toBeNull());
    const publish = byText<HTMLButtonElement>(topBar(), "button", "Publish");
    await until(() => expect(publish?.disabled).toBe(false));
    await click(publish);
    const dialog = () => document.querySelector<HTMLElement>("dialog[open]");
    await until(() => expect(dialog()?.textContent).toContain("Publishes it and the 1 image it uses, nothing else."));
    expect(dialog()?.textContent).toMatch(/other items with unpublished work stay as they are/);
    const confirm = () => byText<HTMLButtonElement>(dialog() ?? document, "button", "Publish");
    await until(() => expect(confirm()?.disabled).toBe(false));
    await click(confirm());
    await until(() => expect(dialog()).toBeNull());
    const routes = page?.server.log.map((entry) => entry.route) ?? [];
    expect(routes.filter((route) => route === "POST /api/sites/:siteId/entries/publish")).toHaveLength(1);
    expect(routes).not.toContain("POST /api/sites/:siteId/publish");
    const site = [...(page?.server.backend.sites.values() ?? [])][0] as unknown as MockFiles;
    expect(site.history[0]?.files.sort()).toEqual([IMAGE, POST].sort());
  });

  it("publishes the post with the new team member it names, in one version", async () => {
    await openPost(undefined, namesAna);
    // The post's own buttons, once its page is open.
    await until(() => expect(byText(topBar(), "button", "Schedule…")).not.toBeNull());
    const publish = () => byText<HTMLButtonElement>(topBar(), "button", "Publish");
    await until(() => expect(publish()?.disabled).toBe(false));
    await click(publish());
    const dialog = () => document.querySelector<HTMLElement>("dialog[open]");
    await until(() => expect(dialog()?.textContent).toContain("“Ana Ruiz” isn't live yet. This post links to it, so they go live together."));
    expect(dialog()?.textContent).toContain("Publishes the 2 posts and the 1 image they use, nothing else.");
    const confirm = () => byText<HTMLButtonElement>(dialog() ?? document, "button", "Publish both");
    await until(() => expect(confirm()?.disabled).toBe(false));
    await click(confirm());
    await until(() => expect(dialog()).toBeNull());
    const routes = page?.server.log.map((entry) => entry.route) ?? [];
    expect(routes.filter((route) => route === "POST /api/sites/:siteId/entries/publish")).toHaveLength(1);
    const site = [...(page?.server.backend.sites.values() ?? [])][0] as unknown as MockFiles;
    expect(site.history[0]?.files.sort()).toEqual([IMAGE, ANA, POST].sort());
  });

  it("schedules the post with the new team member it names, for the same time", async () => {
    await openPost(undefined, namesAna);
    const schedule = () => byText<HTMLButtonElement>(topBar(), "button", "Schedule…");
    await until(() => expect(schedule()?.disabled).toBe(false));
    await click(schedule());
    const dialog = () => document.querySelector<HTMLElement>("dialog[open]");
    const confirm = () => byText<HTMLButtonElement>(dialog() ?? document, "button", /^Schedule both for /);
    await until(() => expect(confirm()?.disabled).toBe(false));
    await click(confirm());
    await until(() => expect(dialog()).toBeNull());
    const sent = page?.server.log.filter((entry) => entry.route === "POST /api/sites/:siteId/entries/schedule") ?? [];
    expect(sent).toMatchObject([{ status: 200, body: { entry: POST, together: [{ entry: ANA }] } }]);
  });

  it("names the team member that can't go live with it yet, links to it, and offers no Publish", async () => {
    await openPost(undefined, async (site, server) => {
      await namesAna(site);
      // Ana is scheduled on her own, so she can't go now.
      const call = async (method: string, url: string, body?: unknown) => {
        const answer = await server.handle({ method, url, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: Buffer.from(JSON.stringify(body)) }) });
        expect(answer.status).toBe(200);
        return JSON.parse(String(answer.body)) as { version: string };
      };
      const read = await call("GET", `/api/sites/${site.id}/entries/version?entry=${encodeURIComponent(ANA)}`);
      await call("POST", `/api/sites/${site.id}/entries/schedule`, { entry: ANA, expect: read.version, scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
    });
    await until(() => expect(byText(topBar(), "button", "Schedule…")).not.toBeNull());
    const publish = () => byText<HTMLButtonElement>(topBar(), "button", "Publish");
    await until(() => expect(publish()?.disabled).toBe(false));
    await click(publish());
    const dialog = () => document.querySelector<HTMLElement>("dialog[open]");
    await until(() => expect(dialog()?.textContent).toContain("It links to “Ana Ruiz” in Team, which isn't published yet. Publish that first."));
    expect(dialog()?.querySelector(`a[href$="${encodeURIComponent(ANA)}"]`)?.textContent).toBe("Open “Ana Ruiz”");
    expect(byText<HTMLButtonElement>(dialog() ?? document, "button", "Publish")?.disabled).toBe(true);
  });

  it("says a contributor doesn't publish posts, in place of the buttons", async () => {
    await openPost("contributor");
    await until(() => expect(topBar().textContent).toContain("Only editors and owners publish posts."));
    expect(byText(topBar(), "button", "Publish")).toBeNull();
    expect(byText(topBar(), "button", "Schedule…")).toBeNull();
  });
});

describe("breadcrumbs inside a site", () => {
  it.each([
    ["", "Site home"],
    ["/forms", "Forms"],
    ["/scripts", "Scripts"],
    ["/visibility", "Search & AI"],
  ])("at %s: never the site's name, which the sidebar carries", async (path, crumbs) => {
    await openSite(path);
    const trail = () => document.querySelector('nav[aria-label="Breadcrumb"]')?.textContent ?? "";
    await until(() => expect(trail()).toContain(crumbs));
    expect(trail()).toBe(crumbs);
  });
});

describe("the sidebar's foot", () => {
  it("has the light/dark switch and no theme picker", async () => {
    await openSite();
    const tools = document.querySelector(".app-sidebar__tools");
    expect(tools?.querySelector(".app-theme-switch")).not.toBeNull();
    expect(tools?.querySelector(".app-look-button")).toBeNull();
  });
});
