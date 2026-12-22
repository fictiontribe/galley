// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { click, renderApp, startServer, until, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

/** The rows shown at the sidebar's top level: links and the Site settings row, not what its closed sub-list holds. */
function topLevel(): string[] {
  return [...document.querySelectorAll<HTMLElement>("nav.app-sidebar .g-nav > .app-nav__item")].map((item) => item.getAttribute("title") ?? "");
}

function settingsRow(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>('nav.app-sidebar button[title="Site settings"]');
}

async function openSite(path = ""): Promise<string> {
  const server = await startServer({ mode: "local" });
  const site = [...server.backend.sites.values()][0];
  if (!site) throw new Error("The local mock has no sites");
  page = await renderApp(server, `/sites/${site.id}${path}`);
  await until(() => expect(settingsRow()).not.toBeNull());
  return site.id;
}

describe("the site's sidebar", () => {
  it("leads with Proof and Version history, keeps Forms among the content, and folds the set-once screens into Site settings", async () => {
    await openSite();
    await until(() => expect(topLevel()).toContain("Media"));
    const rows = topLevel();
    expect(rows.slice(0, 4)).toEqual(["Search and jump", "Site home", "Proof", "Version history"]);
    expect(rows.indexOf("Forms")).toBe(rows.indexOf("Media") + 1);
    expect(rows.slice(-3)).toEqual(["Search & AI", "Languages", "Site settings"]);
    for (const hidden of ["Inbox", "Online", "Brand", "Redirects", "Scripts", "Advanced"]) expect(rows).not.toContain(hidden);
    expect(settingsRow()?.getAttribute("aria-expanded")).toBe("false");

    await click(settingsRow());
    const group = document.querySelector('nav.app-sidebar [role="group"][aria-label="Site settings"]');
    expect(group?.hasAttribute("hidden")).toBe(false);
    expect([...(group?.querySelectorAll("a") ?? [])].map((link) => link.getAttribute("title"))).toEqual(["Online", "Brand", "Redirects", "Scripts", "Plugins", "Advanced"]);
  });

  it("opens Site settings' sub-list on one of its screens", async () => {
    const siteId = await openSite("/redirects");
    expect(settingsRow()?.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector(`nav.app-sidebar [role="group"] a[href="/sites/${siteId}/redirects"]`)?.getAttribute("aria-current")).toBe("page");
  });
});

describe("a form's submissions", () => {
  it("are where Forms is in the sidebar", async () => {
    const siteId = await openSite("/inbox");
    await until(() => expect(document.querySelector(`nav.app-sidebar a[href="/sites/${siteId}/forms"]`)?.getAttribute("aria-current")).toBe("page"));
  });
});

describe("grouped collections in the sidebar", () => {
  async function openGroupedSite(path = ""): Promise<string> {
    const server = await startServer({
      mode: "local",
      handlers: (handlers) => ({
        ...handlers,
        "GET /api/sites/:siteId": async (request: unknown) => {
          const detail = (await handlers["GET /api/sites/:siteId"]!(request)) as { model: { collections: Array<Record<string, unknown>> } };
          const extras = [
            {
              id: "home-copy",
              label: "Home copy",
              singular: "home copy",
              kind: "data",
              path: "src/data/home.json",
              format: "json",
              body: false,
              url: null,
              fields: [],
              create: false,
              count: 1,
              group: "Pages",
              source: "config",
            },
            {
              id: "pricing-copy",
              label: "Pricing copy",
              singular: "pricing copy",
              kind: "data",
              path: "src/data/pricing.json",
              format: "json",
              body: false,
              url: null,
              fields: [],
              create: false,
              count: 1,
              group: "Page copy",
              source: "config",
            },
          ];
          return { ...detail, model: { ...detail.model, collections: [...detail.model.collections, ...extras] } };
        },
      }),
    });
    const site = [...server.backend.sites.values()][0];
    if (!site) throw new Error("The local mock has no sites");
    page = await renderApp(server, `/sites/${site.id}${path}`);
    await until(() => expect(settingsRow()).not.toBeNull());
    return site.id;
  }

  it("nests collections matching an existing collection under a collapsible branch without breaking parent navigation", async () => {
    const siteId = await openGroupedSite();
    await until(() => expect(document.querySelector('nav.app-sidebar button[aria-label="Expand Pages"]')).not.toBeNull());

    const branch = document.querySelector("nav.app-sidebar .app-nav__branch");
    const pagesLink = branch?.querySelector<HTMLAnchorElement>(`a[href="/sites/${siteId}/c/pages"]`) ?? null;
    const toggle = branch?.querySelector<HTMLButtonElement>("button.app-nav__branch-toggle") ?? null;
    expect(pagesLink).not.toBeNull();
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    expect(pagesLink?.contains(toggle)).toBe(false);

    const groupId = toggle?.getAttribute("aria-controls");
    const group = groupId ? document.getElementById(groupId) : null;
    expect(group?.getAttribute("role")).toBe("group");
    expect(group?.getAttribute("aria-label")).toBe("Pages");
    expect(group?.hasAttribute("hidden")).toBe(true);

    await click(toggle);
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    expect(toggle?.getAttribute("aria-label")).toBe("Collapse Pages");
    expect(group?.hasAttribute("hidden")).toBe(false);
    expect(group?.querySelector(`a[href="/sites/${siteId}/c/home-copy"]`)).not.toBeNull();

    await click(toggle);
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    expect(group?.hasAttribute("hidden")).toBe(true);

    const { act } = await import("react");
    await act(async () => {
      pagesLink?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    });
    await until(() => expect(window.location.pathname).toBe(`/sites/${siteId}/c/pages`));
  });

  it("auto-opens a parent collection branch when visiting a nested child collection", async () => {
    const siteId = await openGroupedSite("/c/home-copy");
    await until(() => expect(document.querySelector('nav.app-sidebar button[aria-label="Collapse Pages"]')).not.toBeNull());
    const toggle = document.querySelector<HTMLButtonElement>('nav.app-sidebar button[aria-label="Collapse Pages"]');
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    const group = document.getElementById(toggle!.getAttribute("aria-controls")!);
    expect(group?.hasAttribute("hidden")).toBe(false);
    expect(group?.querySelector(`a[href="/sites/${siteId}/c/home-copy"]`)?.getAttribute("aria-current")).toBe("page");
  });

  it("renders standalone groups as collapsible folder rows and auto-opens when visiting a child", async () => {
    const siteId = await openGroupedSite();
    await until(() => expect(document.querySelector('nav.app-sidebar button[title="Page copy"]')).not.toBeNull());
    const folderButton = document.querySelector<HTMLButtonElement>('nav.app-sidebar button[title="Page copy"]');
    expect(folderButton?.getAttribute("aria-expanded")).toBe("false");
    const group = document.getElementById(folderButton!.getAttribute("aria-controls")!);
    expect(group?.hasAttribute("hidden")).toBe(true);

    await click(folderButton);
    expect(folderButton?.getAttribute("aria-expanded")).toBe("true");
    expect(group?.hasAttribute("hidden")).toBe(false);
    expect(group?.querySelector(`a[href="/sites/${siteId}/c/pricing-copy"]`)).not.toBeNull();

    await click(folderButton);
    expect(folderButton?.getAttribute("aria-expanded")).toBe("false");
    expect(group?.hasAttribute("hidden")).toBe(true);

    await page?.unmount();
    page = null;
    const siteId2 = await openGroupedSite("/c/pricing-copy");
    await until(() => expect(document.querySelector('nav.app-sidebar button[title="Page copy"]')?.getAttribute("aria-expanded")).toBe("true"));
    const openGroup = document.querySelector('nav.app-sidebar [role="group"][aria-label="Page copy"]');
    expect(openGroup?.hasAttribute("hidden")).toBe(false);
    expect(openGroup?.querySelector(`a[href="/sites/${siteId2}/c/pricing-copy"]`)?.getAttribute("aria-current")).toBe("page");
  });
});
