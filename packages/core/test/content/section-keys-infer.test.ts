/**
 * Inference and samples never take a section's reserved keys (`_key`,
 * `_variants`) for fields, at any depth.
 */
import { describe, expect, it } from "vitest";

import { inferFields } from "../../src/content/index";
import { withBlockSamples } from "../../src/content/schema/samples";
import type { Field, JsonValue } from "../../src/types";

const keyed: { [key: string]: JsonValue } = {
  sections: [
    {
      type: "grid",
      _key: "kaaaaaaa",
      heading: "Features",
      _variants: [{ audience: "returning", fields: { heading: "Welcome back" }, writtenAgainst: "abc123" }],
      cards: [
        { type: "card", _key: "kbbbbbbb", label: "One" },
        { type: "card", _key: "kccccccc", label: "Two", _variants: [{ audience: "returning", fields: { label: "Again" } }] },
      ],
    },
    { type: "hero", heading: "Hello" },
  ],
};
const plain: { [key: string]: JsonValue } = { sections: [{ type: "grid", heading: "More", cards: [{ type: "card", label: "Three" }] }] };

/** Every key anywhere inside a value. */
function keysIn(value: JsonValue | undefined, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => keysIn(item, out));
  else if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      out.add(key);
      keysIn(item, out);
    }
  }
  return out;
}

/** Every field key anywhere in a field tree, sections' fields and examples included. */
function fieldKeys(fields: Field[] | undefined, out = new Set<string>()): Set<string> {
  for (const field of fields ?? []) {
    out.add(field.key);
    fieldKeys(field.fields, out);
    if (field.of) fieldKeys([field.of], out);
    for (const block of field.blocks ?? []) {
      fieldKeys(block.fields, out);
      keysIn(block.example, out);
    }
  }
  return out;
}

describe("section keys in inference", () => {
  const fields = inferFields([keyed, plain]);
  const sections = fields.find((field) => field.key === "sections")!;
  const grid = sections.blocks!.find((block) => block.type === "grid")!;

  it("infers no field for _key or _variants, at any depth", () => {
    expect(sections.type).toBe("blocks");
    expect(grid.fields.map((field) => field.key)).toEqual(["heading", "cards"]);
    expect([...fieldKeys(fields)].filter((key) => key === "_key" || key === "_variants")).toEqual([]);
  });

  it("gives an example without them, its discriminator kept", () => {
    expect(grid.example).toEqual({ type: "grid", heading: "Features", cards: [{ type: "card", label: "One" }, { type: "card", label: "Two" }] });
  });

  it("counts every instance as before", () => {
    expect(grid.count).toBe(2);
  });
});

describe("section keys in samples", () => {
  it("gives samples without them, at any depth", () => {
    const [withSamples] = withBlockSamples(inferFields([keyed, plain]), [
      { path: "src/content/pages/a.md", data: keyed },
      { path: "src/content/pages/b.md", data: plain },
    ]);
    const samples = withSamples!.blocks!.find((block) => block.type === "grid")!.samples!;

    expect(samples.map((sample) => sample.path)).toEqual(["src/content/pages/a.md", "src/content/pages/b.md"]);
    expect(samples[0]!.value).toEqual({ type: "grid", heading: "Features", cards: [{ type: "card", label: "One" }, { type: "card", label: "Two" }] });
    expect(samples.flatMap((sample) => [...keysIn(sample.value)]).filter((key) => key === "_key" || key === "_variants")).toEqual([]);
  });
});
