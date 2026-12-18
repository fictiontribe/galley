// Vendored from @galleycms/astro 0.5.6 by scripts/vendor.mjs. Don't edit: run the script again to update.
// @ts-check
// The build's list of sections with other versions: dist/_galley/variants.json,
// so a host can tell which pages have versions, and for which audiences,
// without reading every page. <Variants> (components/Variants.astro) writes
// each section's versions into one inert template after it; this reads the
// built pages back.
//
//   { "v": 1, "pages": { "/pricing/": [{ "section": "hero", "audiences": ["returning", "partners"] }] } }
//
// Pages are keyed by their address, base included, and audiences are in the
// order the versions are listed, which is the order a host tries them in.
// The file is written only when some page has versions. A section is left
// out, with a build note naming page and key, when a host couldn't swap it
// safely: no section on the page carries the key, or more than one does. A
// version is left out, with a note naming its audience too, when it isn't
// hidden and its template holds no element: its component rendered nothing,
// so a host would have nothing to swap in. A hidden version's template is
// empty by design, and it stays.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HIDDEN_ATTRIBUTE, SECTION_ATTRIBUTE, VARIANT_ATTRIBUTE, VARIANTS_ATTRIBUTE, VARIANTS_INDEX } from "./personalization.js";
import { findAll, parseHtml } from "./visibility/html.js";
import { htmlFiles, pagePath, siteAddress } from "./visibility/integration.js";

/** @typedef {import("./kit").VariantsIndex} VariantsIndex */
/** @typedef {VariantsIndex["pages"][string][number]} PageSection */

/**
 * The sections of one built page that have versions, in page order, and a
 * note for each set of versions, or single version, a host couldn't use.
 *
 * @param {string} html
 * @param {string} path  The page's address, for the notes.
 * @returns {{ sections: PageSection[]; notes: string[] }}
 */
export function pageVariants(html, path) {
  /** @type {PageSection[]} */
  const sections = [];
  /** @type {string[]} */
  const notes = [];

  if (!html.includes(VARIANT_ATTRIBUTE)) return { sections, notes };
  const page = parseHtml(html);
  // Neither search looks inside a template, so a section's versions never count as sections of the page.
  const sets = findAll(page, (el) => el.name === "template" && VARIANTS_ATTRIBUTE in el.attrs);
  const roots = countBy(findAll(page, (el) => SECTION_ATTRIBUTE in el.attrs), SECTION_ATTRIBUTE);
  const setsOf = countBy(sets, VARIANTS_ATTRIBUTE);
  /** @type {Set<string>} */
  const noted = new Set();

  for (const set of sets) {
    const key = set.attrs[VARIANTS_ATTRIBUTE] ?? "";
    const found = roots.get(key) ?? 0;

    if (found !== 1 || setsOf.get(key) !== 1) {
      const why = found === 0 ? `No section on the page has ${SECTION_ATTRIBUTE}="${key}".` : "More than one section on the page has that key.";

      if (!noted.has(key)) notes.push(`${path}: the versions of section “${key}” were left out of ${VARIANTS_INDEX}. ${why} A host shows the page as it is there.`);
      noted.add(key);
      continue;
    }
    /** @type {string[]} */
    const audiences = [];

    for (const version of set.children) {
      if (version.type !== "element" || version.name !== "template" || !(VARIANT_ATTRIBUTE in version.attrs)) continue;
      const audience = version.attrs[VARIANT_ATTRIBUTE] ?? "";

      if (HIDDEN_ATTRIBUTE in version.attrs || version.children.some((child) => child.type === "element")) audiences.push(audience);
      else notes.push(`${path}: the “${audience}” version of section “${key}” was left out of ${VARIANTS_INDEX}. The section's component rendered nothing for it, so a host shows that audience the section as it is. Check that the version's fields name things the site has.`);
    }
    if (audiences.length > 0) sections.push({ section: key, audiences });
  }
  return { sections, notes };
}

/** How many of `elements` carry each value of `attribute`. */
function countBy(/** @type {import("./visibility/html.js").Element[]} */ elements, /** @type {string} */ attribute) {
  /** @type {Map<string, number>} */
  const counts = new Map();

  for (const el of elements) {
    const value = el.attrs[attribute] ?? "";

    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

/**
 * Reads every built page under `dir` and writes `_galley/variants.json` when
 * some page has versions.
 *
 * @param {{ dir: string; base: string }} input  `base` without its trailing slash, as pagePath takes it.
 * @returns {{ index: VariantsIndex | null; notes: string[]; summary: string }}
 */
export function writeVariantsIndex({ dir, base }) {
  /** @type {VariantsIndex} */
  const index = { v: 1, pages: {} };
  /** @type {string[]} */
  const notes = [];
  let sections = 0;

  for (const name of htmlFiles(dir)) {
    const path = pagePath(name, base);
    const page = pageVariants(readFileSync(join(dir, name), "utf8"), path);

    notes.push(...page.notes);
    if (page.sections.length === 0) continue;
    index.pages[path] = page.sections;
    sections += page.sections.length;
  }
  const pages = Object.keys(index.pages).length;

  if (pages === 0) return { index: null, notes, summary: "" };
  const target = join(dir, ...VARIANTS_INDEX.split("/"));

  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(index)}\n`);
  return { index, notes, summary: `variants: ${sections} ${sections === 1 ? "section" : "sections"} with other versions on ${pages} ${pages === 1 ? "page" : "pages"} · ${VARIANTS_INDEX}` };
}

/**
 * The build step that writes the index. Its own hooks, so turning the
 * agent-readable output off leaves it on.
 *
 * @returns {Record<string, (options: any) => void>}
 */
export function variantsHooks() {
  let base = "";

  return {
    "astro:config:done": ({ config }) => {
      ({ base } = siteAddress(config));
    },
    "astro:build:done": ({ dir, logger }) => {
      const result = writeVariantsIndex({ dir: fileURLToPath(dir), base });

      if (result.summary) logger.info(result.summary);
      for (const note of result.notes) logger.warn(note);
    },
  };
}
