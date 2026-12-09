import { describe, expect, it } from "vitest";
import { APP_LANGUAGES, LANGUAGE_NAMES, PSEUDO_LANGUAGE, formatLocale, isPreviewLanguage, languageKeeper, languageOptions, matchBrowserLanguage, pseudoOffered, resolveLanguage, textDirection, type AppLanguage } from "../../src/lib/language";

describe("which language the editor shows", () => {
  const own = (language: AppLanguage | null) => ({ own: language, installDefault: null });
  // The matching rules below, with every language finished (today only English is, so the browser picks nothing else).
  const all: ReadonlySet<AppLanguage> = new Set(APP_LANGUAGES);

  it("is the saved choice, else the browser's, else English (local mode)", () => {
    expect(resolveLanguage(own("ja"), ["ru-RU", "en"])).toBe("ja");
    expect(resolveLanguage(own(null), ["ru-RU", "en"], all)).toBe("ru");
    expect(resolveLanguage(own(null), ["de-DE", "nl"])).toBe("en");
    expect(resolveLanguage(own(null), [])).toBe("en");
    expect(resolveLanguage(own(PSEUDO_LANGUAGE), ["fr"])).toBe(PSEUDO_LANGUAGE);
  });

  it("on a hosted install, is the person's own choice, else the install's default, else the browser's, else English", () => {
    expect(resolveLanguage({ own: "ja", installDefault: "es" }, ["ru"])).toBe("ja");
    expect(resolveLanguage({ own: null, installDefault: "es" }, ["ru"])).toBe("es");
    expect(resolveLanguage({ own: null, installDefault: null }, ["ru"], all)).toBe("ru");
    expect(resolveLanguage({ own: null, installDefault: null }, ["de"])).toBe("en");
  });

  it("matches the browser's first language the app has, in any region", () => {
    expect(matchBrowserLanguage(["de", "es-MX", "fr"], all)).toBe("es");
    expect(matchBrowserLanguage(["pt-PT"], all)).toBe("pt-BR");
    expect(matchBrowserLanguage(["pt-BR"], all)).toBe("pt-BR");
    expect(matchBrowserLanguage(["uk-UA"], all)).toBe("uk");
    expect(matchBrowserLanguage(["en-GB"], all)).toBe("en");
  });

  it("takes only a finished language from the browser: a preview one is used only when chosen", () => {
    expect(matchBrowserLanguage(["ru-RU"])).toBeNull();
    expect(matchBrowserLanguage(["ru-RU", "en-GB"])).toBe("en");
    expect(resolveLanguage(own(null), ["ja-JP", "fr"])).toBe("en");
    expect(resolveLanguage(own("ru"), ["en"])).toBe("ru");
    expect(resolveLanguage({ own: null, installDefault: "uk" }, ["en"])).toBe("uk");
    expect(matchBrowserLanguage(["ja-JP", "fr"], new Set<AppLanguage>(["en", "fr"]))).toBe("fr");
  });

  it("marks every language but English and the pseudo-language as a preview until it is finished", () => {
    expect(APP_LANGUAGES.filter((language) => isPreviewLanguage(language))).toEqual(APP_LANGUAGES.filter((language) => language !== "en"));
    expect(isPreviewLanguage(PSEUDO_LANGUAGE)).toBe(false);
    expect(isPreviewLanguage("ru", new Set<AppLanguage>(["en", "ru"]))).toBe(false);
  });

  it("writes numbers and dates in the browser's regional form of the app's language, else the language's own", () => {
    expect(formatLocale("en", ["en-GB", "en"])).toBe("en-GB");
    expect(formatLocale("en", ["de-DE"])).toBe("en");
    expect(formatLocale("en", ["de-DE", "en-AU"])).toBe("en-AU");
    expect(formatLocale("es", ["es-MX"])).toBe("es-MX");
    expect(formatLocale("ru", ["uk"])).toBe("ru");
    expect(formatLocale("zh-Hans", ["zh-TW"])).toBe("zh-Hans");
    expect(formatLocale("zh-Hans", ["zh-CN"])).toBe("zh-CN");
    expect(formatLocale("pt-BR", ["pt-PT"])).toBe("pt-BR");
    expect(formatLocale("pt-BR", ["pt-BR"])).toBe("pt-BR");
    expect(formatLocale(PSEUDO_LANGUAGE, ["en-GB"])).toBe("en");
    expect(formatLocale("en", ["not a tag", "en-NZ"])).toBe("en-NZ");
  });

  it("tells Simplified Chinese from Traditional", () => {
    expect(matchBrowserLanguage(["zh-CN"], all)).toBe("zh-Hans");
    expect(matchBrowserLanguage(["zh"], all)).toBe("zh-Hans");
    expect(matchBrowserLanguage(["zh-Hans-SG"], all)).toBe("zh-Hans");
    expect(matchBrowserLanguage(["zh-TW", "ja"], all)).toBe("ja");
    expect(matchBrowserLanguage(["zh-Hant"], all)).toBeNull();
  });

  it("never picks the pseudo-language from the browser, and skips tags that aren't tags", () => {
    expect(matchBrowserLanguage(["en-XA"], all)).toBeNull();
    expect(matchBrowserLanguage(["not a tag!", "fr-CA"], all)).toBe("fr");
  });

  it("runs every language left to right", () => {
    for (const language of languageOptions(true)) expect(textDirection(language)).toBe("ltr");
  });

  it("knows right to left from a short list where the browser can't say (Firefox has no getTextInfo)", () => {
    const getTextInfo = Object.getOwnPropertyDescriptor(Intl.Locale.prototype, "getTextInfo");
    Reflect.deleteProperty(Intl.Locale.prototype, "getTextInfo");
    try {
      expect(textDirection("ar")).toBe("rtl");
      expect(textDirection("he-IL")).toBe("rtl");
      expect(textDirection("ru")).toBe("ltr");
    } finally {
      if (getTextInfo) Object.defineProperty(Intl.Locale.prototype, "getTextInfo", getTextInfo);
    }
  });
});

describe("the Language setting's list", () => {
  it("names each language in its own words", () => {
    expect(LANGUAGE_NAMES.ru).toBe("Русский");
    expect(LANGUAGE_NAMES.ja).toBe("日本語");
    expect(Object.keys(LANGUAGE_NAMES).sort()).toEqual([...APP_LANGUAGES, PSEUDO_LANGUAGE].sort());
  });

  it("offers the pseudo-language only in development or with ?pseudo, remembered for the tab", () => {
    expect(pseudoOffered(false, "", false)).toBe(false);
    expect(pseudoOffered(true, "", false)).toBe(true);
    expect(pseudoOffered(false, "?pseudo", false)).toBe(true);
    expect(pseudoOffered(false, "?tab=1&pseudo=1", false)).toBe(true);
    expect(pseudoOffered(false, "", true)).toBe(true);
    expect(languageOptions(false)).toEqual([...APP_LANGUAGES]);
    expect(languageOptions(true)).toEqual([...APP_LANGUAGES, PSEUDO_LANGUAGE]);
    expect(languageOptions(false)[0]).toBe("en");
  });
});

describe("where the choice is saved", () => {
  const account = { id: "a", name: "Ada", email: "ada@example.com", role: "editor" as const, createdAt: "2026-01-01T00:00:00.000Z", lastSeenAt: null, disabled: false, access: [], language: null, sidebar: null };

  it("is the computer's settings in local mode, the account when signed in on a hosted install, else this browser", () => {
    expect(languageKeeper({ mode: "local", authenticated: true })).toBe("settings");
    expect(languageKeeper({ mode: "local", authenticated: false })).toBe("browser");
    expect(languageKeeper({ mode: "hosted", authenticated: true, account })).toBe("account");
    expect(languageKeeper({ mode: "hosted", authenticated: false })).toBe("browser");
    // A hosted install from before accounts: signed in with the shared password, nobody to keep it for.
    expect(languageKeeper({ mode: "hosted", authenticated: true })).toBe("browser");
    expect(languageKeeper(null)).toBe("browser");
  });
});
