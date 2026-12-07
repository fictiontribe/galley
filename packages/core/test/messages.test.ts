/**
 * Saying a message in a language: the catalogs, the fallbacks that keep
 * formatting from ever throwing, nested sentences, the pseudo-language, and
 * the language of the work in progress.
 */
import { afterEach, describe, expect, it } from "vitest";
import { GalleyError } from "../src/errors";
import { currentLanguage, format, inSharedLanguage, recipientLanguage, setCatalogForTests, speak, withLanguage } from "../src/messages/language";
import { english, englishOf, mapStrings, say } from "../src/messages/said";
import { acceptedLanguages, APP_LANGUAGES, matchBrowserLanguage, resolveLanguage } from "../src/app-language";

afterEach(() => {
  setCatalogForTests("ru", null);
  setCatalogForTests("en-XA", null);
});

const named = (id: string, defaultMessage: string, values: Record<string, string | number> = {}) => ({ kind: "message" as const, id, defaultMessage, values });

describe("format", () => {
  it("says a message in a language that has it, and in English otherwise", () => {
    setCatalogForTests("ru", { t1: "Имя короче {limit} символов." });
    const said = named("t1", "Keep the name under {limit} characters.", { limit: 80 });

    expect(format(said, "ru")).toBe("Имя короче 80 символов.");
    expect(format(said, "fr")).toBe("Keep the name under 80 characters.");
    expect(format(said, "en")).toBe("Keep the name under 80 characters.");
  });

  it("follows the language's plural rules", () => {
    setCatalogForTests("ru", { t2: "{count, plural, one {# сайт} few {# сайта} many {# сайтов} other {# сайта}}" });
    const sites = (count: number) => format(named("t2", "{count, plural, one {# site} other {# sites}}", { count }), "ru");

    expect([sites(1), sites(3), sites(5)]).toEqual(["1 сайт", "3 сайта", "5 сайтов"]);
  });

  it("never throws: a broken translation or a missing value falls back to English, and broken English comes back as written", () => {
    setCatalogForTests("ru", { t3: "{oops" });
    expect(format(named("t3", "Fine {x}.", { x: "here" }), "ru")).toBe("Fine here.");
    expect(format(named("t4", "Needs {x}."), "ru")).toBe("Needs {x}.");
    expect(englishOf(named("t5", "Broken {count"))).toBe("Broken {count");
  });

  it("says a nested sentence in the same language", () => {
    setCatalogForTests("ru", { off: "Пароли отключены.", link: "{passwordsOff} Ссылку не создать." });
    const said = named("link", "{passwordsOff} A link can't be made.");
    const nested = { ...said, values: { passwordsOff: named("off", "Passwords are off.") } };

    expect(format(nested, "ru")).toBe("Пароли отключены. Ссылку не создать.");
    expect(englishOf(nested)).toBe("Passwords are off. A link can't be made.");
  });

  it("keeps english() text the same in every language, and the pseudo-language reads its own catalog with English rules", () => {
    setCatalogForTests("en-XA", { t6: "[Ķḗḗƥ {count, plural, one {# ŧħīƞɠ} other {# ŧħīƞɠş}}]" });
    expect(format(english("--from and --to are the same issuer."), "ru")).toBe("--from and --to are the same issuer.");
    expect(format(named("t6", "{count, plural, one {# thing} other {# things}}", { count: 2 }), "en-XA")).toBe("[Ķḗḗƥ 2 ŧħīƞɠş]");
  });

  it("scrubs string values, nested ones included", () => {
    const inner = named("t7b", "the key {key}", { key: "sk-123" });
    const said = mapStrings({ ...named("t7", "{a} and {b}", { a: "key-123" }), values: { a: "key-123", b: inner } }, (text) => text.replace("123", "•••"));

    expect(englishOf(said)).toBe("key-••• and the key sk-•••");
  });
});

describe("GalleyError", () => {
  it("keeps its sentence for the person and its English as the message", () => {
    setCatalogForTests("ru", { t8: "Добавьте адрес." });
    const error = new GalleyError("invalid", named("t8", "Add an address."));

    expect(error.message).toBe("Add an address.");
    expect(format(error.said, "ru")).toBe("Добавьте адрес.");
    expect(error.says(named("t8", "Add an address."))).toBe(true);
  });

  it("is made even when its English can't be formatted", () => {
    expect(new GalleyError("invalid", say({ defaultMessage: "Broken {" })).message).toBe("Broken {");
  });
});

describe("the language of the work in progress", () => {
  it("is English outside any request, the scope's inside it, and kept by the work it starts", async () => {
    setCatalogForTests("ru", { t9: "Готово." });
    expect(currentLanguage()).toBe("en");
    await withLanguage({ language: "ru", installDefault: "uk" }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      expect(speak(named("t9", "Done."))).toBe("Готово.");
      expect(inSharedLanguage(() => currentLanguage())).toBe("uk");
      expect(recipientLanguage(null)).toBe("uk");
      expect(recipientLanguage("ja")).toBe("ja");
    });
    expect(recipientLanguage(null, { language: "fr", installDefault: null })).toBe("fr");
  });
});

describe("the language rule", () => {
  it("reads Accept-Language by weight, then order", () => {
    expect(acceptedLanguages("fr-CA, ru;q=0.5, *;q=0.1, en;q=0")).toEqual(["fr-CA", "ru"]);
    expect(acceptedLanguages("ru;q=0.2, ja")).toEqual(["ja", "ru"]);
    expect(acceptedLanguages("")).toEqual([]);
  });

  const finished = new Set(APP_LANGUAGES);

  it("matches the finished languages, never the pseudo-language, and never a preview from the browser", () => {
    expect(matchBrowserLanguage(acceptedLanguages("zh-TW, pt-PT;q=0.8"), finished)).toBe("pt-BR");
    expect(matchBrowserLanguage(["en-XA", "es-MX"], finished)).toBe("es");
    expect(matchBrowserLanguage(["zh-TW"], finished)).toBeNull();
    expect(matchBrowserLanguage(["ru", "en"])).toBe("en");
  });

  it("puts the person's choice before the install's default before the browser", () => {
    expect(resolveLanguage({ own: "ja", installDefault: "uk" }, ["ru"])).toBe("ja");
    expect(resolveLanguage({ own: null, installDefault: "uk" }, ["ru"])).toBe("uk");
    expect(resolveLanguage({ own: null, installDefault: null }, ["ru"], finished)).toBe("ru");
    expect(resolveLanguage({ own: null, installDefault: null }, ["de"], finished)).toBe("en");
  });
});
