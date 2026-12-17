/**
 * Validation of a section's other versions (`_variants`): their shape, how
 * many, their audiences, the fields they change, and whether the section
 * changed under them since they were written. Section-level problems sit on
 * the section; a version's own problems sit at their place inside
 * `_variants`.
 */
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";

import { buildEntry, detectSite, validateEntry } from "../../src/content/index";
import type { ValidationContext } from "../../src/content/index";
import type { SectionVariant } from "../../src/kit";
import { overriddenPaths, sectionHash } from "../../src/personalization/hash";
import type { BlockType, Field, JsonValue, SiteModel, ValidationIssue } from "../../src/types";
import { ASTRO } from "./helpers";

type Json = { [key: string]: JsonValue };

const text = (key: string, label: string, required = false): Field => ({ key, label, type: "string", required, source: "schema" });
const number = (key: string, label: string): Field => ({ key, label, type: "number", required: false, source: "schema" });
const object = (key: string, label: string, fields?: Field[]): Field => ({ key, label, type: "object", required: false, source: "schema", ...(fields ? { fields } : {}) });
const CARD: BlockType = { type: "card", label: "Card", count: 1, fields: [text("title", "Title"), number("rating", "Rating")] };
const BLOCKS: BlockType[] = [
  {
    type: "hero",
    label: "Hero",
    count: 1,
    fields: [
      text("heading", "Heading", true),
      { key: "image", label: "Image", type: "image", required: false, source: "schema" },
      { key: "cta", label: "Call to action", type: "object", required: false, source: "schema", fields: [text("label", "Label"), { key: "href", label: "Link", type: "url", required: false, source: "schema" }] },
    ],
  },
  {
    type: "plan",
    label: "Plan",
    count: 1,
    fields: [
      text("name", "Name"),
      text("monthlyPrice", "Monthly price"),
      number("seats", "Seats"),
      object("offer", "Offer", [text("label", "Label"), text("price", "Price"), number("amount", "Amount")]),
      { key: "tiers", label: "Tiers", type: "list", required: false, source: "schema", of: object("tier", "Tier", [text("name", "Name"), text("price", "Price"), number("seats", "Seats")]) },
      { key: "cards", label: "Cards", type: "blocks", required: false, source: "schema", discriminator: "type", blocks: [CARD] },
      object("meta", "Details"),
    ],
  },
  { type: "grid", label: "Grid", count: 1, fields: [text("heading", "Heading"), { key: "items", label: "Items", type: "blocks", required: false, source: "schema", discriminator: "type", blocks: [CARD] }] },
];
const blocks = (key: string, label: string): Field => ({ key, label, type: "blocks", required: false, source: "schema", discriminator: "type", blocks: BLOCKS });

const detected = await detectSite(ASTRO);
const model: SiteModel = {
  ...detected,
  collections: detected.collections.map((collection) =>
    collection.id === "pages"
      ? { ...collection, fields: [text("title", "Title", true), blocks("sections", "Sections"), blocks("aside", "Aside"), { key: "sidebar", label: "Sidebar", type: "object", required: false, source: "schema", fields: [blocks("sections", "Sections")] }] }
      : collection,
  ),
};
const ctx: ValidationContext = { mediaExists: (url) => url === "/images/hero.png", routeExists: () => true };

const HERO: Json = { type: "hero", _key: "kherokey", heading: "Welcome", image: "/images/hero.png", cta: { label: "Start", href: "/start/" } };
const PLAN: Json = { type: "plan", _key: "kplankey", name: "Team", monthlyPrice: "$10", seats: 5 };
const TIERED: Json = {
  ...PLAN,
  _key: "ktiered1",
  tiers: [
    { name: "Team", price: "$10", seats: 5 },
    { name: "Solo", price: "$5", seats: 1 },
  ],
  offer: { label: "Launch", price: "$0", amount: 3 },
};
const GRID: Json = { type: "grid", _key: "kgridkey", heading: "Our work", items: [{ type: "card", _key: "kcardone", title: "One" }, { type: "card", _key: "kcardtwo", title: "Two" }] };

/** A version of `section` for `audience`, written against the section as it is. */
function version(section: Json, audience: string, fields?: Json, extra: Partial<SectionVariant> = {}): Json {
  const draft: SectionVariant = { audience, ...(fields ? { fields } : {}), writtenAgainst: "", ...extra };

  return { ...draft, writtenAgainst: sectionHash(section, overriddenPaths(draft)) } as Json;
}

function issuesOf(data: Json): ValidationIssue[] {
  return validateEntry(model, buildEntry(model, "src/content/pages/x.md", `---\n${stringify({ title: "Home", ...data })}---\n`, { mtimeMs: 0 }), ctx);
}

const rows = (issues: ValidationIssue[]) => issues.map((issue) => [issue.severity, issue.code, issue.field]);
const at = (...steps: Array<string | number>) => ["sections", 1, "_variants", ...steps];

describe("validating a section's other versions", () => {
  it("has nothing to say about a page whose versions follow every rule", () => {
    const issues = issuesOf({
      sections: [
        { ...HERO, _variants: [version(HERO, "returning", { heading: "Welcome back", cta: { label: "Pick up where you left off" } }), version(HERO, "partners", { image: "/images/hero.png" })] },
        { ...PLAN, _variants: [version(PLAN, "startups", { name: "Starter team" }), version(PLAN, "enterprise", undefined, { hidden: true })] },
      ],
    });

    expect(issues).toEqual([]);
  });

  it("flags _variants that aren't a list, on the section", () => {
    const issues = issuesOf({ sections: [HERO, { ...PLAN, _variants: "startups" }] });

    expect(rows(issues)).toEqual([["error", "variant-shape", ["sections", 1]]]);
    expect(issues[0]?.message).toBe("The _variants of Sections › 2 should be a list of versions of the section.");
  });

  it("flags a version that isn't a group of lines, and lines of the wrong kind, where they are", () => {
    const issues = issuesOf({ sections: [HERO, { ...PLAN, _variants: ["startups", { audience: "teams", fields: "Starter", hidden: false }] }] });

    expect(rows(issues)).toEqual([
      ["error", "variant-shape", at(0)],
      ["error", "variant-shape", at(1, "fields")],
      ["error", "variant-shape", at(1, "hidden")],
      ["error", "variant-shape", at(1, "writtenAgainst")],
    ]);
    expect(issues.map((issue) => issue.message)).toEqual([
      "Version 1 of Sections › 2 should be a group of lines, such as audience and fields.",
      "The fields of version 2 of Sections › 2 should be a group of lines, one for each field it changes.",
      "Version 2 of Sections › 2 has a hidden line that isn't true. Write hidden: true, or remove the line.",
      "Version 2 of Sections › 2 has no writtenAgainst text. It holds a hash of the parts of the section the version changes. See “How writtenAgainst is computed” on the docs page “What Arrange needs from a site”.",
    ]);
  });

  it("flags more than five versions, on the section, where its card shows it", () => {
    const issues = issuesOf({ sections: [HERO, { ...PLAN, _variants: ["a", "b", "c", "d", "e", "f"].map((audience) => version(PLAN, audience, { name: audience })) }] });

    expect(rows(issues)).toEqual([["error", "variant-count", ["sections", 1]]]);
    expect(issues[0]?.message).toBe("Sections › 2 has 6 other versions. A section can have at most 5.");
  });

  it("flags an audience that is missing, empty, not text, or repeated in the section", () => {
    const issues = issuesOf({ sections: [HERO, { ...PLAN, _variants: [{ writtenAgainst: "" }, { audience: "", writtenAgainst: "" }, { audience: 42, writtenAgainst: "" }, { audience: "teams", writtenAgainst: "" }, { audience: "teams", writtenAgainst: "" }] }] });

    expect(rows(issues)).toEqual([0, 1, 2, 4].map((index) => ["error", "variant-audience", at(index, "audience")]));
    expect(issues[0]?.message).toBe("Version 1 of Sections › 2 doesn't name its audience. Write one as text on its audience line.");
    expect(issues[3]?.message).toBe("Version 5 of Sections › 2 is for “teams”, like version 4. Give each version its own audience.");
  });

  it("takes audiences that differ only in case, or in spaces at the ends, for the same", () => {
    const issues = issuesOf({ sections: [HERO, { ...PLAN, _variants: ["Teams", " teams ", "TEAMS", "startups"].map((audience) => ({ audience, writtenAgainst: "" })) }] });

    expect(rows(issues)).toEqual([1, 2].map((index) => ["error", "variant-audience", at(index, "audience")]));
    expect(issues[1]?.message).toBe("Version 3 of Sections › 2 is for “TEAMS”, like version 1. Give each version its own audience.");
  });

  it("flags a field the section doesn't have, and warns about the keys a version can't change, which the merge ignores", () => {
    const issues = issuesOf({ sections: [HERO, { ...PLAN, _variants: [version(PLAN, "teams", { tagline: "For teams", type: "hero", id: "plan", _key: "kzzzzzzz", _variants: [] })] }] });

    expect(rows(issues)).toEqual([
      ["error", "variant-field", at(0, "fields", "tagline")],
      ...["type", "id", "_key", "_variants"].map((key) => ["warning", "variant-field", at(0, "fields", key)]),
    ]);
    expect(issues[0]?.message).toBe("Version 1 of Sections › 2 changes “tagline”, which isn't a field of this section.");
    expect(issues[1]?.message).toBe("Version 1 of Sections › 2 changes “type”, which a version can't change, so it is ignored.");
  });

  it("flags a number field, and a field named for a price, as a version never changes prices", () => {
    const issues = issuesOf({ sections: [HERO, { ...PLAN, _variants: [version(PLAN, "teams", { seats: 10, monthlyPrice: "$5", name: "Teams" })] }] });

    expect(rows(issues)).toEqual([
      ["error", "variant-price", at(0, "fields", "seats")],
      ["error", "variant-price", at(0, "fields", "monthlyPrice")],
    ]);
    expect(issues[0]?.message).toBe("Version 1 of Sections › 2 changes “seats”, but versions never change numbers or prices. Remove it from the version.");
  });

  it("flags a number field, or a line named for a price, at any depth of a field a version changes, at its own place", () => {
    const fields: Json = {
      offer: { label: "First month free", price: "$0", amount: 0 },
      tiers: [{ name: "Team", price: "Free" }, { name: "Solo", seats: 1 }],
      cards: [{ type: "card", title: "Rated", rating: 5 }],
      meta: { listPrice: "$9" },
    };
    const issues = issuesOf({ sections: [HERO, { ...PLAN, _variants: [version(PLAN, "teams", fields)] }] });

    expect(rows(issues)).toEqual([
      ["error", "variant-price", at(0, "fields", "offer", "price")],
      ["error", "variant-price", at(0, "fields", "offer", "amount")],
      ["error", "variant-price", at(0, "fields", "tiers", 0, "price")],
      ["error", "variant-price", at(0, "fields", "tiers", 1, "seats")],
      ["error", "variant-price", at(0, "fields", "cards", 0, "rating")],
      ["error", "variant-price", at(0, "fields", "meta", "listPrice")],
    ]);
    expect(issues[2]?.message).toBe("Version 1 of Sections › 2 changes “tiers › 1 › price”, but versions never change numbers or prices. Remove it from the version.");
  });

  it("lets a version keep a price or a number as the section has it, at the top or deeper, as when it renames a tier", () => {
    const fields: Json = {
      name: "Teams",
      monthlyPrice: "$10",
      seats: 5,
      tiers: [
        { name: "Squad", price: "$10", seats: 5 },
        { name: "Solo", price: "$5", seats: 1 },
      ],
      offer: { label: "Launch, again", price: "$0", amount: 3 },
    };
    const issues = issuesOf({ sections: [HERO, { ...TIERED, _variants: [version(TIERED, "teams", fields)] }] });

    expect(issues).toEqual([]);
  });

  it("flags a price or a number that differs from the section's own at the same place, or that the section doesn't have", () => {
    const fields: Json = {
      tiers: [
        { name: "Squad", price: "$8", seats: 5 },
        { name: "Solo", price: "$5", seats: 1 },
        { name: "Club", price: "$20" },
      ],
      offer: { label: "Launch", price: "$0", amount: 4 },
    };
    const issues = issuesOf({ sections: [HERO, { ...TIERED, _variants: [version(TIERED, "teams", fields)] }] });

    expect(rows(issues)).toEqual([
      ["error", "variant-price", at(0, "fields", "tiers", 0, "price")],
      ["error", "variant-price", at(0, "fields", "tiers", 2, "price")],
      ["error", "variant-price", at(0, "fields", "offer", "amount")],
    ]);
    expect(issues[0]?.message).toBe("Version 1 of Sections › 2 changes “tiers › 1 › price”, but versions never change numbers or prices. Remove it from the version.");
  });

  it("checks each other field of a version as the section's own, at its place in the version", () => {
    const fields = { image: "/images/missing.png", cta: "Go", heading: "" };
    const issues = issuesOf({ sections: [PLAN, { ...HERO, _variants: [version(HERO, "returning", fields)] }] });

    expect(rows(issues)).toEqual([
      ["warning", "broken-image", at(0, "fields", "image")],
      ["error", "type", at(0, "fields", "cta")],
      ["error", "required", at(0, "fields", "heading")],
    ]);
    expect(issues[0]?.message).toBe("“Sections › 2 (Hero) › Version 1 › Image” uses /images/missing.png, which isn't in the site's media folders.");
  });

  it("takes nothing a version holds for a section, so a version that copies the section's own nested sections clashes with nothing", () => {
    const items = [{ type: "card", _key: "kcardone", title: "One, again" }, { type: "card", _key: "kcardtwo", title: "Two" }];
    const issues = issuesOf({ sections: [HERO, { ...GRID, _variants: [version(GRID, "returning", { items })] }] });

    expect(issues).toEqual([]);
  });

  it("applies no _key or _variants rule inside a version, and still checks its nested sections as content", () => {
    const items: Json[] = [
      { type: "card", _key: "", title: "An empty _key" },
      { type: "card", title: "Versions and no _key", _variants: [{ audience: "a", fields: { title: "A" }, writtenAgainst: "" }] },
      { type: "card", _key: "kcardthr", title: "Versions that aren't a list", _variants: "teams" },
      { type: "card", _key: "kherokey", title: "The hero's _key" },
      { type: "card", _key: "kcardfiv", title: "A price in its versions", _variants: [{ audience: "a", fields: { price: "$1" }, writtenAgainst: "" }] },
      { type: "banner", title: "A type the site doesn't define" },
    ];
    const issues = issuesOf({ sections: [HERO, { ...GRID, _variants: [version(GRID, "returning", { items })] }, { ...PLAN, _key: "kcardthr" }] });

    expect(rows(issues)).toEqual([["error", "unknown-block", at(0, "fields", "items", 5)]]);
  });

  it("flags a hidden version of the first section of a top-level list, and of no other", () => {
    const hidden = (section: Json, key: string) => ({ ...section, _key: key, _variants: [version(section, "returning", undefined, { hidden: true })] });
    const issues = issuesOf({
      sections: [hidden(HERO, "kaaaaaaa"), hidden(PLAN, "kbbbbbbb")],
      aside: [hidden(PLAN, "kccccccc")],
      sidebar: { sections: [hidden(HERO, "kddddddd")] },
    });

    expect(rows(issues)).toEqual([
      ["error", "variant-hidden-first", ["sections", 0, "_variants", 0, "hidden"]],
      ["error", "variant-hidden-first", ["aside", 0, "_variants", 0, "hidden"]],
    ]);
    expect(issues[0]?.message).toBe("The first section holds the page's heading, so it can't be hidden. Version 1 of Sections › 1 hides it.");
  });

  it("warns when the section changed, in what a version replaces, since the version was written", () => {
    const returning = version(HERO, "returning", { heading: "Welcome back" });
    const issues = issuesOf({ sections: [PLAN, { ...HERO, heading: "Hello", _variants: [returning, version(HERO, "partners", { image: "/images/hero.png" })] }] });

    expect(rows(issues)).toEqual([["warning", "variant-stale", at(0)]]);
    expect(issues[0]?.message).toBe("Original changed, check this. Sections › 2 changed in what its version for “returning” replaces, since that version was written.");
  });

  it("flags a _key repeated in another list of the entry, naming the first holder", () => {
    const issues = issuesOf({ sections: [HERO, PLAN], aside: [{ ...PLAN, _key: "kherokey" }], sidebar: { sections: [{ ...HERO, _key: "kplankey" }] } });

    expect(rows(issues)).toEqual([
      ["error", "duplicate-key", ["aside", 0]],
      ["error", "duplicate-key", ["sidebar", "sections", 0]],
    ]);
    expect(issues.map((issue) => issue.message)).toEqual([
      "Aside › 1 has the same _key as Sections › 1. Change one of them in the file so each section has its own.",
      "Sidebar › Sections › 1 has the same _key as Sections › 2. Change one of them in the file so each section has its own.",
    ]);
  });
});
