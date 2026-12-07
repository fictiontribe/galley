/** The languages the editor's own screens can be shown in. */
import { describe, expect, it } from "vitest";
import { APP_LANGUAGES, isAppLanguage, PSEUDO_LANGUAGE } from "../src/app-language";

describe("isAppLanguage", () => {
  it("takes each listed language and the pseudo-language, spelt exactly as listed", () => {
    for (const language of [...APP_LANGUAGES, PSEUDO_LANGUAGE]) expect(isAppLanguage(language), language).toBe(true);
    expect(APP_LANGUAGES).toEqual(["en", "es", "fr", "pt-BR", "ru", "uk", "ja", "zh-Hans"]);
  });

  it("refuses anything else: another tag, another spelling, a region it doesn't list, or not a string", () => {
    for (const value of ["xx", "EN", "en-US", "ru-RU", "pt-br", "pt", "zh", "zh-hans", "en-xa", " en", "", 7, null, undefined, {}, ["en"]]) {
      expect(isAppLanguage(value), JSON.stringify(value)).toBe(false);
    }
  });
});
