/** Words in scripts written without spaces: the counts and phrases the checks measure pages by. */
import { describe, expect, it } from "vitest";
import type { ContentContext } from "../../src/seo/content-checks";
import { aiContentChecks, headingContentChecks, qualityChecks } from "../../src/seo/content-checks";
import type { ContentPage } from "../../src/seo/content";
import { jaccard, shingles, similarPairs, wordCount, words } from "../../src/seo/text";

const JA = "港のパン屋では、毎朝四時から石窯に火を入れます。生地は前の晩に仕込み、ひと晩かけてゆっくり発酵させます。焼き上がったパンは六時に店頭に並び、漁から戻った人たちが朝ごはんを買いに来ます。季節の果物を使ったタルトも人気で、週末には予約をおすすめします。小麦は近くの農家から仕入れ、塩は港で作られたものを使っています。";
const JA_OTHER = "当店のケーキは、ご注文をいただいてから一つずつお作りします。誕生日や記念日のケーキは、三日前までにご予約ください。アレルギーのある方は、ご注文の際にお知らせいただければ、材料を変えてお作りすることができます。お受け取りは店頭のみで、配送は行っておりません。営業時間は朝七時から夕方六時までです。";
const ZH = "我们的面包店每天凌晨四点开始点燃石窑。面团在前一天晚上准备好，经过一整夜慢慢发酵。烤好的面包六点摆上柜台，出海归来的渔民会来买早餐。用当季水果做的挞也很受欢迎，周末建议提前预订。面粉来自附近的农场，盐则使用港口自产的海盐。";
const ZH_OTHER = "本店的蛋糕都是接到订单后逐个制作的。生日和纪念日蛋糕请提前三天预订。如有过敏情况，请在下单时告知，我们可以更换材料制作。蛋糕只能到店自取，不提供配送服务。营业时间为早上七点到晚上六点。";

function page(path: string, url: string, text: string): ContentPage {
  return {
    path, hash: path, collection: "pages", collectionLabel: "Pages", isPage: true, url,
    title: null, titleFieldExists: true, description: null, descriptionField: null, shareImage: null, shareImageField: null,
    noindex: { value: false, field: null }, draft: false, date: { value: null, field: null }, author: { value: null, field: null },
    images: [], links: [], headings: [], text, opening: null, words: wordCount(text), sections: [],
    strings: [{ value: text, field: null }], issues: [], faqBlock: null, blocksField: null,
  };
}

function context(siteName: string, pages: ContentPage[]): ContentContext {
  return { model: { collections: [] } as unknown as ContentContext["model"], pages, siteName, now: new Date("2026-12-01T00:00:00Z"), redirects: [], moves: new Map() };
}

describe("words", () => {
  it("splits Japanese and Chinese where the words are, not at the punctuation", () => {
    expect(words("日本語の文章")).toEqual(["日本語", "の", "文章"]);
    expect(words("我们的产品非常好用，欢迎试用。")).toEqual(["我们", "的", "产品", "非常", "好用", "欢迎", "试用"]);
    expect(words("Galleyは素晴らしいCMSです")).toEqual(["galley", "は", "素晴らしい", "cms", "です"]);
    expect(wordCount(JA)).toBeGreaterThan(60);
    expect(wordCount(ZH)).toBeGreaterThan(60);
  });

  it("keeps a word whole through its vowel signs", () => {
    expect(words("สวัสดีครับ")).toEqual(["สวัสดี", "ครับ"]);
    expect(words("नमस्ते दुनिया")).toEqual(["नमस्ते", "दुनिया"]);
  });

  it("counts English as before", () => {
    expect(words("Fresh sourdough every morning — shaped by hand, baked in a stone oven; the boats' catch.")).toEqual(["fresh", "sourdough", "every", "morning", "shaped", "by", "hand", "baked", "in", "a", "stone", "oven", "the", "boats'", "catch"]);
  });
});

describe("checks on Japanese and Chinese pages", () => {
  it("doesn't call a paragraph of Japanese or Chinese a thin page", () => {
    const ctx = context("港のパン屋", [page("ja.md", "/ja/", JA), page("zh.md", "/zh/", ZH)]);

    expect(qualityChecks(ctx, new Set()).filter((finding) => finding.code === "thin-page")).toEqual([]);
  });

  it("finds near-copies and tells different pages apart", () => {
    const docs = [
      { id: "ja-a", shingles: shingles(JA) },
      { id: "ja-b", shingles: shingles(JA.replace("週末には予約を", "週末にはお電話でのご予約を")) },
      { id: "ja-c", shingles: shingles(JA_OTHER) },
      { id: "zh-a", shingles: shingles(ZH) },
      { id: "zh-b", shingles: shingles(ZH.replace("提前预订", "提前打电话预订")) },
      { id: "zh-c", shingles: shingles(ZH_OTHER) },
    ];

    expect(similarPairs(docs, 0.8).map((pair) => `${pair.a}-${pair.b}`)).toEqual(["ja-a-ja-b", "zh-a-zh-b"]);
    expect(jaccard(docs[0]!.shingles, docs[2]!.shingles)).toBe(0);
    expect(jaccard(docs[3]!.shingles, docs[5]!.shingles)).toBe(0);
  });

  it("finds the site's name in the opening of a Japanese or Chinese home page", () => {
    const intro = (siteName: string, text: string) => aiContentChecks(context(siteName, []), page("index.md", "/", text)).map((finding) => finding.code);

    expect(intro("東京ガス", "東京ガスは、毎日の暮らしにエネルギーを届けます。")).toEqual([]);
    expect(intro("晴空书店", "晴空书店位于城市中心，欢迎您来访。")).toEqual([]);
    expect(intro("東京ガス", JA)).toEqual(["ai-intro-unclear"]);
  });

  it("looks for a Japanese or Chinese name whole, not for a piece of it another company shares", () => {
    const intro = (siteName: string, text: string) => aiContentChecks(context(siteName, []), page("index.md", "/", text)).map((finding) => finding.code);

    expect(intro("東京ガス株式会社", "大阪電機株式会社は、関西のお客様に電気設備をお届けしています。")).toEqual(["ai-intro-unclear"]);
    expect(intro("東京ガス株式会社", "東京ガス株式会社は、毎日の暮らしにエネルギーを届けます。")).toEqual([]);
    expect(intro("晴空书店有限公司", "星光文具有限公司成立于二〇一〇年。")).toEqual(["ai-intro-unclear"]);
  });

  it("finds an English name by its longer words, as before", () => {
    const intro = (siteName: string, text: string) => aiContentChecks(context(siteName, []), page("index.md", "/", text)).map((finding) => finding.code);

    expect(intro("Northwind Traders", "Northwind sells tea and coffee to cafés across the city.")).toEqual([]);
    expect(intro("Northwind Traders", "We sell tea and coffee to cafés across the city.")).toEqual(["ai-intro-unclear"]);
    expect(intro("Bo Li", "Bo Li paints portraits in oil.")).toEqual([]);
    expect(intro("Bo Li", "She paints portraits in oil.")).toEqual(["ai-intro-unclear"]);
  });
});

describe("the word limits on Japanese and Chinese pages", () => {
  // Japanese counts its particles as words, so its counts run about 1.4 times English for the same text. These pin where the
  // limits fall today, so a change to the counting moves them only on purpose.
  const checks = (text: string, headings: string[] = []) =>
    headingContentChecks({ ...page("about.md", "/about/", text), headings: headings.map((heading) => ({ level: 2, text: heading, inBody: true, field: null })) }).map((finding) => finding.code);
  const paragraphs = (text: string, count: number) => Array.from({ length: count }, () => text).join("\n\n");

  it("counts a paragraph as these words", () => {
    expect(wordCount(JA)).toBe(97);
    expect(wordCount(ZH)).toBe(67);
  });

  it("calls a page long without subheadings past 700 words", () => {
    expect(checks(paragraphs(JA, 7))).toEqual([]);
    expect(checks(paragraphs(JA, 8))).toEqual(["long-no-subheads"]);
    expect(checks(paragraphs(ZH, 10))).toEqual([]);
    expect(checks(paragraphs(ZH, 11))).toEqual(["long-no-subheads"]);
  });

  it("calls a heading a sentence past 25 words", () => {
    const shortJa = "季節の果物を使ったタルトのご予約について";
    const longJa = "当店のパンは毎朝四時から石窯で焼き上げ、漁から戻った人たちが朝ごはんを買いに来る六時には店頭に並べています";
    const shortZh = "当季水果挞的预订方式";
    const longZh = "我们的面包每天凌晨四点开始用石窑烘烤，六点准时摆上柜台，出海归来的渔民会来买早餐，周末建议大家提前打电话预订";

    expect([shortJa, longJa, shortZh, longZh].map((heading) => words(heading).length)).toEqual([12, 33, 6, 33]);
    expect(checks(JA, [shortJa, shortZh])).toEqual([]);
    expect(checks(JA, [longJa])).toEqual(["heading-decoration"]);
    expect(checks(ZH, [longZh])).toEqual(["heading-decoration"]);
  });
});
