// @vitest-environment happy-dom
/**
 * The one Plugins page. Its one action, Add plugin, opens a menu that holds
 * Create with AI; the page has no blue button of its own. It is read for
 * the site a link names, or else the one opened last: the cards that are on
 * for it say so and the plugins that site names sit under its name. A short
 * list has no search or filter, and a card that needs setup says so once.
 */
import type { PluginList } from "@galley/core/api";
import type { PluginInfo } from "@galley/core/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, renderApp, settle, startServer, until, type MockServer, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

function card(name: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>(".plg-card")].find((element) => element.querySelector(".plg-card__name")?.textContent === name);
  if (!found) throw new Error(`No card for ${name}`);
  return found;
}

function recentSite(server: MockServer): string {
  const first = [...server.backend.sites.values()][0];
  if (!first) throw new Error("The mock has no sites");
  return first.name;
}

async function openPlugins(): Promise<MockServer> {
  const server = await startServer({ mode: "local" });
  page = await renderApp(server, "/plugins");
  await until(() => expect(document.querySelectorAll(".plg-card").length).toBeGreaterThan(0));
  await settle();
  return server;
}

describe("the Plugins page", () => {
  it("has one action, Add plugin, whose menu holds Create with AI", async () => {
    await openPlugins();
    const main = document.querySelector("main") ?? document.body;
    expect(main.querySelectorAll(".g-btn--primary")).toHaveLength(0);
    expect(byText(main, "button", "Create with AI")).toBeNull();

    const add = byText<HTMLButtonElement>(main, "button", "Add plugin");
    expect(add?.getAttribute("aria-haspopup")).toBe("menu");
    expect(add?.className).toContain("g-btn--secondary");
    await click(add);
    const items = [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((item) => item.textContent?.trim());
    expect(items).toEqual(["Install a plugin…", "Create with AI…"]);
  });

  it("tags the cards that are on for the site opened last, and files that site's own plugins under its name", async () => {
    const server = await openPlugins();
    const site = recentSite(server);
    const tag = `On for ${site}`;

    expect(card("WordPress importer").querySelector(".g-tag")?.textContent).toBe(tag);
    expect(card("Harbour tools").querySelector(".g-tag")?.textContent).toBe(tag);
    // Always on already says it; a broken plugin isn't on.
    expect(card(`Galley built-ins`).querySelector(".g-tag")).toBeNull();
    expect(card("galley-plugin-slack-notify").querySelector(".g-tag")).toBeNull();

    const headings = [...document.querySelectorAll(".plg-group h2")].map((heading) => heading.textContent);
    expect(headings).toContain(`Named by ${site}`);
    for (const heading of document.querySelectorAll(".plg-group h2")) expect(heading.className).toBe("app-section__title");
  });

  it("reads the plugins for the site a link names", async () => {
    const server = await startServer({ mode: "local" });
    const other = [...server.backend.sites.values()][1]!;
    page = await renderApp(server, `/plugins?site=${other.id}`);
    await until(() => expect(document.querySelectorAll(".plg-card").length).toBeGreaterThan(0));
    await settle();
    expect(card("WordPress importer").querySelector(".g-tag")?.textContent).toBe(`On for ${other.name}`);
    expect(server.log.some((entry) => entry.path === `/api/sites/${other.id}/plugins`)).toBe(true);
  });

  it("says a card needs setup once: the badge and the button", async () => {
    await openPlugins();
    const lumen = card("Lumen video");
    expect(lumen.textContent).toContain("Needs setup");
    expect(byText(lumen, "button", "Set up")).not.toBeNull();
    expect(lumen.textContent).not.toContain("Needs Lumen API key");
    expect(lumen.textContent).not.toContain("Setup required");
    expect(lumen.querySelector(".g-tag")).toBeNull();
  });

  it("shows no search or filter on a short list", async () => {
    await openPlugins();
    expect(document.querySelector('input[aria-label="Filter installed plugins"]')).toBeNull();
    expect(document.querySelector(".plg-pill")).toBeNull();
    expect(document.querySelector('[role="radiogroup"][aria-label="Filter by status"]')).toBeNull();
  });

  it("in managed AI mode, hides setup warnings and key inputs for the Gemini plugin", async () => {
    const geminiPlugin: PluginInfo = {
      name: "@galley/plugin-gemini",
      displayName: "Gemini",
      description: "Run the assistant on Google’s Gemini models.",
      version: "0.1.0",
      source: "builtin",
      location: "built in",
      enabled: true,
      active: true,
      canDisable: true,
      contributes: { adapters: [], imageProviders: [], videoProviders: [], assistantProviders: ["Gemini"], formProviders: [], scriptIntegrations: [], importers: [], deployTargets: [], tools: [], hooks: [] },
      problems: [],
      warnings: [],
      settings: [{ key: "apiKey", label: "Google AI API key", secret: true, required: true, configured: true, source: "env", managed: "included" }],
      log: [],
    };
    const withGemini = (list: PluginList): PluginList => ({ ...list, plugins: [...list.plugins, geminiPlugin] });

    const server = await startServer({
      mode: "hosted",
      role: "owner",
      setup: "done",
      handlers: (handlers) => ({
        ...handlers,
        "GET /api/meta": async (request) => ({ ...((await handlers["GET /api/meta"]!(request)) as object), ai: { managed: true, creditMillicents: 250 } }),
        "GET /api/plugins": async (request) => withGemini((await handlers["GET /api/plugins"]!(request)) as PluginList),
        "GET /api/sites/:siteId/plugins": async (request) => withGemini((await handlers["GET /api/sites/:siteId/plugins"]!(request)) as PluginList),
      }),
    });

    page = await renderApp(server, "/plugins");
    await until(() => expect(document.querySelectorAll(".plg-card").length).toBeGreaterThan(0));
    await settle();

    const geminiCard = card("Gemini");
    expect(geminiCard.textContent).not.toContain("Needs setup");
    expect(byText(geminiCard, "button", "Set up")).toBeNull();

    const configure = byText<HTMLButtonElement>(geminiCard, "button", "Configure");
    expect(configure).not.toBeNull();
    await click(configure);
    await until(() => expect(document.querySelector("dialog[open]")).not.toBeNull());

    const dialog = document.querySelector<HTMLElement>("dialog[open]")!;
    expect(dialog.textContent).not.toContain("Needs setup");
    expect(dialog.textContent).toContain("Included with your Galley AI credits");
    expect(dialog.querySelector('input[type="password"]')).toBeNull();
    expect(byText(dialog, "button", /Add…|Replace…/)).toBeNull();
  });

  it("in managed AI mode, says when the credits don't include a plugin's service", async () => {
    const geminiPlugin: PluginInfo = {
      name: "@galley/plugin-gemini",
      displayName: "Gemini",
      description: "Run the assistant on Google’s Gemini models.",
      version: "0.1.0",
      source: "builtin",
      location: "built in",
      enabled: true,
      active: true,
      canDisable: true,
      contributes: { adapters: [], imageProviders: [], videoProviders: [], assistantProviders: ["Gemini"], formProviders: [], scriptIntegrations: [], importers: [], deployTargets: [], tools: [], hooks: [] },
      problems: [],
      warnings: [],
      settings: [{ key: "apiKey", label: "Google AI API key", secret: true, required: true, configured: true, source: "env", managed: "not-offered" }],
      log: [],
    };
    const withGemini = (list: PluginList): PluginList => ({ ...list, plugins: [...list.plugins, geminiPlugin] });

    const server = await startServer({
      mode: "hosted",
      role: "owner",
      setup: "done",
      handlers: (handlers) => ({
        ...handlers,
        "GET /api/meta": async (request) => ({ ...((await handlers["GET /api/meta"]!(request)) as object), ai: { managed: true, creditMillicents: 250 } }),
        "GET /api/plugins": async (request) => withGemini((await handlers["GET /api/plugins"]!(request)) as PluginList),
        "GET /api/sites/:siteId/plugins": async (request) => withGemini((await handlers["GET /api/sites/:siteId/plugins"]!(request)) as PluginList),
      }),
    });

    page = await renderApp(server, "/plugins");
    await until(() => expect(document.querySelectorAll(".plg-card").length).toBeGreaterThan(0));
    await settle();

    await click(byText<HTMLButtonElement>(card("Gemini"), "button", "Configure"));
    await until(() => expect(document.querySelector("dialog[open]")).not.toBeNull());

    const dialog = document.querySelector<HTMLElement>("dialog[open]")!;
    expect(dialog.textContent).toContain("Not included with your Galley AI credits");
    expect(dialog.textContent).not.toContain("Included with your Galley AI credits");
    expect(dialog.textContent).not.toContain("Read-only");
    expect(dialog.textContent).not.toContain("Needs setup");
    expect(dialog.querySelector('input[type="password"]')).toBeNull();
  });

  it("in managed AI mode, says when the server hasn't been given a key the credits include", async () => {
    const geminiPlugin: PluginInfo = {
      name: "@galley/plugin-gemini",
      displayName: "Gemini",
      description: "Run the assistant on Google’s Gemini models.",
      version: "0.1.0",
      source: "builtin",
      location: "built in",
      enabled: true,
      active: true,
      canDisable: true,
      contributes: { adapters: [], imageProviders: [], videoProviders: [], assistantProviders: ["Gemini"], formProviders: [], scriptIntegrations: [], importers: [], deployTargets: [], tools: [], hooks: [] },
      problems: [],
      warnings: [],
      settings: [{ key: "apiKey", label: "Google AI API key", secret: true, required: true, configured: false, source: null, managed: "included" }],
      log: [],
    };
    const withGemini = (list: PluginList): PluginList => ({ ...list, plugins: [...list.plugins, geminiPlugin] });

    const server = await startServer({
      mode: "hosted",
      role: "owner",
      setup: "done",
      handlers: (handlers) => ({
        ...handlers,
        "GET /api/meta": async (request) => ({ ...((await handlers["GET /api/meta"]!(request)) as object), ai: { managed: true, creditMillicents: 250 } }),
        "GET /api/plugins": async (request) => withGemini((await handlers["GET /api/plugins"]!(request)) as PluginList),
        "GET /api/sites/:siteId/plugins": async (request) => withGemini((await handlers["GET /api/sites/:siteId/plugins"]!(request)) as PluginList),
      }),
    });

    page = await renderApp(server, "/plugins");
    await until(() => expect(document.querySelectorAll(".plg-card").length).toBeGreaterThan(0));
    await settle();

    await click(byText<HTMLButtonElement>(card("Gemini"), "button", "Configure"));
    await until(() => expect(document.querySelector("dialog[open]")).not.toBeNull());

    const dialog = document.querySelector<HTMLElement>("dialog[open]")!;
    expect(dialog.textContent).toContain("Not set up on this server yet");
    expect(dialog.textContent).not.toContain("Included with your Galley AI credits");
    expect(dialog.textContent).not.toContain("Read-only");
    expect(dialog.textContent).not.toContain("Needs setup");
    expect(dialog.querySelector('input[type="password"]')).toBeNull();
  });
});
