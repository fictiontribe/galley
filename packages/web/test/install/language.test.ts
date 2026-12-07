// @vitest-environment happy-dom
/**
 * The Language settings: App settings has the person's own in local mode and
 * saves it to the computer's settings; Your account has it on a hosted
 * install and saves it to the person's account, and that install's App
 * settings has its default for people who haven't chosen. Choosing shows the
 * language at once, with no reload, and a refused save puts the last one back.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import english from "../../src/locales/en.json";
import { byText, click, renderApp, startServer, until, type MockServer, type Rendered } from "./harness";

type Intl = typeof import("../../src/lib/intl");

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** The lib/intl the rendered app uses (renderApp loads the app's modules fresh, and this is the same copy). */
async function intlOfApp(): Promise<Intl> {
  return import(/* @vite-ignore */ "../../src/lib/intl");
}

/** A stand-in catalog, by English: each message under the id src/locales/en.json lists for that English. */
function catalogByEnglish(translations: Record<string, string>): Record<string, { message: string; source: string }> {
  // The same English can be several messages (a button and a breadcrumb), each with its own id.
  const keysOf = (text: string) => Object.entries(english).flatMap(([id, entry]) => (entry.message === text ? [id] : []));
  return Object.fromEntries(Object.entries(translations).flatMap(([source, message]) => keysOf(source).map((key) => [key, { message, source }])));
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
  it("lists the browser's choice, then each language in its own name (a preview until it is finished), and the pseudo-language in development", async () => {
    await openAppSettings();
    const options = [...languageSelect().options].map((option) => [option.value, option.textContent, option.lang]);
    expect(options).toEqual([
      ["", "Same as my browser (English)", ""],
      ["en", "English", "en"],
      ["es", "Español (preview)", "es"],
      ["fr", "Français (preview)", "fr"],
      ["pt-BR", "Português (Brasil) (preview)", "pt-BR"],
      ["ru", "Русский (preview)", "ru"],
      ["uk", "Українська (preview)", "uk"],
      ["ja", "日本語 (preview)", "ja"],
      ["zh-Hans", "简体中文 (preview)", "zh-Hans"],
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
    // With no choice of their own, the default is what shows, so the words may be Spanish by now.
    await until(() => expect(document.documentElement.lang).toBe("es"));
    expect(languageSelect().options[0]?.textContent).toBe("This editor’s default (Español, preview)");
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

describe("a language whose words don't arrive", () => {
  it.each([
    { where: "local mode", server: { mode: "local" as const }, path: "/settings", saved: "/api/settings" },
    { where: "a hosted install", server: { mode: "hosted" as const, role: "editor" as const }, path: "/account", saved: "/api/account" },
  ])("in $where: says so in English, keeps the choice, tries again quietly when the window gets focus and out loud when chosen again", async ({ server: options, path, saved }) => {
    const server = await startServer(options);
    page = await renderApp(server, path);
    await until(() => languageSelect());
    // A theme of this browser's own: on a hosted install, coming back to the window then asks the server for nothing.
    (await import(/* @vite-ignore */ "../../src/lib/stores/ui")).useUi.getState().setTheme("dark");
    const told: string[] = [];
    (await import(/* @vite-ignore */ "../../src/lib/stores/toasts")).useToasts.subscribe((state, before) => {
      for (const toast of state.toasts) if (!before.toasts.includes(toast)) told.push(`${toast.title}. ${toast.body}`);
    });
    let arrives = false;
    const loadRussian = vi.fn(() => (arrives ? Promise.resolve({}) : Promise.reject(new Error("offline"))));
    (await intlOfApp()).setCatalogForTests("ru", loadRussian);
    expect(languageSelect().value).toBe("");

    await choose("ru");
    await until(() => expect(told).toEqual(["Couldn’t load Русский. Showing English for now; it will try again. If it keeps failing, reload the page."]));
    expect(document.documentElement.lang).toBe("en");
    expect(languageSelect().value).toBe("en");
    await until(() => expect(sent(server, saved)).toEqual([{ language: "ru" }]));
    expect(cachedChoice()).toBe("ru");

    const { act } = await import("react");
    const focus = () =>
      act(async () => {
        window.dispatchEvent(new Event("focus"));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    const tries = loadRussian.mock.calls.length;
    await focus();
    expect(loadRussian.mock.calls.length).toBeGreaterThan(tries);
    expect(document.documentElement.lang).toBe("en");
    expect(told).toHaveLength(1);
    await choose("ru");
    await until(() => expect(told).toHaveLength(2));
    arrives = true;
    await focus();
    await until(() => expect(document.documentElement.lang).toBe("ru"));
    expect(languageSelect().value).toBe("ru");
    expect(told).toHaveLength(2);
  });
});

describe("a language whose words are on their way", () => {
  it("shows the choice with a quiet working mark until they are in, and English only if they don't arrive", async () => {
    await openAppSettings();
    const intl = await intlOfApp();
    let arrive: (file: unknown) => void = () => undefined;
    let fail: (error: Error) => void = () => undefined;
    intl.setCatalogForTests("ru", () => new Promise((resolve) => (arrive = resolve)));
    const mark = () => document.querySelector('#language [aria-label="Loading the language"]');

    await choose("ru");
    expect(languageSelect().value).toBe("ru");
    expect(languageSelect().getAttribute("aria-busy")).toBe("true");
    expect(mark()).not.toBeNull();
    expect(document.documentElement.lang).toBe("en");
    const { act } = await import("react");
    await act(async () => arrive({}));
    await until(() => expect(document.documentElement.lang).toBe("ru"));
    expect(languageSelect().value).toBe("ru");
    expect(languageSelect().hasAttribute("aria-busy")).toBe(false);
    expect(mark()).toBeNull();

    intl.setCatalogForTests("uk", () => new Promise((_, reject) => (fail = reject)));
    await choose("uk");
    expect(languageSelect().value).toBe("uk");
    expect(mark()).not.toBeNull();
    await act(async () => fail(new Error("offline")));
    await until(() => expect(languageSelect().value).toBe("en"));
    expect(mark()).toBeNull();
  });
});

describe("opening in a language whose words are on their way", () => {
  it("opens in English when the browser asks for a language that is still a preview", async () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["ru-RU", "ru"]);
    const server = await startServer({ mode: "local" });
    page = await renderApp(server, "/settings");
    await until(() => languageSelect());
    expect(document.documentElement.lang).toBe("en");
    expect(languageSelect().options[0]?.textContent).toBe("Same as my browser (English)");
  });

  it("asks for /api/meta meanwhile, not once they are in", async () => {
    // Opened in a language chosen before, saved on the computer and known to this browser (the browser alone never picks a preview language).
    const server = await startServer({ mode: "local" });
    expect((await server.handle({ method: "PATCH", url: "/api/settings", headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify({ language: "ru" })) })).status).toBe(200);
    let arrive: (file: unknown) => void = () => undefined;
    page = await renderApp(server, "/settings", async () => {
      (await import(/* @vite-ignore */ "../../src/lib/stores/ui")).useUi.setState({ language: "ru" });
      (await intlOfApp()).setCatalogForTests("ru", () => new Promise((resolve) => (arrive = resolve)));
    });
    await until(() => expect(server.log.some((entry) => entry.method === "GET" && entry.path === "/api/meta")).toBe(true));
    expect(document.querySelector('[aria-label="Loading"]')).not.toBeNull();
    expect(document.querySelector("#language")).toBeNull();
    const { act } = await import("react");
    await act(async () => arrive({}));
    await until(() => languageSelect());
    expect(document.documentElement.lang).toBe("ru");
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

  it("re-renders a site's screens and the top bar in the new words, the window title too", async () => {
    const server = await startServer({ mode: "local" });
    const site = [...server.backend.sites.values()][0]!;
    page = await renderApp(server, `/sites/${site.id}/settings`);
    await until(() => expect(byText(document, "button", "Publish")).not.toBeNull());
    (await intlOfApp()).setCatalogForTests(
      "en-XA",
      catalogByEnglish({
        Publish: "[Ƥûƀļîšĥ]",
        "Site settings": "[Šîţé šéţţîñĝš]",
        "Live site": "[Ļîṽé šîţé]",
      }),
    );
    const trail = () => document.querySelector('nav[aria-label="Breadcrumb"]')?.textContent;
    await until(() => expect(trail()).toBe("Site settings"));
    await until(() => expect(document.querySelector("input[type=url]")).not.toBeNull());
    const liveSite = document.querySelector("input[type=url]");
    const { act } = await import("react");
    await act(async () => {
      await (await import(/* @vite-ignore */ "../../src/app/language")).chooseLanguage("en-XA");
    });
    await until(() => expect(byText(document, "button", "[Ƥûƀļîšĥ]")).not.toBeNull());
    expect(trail()).toBe("[Šîţé šéţţîñĝš]");
    expect(document.querySelector("h1")?.textContent).toBe("[Šîţé šéţţîñĝš]");
    expect([...document.querySelectorAll("label")].map((label) => label.textContent)).toContain("[Ļîṽé šîţé]");
    await until(() => expect(document.title.startsWith("[Šîţé šéţţîñĝš] · ")).toBe(true));
    expect(document.querySelector("input[type=url]")).toBe(liveSite);
  });
});

describe("the converted screens in English", () => {
  it("confirm Discard all with the changes counted and the pages listed", async () => {
    const server = await startServer({ mode: "local" });
    const site = [...server.backend.sites.values()][0]!;
    page = await renderApp(server, `/sites/${site.id}/proof`);
    await until(() => expect(byText(document, "button", "Discard all")).not.toBeNull());
    const title = document.querySelector("h1")?.textContent ?? "";
    const pending = Number(/^(\d+) changes? waiting to be published$/.exec(title)?.[1]);
    expect(pending).toBeGreaterThan(0);
    await click(byText(document, "button", "Discard all"));
    const dialog = () => document.querySelector("dialog[open]");
    await until(() => expect(dialog()?.textContent).toContain(pending === 1 ? "Discard 1 change?" : `Discard ${pending} changes?`));
    expect(dialog()?.textContent).toMatch(/This removes your unpublished edits to .+\. What’s already published stays as it is\./);
    expect(byText(dialog()!, "button", pending === 1 ? "Discard 1 change" : `Discard ${pending} changes`)).not.toBeNull();
  });

  it("show what was detected under a changed field, in code type", async () => {
    const server = await startServer({ mode: "local" });
    const site = [...server.backend.sites.values()][0]!;
    page = await renderApp(server, `/sites/${site.id}/settings`);
    const live = () => [...document.querySelectorAll("label")].find((label) => label.textContent === "Live site");
    await until(() => expect(live()).not.toBeUndefined());
    const input = document.getElementById(live()!.htmlFor) as HTMLInputElement;
    const { act } = await import("react");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "https://other.example.com");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const hint = () => input.closest(".g-field")?.querySelector(".g-hint");
    await until(() => expect(hint()?.textContent).toMatch(/^(Detected: .+|Nothing was detected) · Use detected$/));
    if (hint()?.textContent?.startsWith("Detected")) expect(hint()?.querySelector(".g-mono")?.textContent).not.toBe("");
  });
});
