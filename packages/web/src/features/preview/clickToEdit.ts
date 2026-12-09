/**
 * Click to edit, decided: what a resolver answer lets the person do, and
 * exactly which write it becomes. Nothing here guesses — a write only ever
 * goes to the file and place the resolver named.
 */
import type { EditOp, Field, FieldPath, FieldPlaceStep, JsonValue, ResolveReasonCode, ResolveResult, SourceMatch } from "@galley/core/types";
import { entryName, fileName, friendlyLabel } from "@/lib/format";
import { currentIntl, message } from "@/lib/intl";

export type EditAction =
  /** Retype it on the page: the stored value is exactly the visible text. */
  | { kind: "in-place"; match: SourceMatch }
  /** Edit the stored value as written (it carries formatting the page doesn't show). */
  | { kind: "stored"; match: SourceMatch }
  /** Several places hold this text; the person picks one. */
  | { kind: "choose"; matches: SourceMatch[]; reason: string }
  /** Not content: part of the site's design (its code). Hand it to the assistant. */
  | { kind: "design"; reason: string };

/* i18n: Why clicked text on the previewed page can't be edited there, in the click-to-edit popover under
   “This text is part of the site’s design.” “The assistant can change it for you.” follows. */
const DESIGN_REASON = message({ id: "ac3g4uqc", defaultMessage: "It isn’t stored with the page’s content: it’s part of the site’s design, or worked out from other details, so it can’t be edited here." });
/** Resolver reasons worth passing on as they are (they say something specific); the rest get the plain sentence. */
const SPECIFIC: ReadonlySet<ResolveReasonCode> = new Set(["too-common", "too-short", "no-words"]);

/** What one match allows on its own. */
export function actionForMatch(match: SourceMatch): EditAction {
  if (!match.editable || match.location.kind === "source") {
    return {
      kind: "design",
      // i18n: Why clicked text on the previewed page can't be edited there: it is in the site's code. In the click-to-edit popover; “The assistant can change it for you.” follows.
      reason: currentIntl().formatMessage({ id: "shjbh7hw", defaultMessage: "It’s written into the site’s design, so it can’t be edited here." }),
    };
  }
  return match.plain ? { kind: "in-place", match } : { kind: "stored", match };
}

export function actionFor(result: ResolveResult): EditAction {
  if (result.status === "none" || result.matches.length === 0) {
    return { kind: "design", reason: result.reason && result.reasonCode && SPECIFIC.has(result.reasonCode) ? result.reason : currentIntl().formatMessage(DESIGN_REASON) };
  }
  if (result.status === "unique" && result.matches.length === 1 && result.matches[0]) return actionForMatch(result.matches[0]);
  return {
    kind: "choose",
    matches: result.matches,
    reason: result.reason ?? /* i18n: Under “Which one did you mean?” in the click-to-edit popover, when the clicked text is stored in several places. */ currentIntl().formatMessage({ id: "eivb9v5w", defaultMessage: "This text appears in more than one place. Choose the one you meant." }),
  };
}

/** The write for a new value at a match, or null when the match isn't content. */
export function editFor(match: SourceMatch, value: string): { path: string; ops: EditOp[] } | null {
  switch (match.location.kind) {
    case "field":
      return { path: match.path, ops: [{ op: "set", path: match.location.field, value }] };
    case "body":
      return { path: match.path, ops: [{ op: "body-replace", find: match.value, replace: value }] };
    default:
      return null;
  }
}

/**
 * A field's place in steps, joined: a list item with a type stands for the
 * step before it ("Sections", item 1 of type Hero, "Heading" reads "Hero ›
 * Heading"); `typed` says such an item, counting them from 0 (`depth`).
 * Another step reads as the form names it: a field's label, an item's
 * position from 1 with its type in brackets.
 */
function placeParts(place: readonly FieldPlaceStep[], typed: (type: string, number: number, depth: number) => string): string[] {
  const parts: string[] = [];
  let depth = 0;
  for (let at = 0; at < place.length; at += 1) {
    const step = place[at]!;
    const next = place[at + 1];
    if (next?.kind === "item" && next.type !== undefined) {
      parts.push(typed(next.type, next.index + 1, depth++));
      at += 1;
    } else if (step.kind === "field") parts.push(step.label);
    else parts.push(step.type === undefined ? String(step.index + 1) : `${step.index + 1} (${step.type})`);
  }
  return parts;
}

/** The steps of `plainFieldLabel`, unjoined. */
export function plainPlaceParts(place: readonly FieldPlaceStep[]): string[] {
  return placeParts(place, (type) => type);
}

/**
 * A field's place in the words of the form: Sections, item 1 (Hero),
 * Heading reads "Hero › Heading": the section's own name stands for its place.
 */
export function plainFieldLabel(place: readonly FieldPlaceStep[]): string {
  return plainPlaceParts(place).join(" › ");
}

/**
 * The same place with each section's position kept: Sections, item 2
 * (Features), Button reads "Features (section 2) › Button". For choosing
 * between matches that would otherwise read alike: two "Learn more" buttons
 * in two Features sections.
 */
export function placedFieldLabel(place: readonly FieldPlaceStep[]): string {
  // The outermost list is the page's sections; anything deeper is an item within one ("Item 2").
  return placeParts(place, (type, number, depth) =>
    depth === 0
      ? currentIntl().formatMessage(
          /* i18n: One step of a field's place in the click-to-edit list of places ("Features (section 2) › Button"). {type} is the section's type, as the site names it; {number} is its place on the page, from 1. */
          { id: "ekvl2iah", defaultMessage: "{type} (section {number})" },
          { type, number: String(number) },
        )
      : currentIntl().formatMessage(
          /* i18n: One step of a field's place in the click-to-edit list of places (“Features (section 2) › Question 3 › Answer”): an item
             within a section. {type} is what the site calls the item; {number} is its place, from 1. */
          { id: "tuqsgjgc", defaultMessage: "{type} {number}" },
          { type, number: String(number) },
        ),
  ).join(" › ");
}

/** "Home page › Hero › Heading", "Site settings › Tagline", "About › Body text". */
export function matchLabel(match: SourceMatch, collectionLabel?: string, options: { places?: boolean } = {}): string {
  const title = match.title ? entryName(match.path, match.title) : (collectionLabel ?? entryName(match.path, undefined));
  switch (match.location.kind) {
    case "field":
      return `${title} › ${options.places ? placedFieldLabel(match.location.place) : plainFieldLabel(match.location.place)}`;
    case "body":
      // i18n: Where clicked text is stored, in the click-to-edit popover: the page's main text. {title} is the page's name ("Home page › Body text").
      return currentIntl().formatMessage({ id: "gnanasme", defaultMessage: "{title} › Body text" }, { title });
    default:
      // i18n: Where clicked text is written in the site's code, in the click-to-edit popover. {file} is a file name, {line} a line number in it ("Header.astro · line 12").
      return currentIntl().formatMessage({ id: "cs14nzz9", defaultMessage: "{file} · line {line}" }, { file: fileName(match.path), line: String(match.location.line) });
  }
}

/** The forms an image address can take on the page that point at the same stored value. */
function imageAliases(src: string): string[] {
  const out = new Set<string>([src]);
  try {
    out.add(decodeURI(src));
  } catch {
    // Not encoded.
  }
  // Optimised images (/_image?href=/src/assets/a.png&w=…) name the original in a parameter.
  const query = src.indexOf("?");
  if (query >= 0) {
    const href = new URLSearchParams(src.slice(query + 1)).get("href");
    if (href) out.add(href);
    out.add(src.slice(0, query));
  }
  return [...out];
}

/** Every place in an entry's data whose value is exactly this image's address. */
export function findImageFields(data: { [key: string]: JsonValue }, src: string): FieldPath[] {
  const aliases = new Set(imageAliases(src));
  const found: FieldPath[] = [];
  const walk = (value: JsonValue, at: FieldPath) => {
    if (typeof value === "string") {
      if (aliases.has(value)) found.push(at);
    } else if (Array.isArray(value)) value.forEach((item, index) => walk(item, [...at, index]));
    else if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) walk(item, [...at, key]);
  };
  walk(data, []);
  return found;
}

const humanize = (key: string): string => {
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** A field path in the form's own words: "Sections › Hero › Image". */
export function fieldPathLabel(fields: Field[], data: { [key: string]: JsonValue }, path: FieldPath): string {
  const parts: string[] = [];
  let level: Field[] | undefined = fields;
  let field: Field | undefined;
  let value: JsonValue | undefined = data;
  for (const segment of path) {
    if (typeof segment === "number") {
      const item: JsonValue | undefined = Array.isArray(value) ? value[segment] : undefined;
      const blockKey = field?.discriminator ?? "type";
      const type = item && typeof item === "object" && !Array.isArray(item) ? item[blockKey] : undefined;
      const block = typeof type === "string" ? field?.blocks?.find((candidate) => candidate.type === type) : undefined;
      parts.push(
        block?.label ??
          (typeof type === "string"
            ? humanize(type)
            : /* i18n: One step of an image field's place in the click-to-edit list ("Sections › Logos › Items › Item 1 › Image"), for a list item with no name. {number} counts from 1. */ currentIntl().formatMessage({ id: "xrnpruoq", defaultMessage: "Item {number}" }, { number: segment + 1 })),
      );
      level = block?.fields ?? field?.of?.fields;
      value = item;
      continue;
    }
    field = level?.find((candidate) => candidate.key === segment);
    parts.push(field?.label ?? humanize(segment));
    level = field?.fields;
    value = value && typeof value === "object" && !Array.isArray(value) ? value[segment] : undefined;
  }
  return parts.join(" › ");
}
