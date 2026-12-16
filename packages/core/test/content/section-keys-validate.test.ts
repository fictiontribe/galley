/**
 * Validation of a section's `_key`: text, unique in the entry, and there
 * when the section has other versions, so a page that breaks any of these is
 * flagged where a person can fix it.
 */
import { describe, expect, it } from "vitest";

import { buildContentIndex, buildEntry, detectSite, validateEntry } from "../../src/content/index";
import type { ValidationContext } from "../../src/content/index";
import { ASTRO } from "./helpers";

const model = await detectSite(ASTRO);
const index = await buildContentIndex(ASTRO, model);
const ctx: ValidationContext = { mediaExists: () => true, routeExists: (url) => index.routeExists(url) };

function issuesFor(sections: string[]) {
  const raw = ["---", "title: About", "sections:", ...sections, "---", ""].join("\n");

  return validateEntry(model, buildEntry(model, "src/content/pages/x.md", raw, { mtimeMs: 0 }), ctx).filter((issue) => issue.code !== "required");
}

describe("section keys in validation", () => {
  it("gives a repeated _key one error, on the later section", () => {
    const issues = issuesFor([
      "  - type: cta\n    _key: kaaaaaaa\n    label: One\n    link: /contact/",
      "  - type: cta\n    _key: kbbbbbbb\n    label: Two\n    link: /contact/",
      "  - type: cta\n    _key: kaaaaaaa\n    label: Three\n    link: /contact/",
    ]);

    expect(issues.map((issue) => [issue.severity, issue.code, issue.field])).toEqual([["error", "duplicate-key", ["sections", 2]]]);
    expect(issues[0]?.message).toBe("Sections › 3 has the same _key as Sections › 1. Change one of them in the file so each section has its own.");
  });

  it("checks a section whose type the site doesn't define as well", () => {
    const issues = issuesFor(["  - type: cta\n    _key: kaaaaaaa\n    label: One", "  - type: carousel\n    _key: kaaaaaaa"]);

    expect(issues.map((issue) => [issue.code, issue.field])).toEqual([
      ["duplicate-key", ["sections", 1]],
      ["unknown-block", ["sections", 1]],
    ]);
  });

  it("flags a _key that isn't text, or is empty", () => {
    const issues = issuesFor(["  - type: cta\n    _key: 12345\n    label: One", "  - type: cta\n    _key: ''\n    label: Two"]);

    expect(issues.map((issue) => [issue.severity, issue.code, issue.field])).toEqual([
      ["error", "type", ["sections", 0, "_key"]],
      ["error", "type", ["sections", 1, "_key"]],
    ]);
  });

  it("flags a section with other versions and no _key, on the section", () => {
    const issues = issuesFor([
      "  - type: cta\n    label: One\n    _variants:\n      - audience: returning\n        fields:\n          label: Welcome back\n        writtenAgainst: 49a9fb4163be7c53",
      "  - type: cta\n    label: Two\n    _variants: []",
    ]);

    expect(issues.map((issue) => [issue.severity, issue.code, issue.field])).toEqual([["error", "missing-key", ["sections", 0]]]);
    expect(issues[0]?.message).toBe("Sections › 1 has other versions (_variants) but no _key. Add a _key such as k7mq2xab in the file, or remove its _variants.");
  });

  it("has nothing to say about unique keys, or sections without one", () => {
    expect(issuesFor(["  - type: cta\n    _key: kaaaaaaa\n    label: One", "  - type: cta\n    label: Two", "  - type: cta\n    _key: kbbbbbbb\n    label: Three"])).toEqual([]);
  });
});
