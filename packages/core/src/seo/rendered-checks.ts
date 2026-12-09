/**
 * Checks over the rendered pages: what visitors and crawlers are actually
 * sent. They run only on a preview or build that already exists, over a
 * stated sample, and report evidence straight from the HTML.
 */
import { speak } from "../messages/language";
import { say } from "../messages/said";
import type { MediaItem } from "../types";
import { labelText, type ContentPage } from "./content";
import { estimatedWidth, FOR_IMAGE, HOME_KEPT_OUT, leadImageFix, LIKELY_SHOWN, MENU_PAGE_KEPT_OUT, REMOVE_REPEATED_NAME, SET_FIELD, TITLE_WIDTH_REASONING, withoutBrand } from "./content-checks";
import { finding } from "./finding";
import { pathKey } from "./files";
import { jsonLdNodes, typesOf, type PageFacts } from "./html";
import { cut, DISPLAY, fitWidth, textWidth, wordCount } from "./text";
import type { Finding } from "./types";

export interface RenderedPage {
  urlPath: string;
  status: number;
  facts: PageFacts;
  page: ContentPage | null;
}

export const PLACEHOLDER_HOST = /(^|\.)(example\.(com|org|net)|localhost|127\.0\.0\.1)$/i;
const FILE_NAME_ALT = /\.(png|jpe?g|gif|webp|avif|svg)$/i;
const BARE_ALT = /^(image|picture|photo|graphic|img|spacer)$/i;

function where(rendered: RenderedPage) {
  const page = rendered.page;

  return page
    ? { path: page.path, url: page.url, ...(page.title ? { pageTitle: page.title.value } : {}), rendered: true }
    : { url: rendered.urlPath, ...(rendered.facts.title ? { pageTitle: rendered.facts.title } : {}), rendered: true };
}

export function robotsMeta(facts: PageFacts): string {
  return `${facts.metas.get("robots") ?? ""} ${facts.metas.get("googlebot") ?? ""}`.toLowerCase();
}

export function isNoindex(facts: PageFacts): boolean {
  return /noindex|\bnone\b/.test(robotsMeta(facts));
}

/** The site's own name as the page declares it (og:site_name), else the app's name for the site. */
export function brandOf(facts: PageFacts, fallback: string): string {
  return facts.metas.get("og:site_name")?.trim() || fallback;
}

export function renderedTitleChecks(rendered: RenderedPage, siteName: string): Finding[] {
  const { facts } = rendered;
  const out: Finding[] = [];
  const at = where(rendered);
  const page = rendered.page;

  if (!facts.title) {
    if (!page?.title) out.push(finding("title-missing", { ...at, evidence: { note: /* i18n: Search & AI, under the finding that a page has no title, found on the page as the site sends it. */ speak(say({ id: "cymc7ht6", defaultMessage: "The page is sent without a title." })) } }));
    return out;
  }
  const brand = brandOf(facts, siteName);
  const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const repeats = brand.length >= 3 ? (facts.title.match(new RegExp(escaped, "gi")) ?? []).length : 0;

  if (repeats >= 2) {
    // The site adds its name; the title field has it too. Taking it off the field is the unambiguous fix.
    const stored = page?.title?.value;
    const fixed = stored && page?.title?.field ? withoutBrand(stored, brand) : null;

    out.push(
      finding("title-brand-repeated", {
        ...at,
        field: page?.title?.field ?? null,
        ...(page?.title ? { fieldLabel: labelText(page.title.label) } : {}),
        evidence: { value: facts.title, note: /* i18n: Search & AI, under the finding that the site's name appears twice in a page's title. {name} is the site's name; {count} how many times it appears (2 or more). */ speak(say({ id: "a8ozyq1j", defaultMessage: "{count, plural, other {“{name}” appears # times in the title the page is sent with.}}" }, { name: brand, count: repeats })) },
        // A name used naturally ("About Ferrow · Ferrow") is less clear-cut than a doubled suffix.
        ...(fixed ? {} : { severity: "idea" as const }),
        ...(fixed && page
          ? {
              fix: {
                label: speak(say(REMOVE_REPEATED_NAME)),
                before: stored!,
                after: fixed,
                edits: [{ path: page.path, ops: [{ op: "set" as const, path: page.title!.field!, value: fixed }], summary: speak(say(SET_FIELD, { field: labelText(page.title!.label), value: fixed })) }],
              },
            }
          : {}),
      })
    );
  }
  const width = textWidth(facts.title, DISPLAY.title.fontPx);

  if (width > DISPLAY.title.limit) {
    out.push(
      finding("title-long", {
        ...at,
        field: page?.title?.field ?? null,
        write: page?.title?.field ? "title" : null,
        evidence: {
          value: facts.title,
          measure: { label: estimatedWidth(), value: width, limit: DISPLAY.title.limit, unit: "px", reasoning: speak(say(TITLE_WIDTH_REASONING)) },
          note: speak(say(LIKELY_SHOWN, { shown: fitWidth(facts.title, DISPLAY.title.fontPx, DISPLAY.title.limit).shown })),
        },
      })
    );
  }
  const rest = facts.title.replace(new RegExp(escaped, "gi"), "").replace(/[\s|·—–\-:•»]+/g, " ").trim();

  if (rest.length <= 3) {
    // i18n: Search & AI, under the finding that a title says almost nothing.
    const empty = say({ id: "mc60qy4j", defaultMessage: "Apart from the site's name, the title is empty." });

    out.push(finding("title-short", { ...at, field: page?.title?.field ?? null, write: page?.title?.field ? "title" : null, evidence: { value: facts.title, note: rest ? undefined : speak(empty) } }));
  }
  return out;
}

export function renderedDescriptionChecks(rendered: RenderedPage): Finding[] {
  const description = rendered.facts.metas.get("description")?.trim() ?? "";

  if (description || isNoindex(rendered.facts)) return [];
  // i18n: Search & AI, under the finding that a page has no description, found on the page as the site sends it.
  const note = say({ id: "mblmotgn", defaultMessage: "The page is sent without a description." });

  return [finding("description-missing", { ...where(rendered), field: rendered.page?.descriptionField ?? null, write: rendered.page?.descriptionField ? "description" : null, evidence: { note: speak(note) } })];
}

export function headingChecks(rendered: RenderedPage): Finding[] {
  const out: Finding[] = [];
  const { headings } = rendered.facts;
  const at = where(rendered);
  const ones = headings.filter((heading) => heading.level === 1);

  if (ones.length === 0) {
    const note = headings.length
      ? /* i18n: Search & AI, under the finding that a page has no main heading. {level} is a heading level, 2 to 6; {text} is that heading's text. */ say({ id: "pdq6f9kn", defaultMessage: "The first heading is level {level}: “{text}”." }, { level: headings[0]!.level, text: cut(headings[0]!.text, 80) })
      : /* i18n: Search & AI, under the finding that a page has no main heading. */ say({ id: "rbqfy4mr", defaultMessage: "The page has no headings at all." });

    out.push(finding("h1-missing", { ...at, evidence: { note: speak(note) } }));
  }
  else if (ones.length > 1) out.push(finding("h1-multiple", { ...at, evidence: { values: ones.map((heading) => cut(heading.text, 80)) } }));
  // A skip is going down more than one level; coming back up (h4 → h2) is fine.
  for (let i = 1; i < headings.length; i += 1) {
    const before = headings[i - 1]!;
    const heading = headings[i]!;

    if (heading.level > before.level + 1) {
      // i18n: Search & AI, under the finding that heading levels skip a step. {from} and {to} are heading levels, 1 to 6.
      const note = say({ id: "ighgok5q", defaultMessage: "Goes from level {from} to level {to}." }, { from: before.level, to: heading.level });

      out.push(finding("heading-skip", { ...at, evidence: { values: [`h${before.level} “${cut(before.text, 60)}”`, `h${heading.level} “${cut(heading.text, 60)}”`], note: speak(note) } }));
      break;
    }
  }
  return out;
}

/**
 * `contentAlts`: for images whose alt text lives in a content field, the
 * values stored there. A problem that comes from the field is reported once,
 * on the entry that holds it — not again on every listing page that shows
 * the picture; a page that drops or changes the stored text is reported.
 */
export async function imageRenderChecks(rendered: RenderedPage, media: Map<string, MediaItem>, size: (url: string) => Promise<number | null>, contentAlts: Map<string, Set<string>> = new Map()): Promise<Finding[]> {
  const out: Finding[] = [];
  const at = where(rendered);
  let missingDims = 0;
  const examples: string[] = [];

  for (const image of rendered.facts.images) {
    if (!image.src || image.src.startsWith("data:")) continue;
    const src = image.src.split(/[?#]/)[0]!;
    const local = /^\/(?!\/)/.test(src);

    const stored = contentAlts.get(image.src);

    if (image.alt === null && !(stored && [...stored].every((alt) => alt.trim() === ""))) {
      // i18n: Search & AI, under the finding that an image has no alt text, found on the page as the site sends it. alt and alt="" are HTML: keep them as they are.
      const note = say({ id: "bf9jto1x", defaultMessage: "The image has no alt attribute at all. Give it a description, or alt=\"\" if it's purely decorative." });

      out.push(finding("image-alt-missing", { ...at, key: image.src, evidence: { value: image.src, note: speak(note) } }));
    } else if (image.alt && !stored?.has(image.alt)) {
      const alt = image.alt.trim();

      if (FILE_NAME_ALT.test(alt) || BARE_ALT.test(alt)) out.push(finding("image-alt-filename", { ...at, key: image.src, evidence: { value: alt, image: image.src, note: speak(say(FOR_IMAGE, { image: image.src })) } }));
    }
    if (!image.width || !image.height) {
      if (!image.ratioStyle) {
        missingDims += 1;
        if (examples.length < 5) examples.push(image.src);
      }
    }
    if (local && !/\.svg$/i.test(src)) {
      const item = media.get(src);
      const shownWidth = Number(image.width);

      if (item?.width && shownWidth > 0 && !image.srcset && item.width > shownWidth * 2.5 && item.width > 1600) {
        // i18n: Search & AI, the label of a measurement under the finding that an image is far larger than it is shown: the image file's width.
        const label = say({ id: "gv5s6y4m", defaultMessage: "Width of the file" });
        // i18n: Search & AI, why an image is flagged as too large. {width} is a width in pixels (px).
        const reasoning = say({ id: "ph8i0a5n", defaultMessage: "The page shows it at most {width} px wide (its width attribute) and offers no smaller versions. Flagged past two and a half times that, which covers sharp screens." }, { width: shownWidth });

        out.push(finding("image-oversized", { ...at, key: image.src, evidence: { value: image.src, measure: { label: speak(label), value: item.width, limit: Math.round(shownWidth * 2.5), unit: "pixels wide", reasoning: speak(reasoning) } } }));
      } else {
        const bytes = item?.size ?? (await size(src));

        if (bytes !== null && bytes > 1_000_000) {
          // i18n: Search & AI, the label of a measurement under the finding that an image file is very large: its size.
          const label = say({ id: "ooyuyxmv", defaultMessage: "File size" });
          // i18n: Search & AI, why an image file is flagged as too large. 1 MB is a file size.
          const reasoning = say({ id: "u2mt6kfd", defaultMessage: "Flagged above 1 MB: most photos for the web compress well below that." });

          out.push(finding("image-oversized", { ...at, key: image.src, evidence: { value: image.src, measure: { label: speak(label), value: bytes, limit: 1_000_000, unit: "bytes", reasoning: speak(reasoning) } } }));
        }
      }
    }
  }
  if (missingDims > 0) {
    // i18n: Search & AI, under the finding that images have no width and height. {count} is a number of images.
    const note = say({ id: "nclh8mnm", defaultMessage: "{count, plural, one {# image without width and height, and no reserved space.} other {# images without width and height, and no reserved space.}}" }, { count: missingDims });

    out.push(finding("image-dimensions-missing", { ...at, evidence: { values: examples, note: speak(note) } }));
  }
  return out;
}

export async function shareImageRenderChecks(rendered: RenderedPage, exists: (urlPath: string) => Promise<boolean>): Promise<Finding[]> {
  const og = rendered.facts.metas.get("og:image")?.trim();
  const at = where(rendered);

  if (isNoindex(rendered.facts)) return [];
  if (!og) return [finding("share-image-missing", { ...at, field: rendered.page?.shareImageField ?? null, fix: leadImageFix(rendered.page) })];
  let path: string | null = null;

  try {
    const url = new URL(og, "http://local.invalid");

    path = url.hostname === "local.invalid" || PLACEHOLDER_HOST.test(url.hostname) ? url.pathname : null;
  } catch {
    path = null;
  }
  if (path && !(await exists(path))) return [finding("share-image-broken", { ...at, field: rendered.page?.shareImageField ?? null, evidence: { value: og } })];
  return [];
}

export function linkRenderChecks(rendered: RenderedPage, idsOf: (urlPath: string) => Set<string> | null): Finding[] {
  const out: Finding[] = [];
  const at = where(rendered);
  let empty = 0;
  const emptyExamples: string[] = [];

  for (const anchor of rendered.facts.anchors) {
    if (!anchor.text && !anchor.label && !anchor.imageAlt.trim()) {
      empty += 1;
      if (emptyExamples.length < 5) emptyExamples.push(anchor.href || /* i18n: Search & AI, what a link with no address says, in a list of links with no text. */ speak(say({ id: "rpiznpgv", defaultMessage: "(no address)" })));
    }
    const hash = anchor.href.indexOf("#");

    if (hash === -1 || anchor.href.length === hash + 1) continue;
    const target = anchor.href.slice(0, hash) || rendered.urlPath;

    if (!/^\/(?!\/)/.test(target)) continue;
    let fragment = anchor.href.slice(hash + 1);

    try {
      fragment = decodeURIComponent(fragment);
    } catch {
      // Keep it as written.
    }
    const ids = idsOf(pathKey(target));

    if (ids && !ids.has(fragment) && fragment !== "top" && fragment !== "main") {
      // i18n: Search & AI, under the finding about a link to a part of a page that isn't there. {page} is the linked page's address; {id} is the part's name (an HTML id).
      const note = say({ id: "ba6k9apr", defaultMessage: "No element on {page} has the id “{id}”." }, { page: target, id: fragment });

      out.push(finding("link-anchor-missing", { ...at, key: anchor.href, evidence: { value: anchor.href, note: speak(note) } }));
    }
  }
  if (empty) {
    // i18n: Search & AI, under the finding about links with no text. {count} is a number of links.
    const note = say({ id: "qtbz1iez", defaultMessage: "{count, plural, one {# link with no text, label or image description.} other {# links with no text, label or image description.}}" }, { count: empty });

    out.push(finding("link-text-empty", { ...at, evidence: { values: emptyExamples, note: speak(note) } }));
  }
  return out;
}

export function canonicalChecks(rendered: RenderedPage): Finding[] {
  const out: Finding[] = [];
  const at = where(rendered);
  const canonicals = rendered.facts.links.filter((link) => link.rel === "canonical").map((link) => link.href);

  if (isNoindex(rendered.facts)) return out;
  if (canonicals.length === 0) return [finding("canonical-missing", at)];
  if (new Set(canonicals).size > 1) out.push(finding("canonical-multiple", { ...at, evidence: { values: canonicals } }));
  const first = canonicals[0]!;

  if (!/^https?:\/\//i.test(first)) {
    out.push(finding("canonical-relative", { ...at, evidence: { value: first } }));
    return out;
  }
  try {
    const url = new URL(first);

    if (pathKey(url.pathname) !== pathKey(rendered.urlPath)) {
      // i18n: Search & AI, under the finding that a page names another address as the real one, below that address. {address} is this page's own address.
      const note = say({ id: "yo95h1n0", defaultMessage: "This page is {address}." }, { address: rendered.urlPath });

      out.push(finding("canonical-elsewhere", { ...at, evidence: { value: first, note: speak(note) } }));
    }
  } catch {
    out.push(finding("canonical-relative", { ...at, evidence: { value: first } }));
  }
  return out;
}

const REQUIRED: Array<{ types: string[]; check: (node: Record<string, unknown>) => string[]; source: string }> = [
  {
    types: ["BreadcrumbList"],
    source: "googleBreadcrumb",
    check(node) {
      const items = Array.isArray(node.itemListElement) ? (node.itemListElement as Array<Record<string, unknown>>) : [];
      const missing: string[] = [];

      if (items.length < 2) missing.push(/* i18n: Search & AI, a required detail missing from a page's breadcrumb data, in a list of property names. itemListElement is a schema.org property: keep it as it is. */ speak(say({ id: "encbjp07", defaultMessage: "at least two itemListElement entries" })));
      items.forEach((item, index) => {
        if (typeof item?.position !== "number") missing.push(/* i18n: Search & AI, a required detail missing from a page's breadcrumb data, in a list of property names. position is a schema.org property: keep it as it is. {number} is the item's place in the trail, from 1. */ speak(say({ id: "l0qf4pun", defaultMessage: "position on item {number}" }, { number: index + 1 })));
        if (!item?.name && !(item?.item && typeof item.item === "object" && (item.item as Record<string, unknown>).name)) missing.push(/* i18n: Search & AI, a required detail missing from a page's breadcrumb data, in a list of property names. name is a schema.org property: keep it as it is. {number} is the item's place in the trail, from 1. */ speak(say({ id: "eo77rbvz", defaultMessage: "name on item {number}" }, { number: index + 1 })));
        if (index < items.length - 1 && !item?.item) missing.push(/* i18n: Search & AI, a required detail missing from a page's breadcrumb data, in a list of property names. item is a schema.org property: keep it as it is. {number} is the item's place in the trail, from 1. */ speak(say({ id: "fx18cd93", defaultMessage: "item (its address) on item {number}" }, { number: index + 1 })));
      });
      return missing;
    },
  },
  { types: ["WebSite"], source: "googleSiteNames", check: (node) => ["name", "url"].filter((key) => !node[key]) },
  { types: ["Event"], source: "googleEvent", check: (node) => ["name", "startDate", "location"].filter((key) => !node[key]) },
  {
    types: ["LocalBusiness", "Restaurant", "Store", "ProfessionalService", "MedicalBusiness", "LegalService", "FinancialService", "FoodEstablishment", "HealthAndBeautyBusiness", "HomeAndConstructionBusiness", "AutomotiveBusiness", "LodgingBusiness"],
    source: "googleLocalBusiness",
    check: (node) => ["name", "address"].filter((key) => !node[key]),
  },
  {
    types: ["Product"],
    source: "googleProduct",
    check: (node) => [
      ...(!node.name ? ["name"] : []),
      ...(!node.offers && !node.review && !node.aggregateRating ? [/* i18n: Search & AI, a required detail missing from a page's product data, in a list of property names. offers, review and aggregateRating are schema.org properties: keep them as they are. */ speak(say({ id: "zd1t16d4", defaultMessage: "one of offers, review or aggregateRating" }))] : []),
    ],
  },
];

export function structuredDataChecks(rendered: RenderedPage): { findings: Finding[]; types: string[] } {
  const out: Finding[] = [];
  const at = where(rendered);
  const types = new Set<string>();

  rendered.facts.jsonld.forEach((block, index) => {
    if (block.error) {
      out.push(finding("jsonld-invalid", { ...at, key: String(index), evidence: { value: cut(block.raw, 160), note: block.error } }));
      return;
    }
    for (const node of jsonLdNodes(block.value)) {
      const nodeTypes = typesOf(node);

      for (const type of nodeTypes) types.add(type);
      for (const rule of REQUIRED) {
        if (!nodeTypes.some((type) => rule.types.includes(type))) continue;
        const missing = rule.check(node);

        if (!missing.length) continue;
        // i18n: Search & AI, Site checks: the title of the finding that a page's structured data lacks required details. {type} is a schema.org type, such as Event or Product: keep it as it is.
        const title = say({ id: "quponng3", defaultMessage: "{type} details are missing required properties" }, { type: nodeTypes[0]! });
        // i18n: Search & AI, under that finding, below the missing property names. {type} is a schema.org type, such as Event or Product: keep it as it is.
        const note = say({ id: "m000z6oh", defaultMessage: "Google lists these as required for {type}." }, { type: nodeTypes[0]! });

        out.push(finding("jsonld-required-missing", { ...at, key: `${index}:${nodeTypes[0]}`, title: speak(title), evidence: { values: missing, note: speak(note) } }));
      }
      if (nodeTypes.includes("FAQPage")) out.push(finding("jsonld-faq-retired", { ...at, key: String(index) }));
    }
  });
  return { findings: out, types: [...types].sort() };
}

export function jsOnlyCheck(rendered: RenderedPage): Finding[] {
  const page = rendered.page;
  const sent = wordCount(rendered.facts.text);

  if (!page || page.words < 150 || sent >= 40 || sent >= page.words * 0.2) return [];
  // i18n: Search & AI, the label of a measurement under the finding that text appears only after scripts run: how many words the page has as the site sends it.
  const label = say({ id: "hekauhkc", defaultMessage: "Words in the page as sent, before any script runs" });
  // i18n: Search & AI, why that finding was made. {words} is how many words the page's content has; {sent} how many the page has as the site sends it.
  const reasoning = say({ id: "ca0kjc6x", defaultMessage: "{words, plural, other {The content has # words; the HTML the server sends has {sent}. The rest is added by scripts in the browser.}}" }, { words: page.words, sent });

  return [finding("js-only-content", { ...where(rendered), evidence: { measure: { label: speak(label), value: sent, limit: page.words, unit: "words", reasoning: speak(reasoning) } } })];
}

export function noindexRenderedCheck(rendered: RenderedPage, important: boolean): Finding[] {
  if (!isNoindex(rendered.facts) || !important || rendered.page?.noindex.value) return [];
  const home = pathKey(rendered.urlPath) === "/";

  const title = say(home ? HOME_KEPT_OUT : MENU_PAGE_KEPT_OUT);
  // i18n: Search & AI, under the finding that a page is kept out of search, when the site's code says so rather than one of the page's fields.
  const note = say({ id: "w46r2iwh", defaultMessage: "Set by the site's code, not by a field on this page." });

  return [finding("noindex-important", { ...where(rendered), severity: home ? "must" : "should", title: speak(title), evidence: { value: robotsMeta(rendered.facts).trim(), note: speak(note) } })];
}
