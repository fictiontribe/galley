// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderApp, startServer, until, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

describe("a site's plugins", () => {
  it("are on the one Plugins page, which an old address still reaches", async () => {
    const server = await startServer({ mode: "local" });
    const site = [...server.backend.sites.values()][0];
    if (!site) throw new Error("The local mock has no sites");
    page = await renderApp(server, `/sites/${site.id}/plugins`);
    await until(() => expect(`${window.location.pathname}${window.location.search}`).toBe(`/plugins?site=${site.id}`));
  });
});
