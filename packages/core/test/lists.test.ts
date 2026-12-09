/**
 * Lists in each language: Intl's joins, with a space between a Japanese or
 * Chinese joining word and a Latin-script item, and Japanese's comma before
 * または between clauses.
 */
import { describe, expect, it } from "vitest";
import { formatList, formatListToParts } from "../src/lists";

describe("formatList", () => {
  it("joins as Intl does where no rule applies", () => {
    expect(formatList("en", ["a", "b", "c"])).toBe("a, b, and c");
    expect(formatList("fr", ["a", "b"], { type: "disjunction" })).toBe("a ou b");
    expect(formatList("ru", ["Формы", "Бренд"])).toBe("Формы и Бренд");
    expect(formatList("zh-Hans", ["新闻", "活动"])).toBe("新闻和活动");
    expect(formatList("ja", ["ニュース", "イベント"], { type: "disjunction" })).toBe("ニュースまたはイベント");
  });

  it("spaces a Chinese or Japanese joining word from a Latin-script item", () => {
    expect(formatList("zh-Hans", ["news", "events"])).toBe("news 和 events");
    expect(formatList("zh-Hans", ["新闻", "events"])).toBe("新闻和 events");
    expect(formatList("zh-Hans", ["news", "活动"], { type: "disjunction" })).toBe("news 或活动");
    expect(formatList("zh-Hans", ["a", "b", "c"])).toBe("a、b 和 c");
    expect(formatList("ja", ["news", "events"], { type: "disjunction" })).toBe("news または events");
    expect(formatList("zh-Hans", ["/about/", "/2026/"])).toBe("/about/ 和 /2026/");
  });

  it("parts a list into its items and the joins between them, spaced the same way", () => {
    expect(formatListToParts("zh-Hans", ["收件箱", "Webhook"])).toEqual([
      { type: "element", value: "收件箱" },
      { type: "literal", value: "和 " },
      { type: "element", value: "Webhook" },
    ]);
    expect(formatListToParts("en-GB", ["a", "b", "c"]).map((part) => part.value).join("")).toBe("a, b and c");
  });

  it("leaves a narrow list's separators alone", () => {
    expect(formatList("zh-Hans", ["news", "events"], { style: "narrow" })).toBe("news、events");
    expect(formatList("ja", ["news", "events"], { style: "narrow" })).toBe("news、events");
  });

  it("puts Japanese's comma before または between clauses", () => {
    const clauses = ["仮想マシンを作成する", "仮想マシンを削除する"];

    expect(formatList("ja", clauses, { type: "disjunction", clauses: true })).toBe("仮想マシンを作成する、または仮想マシンを削除する");
    expect(formatList("ja", [...clauses, "ディスクを作る"], { type: "disjunction", clauses: true })).toBe("仮想マシンを作成する、仮想マシンを削除する、またはディスクを作る");
    expect(formatList("zh-Hans", ["创建虚拟机", "删除虚拟机"], { type: "disjunction", clauses: true })).toBe("创建虚拟机或删除虚拟机");
  });
});
