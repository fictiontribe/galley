/**
 * A site whose schema declares `_key` and `_variants` on its section types
 * (an Astro schema drops the keys it doesn't name) gets neither as a field in
 * the editor: a folded card is named by the section's own words, a palette
 * card lists the section's own fields, and a new section starts with neither.
 */
import { describe, expect, it } from "vitest";
import { buildEntry, detectSite, labelForKey } from "@galley/core/content";
import type { Field, JsonValue } from "@galley/core/types";
import { fieldSummary } from "@/features/builder/model";
import { newSection } from "@/features/content/form/scaffold";
import { blockTypeOf, itemSummary } from "@/features/content/form/summary";

const STARTER = new URL("../../../../starters/astro-starter/", import.meta.url).pathname;
const schema = (key: string, type: Field["type"], extra: Partial<Field> = {}): Field => ({ key, label: labelForKey(key), type, required: false, source: "schema", ...extra });
const DECLARED = [schema("_key", "string"), schema("_variants", "list", { of: schema("item", "object", { fields: [schema("audience", "string")] }) })];
const VERSIONS = [{ audience: "returning", fields: { heading: "Welcome back" } }];

/** The starter as core reads it when each section type declares both keys first, as a schema would, and the hero's example in the site's settings carries them. */
const detected = await detectSite(STARTER);
const model = {
  ...detected,
  collections: detected.collections.map((collection) => ({
    ...collection,
    fields: collection.fields.map((field) => ({
      ...field,
      blocks: field.blocks?.map((block) => ({
        ...block,
        fields: [...DECLARED, ...block.fields],
        ...(block.type === "hero" ? { example: { type: "hero", _key: "about-hero", heading: "An example", _variants: VERSIONS }, exampleDeclared: true } : {}),
      })),
    })),
  })),
};
const SECTIONS: JsonValue[] = [
  { type: "hero", _key: "about-hero", heading: "An architecture studio", _variants: VERSIONS },
  { type: "rich-text", _key: "k7mq2xab", text: "Lowfield began in 2013 at a kitchen table." },
];
const raw = `---\ntitle: About\nsections: ${JSON.stringify(SECTIONS)}\n---\n`;
const sections = buildEntry(model, "src/content/pages/about.md", raw, { mtimeMs: 0 }).fields.find((field) => field.key === "sections")!;

describe("a site that declares section keys, in the editor", () => {
  it("names a folded section by its own words, not its _key", () => {
    expect(itemSummary(SECTIONS[1], blockTypeOf(SECTIONS[1], sections)?.fields)).toBe("Lowfield began in 2013 at a kitchen table.");
  });

  it("lists a section type's own fields on its palette card", () => {
    const hero = sections.blocks!.find((block) => block.type === "hero")!;

    expect(fieldSummary(hero)).not.toMatch(/Key|Variants/);
  });

  it("starts a new section with neither key", () => {
    const hero = sections.blocks!.find((block) => block.type === "hero")!;
    const { value, borrowed } = newSection(hero, "type", { siblings: SECTIONS, index: 2, entryPath: "src/content/pages/about.md" });

    expect(value).not.toHaveProperty("_key");
    expect(value).not.toHaveProperty("_variants");
    expect(borrowed.map((item) => item.path[0])).not.toContain("_key");
  });
});
