// @vitest-environment happy-dom
// Each starter keeps one gap between two sections of the same tone with an
// adjacent sibling rule. A section's other versions (a template) and the
// forms script after them can sit between two sections, and once a host has
// picked a version or taken the section out, the script alone. The rule
// matches across each of them, and across nothing else. (happy-dom doesn't
// match a combinator inside :is(), so the rules are written without one.)
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// happy-dom brings its own URL, so the path is joined by hand.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const starters = readdirSync(join(ROOT, "starters")).filter((name) => name.startsWith("astro-"));
const TEMPLATE = '<template data-galley-variants-of="k"><template data-galley-variant="returning"></template></template>';
const SCRIPT = '<script type="module" src="/_astro/FormsScript.js"></script>';

/** The starter's same-tone rule: its selectors, and the compound selector of each tone. */
function sameToneRule(starter: string) {
  const css = readFileSync(join(ROOT, "starters", starter, "src/styles/global.css"), "utf8");
  const at = css.indexOf("template[data-galley-variants-of]");
  const selector = css.slice(css.lastIndexOf("*/", at) + 2, css.indexOf("{", at)).trim();
  const tones = selector
    .split(/,\n/)
    .map((line) => /^(\S+) \+ \1$/.exec(line.trim())?.[1])
    .filter((tone): tone is string => Boolean(tone));

  return { selector, tones };
}

/** A section element for a compound selector such as `.section.tone-inverse:not(.campaign)`. */
const section = (tone: string, extra = "") => `<section class="${tone.replace(/:not\([^)]*\)/g, "").split(".").filter(Boolean).join(" ")}"${extra}></section>`;

/** `html` in a <main>, parsed where its scripts don't load. */
function page(html: string): Element {
  const holder = document.createElement("template");

  holder.innerHTML = `<main>${html}</main>`;
  return holder.content.firstElementChild!;
}

/** Whether the last section in `html` gets the single gap. */
const joined = (selector: string, html: string) => page(html).lastElementChild!.matches(selector);

describe.each(starters)("%s: one gap between two sections of the same tone", (starter) => {
  const { selector, tones } = sameToneRule(starter);

  it("has a same-tone rule for two tones or more", () => {
    expect(tones.length).toBeGreaterThanOrEqual(2);
  });

  it.each(tones)("%s: across nothing, the versions, the versions and the forms script, or the script alone", (tone) => {
    const s = section(tone);

    expect(joined(selector, s + s)).toBe(true);
    expect(joined(selector, s + TEMPLATE + s)).toBe(true);
    expect(joined(selector, s + SCRIPT + s)).toBe(true);
    expect(joined(selector, s + TEMPLATE + SCRIPT + s)).toBe(true);
  });

  it.each(tones)("%s: still one gap after a host picks a version, or hides the section", (tone) => {
    const html = section(tone) + section(tone, ' data-galley-section="k"') + TEMPLATE + SCRIPT + section(tone);
    // Picks a version: its root takes the section's place, and the templates go.
    const picked = page(html);

    picked.querySelector("[data-galley-section]")!.replaceWith(page(section(tone)).firstElementChild!);
    picked.querySelector("template[data-galley-variants-of]")!.remove();
    expect(picked.innerHTML).toBe(section(tone) + section(tone) + SCRIPT + section(tone));
    expect(picked.lastElementChild!.matches(selector)).toBe(true);
    // Hides the section: the section and the templates go, the script stays.
    const hidden = page(html);

    hidden.querySelector("[data-galley-section]")!.remove();
    hidden.querySelector("template[data-galley-variants-of]")!.remove();
    expect(hidden.innerHTML).toBe(section(tone) + SCRIPT + section(tone));
    expect(hidden.lastElementChild!.matches(selector)).toBe(true);
  });

  it.each(tones)("%s: not across anything else, nor between two tones", (tone) => {
    const other = tones.find((candidate) => candidate !== tone)!;

    expect(joined(selector, section(tone) + "<div></div>" + section(tone))).toBe(false);
    expect(joined(selector, section(tone) + "<template></template>" + section(tone))).toBe(false);
    expect(joined(selector, section(tone) + TEMPLATE + SCRIPT + section(other))).toBe(false);
    expect(joined(selector, section(other) + SCRIPT + section(tone))).toBe(false);
  });
});
