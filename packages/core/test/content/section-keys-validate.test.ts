/**
 * Validation of a section's `_key`: text, and unique within its list, so a
 * page that breaks either is flagged where a person can fix it.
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

  it("has nothing to say about unique keys, or sections without one", () => {
    expect(issuesFor(["  - type: cta\n    _key: kaaaaaaa\n    label: One", "  - type: cta\n    label: Two", "  - type: cta\n    _key: kbbbbbbb\n    label: Three"])).toEqual([]);
  });
});
