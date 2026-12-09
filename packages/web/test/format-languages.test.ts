import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AppLanguage } from "../src/lib/language";

const NOW = new Date(2026, 10, 23, 15, 0, 0).getTime();
const DAY = 86_400_000;
/** Intl spaces numbers and units with no-break spaces; the expectations are written with plain ones. */
const plain = (text: string) => text.replace(/[  ]/g, " ");

let intl: typeof import("../src/lib/intl");
let format: typeof import("../src/lib/format");
beforeAll(async () => {
  vi.resetModules();
  intl = await import("../src/lib/intl");
  format = await import("../src/lib/format");
});
afterAll(() => void intl.showLanguage("en"));

async function inLanguage(language: AppLanguage): Promise<void> {
  if (language !== "en") intl.setCatalogForTests(language, {});
  await intl.showLanguage(language);
}

function sample() {
  const { relativeTime, absoluteTime, joinWords, bytes, compactNumber, money, count, mediaFacts } = format;
  return {
    relative: [NOW - 10_000, NOW - 2 * 60_000, NOW - 3 * 3_600_000, new Date(2026, 10, 22, 9, 0).getTime(), NOW - 4 * DAY].map((at) => relativeTime(at, NOW)),
    absolute: [absoluteTime(new Date(2026, 2, 12, 14, 5), undefined, NOW), absoluteTime(new Date(2025, 2, 12, 14, 5), undefined, NOW)],
    lists: [joinWords(["Home page", "About page", "one image"]), joinWords(["Cloudflare", "Vercel"], "or"), joinWords(["Home page"])],
    sizes: [bytes(512), bytes(219_136), bytes(1_677_722), mediaFacts({ size: 219_136, width: 1600, height: 900 })],
    numbers: [compactNumber(9_999), compactNumber(46_200), compactNumber(2_800_000), money(null), money(0.004), money(12.3), count(1234, "change")].map(plain),
  };
}

describe("helpers in the app's language", () => {
  it("speak Russian", async () => {
    await inLanguage("ru");
    expect(sample()).toEqual({
      relative: ["сейчас", "2 мин. назад", "3 ч назад", "вчера", "4 дн. назад"],
      absolute: ["12 мар., 14:05", "12 мар. 2025 г., 14:05"],
      lists: ["Home page, About page и one image", "Cloudflare или Vercel", "Home page"],
      sizes: ["512 Б", "214 кБ", "1,6 МБ", "1600 × 900 · 214 кБ"],
      numbers: ["9 999", "46,2 тыс.", "2,8 млн", "—", "<0,01 $", "12,30 $", "1 234 changes"],
    });
  });

  it("speak Ukrainian", async () => {
    await inLanguage("uk");
    expect(sample()).toEqual({
      relative: ["зараз", "2 хв тому", "3 год тому", "учора", "4 дн. тому"],
      absolute: ["12 бер., 14:05", "12 бер. 2025 р., 14:05"],
      lists: ["Home page, About page і one image", "Cloudflare або Vercel", "Home page"],
      sizes: ["512 Б", "214 кБ", "1,6 МБ", "1600 × 900 · 214 кБ"],
      numbers: ["9 999", "46,2 тис.", "2,8 млн", "—", "<0,01 USD", "12,30 USD", "1 234 changes"],
    });
  });

  it("speak Japanese", async () => {
    await inLanguage("ja");
    expect(sample()).toEqual({
      relative: ["今", "2 分前", "3 時間前", "昨日", "4 日前"],
      absolute: ["3月12日 14:05", "2025年3月12日 14:05"],
      lists: ["Home page、About page、one image", "Cloudflare または Vercel", "Home page"],
      sizes: ["512 byte", "214 KB", "1.6 MB", "1600 × 900 · 214 KB"],
      numbers: ["9,999", "4.6万", "280万", "—", "<$0.01", "$12.30", "1,234 changes"],
    });
  });

  it("space a Chinese “and” and “or” from a Latin-script item", async () => {
    await inLanguage("zh-Hans");
    expect(sample().lists).toEqual(["Home page、About page 和 one image", "Cloudflare 或 Vercel", "Home page"]);
  });

  it("keep the voice guide's own words in English and the pseudo-language", async () => {
    for (const language of ["en", "en-XA"] as const) {
      await inLanguage(language);
      const { relative, lists, sizes } = sample();
      expect(relative).toEqual(["just now", "2 min ago", "3 h ago", "yesterday", "4 days ago"]);
      expect(lists).toEqual(["Home page, About page, and one image", "Cloudflare or Vercel", "Home page"]);
      expect(sizes).toEqual(["512 B", "214 KB", "1.6 MB", "1600 × 900 · 214 KB"]);
      expect([format.compactNumber(46_200), format.money(0.004), format.money(12.3)]).toEqual(["46.2 k", "<$0.01", "$12.30"]);
    }
  });
});
