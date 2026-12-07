// @vitest-environment happy-dom
/**
 * The Language setting: App settings has it in local mode and saves it to
 * the computer's settings; Your account has it on a hosted install and saves
 * it to the person's account. Choosing shows the language at once, with no
 * reload, and a refused save puts the last one back.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderApp, startServer, until, type MockServer, type Rendered } from "./harness";

type Intl = typeof import("../../src/lib/intl");

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** The lib/intl the rendered app uses (renderApp loads the app's modules fresh, and this is the same copy). */
async function intlOfApp(): Promise<Intl> {
  return import(/* @vite-ignore */ "../../src/lib/intl");
}

const EN_CATALOG = new URL("../../src/locales/en.json", import.meta.url);

/**
 * A stand-in catalog, by English: a message is known by its English until the
 * extract step gives it an id, and by the id src/locales/en.json lists for
 * that English once it has.
 */
function catalogByEnglish(translations: Record<string, string>): Record<string, { message: string; source: string }> {
  const english: Record<string, { message?: unknown }> = existsSync(EN_CATALOG) ? JSON.parse(readFileSync(EN_CATALOG, "utf8")) : {};
  const idOf = (text: string) => Object.entries(english).find(([, entry]) => entry?.message === text)?.[0] ?? text;
  return Object.fromEntries(Object.entries(translations).map(([source, message]) => [idOf(source), { message, source }]));
}

function languageSelect(): HTMLSelectElement {
  const select = document.querySelector<HTMLSelectElement>("#language select");
  if (!select) throw new Error("No Language setting");
  return select;
}

async function choose(value: string): Promise<void> {
  const select = languageSelect();
  const { act } = await import("react");
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function sent(server: MockServer, path: string): unknown[] {
  return server.log.filter((entry) => entry.method === "PATCH" && entry.path === path).map((entry) => entry.body);
}

function cachedChoice(): unknown {
  return JSON.parse(localStorage.getItem("galley.ui") ?? "{}").state?.language;
}

async function openAppSettings(options: Parameters<typeof startServer>[0] = { mode: "local" }): Promise<MockServer> {
  const server = await startServer(options);
  page = await renderApp(server, "/settings");
  await until(() => languageSelect());
  return server;
}

describe("the Language setting", () => {
  it("lists the browser's choice, then each language in its own name, and the pseudo-language in development", async () => {
    await openAppSettings();
    const options = [...languageSelect().options].map((option) => [option.value, option.textContent, option.lang]);
    expect(options).toEqual([
      ["", "Same as my browser (English)", ""],
      ["en", "English", "en"],
      ["es", "Español", "es"],
      ["fr", "Français", "fr"],
      ["pt-BR", "Português (Brasil)", "pt-BR"],
      ["ru", "Русский", "ru"],
      ["uk", "Українська", "uk"],
      ["ja", "日本語", "ja"],
      ["zh-Hans", "简体中文", "zh-Hans"],
      ["en-XA", "[Ƥšéûðö Éñĝļîšħ]", "en-XA"],
    ]);
    expect(document.querySelector('.app-settings__nav a[href="#language"]')?.textContent).toBe("Language");
  });

  it("leaves the pseudo-language out of a production build, unless the tab was opened with ?pseudo", async () => {
    vi.stubEnv("DEV", false);
    await openAppSettings();
    expect([...languageSelect().options].map((option) => option.value)).not.toContain("en-XA");
    await page?.unmount();

    const server = await startServer({ mode: "local" });
    page = await renderApp(server, "/settings?pseudo");
    await until(() => languageSelect());
    expect([...languageSelect().options].map((option) => option.value)).toContain("en-XA");
    expect(sessionStorage.getItem("galley.pseudo")).toBe("1");
  });

  it("saves to the computer's settings in local mode, and shows the language at once", async () => {
    const server = await openAppSettings();
    (await intlOfApp()).setCatalogForTests("ru", {});
    await choose("ru");
    await until(() => expect(sent(server, "/api/settings")).toEqual([{ language: "ru" }]));
    expect(document.documentElement.lang).toBe("ru");
    expect(cachedChoice()).toBe("ru");
    expect(languageSelect().value).toBe("ru");
    await until(() => expect(document.querySelector("#language [role=status]")?.textContent).toBe("Saved"));

    await choose("");
    await until(() => expect(sent(server, "/api/settings")).toEqual([{ language: "ru" }, { language: null }]));
    expect(document.documentElement.lang).toBe("en");
    expect(cachedChoice()).toBeNull();
  });

  it("is in Your account on a hosted install, and saves to the person's account", async () => {
    const server = await startServer({ mode: "hosted", role: "editor" });
    page = await renderApp(server, "/account");
    await until(() => languageSelect());
    expect(document.querySelector("#language label")?.textContent).toContain("Show the editor in");
    await choose("ja");
    await until(() => expect(sent(server, "/api/account")).toEqual([{ language: "ja" }]));
    expect(sent(server, "/api/settings")).toEqual([]);
    expect(server.accounts?.current()).toMatchObject({ language: "ja" });
    expect(cachedChoice()).toBe("ja");
  });

  it("follows the language a hosted install keeps on the account", async () => {
    const server = await startServer({ mode: "hosted", role: "owner" });
    Object.assign(server.accounts!.accounts[0]!, { language: "uk" });
    page = await renderApp(server, "/account");
    await until(() => expect(languageSelect().value).toBe("uk"));
    expect(cachedChoice()).toBe("uk");
  });
});

describe("a hosted install's default language", () => {
  it("is set in App settings, shows for an owner who hasn't chosen, and saves to the server's settings", async () => {
    const server = await startServer({ mode: "hosted", role: "owner" });
    page = await renderApp(server, "/settings");
    await until(() => languageSelect());
    (await intlOfApp()).setCatalogForTests("es", {});
    expect(document.querySelector("#language label")?.textContent).toContain("Default language for this editor");
    expect(languageSelect().options[0]?.textContent).toBe("Same as each person’s browser");
    await choose("es");
    await until(() => expect(sent(server, "/api/settings")).toEqual([{ language: "es" }]));
    expect(sent(server, "/api/account")).toEqual([]);
    await until(() => expect(document.documentElement.lang).toBe("es"));
    await until(() => expect(document.querySelector("#language [role=status]")?.textContent).toBe("Saved"));
    expect(JSON.parse(localStorage.getItem("galley.ui") ?? "{}").state?.installLanguage).toBe("es");
  });

  it("never outranks a person's own choice, and is what Your account falls back to", async () => {
    const withDefault = (language: string) => ({
      mode: "hosted" as const,
      role: "editor" as const,
      handlers: (handlers: Record<string, (request: unknown) => unknown>) => ({
        ...handlers,
        "GET /api/settings": async (request: unknown) => ({ ...((await handlers["GET /api/settings"]!(request)) as object), language }),
      }),
    });
    let server = await startServer(withDefault("es"));
    Object.assign(server.accounts!.current()!, { language: "ja" });
    page = await renderApp(server, "/account");
    await until(() => expect(JSON.parse(localStorage.getItem("galley.ui") ?? "{}").state?.installLanguage).toBe("es"));
    expect(languageSelect().value).toBe("ja");
    expect(cachedChoice()).toBe("ja");
    const intl = await intlOfApp();
    intl.setCatalogForTests("ja", {});
    intl.setCatalogForTests("es", {});
    const { act } = await import("react");
    // The settings arriving again, now that both languages have words: the person's own choice still wins.
    await act(async () => (await import(/* @vite-ignore */ "../../src/app/language")).followInstallLanguage("es"));
    await until(() => expect(document.documentElement.lang).toBe("ja"));
    await page.unmount();

    server = await startServer(withDefault("es"));
    page = await renderApp(server, "/account");
    await until(() => expect(languageSelect().options[0]?.textContent).toBe("This editor’s default (Español)"));
    expect(languageSelect().value).toBe("");
  });

  it("puts the last language back, with a toast, when the server refuses", async () => {
    const server = await openAppSettings({
      mode: "local",
      handlers: (handlers) => ({
        ...handlers,
        "PATCH /api/settings": (request: { body?: { language?: unknown } }) => {
          if (request.body?.language !== undefined) throw new Error("disk full");
          return handlers["PATCH /api/settings"]!(request);
        },
      }),
    });
    await choose("fr");
    await until(() => expect(document.body.textContent).toContain("Couldn’t change the language"));
    expect(languageSelect().value).toBe("");
    expect(cachedChoice()).toBeNull();
    expect(sent(server, "/api/settings")).toEqual([{ language: "fr" }]);
  });
});

describe("switching language", () => {
  it("re-renders the screen in the new words without a reload, keeping what is on it", async () => {
    await openAppSettings();
    (await intlOfApp()).setCatalogForTests(
      "en-XA",
      catalogByEnglish({
        Language: "[Ļåñĝûåĝé]",
        "Show this app in": "[Šĥöŵ ţĥîš åþþ îñ]",
      }),
    );
    const select = languageSelect();
    const heading = () => document.querySelector("#language h2")?.textContent;
    expect(heading()).toBe("Language");
    await choose("en-XA");
    await until(() => expect(heading()).toBe("[Ļåñĝûåĝé]"));
    expect(document.querySelector("#language label")?.textContent).toContain("[Šĥöŵ ţĥîš åþþ îñ]");
    expect(document.documentElement.lang).toBe("en-XA");
    // The same element, so nothing was remounted.
    expect(languageSelect()).toBe(select);
    expect(window.location.pathname).toBe("/settings");
  });
});
