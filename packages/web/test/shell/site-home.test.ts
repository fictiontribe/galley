// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, renderApp, startServer, until, type MockServer, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

function withoutKey(server: MockServer): void {
  (server.backend as unknown as { secrets: Record<string, unknown> }).secrets.anthropic = { name: "anthropic", configured: false, source: null };
}

async function openHome(server: MockServer): Promise<void> {
  const first = [...server.backend.sites.values()][0];
  const id = server.install?.site.id ?? first?.id;
  if (!id) throw new Error("The mock has no site");
  page = await renderApp(server, `/sites/${id}`);
  await until(() => expect(page?.text()).toContain("Waiting to publish"));
}

describe("site home without the assistant", () => {
  it("says so in one line, with the way to connect it, instead of an ask box", async () => {
    const server = await startServer({ mode: "local" });
    withoutKey(server);
    await openHome(server);
    await until(() => expect(page?.text()).toContain("The assistant isn’t connected."));
    expect(document.querySelector("#home-ask")).toBeNull();
    expect(byText(document, "a", "Connect it")?.getAttribute("href")).toBe("/settings#assistant");
  });

  it("asks someone who can't connect it to ask an owner", async () => {
    const server = await startServer({ mode: "hosted", setup: "done", role: "contributor" });
    withoutKey(server);
    await openHome(server);
    await until(() => expect(page?.text()).toContain("The assistant isn’t connected. Ask an owner to connect it."));
    expect(byText(document, "a", "Connect it")).toBeNull();
  });

  it("keeps the ask box when the assistant is connected", async () => {
    const server = await startServer({ mode: "local" });
    await openHome(server);
    await until(() => expect(document.querySelector("#home-ask")).not.toBeNull());
    expect(page?.text()).not.toContain("The assistant isn’t connected");
  });
});
