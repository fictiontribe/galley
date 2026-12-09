import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { MediaMovePlan } from "@galley/core/media-storage/contract";
import type { AppLanguage } from "../../src/lib/language";

let intl: typeof import("../../src/lib/intl");
let alsoMentionedWords: typeof import("../../src/features/media/storage/moveWords").alsoMentionedWords;
let planWords: typeof import("../../src/features/media/storage/moveWords").planWords;
let valueWords: typeof import("../../src/features/proof/changes").valueWords;
let previewValue: typeof import("../../src/features/content/form/labels").previewValue;
let format: typeof import("../../src/lib/format");
let credits: typeof import("../../src/lib/credits");
let cost: typeof import("../../src/features/media/video/cost");
let english: Record<string, { message: string }>;
beforeAll(async () => {
  vi.resetModules();
  intl = await import("../../src/lib/intl");
  format = await import("../../src/lib/format");
  ({ alsoMentionedWords, planWords } = await import("../../src/features/media/storage/moveWords"));
  ({ valueWords } = await import("../../src/features/proof/changes"));
  ({ previewValue } = await import("../../src/features/content/form/labels"));
  credits = await import("../../src/lib/credits");
  cost = await import("../../src/features/media/video/cost");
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

describe("prices", () => {
  const model = (low: number, high: number) => ({ id: "m", label: "Veo", durations: [4, 6, 8], resolutions: ["720p", "1080p"], listPrice: { low, high, per: "second" as const } });

  it("read in English as they did, with cents on a list price that has some", async () => {
    await intl.showLanguage("en");
    expect([4, 20, 0.1, 0.5, 0.035].map(format.listPrice)).toEqual(["$4", "$20", "$0.10", "$0.50", "$0.035"]);
    expect(cost.costLine(model(0.03, 0.08), 5, "OpenRouter")).toBe("About $0.15–$0.40 for 5 seconds, depending on the resolution — charged by OpenRouter");
    expect(credits.listPriceInCredits({ low: 0.04, high: 0.04, per: "image" })).toBe("16 credits per image");
    expect(credits.listPriceInCredits({ low: 40, high: 40, per: "million-output-tokens" })).toBe("16,000 credits per million output tokens");
    expect(credits.listPriceInCredits({ low: 0.03, high: 0.08, per: "second" })).toBe("12–32 credits per second");
  });

  it("word the unit and the range in the language's own message", async () => {
    await inLanguage("ru", { "{unit, select, image {{amount} per image} megapixel {{amount} per megapixel} request {{amount} per request} second {{amount} per second} video {{amount} per video} tokens {{amount} per million output tokens} other {{amount}}}": "{unit, select, image {{amount} за изображение} megapixel {{amount} за мегапиксель} request {{amount} за запрос} second {{amount} в секунду} video {{amount} за видео} tokens {{amount} за миллион выходных токенов} other {{amount}}}" });
    expect(credits.listPriceInCredits({ low: 0.04, high: 0.04, per: "image" })).toBe("16 credits за изображение");
    expect(cost.listPriceInDollars({ low: 0.04, high: 0.04, per: "image" }).replace(/\s/g, " ")).toBe("0,04 $ за изображение");
    expect(cost.modelOptionLabel({ label: "Pictures 1", price: "$0.04 per image" }).replace(/\s/g, " ")).toBe("Pictures 1 — 0,04 $ за изображение");
    expect(cost.costLine({ id: "l", label: "Lumen 2", price: "$0.04 per image" }, 5, "Lumen").replace(/\s/g, " ")).toBe("Lumen lists this model at 0,04 $ за изображение — charged by Lumen");
    expect(credits.listPriceInCredits({ low: 3, high: 3, per: "million-output-tokens" })).toMatch(/^1.200 credits за миллион выходных токенов$/);
    expect(format.listPrice(0.1).replace(/\s/g, " ")).toBe("0,10 $");
    expect(format.unitPrice(0.00012).replace(/\s/g, " ")).toBe("0,00012 $");
    await inLanguage("ru", {
      "{kind, select, clip {{amount} per clip} generation {{amount} per generation} other {{amount} per video}}": "{kind, select, clip {{amount} за клип} generation {{amount} за генерацию} other {{amount} за видео}}",
      "{kind, select, clip {{amount} per clip ({detail})} generation {{amount} per generation ({detail})} other {{amount} per video ({detail})}}": "{kind, select, clip {{amount} за клип ({detail})} generation {{amount} за генерацию ({detail})} other {{amount} за видео ({detail})}}",
    });
    expect(cost.listPriceInDollars({ low: 0.25, high: 0.25, per: "video", perLabel: "per clip 720p" }).replace(/\s/g, " ")).toBe("0,25 $ за клип (720p)");
    expect(credits.listPriceInCredits({ low: 0.5, high: 0.5, per: "video", perLabel: "per generation" })).toBe("200 credits за генерацию");
    await inLanguage("ja", { "{low}–{high}": "{low}〜{high}", "{low, number}–{high, plural, one {# credits} other {# credits}}": "{low, number}〜{high, plural, other {# クレジット}}" });
    expect(cost.costLine(model(0.03, 0.08), 5, "OpenRouter")).toContain("$0.15〜$0.40");
    expect(credits.listPriceInCredits({ low: 0.03, high: 0.08, per: "second" })).toBe("12〜32 クレジット per second");
  });
});
