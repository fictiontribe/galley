/**
 * The list a hosting sentence names things in: English's own joins, and
 * another language's through Intl, spaced as Japanese and Chinese messages are.
 */
import { describe, expect, it } from "vitest";
import { spokenList } from "../../src/hosting/left-alone";
import { withLanguage } from "../../src/messages/language";
import { english } from "../../src/messages/said";

describe("spokenList", () => {
  it("spaces a Chinese “or” from a Latin-script item", () => {
    const things = [english("Fly.io"), english("Google Cloud")];

    expect(spokenList(things, "or")).toBe("Fly.io or Google Cloud");
    expect(withLanguage({ language: "zh-Hans", installDefault: null }, () => spokenList(things, "or"))).toBe("Fly.io 或 Google Cloud");
  });

  it("puts Japanese's comma before または between verb phrases", () => {
    const doing = [english("ポートを開く"), english("ポートを閉じる")];

    expect(withLanguage({ language: "ja", installDefault: null }, () => spokenList(doing, "or"))).toBe("ポートを開くまたはポートを閉じる");
    expect(withLanguage({ language: "ja", installDefault: null }, () => spokenList(doing, "or", { clauses: true }))).toBe("ポートを開く、またはポートを閉じる");
  });
});
