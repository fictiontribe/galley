// @vitest-environment happy-dom
/**
 * Proof's lede says what publishing does here: on a site with no host it
 * only saves a version, so it says that instead of "Nothing goes live until
 * you publish". Someone who can't publish keeps their own line.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SiteDetail } from "@galley/core/types";
import { renderApp, settle, startServer, until, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

const NO_HOST = "Publishing saves a version here. The site isn’t online yet.";

async function openProof(options: { host: boolean; role?: "contributor" }): Promise<void> {
  const server = await startServer({
    mode: options.role ? "hosted" : "local",
    setup: "done",
    ...(options.role ? { role: options.role } : {}),
    handlers: (handlers) => ({
      ...handlers,
      "GET /api/sites/:siteId": async (request: unknown) => {
        const detail = (await handlers["GET /api/sites/:siteId"]!(request)) as SiteDetail;
        return options.host ? detail : { ...detail, model: { ...detail.model, publish: { ...detail.model.publish, remote: null, push: false } } };
      },
    }),
  });
  const siteId = options.role ? server.install!.site.id! : [...server.backend.sites.keys()][0]!;
  page = await renderApp(server, `/sites/${siteId}/proof`);
  await until(() => expect(page?.text()).toMatch(/changes? waiting to be published/));
  await settle(300);
}

describe("Proof's lede", () => {
  it("on a site with no host, says publishing only saves a version here", async () => {
    await openProof({ host: false });
    await until(() => expect(page?.text()).toContain(NO_HOST));
    expect(page?.text()).not.toContain("Nothing goes live until you publish.");
  });

  it("on a site that pushes to its host, keeps “Nothing goes live until you publish”", async () => {
    await openProof({ host: true });
    expect(page?.text()).toContain("Check each one. Nothing goes live until you publish.");
    expect(page?.text()).not.toContain(NO_HOST);
  });

  it("for someone who can't publish, keeps the line about who publishes", async () => {
    await openProof({ host: false, role: "contributor" });
    expect(page?.text()).toContain("Nothing goes live until an editor or owner publishes.");
    expect(page?.text()).not.toContain(NO_HOST);
  });
});
