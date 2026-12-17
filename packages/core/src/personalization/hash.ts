/**
 * The hash a version of a section keeps of the parts of the section it
 * overrides (`writtenAgainst`), so an edit to those parts can be noticed.
 *
 * sectionHash writes one entry per path: `[path, value]`, or `[path]` where
 * the section has no value there. It sorts the entries by the JSON text of
 * their path and writes the list as JSON with every object's keys sorted and
 * no spaces, leaving out `_key` and `_variants` at any depth: they show
 * nothing, so a nested section given a new `_key` changes no hash. The hash
 * is FNV-1a 64 of that text's UTF-8 bytes, as 16 lowercase hex digits. The
 * browser computes it too, so nothing here needs Node.
 */
import type { SectionVariant } from "../kit";
import type { JsonValue } from "../types";

type JsonObject = { [key: string]: JsonValue };

/** 16 lowercase hex digits: FNV-1a 64 of a section's values (sectionHash). */
export type ContentHash = string & { readonly __contentHash: unique symbol };

const OFFSET = 0xcbf29ce484222325n;
const PRIME = 0x100000001b3n;
const MASK = 0xffffffffffffffffn;

function isPlainObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A section's own keys, which a merge drops at any depth inside a version (merge.ts), and which show nothing. */
function isSectionKey(key: string): boolean {
  return key === "_key" || key === "_variants";
}

function stableJson(value: JsonValue): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (!isPlainObject(value)) return JSON.stringify(value);
  const entries = Object.entries(value)
    .filter(([key]) => !isSectionKey(key))
    .sort(([a], [b]) => (a < b ? -1 : 1));

  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
}

function fnv1a64(text: string): string {
  let hash = OFFSET;

  for (const byte of new TextEncoder().encode(text)) hash = ((hash ^ BigInt(byte)) * PRIME) & MASK;
  return hash.toString(16).padStart(16, "0");
}

/**
 * The paths to `value`'s leaves, from `at`, leaving out `_key` and
 * `_variants`. A list and a scalar are leaves. An empty object has none: laid
 * over the section's own object, it changes nothing.
 */
function leavesOf(value: JsonValue, at: string[]): string[][] {
  if (!isPlainObject(value)) return [at];
  return Object.entries(value)
    .filter(([key]) => !isSectionKey(key))
    .flatMap(([key, item]) => leavesOf(item, [...at, key]));
}

function valueAt(section: JsonObject, path: readonly string[]): JsonValue | undefined {
  let value: JsonValue | undefined = section;

  for (const key of path) value = isPlainObject(value) && Object.hasOwn(value, key) ? value[key] : undefined;
  return value;
}

/**
 * The paths of the section's values `variant` overrides: each leaf of a
 * plain object in its `fields`, and each list or other value as one path.
 * The keys mergeVariant ignores override nothing, at the top of `fields` or,
 * for `_key` and `_variants`, at any depth. Nor does an empty object, a
 * hidden version or one with no `fields`.
 */
export function overriddenPaths(variant: SectionVariant, discriminator = "type"): string[][] {
  if (variant.hidden) return [];
  // merge.ts's isIgnoredField, repeated because these files import nothing.
  const ignored = new Set([discriminator, "id", "_key", "_variants"]);

  return Object.entries(variant.fields ?? {})
    .filter(([key]) => !ignored.has(key))
    .flatMap(([key, value]) => leavesOf(value, [key]));
}

/** The hash of `section`'s own values at `paths` (see the top of this file). */
export function sectionHash(section: JsonObject, paths: ReadonlyArray<readonly string[]>): ContentHash {
  const entries = paths
    .map((path) => {
      const value = valueAt(section, path);

      return { order: JSON.stringify(path), entry: value === undefined ? [[...path]] : [[...path], value] };
    })
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));

  return fnv1a64(stableJson(entries.map(({ entry }) => entry))) as ContentHash;
}

/** Whether the section changed, where `variant` overrides it, since the version was written. Never for a version that overrides nothing. */
export function isStale(section: JsonObject, variant: SectionVariant, discriminator = "type"): boolean {
  const paths = overriddenPaths(variant, discriminator);

  return paths.length > 0 && variant.writtenAgainst !== sectionHash(section, paths);
}
