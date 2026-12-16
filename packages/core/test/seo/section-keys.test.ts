/**
 * The SEO reading of a page and a section's reserved keys: a `_key` is not
 * text, and a section's other versions (`_variants`) are not what the page
 * shows, so neither counts toward its headings or its words.
 */
import { describe, expect, it } from "vitest";

import { buildEntry, detectSite } from "../../src/content/index";
import { readContentPage } from "../../src/seo/content";
import { ASTRO } from "../content/helpers";

const model = await detectSite(ASTRO);
const pages = model.collections.find((collection) => collection.id === "pages")!;
const raw = [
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
  "          text: Members get the winter tide tables first.",
  "        writtenAgainst: abc123",
  "---",
  "",
  "The lantern has hung on the north pier since 1898.",
  "",
].join("\n");
const page = readContentPage(buildEntry(model, "src/content/pages/about.md", raw, { mtimeMs: 0 }), pages);

describe("section keys in the SEO reading", () => {
  it("takes no heading from a section's other versions", () => {
    expect(page.headings.map((heading) => heading.text)).toEqual(["A small light with a long history"]);
  });

  it("counts neither a version's copy nor a _key as the page's text", () => {
    expect(page.text).toContain("A small light with a long history");
    expect(page.text).not.toMatch(/Welcome back|winter tide|kqvwxyzh|returning|abc123/);
  });
});
