// @vitest-environment happy-dom
/**
 * App settings saves as you change things. Each control that saves on its
 * own says "Saved" beside it for a moment and then nothing. You saves when
 * the name and email are left whole, or with Enter, with no Save button.
 * Preview limits are folded away, and with no use yet Usage is one line.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, field, renderApp, settle, startServer, submit, type, until, type MockServer, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

function patches(server: MockServer): unknown[] {
  return server.log.filter((entry) => entry.method === "PATCH" && entry.path === "/api/settings").map((entry) => entry.body);
}

/** The "Saved" live region in the label row of the control labelled `label`. */
function savedBeside(label: string): HTMLElement {
  const name = [...document.querySelectorAll<HTMLElement>(".g-label")].find((element) => element.firstChild?.textContent?.trim() === label);
  const region = (name?.closest(".g-field__head") ?? name)?.querySelector<HTMLElement>('[role="status"]');
  if (!region) throw new Error(`No Saved mark beside ${label}`);
  return region;
}

async function blur(element: Element | null): Promise<void> {
  if (!element) throw new Error("Nothing to leave");
  const { act } = await import("react");
  await act(async () => {
    element.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
}

async function openSettings(options: Parameters<typeof startServer>[0] = { mode: "local" }): Promise<MockServer> {
  const server = await startServer(options);
  page = await renderApp(server, "/settings");
  await until(() => expect(document.querySelector("#assistant")).not.toBeNull());
  await settle();
  return server;
}

describe("App settings", () => {
  it("offers no choice of service for the assistant until another service's key is there", async () => {
    await openSettings();
    const assistant = document.querySelector("#assistant")!;
    expect(byText(assistant, '[role="radio"]', "Anthropic")).toBeNull();
    expect(assistant.querySelectorAll('[role="radiogroup"]').length).toBe(1);
    expect(document.querySelectorAll('input[name="model"]').length).toBeGreaterThan(0);
  });

  it("with a Google key, lets the assistant be moved to Gemini, and shows Gemini's models", async () => {
    const server = await startServer({ mode: "local" });
    const answer = await server.handle({ method: "PUT", url: "/api/secrets/google", headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify({ value: "a-google-key-of-some-length" })) });
    expect(answer.status).toBe(200);
    page = await renderApp(server, "/settings");
    await until(() => expect(document.querySelector("#assistant")).not.toBeNull());
    await settle();

    const assistant = document.querySelector("#assistant")!;
    expect(byText(assistant, '[role="radio"]', "Anthropic")?.getAttribute("aria-checked")).toBe("true");
    await click(byText(assistant, '[role="radio"]', "Gemini"));
    await until(() => expect(patches(server)).toContainEqual({ ai: { provider: "gemini" } }));
    await until(() => expect(savedBeside("Service").textContent).toBe("Saved"));
    await until(() => expect(byText(assistant, ".app-model__name", "Gemini 4 Hydrogen")).not.toBeNull());
    expect(byText(assistant, ".app-model__name", /Claude/)).toBeNull();
    expect(document.querySelector<HTMLInputElement>('input[name="model"]:checked')?.closest("label")?.textContent).toContain("Gemini 4 Hydrogen");

    // With no Anthropic key, the assistant counts as connected once the service in use has its key.
    const { assistantConnected } = await import("../../src/lib/assistant-connected");
    const settings = JSON.parse(String((await server.handle({ method: "GET", url: "/api/settings", headers: {} })).body));
    const noAnthropic = {
      ...settings,
      secrets: settings.secrets.filter((secret: { name: string }) => secret.name !== "anthropic"),
      ai: { ...settings.ai, providers: settings.ai.providers.map((provider: { id: string }) => (provider.id === "anthropic" ? { ...provider, configured: false } : provider)) },
    };
    expect(assistantConnected(noAnthropic)).toBe(true);
    expect(assistantConnected({ ...noAnthropic, ai: { ...noAnthropic.ai, provider: "anthropic" } })).toBe(false);
  });

  it("in managed AI mode with only Anthropic configured, hides the service switcher and key inputs", async () => {
    await openSettings({
      mode: "hosted",
      role: "owner",
      setup: "done",
      handlers: (handlers) => ({
        ...handlers,
        "GET /api/meta": async (request) => ({ ...((await handlers["GET /api/meta"]!(request)) as object), ai: { managed: true, creditMillicents: 250 } }),
        "GET /api/settings": async (request) => {
          const settings = (await handlers["GET /api/settings"]!(request)) as { ai: { providers: Array<{ id: string }> } };
          return { ...settings, ai: { ...settings.ai, providers: settings.ai.providers.filter((provider) => provider.id === "anthropic") } };
        },
      }),
    });

    const assistant = document.querySelector("#assistant")!;
    expect(byText(assistant, '[role="radio"]', "Anthropic")).toBeNull();
    expect(byText(assistant, '[role="radio"]', "Gemini")).toBeNull();
    expect(assistant.querySelectorAll('input[type="password"]')).toHaveLength(0);
    expect(byText(assistant, "button", /Add…|Replace…/)).toBeNull();
    expect(assistant.textContent).toContain("Included with your Galley AI credits");
  });

  it("in managed AI mode with Gemini configured, lets the assistant switch to Gemini and pick a Gemini model with credit pricing", async () => {
    const server = await startServer({
      mode: "hosted",
      role: "owner",
      setup: "done",
      handlers: (handlers) => ({
        ...handlers,
        "GET /api/meta": async (request) => ({ ...((await handlers["GET /api/meta"]!(request)) as object), ai: { managed: true, creditMillicents: 250 } }),
      }),
    });
    server.backend.secrets.google = { name: "google", configured: true, source: "env" };
    page = await renderApp(server, "/settings");
    await until(() => expect(document.querySelector("#assistant")).not.toBeNull());
    await settle();

    const assistant = document.querySelector("#assistant")!;
    expect(byText(assistant, '[role="radio"]', "Anthropic")?.getAttribute("aria-checked")).toBe("true");
    expect(byText(assistant, '[role="radio"]', "Gemini")).not.toBeNull();
    expect(assistant.querySelectorAll('input[type="password"]')).toHaveLength(0);
    expect(byText(assistant, "button", /Add…|Replace…/)).toBeNull();
    expect(assistant.textContent).toContain("Translation and search descriptions always use Anthropic.");
    expect(assistant.textContent).not.toContain("billed to that service’s key");

    await click(byText(assistant, '[role="radio"]', "Gemini"));
    await until(() => expect(patches(server)).toContainEqual({ ai: { provider: "gemini" } }));
    await until(() => expect(byText(assistant, ".app-model__name", "Gemini 4 Hydrogen")).not.toBeNull());
    expect(assistant.textContent).toContain("600 credits to read · 3,000 credits to write");
    expect(assistant.textContent).not.toContain("$1.50");

    const neonRadio = byText(assistant, ".app-model__name", "Gemini 4 Neon")?.closest("label")?.querySelector<HTMLInputElement>('input[name="model"]') ?? null;
    await click(neonRadio);
    await until(() => expect(patches(server)).toContainEqual({ ai: { model: "gemini-4-neon" } }));
    await until(() => expect(document.querySelector<HTMLInputElement>('input[name="model"]:checked')?.closest("label")?.textContent).toContain("Gemini 4 Neon"));
  });

  it("says Saved beside the effort for a moment once it has saved, and nothing at rest", async () => {
    const server = await openSettings();
    expect(savedBeside("Effort").textContent).toBe("");

    await click(byText(document, '[role="radio"]', "Thorough"));
    await until(() => expect(patches(server)).toContainEqual({ ai: { effort: "high" } }));
    await until(() => expect(savedBeside("Effort").textContent).toBe("Saved"));
    expect(savedBeside("Model").textContent).toBe("");
    await until(() => expect(savedBeside("Effort").textContent).toBe(""), 6_000);
  });

  it("says Saved beside the model when another model is chosen", async () => {
    const server = await openSettings();
    const radios = [...document.querySelectorAll<HTMLInputElement>('input[name="model"]')];
    const other = radios.find((radio) => !radio.checked);
    await click(other ?? null);
    await until(() => expect(patches(server).length).toBeGreaterThan(0));
    await until(() => expect(savedBeside("Model").textContent).toBe("Saved"));
  });

  it("says whose git name versions use before one is saved here, and never an empty one", async () => {
    const machine = (author: { name: string; email: string }) =>
      startServer({
        mode: "local",
        handlers: (handlers) => ({ ...handlers, "GET /api/settings": async (request) => ({ ...((await handlers["GET /api/settings"]!(request)) as object), author, authorSaved: false }) }),
      });
    page = await renderApp(await machine({ name: "Ada Lovelace", email: "ada@example.com" }), "/settings");
    await until(() => expect(document.querySelector("#you")?.textContent).toContain("so versions use this computer’s name: Ada Lovelace (ada@example.com)."));
    await page.unmount();

    page = await renderApp(await machine({ name: "Ada Lovelace", email: "" }), "/settings");
    await until(() => expect(document.querySelector("#you")?.textContent).toContain("this computer’s git settings don’t have both a name and an e-mail address, so versions get a placeholder name."));
    expect(document.querySelector("#you")?.textContent).not.toContain("()");
  });

  it("saves You when the pair is left whole, with no Save button", async () => {
    const server = await openSettings();
    const you = document.querySelector("#you")!;
    expect(byText(you, "button", "Save")).toBeNull();

    const name = field(you, "Name");
    const email = field(you, "Email");
    await type(name, "Ada Lovelace");
    await type(email, "ada@example.com");
    await blur(email);
    await until(() => expect(patches(server)).toContainEqual({ author: { name: "Ada Lovelace", email: "ada@example.com" } }));
    await until(() => expect(savedBeside("Name").textContent).toBe("Saved"));
    expect(you.textContent).not.toContain("Not set here yet");

    await type(email, "not-an-address");
    await blur(email);
    await settle();
    expect(you.textContent).toContain("missing something");
    expect(patches(server).filter((body) => JSON.stringify(body).includes("not-an-address"))).toEqual([]);
  });

  it("keeps half a pair until it is whole, and says what is missing when it is left", async () => {
    const server = await openSettings();
    const you = document.querySelector("#you")!;
    const name = field(you, "Name");
    const email = field(you, "Email");
    await type(name, "Ada Lovelace");
    await type(email, "");
    await blur(name);
    await settle();
    expect(you.textContent).toContain("Add your email too.");
    expect(patches(server).filter((body) => JSON.stringify(body).includes("Ada Lovelace"))).toEqual([]);
    expect(you.textContent).not.toContain("Saved");
  });

  it("saves You with Enter", async () => {
    const server = await openSettings();
    const you = document.querySelector("#you")!;
    await type(field(you, "Name"), "Grace Hopper");
    await type(field(you, "Email"), "grace@example.com");
    await submit(field(you, "Name"));
    await until(() => expect(patches(server)).toContainEqual({ author: { name: "Grace Hopper", email: "grace@example.com" } }));
  });

  it("folds the preview limits away, and opens them for a link to them", async () => {
    const withLimits = {
      mode: "local" as const,
      handlers: (handlers: Record<string, (request: unknown) => unknown>) => ({
        ...handlers,
        "GET /api/settings": async (request: unknown) => ({ ...((await handlers["GET /api/settings"]!(request)) as object), previews: { maxRunning: 3, idleMinutes: 20 } }),
      }),
    };
    await openSettings(withLimits);
    const fold = document.querySelector<HTMLDetailsElement>("details#previews");
    expect(fold?.open).toBe(false);
    expect(fold?.querySelector("summary")?.textContent).toBe("Previews");
    await page?.unmount();

    const server = await startServer(withLimits);
    page = await renderApp(server, "/settings#previews");
    await until(() => expect(document.querySelector<HTMLDetailsElement>("details#previews")?.open).toBe(true));
  });

  it("says there is no use yet in one line instead of empty totals", async () => {
    const zero = { turns: 0, requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, images: 0, cost: 0 };
    const server = await startServer({
      mode: "local",
      handlers: (handlers) => ({
        ...handlers,
        "GET /api/usage": () => ({ today: zero, last7: zero, last30: zero, allTime: zero, byModel: [], days: [] }),
      }),
    });
    page = await renderApp(server, "/settings");
    await until(() => expect(document.querySelector("#usage")?.textContent).toContain("No assistant use yet."));
    const usage = document.querySelector("#usage")!;
    expect(usage.textContent).not.toContain("$0.00");
    expect(usage.querySelector(".app-bars")).toBeNull();
  });
});
