// @vitest-environment happy-dom
/**
 * Without an assistant key, a screen's ask box is one line: the assistant
 * isn't connected, and a link to App settings › Assistant for someone who
 * may connect it. Anyone else is told to ask an owner, with no link to a
 * page they can't open. Brand says the same where the voice guide needs it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { renderApp, startServer, until, type MockServer, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
});

function siteOf(server: MockServer): string {
  const id = server.install?.site.id ?? [...server.backend.sites.values()][0]?.id;
  if (!id) throw new Error("The mock has no site");
  return id;
}

function withoutAssistantKey(server: MockServer): void {
  (server.backend as unknown as { secrets: Record<string, unknown> }).secrets.anthropic = { name: "anthropic", configured: false, source: null };
}

const connectLink = () => document.querySelector<HTMLAnchorElement>('a[href="/settings#assistant"]');

describe("the ask box without an assistant key", () => {
  it("is one line linking to the assistant's settings for someone who may connect it", async () => {
    const server = await startServer({ mode: "local" });
    withoutAssistantKey(server);
    page = await renderApp(server, `/sites/${siteOf(server)}/scripts`);
    await until(() => expect(page?.text()).toContain("The assistant isn’t connected. Connect it"));
    expect(connectLink()?.textContent).toBe("Connect it");
    expect(document.querySelector(".kit-ask__input")).toBeNull();
  });

  it("tells anyone else to ask an owner, without a link", async () => {
    const server = await startServer({ mode: "hosted", setup: "done", role: "editor" });
    withoutAssistantKey(server);
    page = await renderApp(server, `/sites/${siteOf(server)}/scripts`);
    await until(() => expect(page?.text()).toContain("The assistant isn’t connected. Ask an owner to connect it."));
    expect(connectLink()).toBeNull();
  });

  it("is the full ask box once the key is set", async () => {
    const server = await startServer({ mode: "local" });
    page = await renderApp(server, `/sites/${siteOf(server)}/scripts`);
    await until(() => expect(document.querySelector(".kit-ask__input")).not.toBeNull());
    expect(page.text()).not.toContain("isn’t connected");
  });
});
