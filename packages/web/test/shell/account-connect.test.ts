// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, renderApp, settle, startServer, until, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

describe("Your account › Connect with nothing to connect", () => {
  it("without an identity provider: an empty page with the way back, and nothing asked of the server", async () => {
    const server = await startServer({ mode: "hosted", setup: "done", role: "owner" });
    page = await renderApp(server, "/account/connect");
    await until(() => expect(page?.text()).toContain("Nothing to connect."));
    expect(byText(document, "a", "Back to your account")?.getAttribute("href")).toBe("/account");
    await settle();
    expect(server.log.some((entry) => entry.path === "/api/auth/oidc/link/pending")).toBe(false);
  });

  it("with a provider but no sign-in waiting: the same page, not an error", async () => {
    const server = await startServer({ mode: "hosted", setup: "done", role: "owner", provider: { name: "Acme ID" } });
    page = await renderApp(server, "/account/connect");
    await until(() => expect(page?.text()).toContain("Nothing to connect."));
    expect(server.log.some((entry) => entry.path === "/api/auth/oidc/link/pending" && entry.status === 404)).toBe(true);
    expect(page.text()).not.toContain("Not found");
  });
});
