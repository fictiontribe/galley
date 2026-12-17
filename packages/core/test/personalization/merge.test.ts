/**
 * mergeVariant: what a version of a section looks like once its fields are
 * laid over the section's own.
 */
import { describe, expect, it } from "vitest";
import type { SectionVariant } from "../../src/kit";
import { mergeVariant } from "../../src/personalization/merge";
import type { JsonValue } from "../../src/types";

type Json = { [key: string]: JsonValue };

const HERO: Json = {
  type: "hero",
  _key: "kherokey",
  id: "top",
  heading: "Hello",
  tags: ["one", "two"],
  cta: { label: "Start", href: "/start", style: { tone: "dark", size: "lg" } },
  _variants: [{ audience: "returning", fields: { heading: "Welcome back" }, writtenAgainst: "0000000000000000" }],
};

const version = (fields: Json): SectionVariant => ({ audience: "returning", fields, writtenAgainst: "0000000000000000" });

describe("mergeVariant", () => {
  it("merges plain objects deeply, so an edit to the section reaches a version that changed a sibling", () => {
    const merged = mergeVariant(HERO, version({ cta: { label: "Pick up where you left off", style: { tone: "light" } } }));

    expect(merged.cta).toEqual({ label: "Pick up where you left off", href: "/start", style: { tone: "light", size: "lg" } });
    expect(mergeVariant({ ...HERO, cta: { label: "Start", href: "/new" } }, version({ cta: { label: "Again" } })).cta).toEqual({ label: "Again", href: "/new" });
  });

  it("replaces lists whole", () => {
    expect(mergeVariant(HERO, version({ tags: ["three"] })).tags).toEqual(["three"]);
  });

  it("replaces scalars, and an object over a scalar or a scalar over an object", () => {
    const merged = mergeVariant({ ...HERO, note: "plain" }, version({ heading: "Hi again", cta: null, note: { text: "rich" } }));

    expect(merged).toMatchObject({ heading: "Hi again", cta: null, note: { text: "rich" } });
  });

  it("adds a field the section doesn't have yet", () => {
    expect(mergeVariant(HERO, version({ subheading: "New here?" })).subheading).toBe("New here?");
  });

  it("ignores the discriminator, id, _key and _variants inside fields", () => {
    const merged = mergeVariant(HERO, version({ type: "banner", id: "elsewhere", _key: "kzzzzzzz", _variants: [], heading: "Changed" }));

    expect(merged).toMatchObject({ type: "hero", id: "top", _key: "kherokey", heading: "Changed" });
  });

  it("drops _key and _variants at any depth in fields, so a version's nested sections have no keys of their own", () => {
    const grid: Json = { type: "grid", _key: "kgridkey", items: [{ type: "card", _key: "kcardone", title: "One" }], cta: { label: "Go", href: "/go" } };
    const items = [{ type: "card", _key: "kcardone", title: "One, again", _variants: [], badge: { _key: "kbadgeky", text: "New" } }];
    const merged = mergeVariant(grid, version({ items, cta: { _key: "kzzzzzzz", label: "Again" } }));

    expect(merged).toEqual({ type: "grid", _key: "kgridkey", items: [{ type: "card", title: "One, again", badge: { text: "New" } }], cta: { label: "Again", href: "/go" } });
  });

  it("ignores the discriminator it is given, and treats type as a field then", () => {
    const section: Json = { _component: "hero", type: "wide", heading: "Hello" };
    const merged = mergeVariant(section, version({ _component: "banner", type: "narrow" }), "_component");

    expect(merged).toEqual({ _component: "hero", type: "narrow", heading: "Hello" });
  });

  it("never carries _variants, and keeps the section's _key", () => {
    const merged = mergeVariant(HERO, version({ heading: "Welcome back" }));

    expect(Object.hasOwn(merged, "_variants")).toBe(false);
    expect(merged._key).toBe("kherokey");
    expect(Object.hasOwn(mergeVariant(HERO, { audience: "everyone", writtenAgainst: "0000000000000000" }), "_variants")).toBe(false);
  });

  it("leaves its inputs as they were", () => {
    const variant = version({ cta: { label: "Again", style: { tone: "light" } }, tags: ["x"] });
    const before = structuredClone({ HERO, variant });

    mergeVariant(HERO, variant);
    expect({ HERO, variant }).toEqual(before);
  });

  it("writes a key named __proto__ as a field, not as the object's prototype", () => {
    const fields: Json = JSON.parse('{"__proto__": {"polluted": true}}');
    const merged = mergeVariant(HERO, version(fields));

    expect(Object.getPrototypeOf(merged)).toBe(Object.prototype);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });
});
