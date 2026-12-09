/**
 * English under a regional form whose Intl lists add "and" (en-IN: "a, b, and c") keeps the plain comma lists the
 * code always wrote.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { MediaMovePlan } from "@galley/core/media-storage/contract";

let format: typeof import("../../src/lib/format");
let moveWords: typeof import("../../src/features/media/storage/moveWords");
let previewValue: typeof import("../../src/features/content/form/labels").previewValue;
let valueWords: typeof import("../../src/features/proof/changes").valueWords;
let modelFacts: typeof import("../../src/features/media/video/cost").modelFacts;
let locale: string;
beforeAll(async () => {
  vi.stubGlobal("navigator", { languages: ["en-IN"] });
  vi.resetModules();
  locale = (await import("../../src/lib/intl")).currentIntl().locale;
  format = await import("../../src/lib/format");
  moveWords = await import("../../src/features/media/storage/moveWords");
  ({ previewValue } = await import("../../src/features/content/form/labels"));
  ({ valueWords } = await import("../../src/features/proof/changes"));
  ({ modelFacts } = await import("../../src/features/media/video/cost"));
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("comma lists in English (India)", () => {
  it("keep their plain commas", () => {
    expect(locale).toBe("en-IN");
    expect(new Intl.ListFormat(locale, { style: "narrow" }).format(["a", "b", "c"])).toBe("a, b, and c");
    expect(format.commaList(["seo", "news", "tips"])).toBe("seo, news, tips");
    expect(previewValue(["seo", "news", "tips"])).toBe("seo, news, tips");
    expect(valueWords(["seo", "news", "tips"]).text).toBe("seo, news, tips");
    expect(modelFacts({ id: "m", label: "M", durations: [4, 6, 8] })).toBe("4, 6, 8 s");
    expect(moveWords.alsoMentionedWords({ alsoMentioned: ["a", "b", "c", "d", "e", "f", "g"] } as Pick<MediaMovePlan, "alsoMentioned">)).toMatch(/^Also mentioned in a, b, c, d, e and 2 more\. /);
    expect(moveWords.stayedLine({ path: "x.png", pages: ["a", "b", "c"] })).toBe("x.png: still used by a, b, c");
  });
});
