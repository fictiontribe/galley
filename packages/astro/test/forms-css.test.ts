// The form CSS is on every page that can show a form, so each of its rules
// must stay off a form rendered `unstyled`, without raising specificity.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = ".galley-form:where(:not([data-galley-unstyled]))";
const INSIDE = ":where(.galley-form:not([data-galley-unstyled])) ";

/** Every selector in a stylesheet, at-rule preludes left out. */
function selectors(css: string): string[] {
  const preludes = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]+)\{/g)].map((match) => match[1]!.trim());

  return preludes.filter((prelude) => !prelude.startsWith("@")).flatMap((prelude) => prelude.split(/,(?![^(]*\))/).map((selector) => selector.trim()));
}

describe("forms.css", () => {
  const css = readFileSync(new URL("../src/forms/forms.css", import.meta.url), "utf8");

  it("applies no rule to a form rendered unstyled", () => {
    const all = selectors(css);
    const loose = all.filter((selector) => !selector.startsWith(ROOT) && !selector.startsWith(INSIDE));

    expect(all.length).toBeGreaterThan(60);
    expect(loose).toEqual([]);
  });
});
