import { describe, expect, it } from "vitest";
import { parseEntryKey, parseIsoDate, parseIsoTime, parsePersonId, parseReviewLinkId, parseVersionId } from "../../src/workflow/types";

const HEX = "0123456789abcdef".repeat(4);
const PARSE = { "entry key": parseEntryKey, person: parsePersonId, "review link": parseReviewLinkId, version: parseVersionId, time: parseIsoTime, date: parseIsoDate };

describe("the workflow ids", () => {
  it.each([
    ["entry key", "src/content/blog/launch.md", "src/content/blog/launch.md"],
    ["entry key", "./src//content/./blog/launch.md/", "src/content/blog/launch.md"],
    ["entry key", "notes: a.md", "notes: a.md"],
    ["entry key", "", null],
    ["entry key", "./", null],
    ["entry key", "/etc/passwd", null],
    ["entry key", "C:/site/a.md", null],
    ["entry key", "~/a.md", null],
    ["entry key", "src/../../a.md", null],
    ["entry key", "src\\a.md", null],
    ["entry key", "src/a\u0000.md", null],
    ["entry key", "src/a\n.md", null],
    ["entry key", "src/a\u007f.md", null],
    ["entry key", 42, null],
    ["person", "Ab3_-x9QzK2m", "Ab3_-x9QzK2m"],
    ["person", "a".repeat(64), "a".repeat(64)],
    ["person", "a".repeat(65), null],
    ["person", "", null],
    ["person", "has space", null],
    ["person", "ab/cd", null],
    ["review link", "Ab3_-x9QzK2m", "Ab3_-x9QzK2m"],
    ["review link", "a.b", null],
    ["version", HEX, HEX],
    ["version", HEX.toUpperCase(), null],
    ["version", HEX.slice(1), null],
    ["version", `${HEX.slice(1)}g`, null],
    ["time", "2026-12-17T09:30:00.000Z", "2026-12-17T09:30:00.000Z"],
    ["time", "2026-12-17T09:30:00Z", null],
    ["time", "2026-12-17T09:30:00.000+01:00", null],
    ["time", "2026-02-30T09:30:00.000Z", null],
    ["time", "yesterday", null],
    ["date", "2028-02-29", "2028-02-29"],
    ["date", "2026-02-29", null],
    ["date", "2026-13-01", null],
    ["date", "2026-1-01", null],
    ["date", "2026-12-17T00:00:00.000Z", null],
  ] as const)("a %s from %j", (kind, input, expected) => {
    expect(PARSE[kind](input)).toBe(expected);
  });
});
