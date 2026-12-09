import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { MediaMovePlan } from "@galley/core/media-storage/contract";
import type { AppLanguage } from "../../src/lib/language";

let intl: typeof import("../../src/lib/intl");
let alsoMentionedWords: typeof import("../../src/features/media/storage/moveWords").alsoMentionedWords;
let planWords: typeof import("../../src/features/media/storage/moveWords").planWords;
let valueWords: typeof import("../../src/features/proof/changes").valueWords;
let previewValue: typeof import("../../src/features/content/form/labels").previewValue;
let format: typeof import("../../src/lib/format");
let english: Record<string, { message: string }>;
beforeAll(async () => {
  vi.resetModules();
  intl = await import("../../src/lib/intl");
  format = await import("../../src/lib/format");
  ({ alsoMentionedWords, planWords } = await import("../../src/features/media/storage/moveWords"));
  ({ valueWords } = await import("../../src/features/proof/changes"));
  ({ previewValue } = await import("../../src/features/content/form/labels"));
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

describe("lists built in code", () => {
  const problems = [
    { path: "public/b.png", reason: "too large, over 25 MB" },
    { path: "public/c.png", reason: "not found" },
  ];
  const plan = { kind: "move", to: "bucket", files: 1, bytes: 10, done: 0, references: 1, pages: 1, removes: 0, keepCopies: true, problems } as unknown as MediaMovePlan;

  it("keep English's commas, and its semicolons between items that have commas of their own", async () => {
    await intl.showLanguage("en");
    expect(alsoMentionedWords({ alsoMentioned: ["README.md", "build.sh"] })).toMatch(/^Also mentioned in README\.md, build\.sh\. /);
    expect(planWords(plan)).toMatch(/2 can’t be moved: public\/b\.png \(too large, over 25 MB\); public\/c\.png \(not found\)\.$/);
    expect(valueWords(["a", "b", 3]).text).toBe("a, b, 3");
    expect(previewValue(["a", "b"])).toBe("a, b");
  });

  it("use the language's separator, with each item worded by its message", async () => {
    await inLanguage("ja", { "{path} ({reason})": "{path}（{reason}）" });
    expect(alsoMentionedWords({ alsoMentioned: ["README.md", "build.sh"] })).toMatch(/^Also mentioned in README\.md、build\.sh\. /);
    expect(planWords(plan)).toContain("public/b.png（too large, over 25 MB）、public/c.png（not found）");
    await inLanguage("zh-Hans");
    expect(valueWords(["a", "b"]).text).toBe("a、b");
    expect(previewValue(["a", "b"])).toBe("a、b");
  });
});

describe("sentences side by side", () => {
  it("take a space between them, except after a full stop that takes none", () => {
    expect(format.sentences(["Saved.", "Publish when ready."])).toBe("Saved. Publish when ready.");
    expect(format.sentences(["保存しました。", "公開できます。"])).toBe("保存しました。公開できます。");
    expect(format.sentences(["已保存。", "File too large."])).toBe("已保存。File too large.");
    expect(format.sentences(["One."])).toBe("One.");
    expect(format.spaceAfter("已保存？")).toBe("");
  });
});

describe("typed numbers", () => {
  it("keep English's digits and take the language's decimal sign", async () => {
    await intl.showLanguage("en");
    expect([previewValue(3.5), previewValue(1234.125)]).toEqual(["3.5", "1234.125"]);
    await inLanguage("fr");
    expect(previewValue(3.5)).toBe("3,5");
  });
});
