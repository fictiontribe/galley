/**
 * A site keeps sections' `_key` and `_variants` by declaring them on its
 * section types: an Astro schema drops the keys it doesn't name. The model
 * keeps that declaration, for validation and the adapters. What the editor
 * is handed, the site's detail and an entry's fields, leaves both out.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Field } from "../../src/types";
import { cleanupAll, disposeAll, HOME, makeSite, openSite } from "./helpers";

afterEach(async () => {
  await disposeAll();
  cleanupAll();
});

const CONFIG = "src/content.config.ts";
const HERO = '  type: z.literal("hero"),\n';

/** The hero's fields in the pages collection's sections. */
function heroFields(fields: Field[]): string[] {
  const sections = fields.find((field) => field.key === "sections");

  return sections?.blocks?.find((block) => block.type === "hero")?.fields.map((field) => field.key) ?? [];
}

describe("declared section keys", () => {
  it("stay in the model, and out of what the editor is handed", async () => {
    const root = makeSite();
    const schema = readFileSync(join(root, CONFIG), "utf8");

    expect(schema).toContain(HERO);
    writeFileSync(join(root, CONFIG), schema.replace(HERO, `${HERO}  _key: z.string().optional(),\n  _variants: z.array(z.object({ audience: z.string() }).passthrough()).optional(),\n`));
    const { site } = await openSite(root);
    const pages = (model: { collections: Array<{ id: string; fields: Field[] }> }) => model.collections.find((collection) => collection.id === "pages")?.fields ?? [];

    expect(heroFields(pages(await site.model())).slice(0, 2)).toEqual(["_key", "_variants"]);
    const shown = heroFields(pages((await site.detail()).model));
    const entry = heroFields((await site.readEntry(HOME)).fields);

    expect(shown).toContain("heading");
    expect(shown.filter((key) => key.startsWith("_"))).toEqual([]);
    expect(entry).toEqual(shown);
  });
});
