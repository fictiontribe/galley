import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AppLanguage } from "../../src/lib/language";

let intl: typeof import("../../src/lib/intl");
let format: typeof import("../../src/lib/format");
let english: Record<string, { message: string }>;
beforeAll(async () => {
  vi.resetModules();
  intl = await import("../../src/lib/intl");
  format = await import("../../src/lib/format");
  english = (await import("../../src/locales/en.json")).default as Record<string, { message: string }>;
});
afterAll(() => void intl.showLanguage("en"));

/** Show `language` with these translations, by the English they translate (the id is looked up). */
async function inLanguage(language: Exclude<AppLanguage, "en">, translations: Record<string, string> = {}): Promise<void> {
  const catalog: Record<string, { message: string; source: string }> = {};
  for (const [source, message] of Object.entries(translations)) {
    const id = Object.keys(english).find((key) => english[key]!.message === source);
    if (!id) throw new Error(`No English message is "${source}"`);
    catalog[id] = { message, source: "00000000" };
  }
  intl.setCatalogForTests(language, catalog);
  await intl.showLanguage(language);
}

describe("quotation marks", () => {
  it("are the English curly ones in English", async () => {
    await intl.showLanguage("en");
    expect(format.quoted("email")).toBe("“email”");
  });

  it("are the language's own once the message is translated", async () => {
    await inLanguage("ja", { "“{text}”": "「{text}」" });
    expect(format.quoted("email")).toBe("「email」");
  });
});
