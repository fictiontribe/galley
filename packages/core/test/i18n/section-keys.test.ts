/**
 * Translation and a section's reserved keys: a `_key` is an id, never sent
 * to a translator, and a section's other versions (`_variants`) are left out.
 */
import { describe, expect, it } from "vitest";

import { extractTranslatableSegments } from "../../src/i18n";
import type { Field } from "../../src/types";

const fields: Field[] = [
  { key: "title", label: "Title", type: "string", required: true, source: "schema" },
  {
    key: "sections",
    label: "Sections",
    type: "blocks",
    required: false,
    source: "schema",
    discriminator: "type",
    blocks: [{ type: "hero", label: "Hero", count: 1, fields: [{ key: "heading", label: "Heading", type: "string", required: false, source: "schema" }] }],
  },
];

describe("section keys in translation", () => {
  it("extracts neither a _key nor a section's other versions", () => {
    const { segments } = extractTranslatableSegments({
      fields,
      body: null,
      data: {
        title: "About the lantern",
        sections: [
          {
            type: "hero",
            _key: "kqvwxyzh",
            heading: "A small light with a long history",
            _variants: [{ audience: "returning", fields: { heading: "Welcome back to the north pier" }, writtenAgainst: "abc123" }],
          },
        ],
      },
    });

    expect(segments.map((segment) => [segment.fieldPath, segment.text])).toEqual([
      [["title"], "About the lantern"],
      [["sections", 0, "heading"], "A small light with a long history"],
    ]);
  });

  it("extracts neither from a plain list of objects, at any depth", () => {
    const section = (heading: string) => ({
      type: "hero",
      _key: "kqvwxyzh",
      heading,
      _variants: [{ audience: "returning", fields: { heading: "Welcome back to the north pier" }, writtenAgainst: "abc123" }],
    });
    const { segments } = extractTranslatableSegments({
      fields: [],
      body: null,
      data: { sections: [section("A small light with a long history")], page: { rows: [{ cells: [section("Kept on the harbour wall")] }] } },
    });

    expect(segments.map((segment) => [segment.fieldPath, segment.text])).toEqual([
      [["sections", 0, "heading"], "A small light with a long history"],
      [["page", "rows", 0, "cells", 0, "heading"], "Kept on the harbour wall"],
    ]);
  });
});
