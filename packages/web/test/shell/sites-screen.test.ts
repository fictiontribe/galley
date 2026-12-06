// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, renderApp, settle, startServer, until, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

describe("the Sites screen with a few sites", () => {
  it("has no search, filters or view switch, and New group is in the Add sites menu", async () => {
    const server = await startServer({ mode: "local" });
    page = await renderApp(server, "/");
    await until(() => expect(page?.text()).toContain("Your sites"));
    await settle(300);
    expect(document.querySelector(".sites-toolbar")).toBeNull();
    expect(byText(document, "button", "New group")).toBeNull();
    await click(byText(document, "button", "Add sites"));
    await until(() => expect(byText(document, '[role="menuitem"]', "New group…")).not.toBeNull());
  });

  it("keeps the filters when the address asks for one, so it can be cleared", async () => {
    const server = await startServer({ mode: "local" });
    page = await renderApp(server, "/?attention=1");
    await until(() => expect(document.querySelector(".sites-toolbar")).not.toBeNull());
  });

  it("shows no group heading while there are no groups", async () => {
    const server = await startServer({ mode: "local", handlers: (handlers) => ({ ...handlers, "GET /api/groups": () => [] }) });
    page = await renderApp(server, "/");
    await until(() => expect(document.querySelector(".sites-section")).not.toBeNull());
    await settle(300);
    expect(document.querySelector(".sites-section__head")).toBeNull();
    expect(page.text()).not.toContain("Not in a group");
    // The cards' names stay a level under a heading screen readers find.
    expect(document.querySelector(".sites-section h2.g-sr")?.textContent).toBe("All sites");
  });
});
