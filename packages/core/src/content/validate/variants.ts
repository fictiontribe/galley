/**
 * The rules for a section's other versions (`_variants`, items shaped like
 * kit.ts's SectionVariant). A problem with the list as a whole is recorded
 * on the section, where its card in the form shows it; a version's own
 * problems at their place inside `_variants`. Each rule's severity is fixed
 * here, whatever the section's fields came from.
 */
import type { SectionVariant } from "../../kit";
import { speak } from "../../messages/language";
import { message, say, type Said } from "../../messages/said";
import { isIgnoredField, isStale, MAX_VARIANTS } from "../../personalization";
import { isReservedSectionKey, SECTION_VARIANTS } from "../../sections";
import type { BlockType, Field, FieldPath, JsonValue, ValidationIssue } from "../../types";
import { deepEqual, isObject, type JsonObject } from "../util/json";

/* i18n: A problem with an entry, shown in the editor and in Proof. {field} names one item of a list of sections: the list's name, ›, and the item's
   position, such as “Sections › 2”. _variants is the name of a line in the page's file, kept as written: the other versions of the section a site
   can show in its place. */
const NOT_A_LIST = message({ id: "ox1ieul4", defaultMessage: "The _variants of {field} should be a list of versions of the section." });
/* i18n: A problem with an entry, shown in the editor and in Proof. {field} names one item of a list of sections, such as “Sections › 2”. {count}
   is how many other versions of it the page's file holds, always more than {max}. */
const TOO_MANY = message({ id: "fsbanjcm", defaultMessage: "{field} has {count, plural, other {# other versions}}. A section can have at most {max}." });
/* i18n: A problem with an entry, shown in the editor and in Proof. {number} is the place of one version of a section among its other versions,
   counted from 1; {field} names the section, such as “Sections › 2”. audience and fields are names of lines in the page's file, kept as written. */
const NOT_A_GROUP = message({ id: "xl55kjby", defaultMessage: "Version {number} of {field} should be a group of lines, such as audience and fields." });
/* i18n: A problem with an entry, shown in the editor and in Proof. {number} is the place of one version of a section among its other versions,
   counted from 1; {field} names the section, such as “Sections › 2”. The fields are the lines of the version that change the section. */
const FIELDS_NOT_A_GROUP = message({ id: "vwuuhpal", defaultMessage: "The fields of version {number} of {field} should be a group of lines, one for each field it changes." });
/* i18n: A problem with an entry, shown in the editor and in Proof. {number} is the place of one version of a section among its other versions,
   counted from 1; {field} names the section, such as “Sections › 2”. hidden and “hidden: true” are written in the page's file, kept as written. */
const HIDDEN_NOT_TRUE = message({ id: "s8uzbjio", defaultMessage: "Version {number} of {field} has a hidden line that isn't true. Write hidden: true, or remove the line." });
/* i18n: A problem with an entry, shown in the editor and in Proof. {number} is the place of one version of a section among its other versions,
   counted from 1; {field} names the section, such as “Sections › 2”. writtenAgainst is the name of a line in the page's file, kept as written.
   “How writtenAgainst is computed” is a part of the documentation page “What Arrange needs from a site”. The documentation is in English, so keep
   both names as written. */
const NO_WRITTEN_AGAINST = message({
  id: "fh38gose",
  defaultMessage:
    "Version {number} of {field} has no writtenAgainst text. It holds a hash of the parts of the section the version changes. See “How writtenAgainst is computed” on the docs page “What Arrange needs from a site”.",
});
/* i18n: A problem with an entry, shown in the editor and in Proof. {number} is the place of one version of a section among its other versions,
   counted from 1; {field} names the section, such as “Sections › 2”. The audience is who the version is for; audience is also the name of the
   line in the page's file, kept as written. */
const NO_AUDIENCE = message({ id: "u8eok3yi", defaultMessage: "Version {number} of {field} doesn't name its audience. Write one as text on its audience line." });
/* i18n: A problem with an entry, shown in the editor and in Proof. {number} and {first} are the places of two versions of one section, counted
   from 1; {field} names the section, such as “Sections › 2”. {audience} is who both versions are for, as written in the page's file. */
const SAME_AUDIENCE = message({ id: "uja7hczt", defaultMessage: "Version {number} of {field} is for “{audience}”, like version {first}. Give each version its own audience." });
/* i18n: A problem with an entry, shown in the editor and in Proof. {number} is the place of one version of a section among its other versions,
   counted from 1; {field} names the section, such as “Sections › 2”. {key} is the name of a field, as written in the page's file. */
const NOT_A_FIELD = message({ id: "idfahtgp", defaultMessage: "Version {number} of {field} changes “{key}”, which isn't a field of this section." });
/* i18n: A warning about an entry, shown in the editor and in Proof. {number} is the place of one version of a section among its other versions,
   counted from 1; {field} names the section, such as “Sections › 2”. {key} is a name in the page's file (the section's type, id, _key or _variants). */
const IGNORED = message({ id: "xvo8fam6", defaultMessage: "Version {number} of {field} changes “{key}”, which a version can't change, so it is ignored." });
/* i18n: A problem with an entry, shown in the editor and in Proof. {number} is the place of one version of a section among its other versions,
   counted from 1; {field} names the section, such as “Sections › 2”. {key} is the name of a field that holds a number or a price, as written in
   the page's file, or the names on the way to it joined by ›, with a list's items counted from 1, such as “tiers › 1 › price”. */
const PRICE = message({ id: "m53z355z", defaultMessage: "Version {number} of {field} changes “{key}”, but versions never change numbers or prices. Remove it from the version." });
/* i18n: A problem with an entry, shown in the editor and in Proof. {number} is the place of one version of a section among its other versions,
   counted from 1; {field} names the section, such as “Sections › 1”. The page's heading is its main title. */
const HIDES_FIRST = message({ id: "f3sax2yq", defaultMessage: "The first section holds the page's heading, so it can't be hidden. Version {number} of {field} hides it." });
/* i18n: A warning about an entry, shown in the editor and in Proof. {field} names one item of a list of sections, such as “Sections › 2”;
   {audience} is who one of its other versions is for, as written in the page's file. Keep “Original changed, check this.” short: it is read first. */
const STALE = message({ id: "bwfo17ux", defaultMessage: "Original changed, check this. {field} changed in what its version for “{audience}” replaces, since that version was written." });
/* i18n: One step of a field's place, such as “Sections › 2 (Hero) › Version 1 › Heading”: one of a section's other versions. {number} is its place
   among them, counted from 1. Short. */
const VERSION_STEP = message({ id: "h5ubwb7o", defaultMessage: "Version {number}" });

/** A section of a blocks list, and what validate.ts lends to check its versions. */
export interface VariantsCheck {
  section: JsonObject;
  block: BlockType;
  discriminator: string;
  /** The section's place in the entry. */
  at: FieldPath;
  /** The section's name in messages: “Sections › 2”. */
  name: string;
  /** The first section of a list at the top of the entry, which holds the page's heading. */
  first: boolean;
  report: (issue: Omit<ValidationIssue, "path">) => void;
  /** Checks a value against its field definition as the section's own value is checked, naming it `label`. */
  checkValue: (field: Field, value: JsonValue, at: FieldPath, label: string) => void;
}

/** A number or a price a version changes: its place, and its name in messages, “tiers › 1 › price”. */
interface Price {
  at: FieldPath;
  name: string;
}

/** The section's own value at `key` of `own`, or undefined where it has none. */
function ownAt(own: JsonValue | undefined, key: string | number): JsonValue | undefined {
  if (Array.isArray(own)) return typeof key === "number" ? own[key] : undefined;
  return isObject(own) && Object.hasOwn(own, key) ? own[key] : undefined;
}

/**
 * The prices a version changes in a group of lines, `fields` defining them
 * where the site does: a line named for a price, or one found inside a line.
 * `own` is the section's own value at the same place. A `_key` or
 * `_variants` here is left out, as a merge drops it.
 */
function pricesAmong(fields: Field[] | undefined, value: JsonObject, own: JsonValue | undefined, at: FieldPath, name: string): Price[] {
  return Object.entries(value).flatMap(([key, inner]) => {
    if (isReservedSectionKey(key)) return [];
    const where = [...at, key];
    const named = `${name} › ${key}`;

    if (/price/i.test(key)) return deepEqual(inner, ownAt(own, key)) ? [] : [{ at: where, name: named }];
    return pricesIn(fields?.find((field) => field.key === key), inner, ownAt(own, key), where, named);
  });
}

/**
 * The numbers and prices a version changes in `value`, at any depth: a value
 * whose field is a number, and a line named for a price, where either differs
 * from `own`, the section's own value at the same place. A version replaces
 * a list whole, so one that renames a tier carries the tier's price as it
 * is, and that is no change. A place the section doesn't have is a change.
 * `field` defines `value` where the site does; its `fields`, `of` and
 * `blocks` define what is inside.
 */
function pricesIn(field: Field | undefined, value: JsonValue, own: JsonValue | undefined, at: FieldPath, name: string): Price[] {
  if (field?.type === "number") return deepEqual(value, own) ? [] : [{ at, name }];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => {
      const where = [...at, index];
      const named = `${name} › ${index + 1}`;

      if (field?.type !== "blocks") return pricesIn(field?.of, item, ownAt(own, index), where, named);
      if (!isObject(item)) return [];
      const type = item[field.discriminator ?? "type"];

      return pricesAmong(field.blocks?.find((block) => block.type === type)?.fields, item, ownAt(own, index), where, named);
    });
  }
  return isObject(value) ? pricesAmong(field?.fields, value, own, at, name) : [];
}

/** A version as kit.ts types it, or null when one of its lines has the wrong kind of value. */
function parsed(item: JsonObject): SectionVariant | null {
  const { audience, fields, hidden, writtenAgainst } = item;

  if (typeof audience !== "string" || typeof writtenAgainst !== "string") return null;
  if ((fields !== undefined && !isObject(fields)) || (hidden !== undefined && hidden !== true)) return null;
  return { audience, writtenAgainst, ...(fields ? { fields } : {}), ...(hidden ? { hidden } : {}) };
}

export function checkVariants({ section, block, discriminator, at, name, first, report, checkValue }: VariantsCheck): void {
  if (!Object.hasOwn(section, SECTION_VARIANTS)) return;
  const versions = section[SECTION_VARIANTS];
  const error = (code: string, said: Said, field: FieldPath) => report({ severity: "error", code, message: speak(said), field });

  if (!Array.isArray(versions)) {
    error("variant-shape", say(NOT_A_LIST, { field: name }), at);
    return;
  }
  if (versions.length > MAX_VARIANTS) error("variant-count", say(TOO_MANY, { field: name, count: versions.length, max: MAX_VARIANTS }), at);
  // Each audience, trimmed and in lower case, with the first version for it: “Teams” and “ teams ” are one audience.
  const audiences = new Map<string, number>();

  versions.forEach((item, index) => {
    const here = [...at, SECTION_VARIANTS, index];
    const number = index + 1;

    if (!isObject(item)) {
      error("variant-shape", say(NOT_A_GROUP, { field: name, number }), here);
      return;
    }
    const { audience, fields } = item;
    const same = typeof audience === "string" ? audience.trim().toLowerCase() : "";
    const seen = audiences.get(same);

    if (typeof audience !== "string" || same === "") error("variant-audience", say(NO_AUDIENCE, { field: name, number }), [...here, "audience"]);
    else if (seen !== undefined) error("variant-audience", say(SAME_AUDIENCE, { field: name, number, audience, first: seen + 1 }), [...here, "audience"]);
    else audiences.set(same, index);

    if (fields !== undefined && !isObject(fields)) error("variant-shape", say(FIELDS_NOT_A_GROUP, { field: name, number }), [...here, "fields"]);
    for (const [key, value] of Object.entries(isObject(fields) ? fields : {})) {
      const where = [...here, "fields", key];
      const field = block.fields.find((candidate) => candidate.key === key);

      if (isIgnoredField(key, discriminator)) report({ severity: "warning", code: "variant-field", message: speak(say(IGNORED, { field: name, number, key })), field: where });
      else if (!field) error("variant-field", say(NOT_A_FIELD, { field: name, number, key }), where);
      else if ((field.type === "number" || /price/i.test(key)) && !deepEqual(value, ownAt(section, key))) error("variant-price", say(PRICE, { field: name, number, key }), where);
      else {
        for (const price of pricesIn(field, value, ownAt(section, key), where, key)) error("variant-price", say(PRICE, { field: name, number, key: price.name }), price.at);
        checkValue(field, value, where, `${name} (${block.label}) › ${speak(say(VERSION_STEP, { number }))} › ${field.label}`);
      }
    }

    if (Object.hasOwn(item, "hidden") && item.hidden !== true) error("variant-shape", say(HIDDEN_NOT_TRUE, { field: name, number }), [...here, "hidden"]);
    else if (item.hidden === true && first) error("variant-hidden-first", say(HIDES_FIRST, { field: name, number }), [...here, "hidden"]);
    if (typeof item.writtenAgainst !== "string") error("variant-shape", say(NO_WRITTEN_AGAINST, { field: name, number }), [...here, "writtenAgainst"]);

    const variant = parsed(item);

    if (variant && isStale(section, variant, discriminator)) {
      report({ severity: "warning", code: "variant-stale", message: speak(say(STALE, { field: name, audience: variant.audience })), field: here });
    }
  });
}
