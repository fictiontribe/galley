/**
 * The keys a section (an item of a `blocks` list) may carry beside its own
 * fields. `_key` is a stable id, unique in the whole entry, since a page can
 * show several lists and a host finds a section by its `_key`: written when a
 * section first needs one, and kept when the section is moved, duplicated or
 * rewritten. `_variants` holds versions of the section a host can choose
 * between (kit.ts SectionVariant). Neither is a field a person edits.
 *
 * Pure, with no imports and no catalogs: the server and the web both use it.
 */

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

export const SECTION_KEY = "_key";
export const SECTION_VARIANTS = "_variants";

export type ReservedSectionKey = typeof SECTION_KEY | typeof SECTION_VARIANTS;

/** A `_key` Galley made (newSectionKey). */
export type SectionKey = string & { readonly __sectionKey: unique symbol };

export function isReservedSectionKey(key: string): key is ReservedSectionKey {
  return key === SECTION_KEY || key === SECTION_VARIANTS;
}

/** Digits and lowercase letters without i, l, o and u, which read as 1, 1, 0 and v. */
const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
const LETTERS = ALPHABET.slice(10);

/**
 * A new `_key`: eight characters, a letter first so YAML never reads it as a
 * number and it can name a CSS class. getRandomValues, unlike randomUUID,
 * works on a page served over plain http.
 */
export function newSectionKey(taken: ReadonlySet<string> = new Set()): SectionKey {
  for (;;) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
    let key = LETTERS[bytes[0]! % LETTERS.length]!;

    for (const byte of bytes.subarray(1)) key += ALPHABET[byte % ALPHABET.length];
    if (!taken.has(key)) return key as SectionKey;
  }
}

function isJsonObject(value: Json | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A copy of `value` with `_key` and `_variants` taken off every object in it, at any depth. */
export function withoutSectionKeys(value: JsonObject): JsonObject;
export function withoutSectionKeys(value: Json): Json;
export function withoutSectionKeys(value: Json): Json {
  if (Array.isArray(value)) return value.map((item) => withoutSectionKeys(item));
  if (!isJsonObject(value)) return value;
  const out: JsonObject = {};

  for (const [key, item] of Object.entries(value)) if (!isReservedSectionKey(key)) out[key] = withoutSectionKeys(item);
  return out;
}

/**
 * A whole section written over `before`: `after`, plus the `_key` of
 * `before` when `after` has none, and its `_variants` when `after` has none
 * and is the same section (no `_key`, or the same one). A new type keeps
 * them too; nothing is dropped without saying so.
 */
export function carrySectionKeys(before: Json | undefined, after: Json): Json {
  if (!isJsonObject(before) || !isJsonObject(after)) return after;
  const out: JsonObject = { ...after };
  const same = !Object.hasOwn(after, SECTION_KEY) || after[SECTION_KEY] === before[SECTION_KEY];

  if (before[SECTION_KEY] !== undefined && !Object.hasOwn(after, SECTION_KEY)) out[SECTION_KEY] = before[SECTION_KEY];
  if (before[SECTION_VARIANTS] !== undefined && !Object.hasOwn(after, SECTION_VARIANTS) && same) out[SECTION_VARIANTS] = before[SECTION_VARIANTS];
  return out;
}
