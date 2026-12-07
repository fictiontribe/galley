// @vitest-environment happy-dom
/**
 * One primary button per view, and only these: Publish; a dialog's forward
 * step; Import's step footer; Online's "Put this site online"; the one action
 * of a screen with no site to publish (brand/README.md, ui/PageHeader.tsx). Publish lives in the top bar and dialogs open over the
 * screen, so a screen's own content (`#main`) shows no primary button except
 * on Import and Online. Every screen is rendered as it first opens.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderApp, settle, startServer, until, type MockServer, type Rendered } from "./harness";

const ALLOWED: Record<string, RegExp> = {
  import: /^(Continue|Bring over \d+ (entry|entries)|Bring it over|See the report|See what arrived)$/,
  online: /^Put this site online$/,
};

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

/** The labels of the primary buttons in the screen's content once it has loaded. */
async function primariesAt(server: MockServer, path: string): Promise<string[]> {
  await page?.unmount();
  page = await renderApp(server, path);
  await until(() => expect(document.querySelector("#main :is(h1, h2), #main .g-pane"), path).not.toBeNull());
  await until(() => expect(document.querySelector('#main [aria-busy="true"]')).toBeNull());
  await settle(300);
  return [...document.querySelectorAll("#main .g-btn--primary")].map((button) => (button.getAttribute("aria-label") ?? button.textContent ?? "").trim());
}

function misplaced(screen: string, labels: string[]): string[] {
  const allowed = ALLOWED[screen];
  return labels.filter((label) => !allowed?.test(label)).map((label) => `${screen}: ${label}`);
}

describe("one primary button per view", () => {
  it("leaves every site screen's content without one, except Import's step footer and Online's Put this site online", async () => {
    const server = await startServer({ mode: "local" });
    const siteId = [...server.backend.sites.keys()].find((key) => key.startsWith("handbook"))!;
    const base = `/sites/${siteId}`;
    const found: string[] = [];

    found.push(...misplaced("home", await primariesAt(server, base)));
    const collection = document.querySelector<HTMLAnchorElement>(`nav.app-sidebar a[href^="${base}/c/"]`)?.getAttribute("href");
    expect(collection).toBeTruthy();
    found.push(...misplaced("collection", await primariesAt(server, collection!)));
    for (const screen of ["edit", "proof", "media", "forms", "scripts", "brand", "visibility", "languages", "inbox", "history", "online", "redirects", "import", "settings"]) {
      found.push(...misplaced(screen, await primariesAt(server, `${base}/${screen}`)));
    }
    expect(found).toEqual([]);
  });

  it("leaves the app's own screens without one", async () => {
    const local = await startServer({ mode: "local" });
    const found: string[] = [];
    for (const path of ["/", "/settings", "/settings/themes", "/plugins"]) found.push(...misplaced(path, await primariesAt(local, path)));
    vi.unstubAllGlobals();
    const hosted = await startServer({ mode: "hosted", setup: "done", role: "owner" });
    for (const path of ["/account", "/install"]) found.push(...misplaced(path, await primariesAt(hosted, path)));
    expect(found).toEqual([]);
  });
});
