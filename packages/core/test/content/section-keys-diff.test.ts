/**
 * The Proof's "what changed" and a section's reserved keys: a `_key` Galley
 * wrote is not a change the person made, sections pair by `_key` first, and
 * a section's first version reads as an edit to it.
 */
import { describe, expect, it } from "vitest";

import { planList } from "../../src/content/diff/lists";
import { diffFields } from "../../src/content/index";
import type { FieldChange, JsonValue } from "../../src/types";

type Json = { [key: string]: JsonValue };

const brief = (changes: FieldChange[]) => changes.map((change) => [change.label, change.kind, ...(change.kind === "moved" ? [change.from, change.to] : [])]);
const page = (sections: Json[]): Json => ({ title: "Plans", sections });

describe("section keys in the proof", () => {
  it("shows nothing for a section that only gained a _key, at any depth", () => {
    const before = page([
      { type: "hero", heading: "Hello" },
      { type: "grid", heading: "Features", items: [{ label: "One" }, { label: "Two" }] },
    ]);
    const after = page([
      { type: "hero", _key: "kaaaaaaa", heading: "Hello" },
      { type: "grid", _key: "kbbbbbbb", heading: "Features", items: [{ _key: "kccccccc", label: "One" }, { label: "Two" }] },
    ]);

    expect(diffFields(null, before, after)).toEqual([]);
  });

  it("shows a _key that was removed, and a section whose _key changed as another section", () => {
    const before = page([{ type: "hero", _key: "kaaaaaaa", heading: "Hello" }, { type: "cta", _key: "kbbbbbbb", label: "Go" }]);
    const after = page([{ type: "hero", heading: "Hello" }, { type: "cta", _key: "kzzzzzzz", label: "Go" }]);

    expect(diffFields(null, before, after).map((change) => [change.field, change.kind])).toEqual([
      [["sections", 0, "_key"], "removed"],
      [["sections", 1], "removed"],
      [["sections", 1], "added"],
    ]);
  });

  it("shows a changed _key on an object that isn't in a list", () => {
    expect(diffFields(null, { hero: { _key: "kaaaaaaa", heading: "Hi" } }, { hero: { _key: "kzzzzzzz", heading: "Hi" } }).map((change) => [change.field, change.kind])).toEqual([[["hero", "_key"], "changed"]]);
  });

  it("pairs reordered sections of one type by their _key, whatever the likeness says", () => {
    const card = (key: string, text: string, image: string, link: string): Json => ({ type: "card", _key: key, heading: "Plans", text, image, link, label: "Read" });
    const before = page([card("kaaaaaaa", "Starter plan for small teams", "/a.png", "/a/"), card("kbbbbbbb", "Business plan for large companies", "/b.png", "/b/")]);
    // The second card moved up and took the first one's words; the first was rewritten.
    const after = page([card("kbbbbbbb", "Starter plan for small teams", "/a.png", "/a/"), card("kaaaaaaa", "Enterprise plan with a named contact", "/c.png", "/c/")]);
    const changes = diffFields(null, before, after);

    expect(changes.filter((change) => change.kind === "moved").map((change) => [change.from, change.to])).toEqual([[0, 1]]);
    expect(changes.filter((change) => change.field.at(-1) === "_key")).toEqual([]);
    expect(brief(changes)).toEqual([
      ["Sections › 1 (Card) › Text", "changed"],
      ["Sections › 1 (Card) › Image", "changed"],
      ["Sections › 1 (Card) › Link", "changed"],
      ["Sections › 2 (Card)", "moved", 0, 1],
      ["Sections › 2 (Card) › Text", "changed"],
      ["Sections › 2 (Card) › Image", "changed"],
      ["Sections › 2 (Card) › Link", "changed"],
    ]);
  });

  it("pairs sections that repeat a _key in their order, one to one", () => {
    const before = [{ type: "hero", _key: "kaaaaaaa", heading: "a" }, { type: "hero", _key: "kaaaaaaa", heading: "b" }];
    const after = [{ type: "hero", _key: "kaaaaaaa", heading: "a2" }, { type: "hero", _key: "kaaaaaaa", heading: "b2" }];

    expect(planList(before, after, undefined)).toMatchObject({ pairs: [{ from: 0, to: 0 }, { from: 1, to: 1 }], removed: [], added: [] });
    expect(diffFields(null, page(before), page(after)).map((change) => [change.field, change.kind])).toEqual([
      [["sections", 0, "heading"], "changed"],
      [["sections", 1, "heading"], "changed"],
    ]);
  });

  it("never pairs two sections whose _keys differ", () => {
    const before = page([{ type: "cta", _key: "kaaaaaaa", label: "Go", link: "/go/" }]);
    const after = page([{ type: "cta", _key: "kbbbbbbb", label: "Go", link: "/go/", tone: "dark" }]);

    expect(brief(diffFields(null, before, after))).toEqual([
      ["Sections › 1 (CTA)", "removed"],
      ["Sections › 1 (CTA)", "added"],
    ]);
  });

  it("reads a section's first version as an edit to it, not a removed and an added section", () => {
    const before = page([{ type: "banner", text: "Spring sale", link: "/sale/" }]);
    const after = page([
      { type: "banner", _key: "kaaaaaaa", text: "Spring sale", link: "/sale/", _variants: [{ audience: "returning", fields: { text: "Welcome back" }, writtenAgainst: "abc123" }] },
    ]);

    expect(diffFields(null, before, after).map((change) => [change.field, change.kind])).toEqual([[["sections", 0, "_variants"], "added"]]);
  });
});
