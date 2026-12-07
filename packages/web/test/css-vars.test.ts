/** The undefined-CSS-variable check (scripts/check-css-vars.mjs) on small probes. */
import { describe, expect, it } from "vitest";

interface CheckCssVars {
  stripComments: (text: string, path: string) => string;
  undefinedVars: (checked: { path: string; text: string }[], definers?: { path: string; text: string }[]) => string[];
}
const script = new URL("../scripts/check-css-vars.mjs", import.meta.url).href;
const { stripComments, undefinedVars } = (await import(script)) as CheckCssVars;
const scan = (path: string, text: string) => undefinedVars([{ path, text: stripComments(text, path) }]);

describe("the CSS variable check", () => {
  it("reads past a file picker's image/* instead of taking it for a comment", () => {
    const tsx = `<input type="file" accept="image/*" />\n<div style={{ color: "var(--nope)" }} />\n/* a comment: var(--commented) */`;
    expect(scan("Upload.tsx", tsx)).toEqual(["Upload.tsx:2  var(--nope)"]);
  });

  it("passes a name defined in CSS or set from code, and fails one defined nowhere even with a fallback", () => {
    const css = `:root { --gap: 8px; }\n.a { gap: var(--gap); padding: var(--space-2-5, 10px); color: var(--set-inline); }`;
    const tsx = `const style = { "--set-inline": "red" };`;
    expect(undefinedVars([{ path: "a.css", text: css }, { path: "a.tsx", text: tsx }])).toEqual(["a.css:2  var(--space-2-5)"]);
  });
});
