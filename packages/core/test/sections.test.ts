/**
 * Reserved section keys: `_key`, a stable id unique within its list, and
 * `_variants`, versions of a section a host can choose between.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { carrySectionKeys, isReservedSectionKey, newSectionKey, SECTION_KEY, SECTION_VARIANTS, withoutSectionKeys } from "../src/sections";
import type { JsonValue } from "../src/types";

describe("newSectionKey", () => {
  it("is eight characters, a letter first, with no look-alike characters", () => {
    for (let round = 0; round < 500; round += 1) expect(newSectionKey()).toMatch(/^[a-hjkmnp-tv-z][0-9a-hjkmnp-tv-z]{7}$/);
  });

  it("draws again until the key isn't taken", () => {
    const fills = [0, 1];
    const random = vi.spyOn(globalThis.crypto, "getRandomValues").mockImplementation((array) => {
      if (array instanceof Uint8Array) array.fill(fills.shift() ?? 2);
      return array;
    });

    try {
      const first = newSectionKey();

      fills.unshift(0);
      expect(newSectionKey(new Set([first]))).not.toBe(first);
      expect(random).toHaveBeenCalledTimes(3);
    } finally {
      random.mockRestore();
    }
  });
});

describe("the reserved keys", () => {
  it("are _key and _variants, and nothing else", () => {
    expect([SECTION_KEY, SECTION_VARIANTS]).toEqual(["_key", "_variants"]);
    expect(["_key", "_variants", "key", "variants", "type", "_type"].filter(isReservedSectionKey)).toEqual(["_key", "_variants"]);
  });

  it("come off a value at every depth, and nothing else does", () => {
    const value: { [key: string]: JsonValue } = {
      type: "grid",
      _key: "kaaaaaaa",
      _variants: [{ audience: "a", fields: { heading: "Hi" } }],
      heading: "Hello",
      items: [{ _key: "kbbbbbbb", label: "One", _variants: [] }, { label: "Two" }],
      cta: { _key: "kccccccc", label: "Go" },
    };
    const copy = structuredClone(value);

    expect(withoutSectionKeys(value)).toEqual({ type: "grid", heading: "Hello", items: [{ label: "One" }, { label: "Two" }], cta: { label: "Go" } });
    expect(value).toEqual(copy);
    expect(withoutSectionKeys(["a", 1, null])).toEqual(["a", 1, null]);
  });
});

describe("carrySectionKeys", () => {
  const before = { _key: "kaaaaaaa", type: "hero", heading: "Old", _variants: [{ audience: "a", fields: { heading: "Other" } }] };

  it("keeps the old _key and _variants on a whole-section replacement that lacks them", () => {
    expect(carrySectionKeys(before, { type: "hero", heading: "New" })).toEqual({ type: "hero", heading: "New", _key: "kaaaaaaa", _variants: before._variants });
  });

  it("keeps them when the type changes too", () => {
    expect(carrySectionKeys(before, { type: "banner", text: "New" })).toMatchObject({ type: "banner", _key: "kaaaaaaa", _variants: before._variants });
  });

  it("leaves what the new value sets itself", () => {
    expect(carrySectionKeys(before, { type: "hero", _key: "kzzzzzzz", _variants: [] })).toEqual({ type: "hero", _key: "kzzzzzzz", _variants: [] });
  });

  it("carries _variants only onto a value with no _key or the same _key", () => {
    expect(carrySectionKeys(before, { type: "hero", _key: "kzzzzzzz", heading: "New" })).toEqual({ type: "hero", _key: "kzzzzzzz", heading: "New" });
    expect(carrySectionKeys(before, { type: "hero", _key: "kaaaaaaa", heading: "New" })).toEqual({ type: "hero", _key: "kaaaaaaa", heading: "New", _variants: before._variants });
  });

  it("adds nothing a keyless section didn't have, and leaves values that aren't sections alone", () => {
    expect(carrySectionKeys({ type: "hero", heading: "Old" }, { type: "hero", heading: "New" })).toEqual({ type: "hero", heading: "New" });
    expect(carrySectionKeys(undefined, { type: "hero" })).toEqual({ type: "hero" });
    expect(carrySectionKeys(before, "text")).toBe("text");
  });
});

describe("sections.ts", () => {
  it("imports nothing, so the web can use it without the server's modules", () => {
    const source = readFileSync(new URL("../src/sections.ts", import.meta.url), "utf8");

    expect(source.split("\n").filter((line) => /^\s*import\b/.test(line))).toEqual([]);
  });
});
