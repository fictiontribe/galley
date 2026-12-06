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
