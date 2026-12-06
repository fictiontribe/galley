// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderApp, settle, startServer, until, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

function statusBar(): string {
  return document.querySelector("footer.app-statusbar")?.textContent ?? "";
}

describe("the status bar inside a site", () => {
  it("says when the site was last published, and nothing the rest of the screen says", async () => {
    const server = await startServer({ mode: "local" });
    const site = [...server.backend.sites.values()][0];
    if (!site) throw new Error("The local mock has no sites");
    page = await renderApp(server, `/sites/${site.id}`);
    await until(() => expect(statusBar()).toContain("Last published"));
    await settle(300);
    const text = statusBar();
    expect(text).not.toMatch(/unpublished change|Everything is published/);
    expect(text).not.toContain("to jump");
    expect(text).not.toContain("Not online yet");
    expect(text).not.toContain("Preview running");
  });
});
