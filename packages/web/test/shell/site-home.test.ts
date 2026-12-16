// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, renderApp, startServer, until, withoutAddress, type MockServer, type Rendered } from "../install/harness";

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

describe("site home", () => {
  it("has the ask box, what's waiting with the way to Version history, and what's left to set up", async () => {
    const server = await startServer({ mode: "local", handlers: withoutAddress });
    await openHome(server);
    await until(() => expect(page?.text()).toContain("Put it online"));
    const text = page?.text() ?? "";
    for (const gone of ["What’s on this site", "Recently published", "Preview running", "How this site was read", "collections and"]) expect(text).not.toContain(gone);
    const footer = document.querySelector("#home-pending")?.closest("section")?.querySelector(".app-section__foot");
    expect(footer?.querySelector("a")?.textContent).toBe("Version history");
    // The mock site has been published many times: not a new site, so no WordPress step.
    expect(text).not.toContain("Moving from WordPress?");
  });

  it("doesn't offer to put a site online that already is, at its own address from its code host", async () => {
    const server = await startServer({ mode: "local" });
    await openHome(server);
    await until(() => expect(page?.text()).toContain("Last published"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(page?.text()).not.toContain("Put it online");
  });

  it("offers bringing a WordPress site to a new site, one with only its first version", async () => {
    const server = await startServer({
      mode: "local",
      handlers: (handlers) => ({
        ...handlers,
        "GET /api/sites/:siteId/history": async (request: unknown) => {
          const all = (await handlers["GET /api/sites/:siteId/history"]!(request)) as { items: unknown[] };
          return { ...all, items: all.items.slice(-1) };
        },
      }),
    });
    await openHome(server);
    await until(() => expect(page?.text()).toContain("Moving from WordPress?"));
  });
});
