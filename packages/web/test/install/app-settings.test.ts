// @vitest-environment happy-dom
/**
 * App settings saves as you change things. Each control that saves on its
 * own says "Saved" beside it for a moment and then nothing; You saves when
 * you leave a field, with no Save button. Preview limits are folded away,
 * and with no use yet Usage is one line.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, field, renderApp, settle, startServer, type, until, type MockServer, type Rendered } from "./harness";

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

  it("saves You when a field is left, with no Save button", async () => {
    const server = await openSettings();
    const you = document.querySelector("#you")!;
    expect(byText(you, "button", "Save")).toBeNull();

    const name = field(you, "Name");
    await type(name, "Ada Lovelace");
    await blur(name);
    await until(() => expect(patches(server)).toContainEqual(expect.objectContaining({ author: expect.objectContaining({ name: "Ada Lovelace" }) })));
    await until(() => expect(savedBeside("Name").textContent).toBe("Saved"));

    const email = field(you, "Email");
    await type(email, "not-an-address");
    await blur(email);
    await settle();
    expect(you.textContent).toContain("missing something");
    expect(patches(server).filter((body) => JSON.stringify(body).includes("not-an-address"))).toEqual([]);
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
