// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, renderApp, settle, startServer, until, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

describe("a Version history row", () => {
  it("marks the newest version Latest and nothing else, and offers no setup", async () => {
    const server = await startServer({ mode: "local" });
    const site = [...server.backend.sites.values()][0];
    if (!site) throw new Error("The local mock has no sites");
    page = await renderApp(server, `/sites/${site.id}/history`);
    await until(() => expect(document.querySelector(".app-version")).not.toBeNull());
    await settle(300);
    const badges = [...document.querySelectorAll(".app-version .g-badge")].map((badge) => badge.textContent);
    expect(badges).toEqual(["Latest"]);
    expect(byText(document, "button", "Put this site online")).toBeNull();
  });
});
