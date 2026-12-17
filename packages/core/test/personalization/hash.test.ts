/**
 * The hash a version keeps of the parts of its section it overrides
 * (`writtenAgainst`), so a later edit to those parts shows the version may
 * need another look.
 */
import { describe, expect, it } from "vitest";
import type { SectionVariant } from "../../src/kit";
import { isStale, overriddenPaths, sectionHash } from "../../src/personalization/hash";
import type { JsonValue } from "../../src/types";

type Json = { [key: string]: JsonValue };

const HERO: Json = {
  type: "hero",
  _key: "kherokey",
  heading: "Welcome",
  tags: ["one", "two"],
  cta: { label: "Start", href: "/start" },
};

const version = (fields: Json, extra: Partial<SectionVariant> = {}): SectionVariant => ({ audience: "returning", fields, writtenAgainst: "", ...extra });

/** A version written against `section` as it is now. */
function written(section: Json, fields: Json, extra: Partial<SectionVariant> = {}): SectionVariant {
  const draft = version(fields, extra);

  return { ...draft, writtenAgainst: sectionHash(section, overriddenPaths(draft)) };
}

describe("overriddenPaths", () => {
  it("takes the leaves of a plain object, and a list or a scalar as one path", () => {
    expect(overriddenPaths(version({ heading: "Hi", cta: { label: "Go", style: { tone: "dark" } }, tags: ["x"] }))).toEqual([["heading"], ["cta", "label"], ["cta", "style", "tone"], ["tags"]]);
  });

  it("takes no path from an empty object, or one with only _key or _variants, as it overrides nothing", () => {
    expect(overriddenPaths(version({ heading: "Hi", cta: {}, style: { tone: {} }, badge: { _key: "kzzzzzzz" } }))).toEqual([["heading"]]);
  });

  it("is empty for a hidden version and for one with no fields", () => {
    expect(overriddenPaths(version({ heading: "Hi" }, { hidden: true }))).toEqual([]);
    expect(overriddenPaths({ audience: "returning", writtenAgainst: "" })).toEqual([]);
  });

  it("leaves out what a merge ignores: the discriminator, id, _key and _variants", () => {
    expect(overriddenPaths(version({ type: "banner", id: "x", _key: "kzzzzzzz", _variants: [], heading: "Hi" }))).toEqual([["heading"]]);
    expect(overriddenPaths(version({ _component: "banner", type: "wide" }), "_component")).toEqual([["type"]]);
  });

  it("leaves out _key and _variants at any depth, as a merge drops them there too", () => {
    expect(overriddenPaths(version({ cta: { _key: "kzzzzzzz", label: "Go", style: { tone: "dark", _variants: [] } } }))).toEqual([["cta", "label"], ["cta", "style", "tone"]]);
  });
});

describe("sectionHash", () => {
  const paths = [["heading"], ["cta", "label"]];

  it("is 16 hex digits, and this exact value for this section, so another copy of the code can be checked against it", () => {
    expect(sectionHash(HERO, paths)).toBe("66e9ec202b8cb937");
    // A missing value, an object with its keys out of order, and text beyond ASCII.
    expect(sectionHash({ heading: "Café ☕", cta: { style: { tone: "dark", size: "lg" } } }, [["subheading"], ["cta", "style"], ["heading"]])).toBe("22727687bccb5255");
  });

  it("doesn't depend on key order, in the section or in the paths", () => {
    const reordered: Json = { cta: { href: "/start", label: "Start" }, tags: ["one", "two"], heading: "Welcome", _key: "kherokey", type: "hero" };

    expect(sectionHash(reordered, [...paths].reverse())).toBe(sectionHash(HERO, paths));
    expect(sectionHash({ ...HERO, cta: { label: { b: 1, a: 2 } } }, paths)).toBe(sectionHash({ ...HERO, cta: { label: { a: 2, b: 1 } } }, paths));
  });

  it("changes when a value at one of the paths changes", () => {
    expect(sectionHash({ ...HERO, cta: { label: "Begin", href: "/start" } }, paths)).not.toBe(sectionHash(HERO, paths));
    expect(sectionHash({ ...HERO, heading: "Welcome!" }, paths)).not.toBe(sectionHash(HERO, paths));
  });

  it("stays the same when a value at no path changes", () => {
    expect(sectionHash({ ...HERO, cta: { label: "Start", href: "/elsewhere" }, tags: [] }, paths)).toBe(sectionHash(HERO, paths));
  });

  it("leaves out _key and _variants at any depth of a value, as they show nothing", () => {
    const grid: Json = { type: "grid", items: [{ type: "card", _key: "kcardone", title: "One" }] };
    const rekeyed: Json = { type: "grid", items: [{ type: "card", _key: "knewkey1", title: "One", _variants: [{ audience: "a", writtenAgainst: "" }] }] };

    expect(sectionHash(rekeyed, [["items"]])).toBe(sectionHash(grid, [["items"]]));
    expect(sectionHash({ type: "grid", items: [{ type: "card", title: "One" }] }, [["items"]])).toBe(sectionHash(grid, [["items"]]));
    expect(sectionHash({ type: "grid", items: [{ type: "card", _key: "kcardone", title: "Two" }] }, [["items"]])).not.toBe(sectionHash(grid, [["items"]]));
  });

  it("tells a missing value from null and from an empty text", () => {
    const missing = sectionHash({ type: "hero" }, [["heading"]]);

    expect(missing).not.toBe(sectionHash({ type: "hero", heading: null }, [["heading"]]));
    expect(missing).not.toBe(sectionHash({ type: "hero", heading: "" }, [["heading"]]));
    expect(sectionHash({ type: "hero", cta: "plain" }, [["cta", "label"]])).toBe(sectionHash({ type: "hero" }, [["cta", "label"]]));
  });
});

describe("isStale", () => {
  it("is false for a version written against the section as it is, and true once an overridden value changes", () => {
    const variant = written(HERO, { cta: { label: "Pick up where you left off" } });

    expect(isStale(HERO, variant)).toBe(false);
    expect(isStale({ ...HERO, heading: "Changed", cta: { label: "Start", href: "/new" } }, variant)).toBe(false);
    expect(isStale({ ...HERO, cta: { label: "Begin", href: "/start" } }, variant)).toBe(true);
  });

  it("stays false when only the _key of a nested section the version replaces changes", () => {
    const grid: Json = { type: "grid", _key: "kgridkey", items: [{ type: "card", _key: "kcardone", title: "One" }] };
    const variant = written(grid, { items: [{ type: "card", _key: "kcardone", title: "One, again" }] });

    expect(isStale({ ...grid, items: [{ type: "card", _key: "knewkey1", title: "One" }] }, variant)).toBe(false);
    expect(isStale({ ...grid, items: [{ type: "card", _key: "kcardone", title: "Uno" }] }, variant)).toBe(true);
  });

  it("is never true for a hidden version, or one that changes nothing", () => {
    const hidden = version({}, { hidden: true, writtenAgainst: "anything" });

    expect(isStale(HERO, hidden)).toBe(false);
    expect(isStale({ ...HERO, heading: "Changed" }, hidden)).toBe(false);
    expect(isStale(HERO, { audience: "returning", writtenAgainst: "anything" })).toBe(false);
    expect(isStale({ ...HERO, cta: { label: "Begin", href: "/new" } }, written(HERO, { cta: {} }))).toBe(false);
  });
});
