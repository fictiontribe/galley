/**
 * The SEO reading of a page and a section's reserved keys: a `_key` is not
 * text, and a section's other versions (`_variants`) are not what the page
 * shows, so neither counts toward its headings or its words. A version's
 * images and links are still checked: a visitor may see them.
 */
import { describe, expect, it } from "vitest";

import { buildEntry, detectSite } from "../../src/content/index";
import { imageChecks } from "../../src/seo/content-checks";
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
  "    image: /images/pier.jpg",
  "    imageAlt: The north pier at dusk",
  "    _variants:",
  "      - audience: returning",
  "        fields:",
  "          heading: Welcome back to the north pier",
  "          text: Members get the winter tide tables first.",
  "          image: /images/winter-pier.jpg",
  "          imageAlt: ''",
  "          cta:",
  "            label: See the tables",
  "            link: /members/",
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
    expect(page.text).not.toMatch(/Welcome back|winter tide|See the tables|kqvwxyzh|returning|abc123/);
  });

  it("checks a version's images and links, at their place in the version", () => {
    const version = ["sections", 0, "_variants", 0, "fields"];

    expect(page.images.map((image) => [image.src, image.alt, image.altField])).toEqual([
      ["/images/pier.jpg", "The north pier at dusk", ["sections", 0, "imageAlt"]],
      ["/images/winter-pier.jpg", "", [...version, "imageAlt"]],
    ]);
    expect(imageChecks(page).map((finding) => [finding.code, finding.field])).toEqual([["image-alt-missing", [...version, "imageAlt"]]]);
    expect(page.links.map((link) => [link.href, link.text, link.field])).toEqual([["/members/", "See the tables", [...version, "cta", "link"]]]);
  });
});
