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

async function openPost(role?: "contributor"): Promise<void> {
  const server = await startServer(role ? { mode: "hosted", setup: "done", role } : { mode: "local" });
  const id = role ? server.install?.site.id : [...server.backend.sites.values()][0]?.id;
  if (!id) throw new Error("The mock has no site");
  page = await renderApp(server, `/sites/${id}/edit?path=${encodeURIComponent(POST)}`);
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
    const site = [...(page?.server.backend.sites.values() ?? [])][0] as unknown as { history: Array<{ files: string[] }> };
    expect(site.history[0]?.files.sort()).toEqual([IMAGE, POST].sort());
  });

  it("says a contributor doesn't publish posts, in place of the buttons", async () => {
    await openPost("contributor");
    await until(() => expect(topBar().textContent).toContain("Only editors publish posts."));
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
