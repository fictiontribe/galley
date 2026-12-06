// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, renderApp, settle, startServer, until, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

async function openSite(path = ""): Promise<{ id: string; name: string }> {
  const server = await startServer({ mode: "local" });
  const site = [...server.backend.sites.values()][0];
  if (!site) throw new Error("The local mock has no sites");
  page = await renderApp(server, `/sites/${site.id}${path}`);
  return site;
}

describe("a site's plugins", () => {
  it("open from Site settings › Plugins on the one Plugins page, with the plugins the site names", async () => {
    const site = await openSite();
    const settings = () => document.querySelector<HTMLButtonElement>('nav.app-sidebar button[title="Site settings"]');
    await until(() => expect(settings()).not.toBeNull());
    await click(settings());
    const link = document.querySelector<HTMLAnchorElement>('nav.app-sidebar [role="group"] a[title="Plugins"]');
    expect(link?.getAttribute("href")).toBe(`/plugins?site=${site.id}`);
    const { act } = await import("react");
    await act(async () => {
      window.history.pushState(null, "", link?.getAttribute("href") ?? "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await until(() => expect([...document.querySelectorAll(".plg-group h2")].map((heading) => heading.textContent)).toContain(`Named by ${site.name}`));
    expect(byText(document, ".plg-card__name", "Harbour tools")).not.toBeNull();
  });

  it("are reached from an old address too", async () => {
    const site = await openSite("/plugins");
    await until(() => expect(`${window.location.pathname}${window.location.search}`).toBe(`/plugins?site=${site.id}`));
  });

  it("are one Plugins row in the palette inside a site", async () => {
    await openSite();
    await until(() => expect(document.querySelector('nav.app-sidebar button[title="Site settings"]')).not.toBeNull());
    const { act } = await import("react");
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
    });
    await until(() => expect(document.querySelector('[role="listbox"][aria-label="Results"]')).not.toBeNull());
    await settle();
    const labels = [...document.querySelectorAll('[role="option"] .app-palette__label')].map((label) => label.textContent);
    expect(labels.filter((label) => label === "Plugins")).toHaveLength(1);
  });
});
