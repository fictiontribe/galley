/**
 * The content index and a section's reserved keys: `_key` values are never
 * text, and text in a section's other versions (`_variants`) is found by
 * search but never by click to edit, since the page shows the section's own.
 */
import { describe, expect, it } from "vitest";

import { buildContentIndex, detectSite } from "../../src/content/index";
import { ASTRO } from "./helpers";

const ABOUT = "src/content/pages/about.md";
const model = await detectSite(ASTRO);
const index = await buildContentIndex(ASTRO, model);

index.update(
  ABOUT,
  [
    "---",
    "title: About the lantern",
    "sections:",
    "  - type: hero",
    "    _key: kqvwxyzh",
    "    heading: A small light with a long history",
    "    _variants:",
    "      - audience: returning",
    "        fields:",
    "          heading: Welcome back to the north pier",
    "        writtenAgainst: abc123",
    "  - type: cta",
    "    _key: kmnprstu",
    "    label: Join the keepers",
    "    link: /contact/",
    "    _variants:",
    "      - audience: members",
    "        fields:",
    "          label: Join the keepers",
    "---",
    "",
    "The lantern has hung on the north pier since 1898.",
    "",
  ].join("\n")
);

describe("section keys in the content index", () => {
  it("never offers a _key value as text to edit or find", () => {
    expect(index.resolve({ urlPath: "/about/", text: "kmnprstu" })).toMatchObject({ status: "none", reasonCode: "not-content" });
    expect(index.search("kmnprstu")).toEqual([]);
  });

  it("doesn't count a version's copy as text on the page", () => {
    expect(index.resolve({ urlPath: "/about/", text: "Join the keepers" })).toMatchObject({ status: "unique", matches: [{ path: ABOUT, location: { field: ["sections", 1, "label"] } }] });
    expect(index.resolve({ urlPath: "/about/", text: "Welcome back to the north pier" })).toMatchObject({ status: "none" });
  });

  it("still finds a phrase that only a version holds", () => {
    const hits = index.search("Welcome back to the north pier");

    expect(hits.map((hit) => [hit.path, hit.location.kind === "field" ? hit.location.field : null])).toEqual([[ABOUT, ["sections", 0, "_variants", 0, "fields", "heading"]]]);
  });
});
