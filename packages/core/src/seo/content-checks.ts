/**
 * Checks over the content files alone — always available, no preview or
 * build needed. Each check reports only what the files show; anything that
 * depends on how the site renders a value (a title pattern, a fallback
 * image) is left to the rendered checks.
 */
import { speak } from "../messages/language";
import { message, say, type Said } from "../messages/said";
import type { EditOp, FieldPath, JsonValue, SiteModel } from "../types";
import { labelText, type ContentLink, type ContentPage } from "./content";
import { finding } from "./finding";
import { pathKey, type Redirect } from "./files";
import { collapse, cut, DISPLAY, fitWidth, shingles, similarPairs, textWidth, unspaced, words } from "./text";
import type { Finding, FixEdit, FixProposal } from "./types";

export interface ContentContext {
  model: SiteModel;
  pages: ContentPage[];
  siteName: string;
  now: Date;
  redirects: Redirect[];
  /** Pages moved in the pending changes: old address key → new address. */
  moves: Map<string, string>;
}

export const VAGUE_LINK_TEXT = new Set(["click here", "click", "here", "this", "this link", "link", "read more", "more", "learn more", "go", "this page", "click this"]);
const PLACEHOLDER_CODE = { "lorem ipsum": "lorem", "a bracketed placeholder": "bracketed", "a to-do marker": "todo", "template wording": "template" } as const;

/** Placeholder text by kind; `kind` is also part of a finding's id, so it never changes. */
const PLACEHOLDER = [
  { pattern: /lorem ipsum|dolor sit amet/i, kind: "lorem ipsum" },
  // Not a markdown link or image ("[Add a webhook](…)"): those brackets are link text.
  { pattern: /(?<![!\]])\[(add|insert|your|todo|tbd|placeholder|enter|replace)\b[^\]]{0,60}\](?![(:[])/i, kind: "a bracketed placeholder" },
  { pattern: /\b(TODO|TBD|FIXME|XXX)\b/, kind: "a to-do marker" },
  { pattern: /\b(your (company|business) name|company name here|insert (text|image) here)\b/i, kind: "template wording" },
] as const;

// i18n: Search & AI, the label of a measurement under a finding about a title or description that is too long: how wide it would be in a search result on a computer.
const ESTIMATED_WIDTH = message({ id: "cfm64skw", defaultMessage: "Estimated width in a desktop result" });
// i18n: Search & AI, how a title's width in search results was estimated (20 px, 600 px: pixels; Arial is a font).
export const TITLE_WIDTH_REASONING = message({ id: "imz08uo4", defaultMessage: "Measured at 20 px Arial against a 600 px line, a common observation of desktop results. Google publishes no limit: it cuts titles to fit the screen." });
// i18n: Search & AI, the name of a page's title field when the site's model doesn't name it.
const TITLE_FIELD = message({ id: "yu6ji9g3", defaultMessage: "Title" });
// i18n: Search & AI, the name of a page's description field (the text search results show) when the site's model doesn't name it.
const DESCRIPTION_FIELD = message({ id: "zkdx3cui", defaultMessage: "Description" });

// i18n: Search & AI, a button that takes the repeated site name out of a page's title. Keep it short.
export const REMOVE_REPEATED_NAME = message({ id: "ifx5f12a", defaultMessage: "Remove the repeated name" });
// i18n: Search & AI, one line of what a fix will change, in its confirmation. {field} is the field's name, such as Title; {value} is its new value.
export const SET_FIELD = message({ id: "b30pl3re", defaultMessage: "Set {field} to “{value}”" });
// i18n: Search & AI, under the finding that a title is likely cut short in results. {shown} is the title as it would likely show, cut short with “…”.
export const LIKELY_SHOWN = message({ id: "vtn3nvw7", defaultMessage: "Would likely show as “{shown}”." });
// i18n: Search & AI, under the finding that an image's alt text is a file name, below that alt text. {image} is the image's address.
export const FOR_IMAGE = message({ id: "t0fl3a45", defaultMessage: "For {image}." });
// i18n: Search & AI, Site checks: the title of the finding that the home page asks search engines not to show it.
export const HOME_KEPT_OUT = message({ id: "o0htpsou", defaultMessage: "The home page is kept out of search" });
// i18n: Search & AI, Site checks: the title of the finding that a page the site's menu or footer links to asks search engines not to show it.
export const MENU_PAGE_KEPT_OUT = message({ id: "n4piha0i", defaultMessage: "A page in the menu is kept out of search" });

/** The measure's label, for every finding about a width in results. */
export function estimatedWidth(): string {
  return speak(say(ESTIMATED_WIDTH));
}
const EXAMPLE_ADDRESS = /\b[\w.+-]+@example\.(com|org|net)\b|https?:\/\/(www\.)?example\.(com|org|net)\b/i;
const FILE_NAME_ALT = /^(img|image|dsc|pic|photo|screenshot|untitled)?[-_ ]?\d*[\w-]*\.(png|jpe?g|gif|webp|avif|svg)$|^(img|dsc|dscn|pxl|image)[-_]?\d+$/i;
const REDUNDANT_ALT = /^(an? )?(image|picture|photo|photograph|graphic|icon) of\b/i;
const BARE_ALT = /^(image|picture|photo|graphic|img|spacer|icon|logo)$/i;
/** Words in an image's file name, or phrases in its description, that suggest it holds facts people quote. */
const FACT_FILE = /(^|[-_./])(menu|menus|prices|price-?list|pricelist|opening-?hours|hours|opening-?times|timetable|flyer|poster|tariffs?|rate-?card)([-_.]|$)/i;
const FACT_ALT = /\b(price list|menu|opening hours|opening times|timetable|rate card)\b/i;
const EVENTISH = /event|webinar|workshop|course|meetup|conference|class|session/i;

function isLocal(href: string): boolean {
  return /^\/(?!\/)/.test(href);
}

/** The pages people can visit and that aren't kept out on purpose. */
function visible(page: ContentPage): boolean {
  return page.isPage && !page.draft && !page.noindex.value && !/(^|\/)404$/.test(page.path.replace(/\.[^.]+$/, ""));
}

function ref(page: ContentPage): { path: string; url: string | null; title?: string } {
  return { path: page.path, url: page.url, ...(page.title ? { title: page.title.value } : {}) };
}

function base(page: ContentPage) {
  return { path: page.path, url: page.url, ...(page.title ? { pageTitle: page.title.value } : {}) };
}

/** One edit that replaces a link's target, wherever the link lives. */
export function relinkEdit(page: ContentPage, link: ContentLink, to: string): EditOp | null {
  if (link.inBody) {
    if (!link.raw) return null;
    return { op: "body-replace", find: link.raw, replace: link.raw.replace(link.href, to), all: true };
  }
  if (!link.field) return null;
  const stored = page.strings.find((entry) => entry.field && entry.field.join("\u0000") === link.field!.join("\u0000"))?.value;

  if (stored === undefined) return null;
  if (stored === link.href) return { op: "set", path: link.field, value: to };
  if (link.raw && stored.includes(link.raw)) return { op: "set", path: link.field, value: stored.split(link.raw).join(link.raw.replace(link.href, to)) };
  return null;
}

function brandPattern(siteName: string): RegExp | null {
  const name = siteName.trim();

  if (name.length < 3) return null;
  return new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
}

const SEPARATOR = /\s*[|·—–\-:•»]\s*/;

/** A title with the site name taken off its start or end (with its separator), or null when it isn't there. */
export function withoutBrand(title: string, siteName: string): string | null {
  const name = siteName.trim();

  if (!name) return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tail = new RegExp(`${SEPARATOR.source}${escaped}\\s*$`, "i");
  const head = new RegExp(`^\\s*${escaped}${SEPARATOR.source}`, "i");

  if (tail.test(title)) return title.replace(tail, "").trim() || null;
  if (head.test(title)) return title.replace(head, "").trim() || null;
  return null;
}

export function titleChecks(ctx: ContentContext, page: ContentPage): Finding[] {
  const out: Finding[] = [];

  if (!visible(page)) return out;
  if (!page.title || !page.title.value.trim()) {
    if (page.titleFieldExists) {
      // i18n: Search & AI, under the finding that a page has no title.
      const note = say({ id: "oikf3i4p", defaultMessage: "The title field is empty." });

      out.push(finding("title-missing", { ...base(page), field: page.title?.field ?? null, fieldLabel: page.title ? labelText(page.title.label) : speak(say(TITLE_FIELD)), write: "title", evidence: { note: speak(note) } }));
    }
    return out;
  }
  const title = collapse(page.title.value);
  const brand = brandPattern(ctx.siteName);
  const repeats = brand ? (title.match(brand) ?? []).length : 0;

  if (repeats >= 2 && page.title.field) {
    const fixed = withoutBrand(title, ctx.siteName);
    // i18n: Search & AI, under the finding that the site's name appears twice in a page's title. {name} is the site's name; {count} how many times it appears (2 or more).
    const note = say({ id: "tg4do93x", defaultMessage: "{count, plural, other {“{name}” appears # times.}}" }, { name: ctx.siteName, count: repeats });
    const label = say(REMOVE_REPEATED_NAME);
    const summary = fixed ? say(SET_FIELD, { field: labelText(page.title.label), value: fixed }) : null;

    out.push(
      finding("title-brand-repeated", {
        ...base(page),
        field: page.title.field,
        fieldLabel: labelText(page.title.label),
        evidence: { value: title, note: speak(note) },
        ...(fixed && summary ? { fix: { label: speak(label), before: title, after: fixed, edits: [{ path: page.path, ops: [{ op: "set", path: page.title.field, value: fixed }], summary: speak(summary) }] } } : {}),
      })
    );
  }
  const width = textWidth(title, DISPLAY.title.fontPx);

  if (width > DISPLAY.title.limit) {
    // i18n: Search & AI, how a title's width in search results was estimated, for a title as written in the content. 20 px and 600 px are sizes in pixels; Arial is a font.
    const reasoning = say({ id: "b2h2031w", defaultMessage: "{measured} This is the title as written; the site may add its name to it." }, { measured: say(TITLE_WIDTH_REASONING) });
    const note = say(LIKELY_SHOWN, { shown: fitWidth(title, DISPLAY.title.fontPx, DISPLAY.title.limit).shown });

    out.push(
      finding("title-long", {
        ...base(page),
        field: page.title.field,
        fieldLabel: labelText(page.title.label),
        write: "title",
        evidence: {
          value: title,
          measure: { label: estimatedWidth(), value: width, limit: DISPLAY.title.limit, unit: "px", reasoning: speak(reasoning) },
          note: speak(note),
        },
      })
    );
  }
  if (words(title).length <= 1 && title.length <= 3) out.push(finding("title-short", { ...base(page), field: page.title.field, fieldLabel: labelText(page.title.label), write: "title", evidence: { value: title } }));
  return out;
}

export function descriptionChecks(page: ContentPage): Finding[] {
  if (!visible(page) || !page.descriptionField) return [];
  const value = collapse(page.description?.value ?? "");
  const label = page.description ? labelText(page.description.label) : speak(say(DESCRIPTION_FIELD));

  if (!value) {
    // i18n: Search & AI, under the finding that a page has no description.
    const note = say({ id: "ijpmu1lx", defaultMessage: "The description field is empty, so results show text Google picks from the page." });

    return [finding("description-missing", { ...base(page), field: page.descriptionField, fieldLabel: label, write: "description", evidence: { note: speak(note) } })];
  }
  const width = textWidth(value, DISPLAY.description.fontPx);

  if (value.length < 50) {
    // i18n: Search & AI, the label of a measurement under the finding that a page's description is very short: its length in characters.
    const length = say({ id: "b6vl6plm", defaultMessage: "Length" });
    // i18n: Search & AI, why a description under 50 characters is flagged.
    const reasoning = say({ id: "hi5jrwoi", defaultMessage: "Fewer than 50 characters rarely says enough to choose a result by. Google gives no minimum; it asks for descriptions that aren't too short." });

    return [finding("description-short", { ...base(page), field: page.descriptionField, fieldLabel: label, write: "description", evidence: { value, measure: { label: speak(length), value: value.length, limit: 50, unit: "characters", reasoning: speak(reasoning) } } })];
  }
  if (width > DISPLAY.description.limit * 1.5) {
    // i18n: Search & AI, how a description's width in search results was estimated, and when it is flagged. 14 px and 600 px are sizes in pixels; Arial is a font.
    const reasoning = say({ id: "kacnkgko", defaultMessage: "Measured at 14 px Arial against two 600 px lines, about what desktop results show. Google publishes no limit and often writes its own snippet from the page. Flagged only past one and a half times that." });

    return [
      finding("description-long", {
        ...base(page),
        field: page.descriptionField,
        fieldLabel: label,
        evidence: { value: cut(value, 400), measure: { label: estimatedWidth(), value: width, limit: DISPLAY.description.limit, unit: "px", reasoning: speak(reasoning) } },
      }),
    ];
  }
  return [];
}

function duplicates(pages: ContentPage[], pick: (page: ContentPage) => string | null): Map<string, ContentPage[]> {
  const groups = new Map<string, ContentPage[]>();

  for (const page of pages) {
    const value = pick(page);

    if (!value) continue;
    const key = collapse(value).toLowerCase();
    const list = groups.get(key);

    if (list) list.push(page);
    else groups.set(key, [page]);
  }
  for (const [key, list] of groups) if (list.length < 2) groups.delete(key);
  return groups;
}

export function duplicateChecks(ctx: ContentContext): Finding[] {
  const out: Finding[] = [];
  const pages = ctx.pages.filter(visible);

  for (const list of duplicates(pages, (page) => page.title?.value ?? null).values()) {
    for (const page of list) {
      out.push(finding("title-duplicate", { ...base(page), field: page.title?.field ?? null, fieldLabel: page.title ? labelText(page.title.label) : speak(say(TITLE_FIELD)), write: "title", evidence: { value: page.title!.value, pages: list.filter((other) => other !== page).map(ref) } }));
    }
  }
  for (const list of duplicates(pages, (page) => page.description?.value ?? null).values()) {
    for (const page of list) {
      out.push(finding("description-duplicate", { ...base(page), field: page.descriptionField, fieldLabel: page.description ? labelText(page.description.label) : speak(say(DESCRIPTION_FIELD)), write: "description", evidence: { value: cut(page.description!.value, 200), pages: list.filter((other) => other !== page).map(ref) } }));
    }
  }
  return out;
}

export function imageChecks(page: ContentPage): Finding[] {
  const out: Finding[] = [];

  if (page.draft) return out;
  for (const issue of page.issues) {
    if (issue.code !== "broken-image") continue;
    out.push(finding("image-broken", { ...base(page), key: issue.field?.join(".") ?? issue.target, field: issue.field ?? null, evidence: { note: issue.message } }));
  }
  page.images.forEach((image) => {
    const key = `${image.field?.join(".") ?? "body"}:${image.src}`;
    const alt = image.alt === null ? null : collapse(image.alt);

    if (image.altField === null && !image.inBody) return; // Nowhere to write alt text: the rendered check sees what the page does.
    if (!alt) {
      // Right beside a name or caption that says what it shows, an empty alt is correct (W3C).
      if (image.beside) return;
      // An empty alt field is right for a decorative image, so this asks rather than asserts.
      // i18n: Search & AI, under the finding that an image has no alt text.
      const note = say({ id: "tt575qf7", defaultMessage: "Leave it empty only if the image is purely decorative." });

      out.push(finding("image-alt-missing", { ...base(page), key, field: image.altField, write: "alt", evidence: { value: image.src, note: speak(note) } }));
      return;
    }
    const file = image.src.split(/[?#]/)[0]!.split("/").pop() ?? "";

    if (FILE_NAME_ALT.test(alt) || alt.toLowerCase() === file.toLowerCase() || BARE_ALT.test(alt)) {
      out.push(finding("image-alt-filename", { ...base(page), key, field: image.altField, write: "alt", evidence: { value: alt, image: image.src, note: speak(say(FOR_IMAGE, { image: image.src })) } }));
    } else if (REDUNDANT_ALT.test(alt)) {
      out.push(finding("image-alt-redundant", { ...base(page), key, field: image.altField, write: "alt", evidence: { value: alt } }));
    }
  });
  return out;
}

/**
 * The page's own first picture as its share picture: offered only when the
 * rendered page has none at all and the page has an empty field for one.
 */
export function leadImageFix(page: ContentPage | null): FixProposal | null {
  if (!page || !page.shareImageField || page.shareImage) return null;
  const lead = page.images.find((image) => !image.inBody && image.field && /^\/(?!\/)/.test(image.src) && !/logo|icon|avatar/i.test(image.field.join(".")));

  if (!lead) return null;
  // i18n: Search & AI, a button that makes a page's first picture its share picture (the picture shown when the page is shared). Keep it short.
  const label = say({ id: "mzfflh7d", defaultMessage: "Use the page's own picture" });
  // i18n: Search & AI, one line of what a fix will change, in its confirmation. {image} is the picture's address on the site.
  const summary = say({ id: "bv8qsxgw", defaultMessage: "Set the share picture to {image}" }, { image: lead.src });

  return { label: speak(label), after: lead.src, edits: [{ path: page.path, ops: [{ op: "set", path: page.shareImageField, value: lead.src }], summary: speak(summary) }] };
}

/** Links: broken ones (the engine's own check), and the text links say. */
export function linkChecks(ctx: ContentContext, page: ContentPage): Finding[] {
  const out: Finding[] = [];

  if (page.draft) return out;
  for (const issue of page.issues) {
    if (issue.code !== "broken-link") continue;
    const target = issue.target ?? "";
    const links = page.links.filter((link) => isLocal(link.href) && pathKey(link.href) === pathKey(target) && (!issue.field || (link.field ?? []).join(".") === issue.field.join(".")));
    const moved = ctx.moves.get(pathKey(target)) ?? ctx.redirects.find((redirect) => pathKey(redirect.from) === pathKey(target) && redirect.status >= 300 && redirect.status < 400)?.to;
    const edits: FixEdit[] = [];

    if (moved && links.length) {
      const ops = links.map((link) => {
        const suffix = link.href.slice((link.href.split(/[?#]/)[0] ?? "").length);

        return relinkEdit(page, link, `${moved}${suffix}`);
      });

      // i18n: Search & AI, one line of what a fix will change, in its confirmation. {address} is the linked page's new address on the site.
      const summary = say({ id: "uytha3gq", defaultMessage: "Point the link at {address}" }, { address: moved });

      if (ops.every((op): op is EditOp => op !== null)) edits.push({ path: page.path, ops: dedupeOps(ops), summary: speak(summary) });
    }
    const movedNote = moved ? /* i18n: Search & AI, under the finding about a link to a page that doesn't exist, when the page has moved. {address} is its new address on the site. */ say({ id: "nfxdpw56", defaultMessage: "That page now lives at {address}." }, { address: moved }) : null;
    // i18n: Search & AI, a button that points a link at the new address of the page it linked to. Keep it short.
    const label = say({ id: "p9plih6b", defaultMessage: "Point it at the new address" });

    out.push(
      finding("link-broken", {
        ...base(page),
        key: `${issue.field?.join(".") ?? "body"}:${target}`,
        field: issue.field ?? null,
        evidence: { value: target, note: movedNote ? speak(movedNote) : issue.message },
        ...(edits.length ? { fix: { label: speak(label), before: target, after: moved!, edits } } : {}),
      })
    );
  }
  page.links.forEach((link, index) => {
    const text = link.text.toLowerCase().replace(/[.…!?:→›»\s]+$/g, "").trim();

    if (!VAGUE_LINK_TEXT.has(text)) return;
    // i18n: Search & AI, under the finding that a link's text doesn't say where it goes, below that text. {address} is where the link goes.
    const note = say({ id: "pwc6ic4z", defaultMessage: "Links to {address}." }, { address: link.href });

    out.push(finding("link-text-vague", { ...base(page), key: `${link.field?.join(".") ?? "body"}:${index}`, field: link.field, evidence: { value: link.text, note: speak(note) } }));
  });
  return out;
}

function dedupeOps(ops: EditOp[]): EditOp[] {
  const seen = new Set<string>();

  return ops.filter((op) => {
    const key = JSON.stringify(op);

    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Pages nothing in the content links to. Only for collections whose pages aren't listed by code (see caller). */
export function orphanChecks(ctx: ContentContext, inbound: Map<string, Set<string>>, eligible: (page: ContentPage) => boolean, how: Said): Finding[] {
  const out: Finding[] = [];

  for (const page of ctx.pages) {
    if (!visible(page) || !page.url || page.url === "/" || !eligible(page)) continue;
    const from = inbound.get(pathKey(page.url));

    if (from && [...from].some((source) => source !== page.path)) continue;
    out.push(finding("page-orphan", { ...base(page), evidence: { note: speak(how) } }));
  }
  return out;
}

/** Local link targets → the entries (and data files) that link there. */
export function contentInbound(pages: ContentPage[]): Map<string, Set<string>> {
  const inbound = new Map<string, Set<string>>();

  for (const page of pages) {
    for (const link of page.links) {
      if (!isLocal(link.href)) continue;
      const key = pathKey(link.href);
      const set = inbound.get(key) ?? new Set<string>();

      set.add(page.path);
      inbound.set(key, set);
    }
  }
  return inbound;
}

/** The same page linked as /x and /x/: one site finding per page, with the edits that make them agree. */
export function slashChecks(ctx: ContentContext): Finding[] {
  const forms = new Map<string, Map<string, Array<{ page: ContentPage; link: ContentLink }>>>();

  for (const page of ctx.pages) {
    for (const link of page.links) {
      if (!isLocal(link.href)) continue;
      const bare = link.href.split(/[?#]/)[0]!;

      if (bare === "/" || /\.[a-z0-9]{2,5}$/i.test(bare)) continue;
      const key = pathKey(bare);
      const map = forms.get(key) ?? new Map();

      map.set(bare, [...(map.get(bare) ?? []), { page, link }]);
      forms.set(key, map);
    }
  }
  const out: Finding[] = [];
  const urls = new Map(ctx.pages.filter((page) => page.url).map((page) => [pathKey(page.url!), page.url!]));

  for (const [key, map] of forms) {
    if (map.size < 2) continue;
    const preferred = urls.get(key);
    const used = [...map.keys()];
    const edits: FixEdit[] = [];

    if (preferred) {
      const byPage = new Map<string, EditOp[]>();

      for (const [form, uses] of map) {
        if (form === preferred) continue;
        for (const { page, link } of uses) {
          const suffix = link.href.slice(form.length);
          const op = relinkEdit(page, link, `${preferred}${suffix}`);

          if (op) byPage.set(page.path, dedupeOps([...(byPage.get(page.path) ?? []), op]));
        }
      }
      // i18n: Search & AI, one line of what a fix will change, in its confirmation. {address} is the page's own address, written with or without a slash at the end.
      const summary = say({ id: "rfivg2wo", defaultMessage: "Link to {address} the same way everywhere" }, { address: preferred });

      for (const [path, ops] of byPage) edits.push({ path, ops, summary: speak(summary) });
    }
    const target = ctx.pages.find((page) => page.url && pathKey(page.url) === key);
    const note = preferred
      ? /* i18n: Search & AI, under the finding that a page is linked with and without a trailing slash. {address} is the page's own address. */ say({ id: "jw1uen1z", defaultMessage: "The page's own address is {address}." }, { address: preferred })
      : /* i18n: Search & AI, under the finding that a page is linked with and without a trailing slash. */ say({ id: "mgdg4wz3", defaultMessage: "The page's own address isn't known, so the app can't choose one." });

    out.push(
      finding("link-slash-mixed", {
        scope: "site",
        key,
        ...(target ? { url: target.url, pageTitle: target.title?.value } : { url: key }),
        evidence: { values: used, note: speak(note) },
        ...(edits.length && preferred ? { fix: { label: speak(say(USE_EVERYWHERE, { address: preferred })), after: preferred, edits } } : {}),
      })
    );
  }
  return out;
}

// i18n: Search & AI, a button that makes every link to a page use the same form of its address. {address} is that address, such as /about/. Keep it short.
const USE_EVERYWHERE = message({ id: "nlv2isau", defaultMessage: "Use {address} everywhere" });

export function noindexChecks(ctx: ContentContext, page: ContentPage, navTargets: Set<string>): Finding[] {
  if (!page.isPage || page.draft || !page.noindex.value || !page.url) return [];
  const home = page.url === "/";
  const linked = navTargets.has(pathKey(page.url));

  if (!home && !linked) return [];
  const field = page.noindex.field;
  const raw = field ? page.strings.find((entry) => entry.field?.join(".") === field.join("."))?.value : undefined;
  // A boolean switch can simply be turned off; a "robots" text field is the person's to rewrite.
  // i18n: Search & AI, a button that turns off a page's “keep out of search” switch. Keep it short.
  const label = say({ id: "ig81n6ix", defaultMessage: "Let search engines show it" });
  // i18n: Search & AI, one line of what a fix will change, in its confirmation. “Keep out of search” is the name of a page's switch.
  const summary = say({ id: "ls9qhasn", defaultMessage: "Turn off “keep out of search”" });
  const fix = field && raw === undefined ? { label: speak(label), edits: [{ path: page.path, ops: [{ op: "set" as const, path: field, value: false as JsonValue }], summary: speak(summary) }] } : null;
  const title = say(home ? HOME_KEPT_OUT : MENU_PAGE_KEPT_OUT);
  const note = home
    ? /* i18n: Search & AI, under the finding that the home page is kept out of search. */ say({ id: "dav0gx5s", defaultMessage: "This is the site's home page." })
    : /* i18n: Search & AI, under the finding that a page in the menu is kept out of search. */ say({ id: "fqro44rt", defaultMessage: "The site's menu or footer links to it." });

  return [finding("noindex-important", { ...base(page), field, severity: home ? "must" : "should", title: speak(title), evidence: { note: speak(note) }, fix })];
}

export function placeholderChecks(page: ContentPage): Finding[] {
  const out: Finding[] = [];
  const seen = new Set<string>();

  for (const { value: raw, field } of page.strings) {
    const where = field?.join(".") ?? "body";
    // Code samples quote placeholders on purpose ("TODO", "[your key]").
    const value = raw.replace(/^(```|~~~)[\s\S]*?^\1/gm, " ").replace(/`[^`\n]*`/g, " ").replace(/<(code|pre)\b[\s\S]*?<\/\1>/gi, " ");

    for (const { pattern, kind } of PLACEHOLDER) {
      const match = pattern.exec(value);

      if (!match || seen.has(`${where}:${kind}`)) continue;
      seen.add(`${where}:${kind}`);
      const at = match.index;
      // i18n: Search & AI, under the finding that placeholder text was left in a page. {text} is the text found, such as “Lorem ipsum” or “TODO”.
      const note = say({ id: "mbqk0n16", defaultMessage: "{kind, select, lorem {Contains lorem ipsum: “{text}”.} bracketed {Contains a bracketed placeholder: “{text}”.} todo {Contains a to-do marker: “{text}”.} other {Contains template wording: “{text}”.}}" }, { kind: PLACEHOLDER_CODE[kind], text: match[0] });

      out.push(finding("placeholder-text", { ...base(page), key: `${where}:${kind}`, field, evidence: { value: cut(value.slice(Math.max(0, at - 40), at + 80), 140), note: speak(note) } }));
    }
  }
  return out;
}

/** example.com addresses, one finding for the whole site: they are one job (put the real addresses in). */
export function exampleAddressChecks(pages: ContentPage[]): Finding[] {
  const found: Array<{ page: ContentPage; value: string }> = [];

  for (const page of pages) {
    const seen = new Set<string>();

    for (const { value } of page.strings) {
      for (const match of value.matchAll(new RegExp(EXAMPLE_ADDRESS.source, "gi"))) {
        if (seen.has(match[0].toLowerCase())) continue;
        seen.add(match[0].toLowerCase());
        found.push({ page, value: match[0] });
      }
    }
  }
  if (!found.length) return [];
  const pagesWith = [...new Map(found.map((item) => [item.page.path, item.page])).values()];

  return [
    finding("placeholder-address", {
      scope: "site",
      evidence: {
        values: [...new Set(found.map((item) => item.value))].slice(0, 12),
        pages: pagesWith.slice(0, 20).map(ref),
        // i18n: Search & AI, under the finding that example addresses (example.com) were left in the site. {count} is how many addresses, {files} in how many files.
        note: speak(say({ id: "tzb06w0u", defaultMessage: "{count, plural, one {# example address} other {# example addresses}} in {files, plural, one {# file} other {# files}}." }, { count: found.length, files: pagesWith.length })),
      },
    }),
  ];
}

export function headingContentChecks(page: ContentPage): Finding[] {
  const out: Finding[] = [];

  if (!visible(page)) return out;
  page.headings.forEach((heading, index) => {
    if (!heading.inBody) return;
    const count = words(heading.text).length;

    if (count === 0 || count > 25) {
      const note = count === 0
        ? /* i18n: Search & AI, under the finding that a heading isn't a heading. */ say({ id: "e6sn0r4b", defaultMessage: "A heading with no words in it." })
        : /* i18n: Search & AI, under the finding that a heading isn't a heading. {count} is how many words it has (more than 25). */ say({ id: "paz8xese", defaultMessage: "{count, plural, other {A heading of # words reads as a paragraph.}}" }, { count });
      // i18n: Search & AI, what an empty heading says, shown where its text would be.
      const empty = say({ id: "mh4cqc2m", defaultMessage: "(empty)" });

      out.push(finding("heading-decoration", { ...base(page), key: String(index), evidence: { value: heading.text || speak(empty), note: speak(note) } }));
    }
  });
  const bodyHeadings = page.headings.filter((heading) => heading.inBody && heading.level >= 2).length;
  const bodyWords = page.strings.find((entry) => entry.field === null)?.value;
  const count = bodyWords ? words(bodyWords).length : 0;

  if (count > 700 && bodyHeadings === 0) {
    // i18n: Search & AI, the label of a measurement under the finding that a long page has no subheadings: how many words its main text has.
    const label = say({ id: "b6u75z01", defaultMessage: "Words in the main text" });
    // i18n: Search & AI, why a long page with no subheadings is flagged.
    const reasoning = say({ id: "bykj6qle", defaultMessage: "Flagged above 700 words with no subheading at all. Google sets no length; this is about being able to scan the page." });

    out.push(finding("long-no-subheads", { ...base(page), evidence: { measure: { label: speak(label), value: count, limit: 700, unit: "words", reasoning: speak(reasoning) } } }));
  }
  return out;
}

const SHINGLES = new WeakMap<ContentPage, Set<number>>();

/** Shingles per read of a page: an unchanged page (same object from the cache) is never re-shingled. */
function shinglesOf(page: ContentPage): Set<number> {
  let set = SHINGLES.get(page);

  if (!set) {
    set = shingles(page.text);
    SHINGLES.set(page, set);
  }
  return set;
}

export function qualityChecks(ctx: ContentContext, listingKeys: Set<string>, renderedWords?: Map<string, number>): Finding[] {
  const out: Finding[] = [];
  const pages = ctx.pages.filter(visible);
  const lists = new Set(ctx.model.collections.flatMap((collection) => [collection.id.toLowerCase(), collection.label.toLowerCase()]));

  for (const page of pages) {
    if (page.url === "/" || listingKeys.has(pathKey(page.url ?? ""))) continue;
    // A section that shows other entries (posts, a changelog, a team) makes the page longer than its own fields.
    if (page.sections.some((type) => lists.has(type.toLowerCase()) || /posts|list|feed|archive|latest|index|team|changelog|customers|logos|gallery/i.test(type))) continue;
    const sent = renderedWords?.get(pathKey(page.url ?? ""));

    if (sent !== undefined && sent >= 60) continue;
    if (page.words < 60) {
      // i18n: Search & AI, the label of a measurement under the finding that a page has very little text: how many words its content has.
      const label = say({ id: "gt611opj", defaultMessage: "Words of text in the content" });
      // i18n: Search & AI, how a page's words were counted, and why under 60 is flagged.
      const reasoning = say({ id: "wn8a3hlp", defaultMessage: "Counted from the page's own fields and main text. Google has no word-count target; under 60 words there is little to read or quote." });

      out.push(finding("thin-page", { ...base(page), evidence: { measure: { label: speak(label), value: page.words, limit: 60, unit: "words", reasoning: speak(reasoning) } } }));
    }
  }
  const docs = pages.filter((page) => page.words >= 150).map((page) => ({ id: page.path, shingles: shinglesOf(page) }));

  for (const pair of similarPairs(docs, 0.8)) {
    const a = pages.find((page) => page.path === pair.a)!;
    const b = pages.find((page) => page.path === pair.b)!;

    // i18n: Search & AI, the label of a measurement under the finding that two pages are nearly the same: how many runs of five words they share, in percent.
    const label = say({ id: "ui8dsnr4", defaultMessage: "Shared five-word phrases" });
    // i18n: Search & AI, how two pages' likeness was measured. Jaccard similarity and shingles are technical terms (runs of five words).
    const reasoning = say({ id: "evoobylq", defaultMessage: "Jaccard similarity of five-word shingles, in percent. Flagged at 80% or more, for pages of 150 words or more." });

    out.push(finding("near-duplicate", { ...base(a), key: b.path, evidence: { pages: [ref(b)], measure: { label: speak(label), value: Math.round(pair.similarity * 100), limit: 80, unit: "words", reasoning: speak(reasoning) } } }));
  }
  return out;
}

export function aiContentChecks(ctx: ContentContext, page: ContentPage): Finding[] {
  const out: Finding[] = [];

  if (!visible(page)) return out;
  if (page.url === "/" && ctx.siteName.trim()) {
    const opening = words(page.text).slice(0, 150);
    // A name in a script written without spaces is looked for whole: its pieces (東京|ガス|株式会社) are often words any company uses.
    const name = words(ctx.siteName).filter((word) => word.length >= 4);
    const mentioned = unspaced(ctx.siteName)
      ? opening.join("").includes(words(ctx.siteName).join(""))
      : name.length
        ? name.some((word) => opening.join(" ").includes(word))
        : opening.join(" ").includes(ctx.siteName.toLowerCase());

    if (!mentioned) {
      // i18n: Search & AI, under the finding that the home page's first screen doesn't say who this is. {name} is the site's name.
      const note = say({ id: "ciglte5a", defaultMessage: "“{name}” doesn't appear in the first 150 words of the page's text." }, { name: ctx.siteName });

      out.push(finding("ai-intro-unclear", { ...base(page), write: "intro", evidence: { value: cut(page.text, 220), note: speak(note) } }));
    }
  }
  const text = page.text;
  const hasFacts = /[£$€]\s?\d|\d\s?(am|pm)\b|\b\d{1,2}[:.]\d{2}\b/i.test(text);

  page.images.forEach((image) => {
    const file = image.src.split(/[?#]/)[0]!.split("/").pop() ?? "";

    if (!(FACT_FILE.test(file) || FACT_ALT.test(image.alt ?? "")) || hasFacts) return;
    // i18n: Search & AI, under the finding that facts may be only in a picture, below the picture's address.
    const note = say({ id: "zuzbahbv", defaultMessage: "The picture's name or description suggests prices or times, and the page's text has none." });

    out.push(finding("facts-in-images", { ...base(page), key: image.src, field: image.field, evidence: { value: image.src, note: speak(note) } }));
  });
  return out;
}

export function bylineChecks(ctx: ContentContext, page: ContentPage): Finding[] {
  const collection = ctx.model.collections.find((c) => c.id === page.collection);

  if (!visible(page) || !collection) return [];
  const out: Finding[] = [];

  if (collection.dateField && !page.date.value) {
    // i18n: Search & AI, Site checks: the title of the finding that a post or page has no date.
    const title = say({ id: "o6846avz", defaultMessage: "No date" });
    // i18n: Search & AI, under the finding that a post or page has no date. {collection} is the site's own name for that kind of page, in lower case, such as “posts” or “events”.
    const note = say({ id: "v31bjjec", defaultMessage: "Other {collection} carry a date." }, { collection: collection.label.toLowerCase() });

    out.push(finding("byline-missing", { ...base(page), key: "date", field: page.date.field, title: speak(title), evidence: { note: speak(note) } }));
  }
  if (page.author.field && !page.author.value) {
    // i18n: Search & AI, Site checks: the title of the finding that a post or page has no author.
    const title = say({ id: "qvtyouvq", defaultMessage: "No author" });
    // i18n: Search & AI, under the finding that a post or page has no author.
    const note = say({ id: "kd8wrxuy", defaultMessage: "This kind of page has an author field, and it's empty." });

    out.push(finding("byline-missing", { ...base(page), key: "author", field: page.author.field, title: speak(title), evidence: { note: speak(note) } }));
  }
  return out;
}

export function upcomingChecks(ctx: ContentContext, page: ContentPage): Finding[] {
  const collection = ctx.model.collections.find((c) => c.id === page.collection);

  if (!visible(page) || !collection || !page.date.value) return [];
  if (!EVENTISH.test(`${collection.id} ${collection.label}`)) return [];
  const when = Date.parse(page.date.value);

  if (Number.isNaN(when) || when >= ctx.now.getTime() - 24 * 3600_000) return [];
  // i18n: Search & AI, under the finding that a page presents a date that has passed as upcoming. {collection} is the site's own name for that kind of page, such as Events.
  const note = say({ id: "a5kfc1ua", defaultMessage: "It's in “{collection}”, and that date has passed." }, { collection: collection.label });

  return [finding("date-past-upcoming", { ...base(page), field: page.date.field, evidence: { value: page.date.value, note: speak(note) } })];
}

/** Section headings carry no level in content, so they don't count as subheadings here. */
export function navTargets(model: SiteModel, pages: ContentPage[]): Set<string> {
  const data = new Set(model.collections.filter((collection) => collection.kind === "data").map((collection) => collection.id));
  const out = new Set<string>();

  for (const page of pages) {
    if (!data.has(page.collection)) continue;
    for (const link of page.links) if (isLocal(link.href)) out.add(pathKey(link.href));
  }
  return out;
}

export function fieldEquals(a: FieldPath | null | undefined, b: FieldPath | null | undefined): boolean {
  return (a ?? []).join("\u0000") === (b ?? []).join("\u0000");
}
