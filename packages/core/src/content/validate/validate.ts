/**
 * Entry validation: required fields, types, allowed values, dates, block
 * types, images that are not in the media library and internal links that
 * match no page. Rules that came from inference are warnings — inference can
 * be wrong — while schema and config rules are errors. Unknown extra keys are
 * only ever warnings.
 */
import type { Entry, Field, FieldPath, JsonValue, SiteModel, ValidationIssue } from "../../types";
import type { ValidationContext } from "../model";
import { speak } from "../../messages/language";
import { message, say, type Said } from "../../messages/said";
import { isRedirectsFile } from "../../redirects/locate";
import { SECTION_KEY, SECTION_VARIANTS } from "../../sections";
import { validateKitFile } from "../../site-kit/validate";
import { isObject } from "../util/json";
import { checkVariants } from "./variants";

const DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const COLOR = /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\(.+\)|hsla?\(.+\)|[a-z]+)$/i;
const LOCAL_LINK = /^\/(?!\/)/;

// i18n: A warning about an entry, shown in the editor and in Proof. {field} is a key in the file that its content type doesn't name.
const UNKNOWN_FIELD = message({ id: "j6ybcz1k", defaultMessage: "“{field}” isn't one of the fields this content type defines. It is kept as it is." });
// i18n: A problem with an entry, shown in the editor and in Proof. {field} is a field's name, such as “Title”, or the names on the way to it joined by ›.
const REQUIRED = message({ id: "l9l9vsro", defaultMessage: "“{field}” is required." });
// i18n: A problem with an entry, shown in the editor and in Proof. {field} is a field's name, such as “Title”, or the names on the way to it joined by ›. {kind} is the kind of value the field takes.
const WRONG_TYPE = message({
  id: "frq2giwm",
  defaultMessage:
    "“{field}” should be {kind, select, number {a number} boolean {on or off (true or false)} select {one of the listed choices} image {an image path} url {a link} tags {a list of words} list {a list} object {a group of fields} blocks {a list of sections} other {text}}.",
});
// i18n: A problem with an entry, shown in the editor and in Proof. {field} is a field's name, such as “Published”. The date is an example: keep its form (year-month-day).
const NOT_A_DATE = message({ id: "tsd94otz", defaultMessage: "“{field}” should be a date like 2026-03-14." });
// i18n: A problem with an entry, shown in the editor and in Proof. {field} is a field's name; {value} what the entry holds; {options} the values the field takes, as written in the site.
const NOT_AN_OPTION = message({ id: "vdnhzjhm", defaultMessage: "“{field}” is “{value}”, which isn't one of: {options}." });
// i18n: A warning about an entry, shown in the editor and in Proof. {field} is a field's name, such as “Accent”. #1a2b3c is an example colour: keep it as written.
const NOT_A_COLOUR = message({ id: "eq0gqjwc", defaultMessage: "“{field}” should be a colour like #1a2b3c." });
// i18n: A problem with an entry, shown in the editor and in Proof. {field} names one item of a list of sections: the list's name, ›, and the item's position, such as “Sections › 2”.
const NOT_A_SECTION = message({ id: "xibbljs4", defaultMessage: "{field} should be a section with fields." });
// i18n: A problem with an entry, shown in the editor and in Proof. {field} names one item of a list of sections: the list's name, ›, and the item's position, such as “Sections › 2”. {type} is the kind of section the entry names, as written in it.
const UNKNOWN_SECTION = message({ id: "rs80v53l", defaultMessage: "{field} is a “{type}” section, which this site doesn't define." });
// i18n: A problem with an entry, shown in the editor and in Proof. {field} names one item of a list of sections: the list's name, ›, and the item's position, such as “Sections › 2”.
const UNTYPED_SECTION = message({ id: "io9miph4", defaultMessage: "{field} doesn't say what kind of section it is." });
/* i18n: A problem with an entry, shown in the editor and in Proof. {field} names one item of a list of sections: the list's name, ›, and the item's
   position, such as “Sections › 2”. _key is the name of a line in the page's file, kept as written; k7mq2xab is an example value, kept as written. */
const BAD_SECTION_KEY = message({ id: "nzo83a1l", defaultMessage: "The _key of {field} is empty or isn't text. Write a value such as k7mq2xab in the file, or remove the line." });
/* i18n: A problem with an entry, shown in the editor and in Proof. {field} and {first} each name one item of a list of sections, the same list or
   two of the page's lists: the list's name, ›, and the item's position, such as “Sections › 3” and “Sections › 1”. _key is the name of a line in
   the page's file, kept as written. */
const DUPLICATE_SECTION_KEY = message({ id: "hs3asdmh", defaultMessage: "{field} has the same _key as {first}. Change one of them in the file so each section has its own." });
/* i18n: A problem with an entry, shown in the editor and in Proof. {field} names one item of a list of sections: the list's name, ›, and the item's
   position, such as “Sections › 2”. Other versions are versions of the section a site can show in its place. _key and _variants are names of lines
   in the page's file, kept as written; k7mq2xab is an example value, kept as written. */
const VERSIONS_WITHOUT_KEY = message({ id: "m7cx2hwl", defaultMessage: "{field} has other versions (_variants) but no _key. Add a _key such as k7mq2xab in the file, or remove its _variants." });

/** The kinds of value a field can be found not to be (WRONG_TYPE). */
type Expected = "number" | "boolean" | "select" | "image" | "url" | "text" | "tags" | "list" | "object" | "blocks";

interface Walk {
  ctx: ValidationContext;
  path: string;
  issues: ValidationIssue[];
  /** Off for the redirects list: its addresses are old and new addresses, not links (see isRedirectsFile). */
  links: boolean;
  /** Each section `_key` met so far, with the name of the first section that has it, from any list in the entry. */
  keys: Map<string, string>;
  /**
   * Whether a blocks list's items are sections. Off inside a section's other
   * versions: a version's values are never sections, so no `_key` or
   * `_variants` rule applies to them and none of their `_key`s count.
   */
  sections: boolean;
}

function severity(field: Field): ValidationIssue["severity"] {
  return field.source === "inferred" ? "warning" : "error";
}

function isEmpty(value: JsonValue | undefined): boolean {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

/** Strips query and hash so "/pricing/#plans" checks "/pricing/". */
function linkTarget(href: string): string {
  return href.split(/[?#]/)[0] ?? href;
}

function looksLikeFile(path: string): boolean {
  return /\.[a-z0-9]{2,5}$/i.test(path);
}

/** The warning for a link to no page: in the field `label`, or in the main text (null). */
function brokenLink(target: string, label: string | null): Said {
  // i18n: A warning about an entry, shown in the editor and in Proof. {target} is the page address the link goes to, such as /pricing/.
  if (label === null) return say({ id: "qav1feti", defaultMessage: "The link to {target} in the main text doesn't match any page on the site." }, { target });
  // i18n: A warning about an entry, shown in the editor and in Proof. {target} is the page address the link goes to, such as /pricing/; {field} the name of the field it is in.
  return say({ id: "cj9whbb2", defaultMessage: "The link to {target} in “{field}” doesn't match any page on the site." }, { target, field: label });
}

/** The warning for a picture that isn't in the media folders: in the field `label`, or in the main text (null). */
function brokenImage(target: string, label: string | null): Said {
  // i18n: A warning about an entry, shown in the editor and in Proof. {target} is the picture's address, such as /images/hero.png.
  if (label === null) return say({ id: "q05idcdf", defaultMessage: "The main text uses {target}, which isn't in the site's media folders." }, { target });
  // i18n: A warning about an entry, shown in the editor and in Proof. {field} is the name of the field; {target} the picture's address, such as /images/hero.png.
  return say({ id: "lpuvjsc7", defaultMessage: "“{field}” uses {target}, which isn't in the site's media folders." }, { field: label, target });
}

/** `label`: the field the link is in, or null for the main text. */
function checkLink(walk: Walk, href: string, label: string | null, field?: FieldPath): void {
  if (!walk.links || !LOCAL_LINK.test(href)) return;
  const target = linkTarget(href);

  if (target === "" || target === "/") return;
  if (walk.ctx.routeExists(target) || (looksLikeFile(target) && walk.ctx.mediaExists(target))) return;
  walk.issues.push({
    severity: "warning",
    code: "broken-link",
    message: speak(brokenLink(target, label)),
    target,
    path: walk.path,
    ...(field ? { field } : {}),
  });
}

function checkImage(walk: Walk, src: string, label: string | null, field?: FieldPath): void {
  if (!LOCAL_LINK.test(src)) return;
  const target = linkTarget(src);

  if (walk.ctx.mediaExists(target)) return;
  walk.issues.push({
    severity: "warning",
    code: "broken-image",
    message: speak(brokenImage(target, label)),
    target,
    path: walk.path,
    ...(field ? { field } : {}),
  });
}

/** Links and images written in markdown or HTML inside a string. */
function checkMarkup(walk: Walk, text: string, label: string | null, field?: FieldPath): void {
  for (const match of text.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?[^)]*\)/g)) checkImage(walk, match[1]!, label, field);
  for (const match of text.matchAll(/(?<!!)\[[^\]]*\]\(\s*<?([^)\s>]+)>?[^)]*\)/g)) checkLink(walk, match[1]!, label, field);
  for (const match of text.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)) checkImage(walk, match[1]!, label, field);
  for (const match of text.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/gi)) checkLink(walk, match[1]!, label, field);
}

function issue(walk: Walk, field: Field, code: string, said: Said, path: FieldPath, forced?: ValidationIssue["severity"]): void {
  walk.issues.push({ severity: forced ?? severity(field), code, message: speak(said), path: walk.path, field: path });
}

function checkObject(walk: Walk, fields: Field[], value: { [key: string]: JsonValue }, path: FieldPath, trail: string, reportExtras: boolean): void {
  for (const field of fields) checkValue(walk, field, value[field.key], [...path, field.key], trail ? `${trail} › ${field.label}` : field.label);
  if (!reportExtras) return;
  for (const key of Object.keys(value)) {
    if (fields.some((field) => field.key === key)) continue;
    walk.issues.push({ severity: "warning", code: "unknown-field", message: speak(say(UNKNOWN_FIELD, { field: key })), path: walk.path, field: [...path, key] });
  }
}

/** A section's `_key`: text, not empty, its own in the entry, and there when the section has other versions. */
function checkSectionKey(walk: Walk, field: Field, section: { [key: string]: JsonValue }, at: FieldPath, name: string): void {
  const versions = section[SECTION_VARIANTS];

  if (Object.hasOwn(section, SECTION_KEY)) {
    const own = section[SECTION_KEY];
    const first = typeof own === "string" ? walk.keys.get(own) : undefined;

    if (typeof own !== "string" || own === "") issue(walk, field, "type", say(BAD_SECTION_KEY, { field: name }), [...at, SECTION_KEY], "error");
    else if (first !== undefined) issue(walk, field, "duplicate-key", say(DUPLICATE_SECTION_KEY, { field: name, first }), at, "error");
    else walk.keys.set(own, name);
  } else if (Array.isArray(versions) && versions.length > 0) issue(walk, field, "missing-key", say(VERSIONS_WITHOUT_KEY, { field: name }), at, "error");
}

function checkValue(walk: Walk, field: Field, value: JsonValue | undefined, path: FieldPath, label: string): void {
  if (isEmpty(value)) {
    if (field.required && !(field.type === "boolean" && value === false)) issue(walk, field, "required", say(REQUIRED, { field: label }), path, field.source === "inferred" ? "warning" : "error");
    return;
  }
  const wrongType = (kind: Expected) => issue(walk, field, "type", say(WRONG_TYPE, { field: label, kind }), path);

  switch (field.type) {
    case "number":
      if (typeof value !== "number") wrongType("number");
      return;
    case "boolean":
      if (typeof value !== "boolean") wrongType("boolean");
      return;
    case "date":
    case "datetime":
      if (typeof value !== "string" || !DATE.test(value.trim()) || Number.isNaN(Date.parse(value))) {
        issue(walk, field, "date", say(NOT_A_DATE, { field: label }), path);
      }
      return;
    case "select":
      if (typeof value !== "string") wrongType("select");
      else if (field.options && !field.options.includes(value)) {
        issue(walk, field, "enum", say(NOT_AN_OPTION, { field: label, value, options: field.options.join(", ") }), path);
      }
      return;
    case "color":
      if (typeof value !== "string" || !COLOR.test(value.trim())) issue(walk, field, "type", say(NOT_A_COLOUR, { field: label }), path, "warning");
      return;
    case "image":
      if (typeof value === "string") checkImage(walk, value, label, path);
      else if (!isObject(value)) wrongType("image");
      return;
    case "url":
      if (typeof value === "string") checkLink(walk, value, label, path);
      else wrongType("url");
      return;
    case "string":
    case "text":
    case "markdown":
    case "reference":
      if (typeof value !== "string") {
        if (typeof value === "number" || typeof value === "boolean") return; // read back as text; harmless
        wrongType("text");
        return;
      }
      if (field.type === "markdown" || field.type === "text") checkMarkup(walk, value, label, path);
      return;
    case "tags":
      if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) wrongType("tags");
      return;
    case "list":
      if (!Array.isArray(value)) {
        wrongType("list");
        return;
      }
      if (field.of) value.forEach((item, index) => checkValue(walk, field.of!, item, [...path, index], `${label} › ${index + 1}`));
      return;
    case "object":
      if (!isObject(value)) {
        wrongType("object");
        return;
      }
      if (field.fields) checkObject(walk, field.fields, value, path, label, field.source !== "inferred");
      return;
    case "blocks": {
      if (!Array.isArray(value)) {
        wrongType("blocks");
        return;
      }
      const key = field.discriminator ?? "type";

      value.forEach((item, index) => {
        const at = [...path, index];
        const name = `${label} › ${index + 1}`;

        if (!isObject(item)) {
          issue(walk, field, "type", say(NOT_A_SECTION, { field: name }), at);
          return;
        }
        if (walk.sections) checkSectionKey(walk, field, item, at, name);
        const type = item[key];
        const block = typeof type === "string" ? field.blocks?.find((candidate) => candidate.type === type) : undefined;

        if (!block) {
          issue(walk, field, "unknown-block", typeof type === "string" ? say(UNKNOWN_SECTION, { field: name, type }) : say(UNTYPED_SECTION, { field: name }), at);
          return;
        }
        checkObject(walk, block.fields, item, at, `${name} (${block.label})`, false);
        if (!walk.sections) return;
        const inVersion: Walk = { ...walk, sections: false };

        checkVariants({ section: item, block, discriminator: key, at, name, first: index === 0 && path.length === 1, report: (found) => walk.issues.push({ ...found, path: walk.path }), checkValue: (inner, version, where, said) => checkValue(inVersion, inner, version, where, said) });
      });
      return;
    }
    default:
      return;
  }
}

export function validateEntry(model: SiteModel, entry: Entry, ctx: ValidationContext): ValidationIssue[] {
  const collection = model.collections.find((candidate) => candidate.id === entry.collection);
  // An old address in the redirects list is meant to match no page; the Redirects screen reports the ones that lead nowhere.
  const walk: Walk = { ctx, path: entry.path, issues: [], links: !isRedirectsFile(model, entry.path), keys: new Map(), sections: true };

  if (!collection) return [];
  // Site-kit files (forms, the scripts setup) are checked with the kit's own schema, in its own words.
  if (collection.kit) return validateKitFile(collection.kit, entry.data, entry.path, { allowFormScripts: model.kit?.allowFormScripts === true, routeExists: (url) => ctx.routeExists(url) });
  const declared = collection.fields.some((field) => field.source !== "inferred");

  checkObject(walk, collection.fields, entry.data, [], "", false);
  if (declared) {
    for (const key of Object.keys(entry.data)) {
      if (collection.fields.some((field) => field.key === key)) continue;
      walk.issues.push({ severity: "warning", code: "unknown-field", message: speak(say(UNKNOWN_FIELD, { field: key })), path: entry.path, field: [key] });
    }
  }
  if (entry.body) checkMarkup(walk, entry.body, null);
  return walk.issues;
}
