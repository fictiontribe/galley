// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderApp, startServer, until, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

async function openPalette(): Promise<string[]> {
  const { act } = await import("react");
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
  });
  await until(() => expect(document.querySelector('[role="listbox"][aria-label="Results"]')).not.toBeNull());
  return [...document.querySelectorAll('[role="option"] .app-palette__label')].map((label) => label.textContent ?? "");
}

describe("the palette inside a site", () => {
  it("offers every screen the sidebar has, by the sidebar's names", async () => {
    const server = await startServer({ mode: "local" });
    const site = [...server.backend.sites.values()][0];
    if (!site) throw new Error("The local mock has no sites");
    page = await renderApp(server, `/sites/${site.id}`);
    await until(() => expect(document.querySelector(`nav.app-sidebar a[href="/sites/${site.id}/settings"]`)).not.toBeNull());
    const sidebar = [...document.querySelectorAll<HTMLAnchorElement>("nav.app-sidebar a.app-nav__item")].map((link) => link.getAttribute("title") ?? "");
    const palette = await openPalette();
    // Proof is an action there: "Open the proof", with the count.
    for (const name of sidebar.filter((label) => label !== "Proof")) expect(palette).toContain(name);
    expect(palette).toContain("Open the proof");
    expect(sidebar).toContain("Site settings");
    expect(sidebar).not.toContain("Settings");
  });
});
