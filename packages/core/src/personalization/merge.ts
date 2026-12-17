/** A version of a section as a host shows it: the section with the version's fields laid over. */
import type { SectionVariant } from "../kit";
import type { JsonValue } from "../types";

type JsonObject = { [key: string]: JsonValue };

function isPlainObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether mergeVariant ignores `key` in a version's `fields`: the section's type, its `id`, `_key` and `_variants` aren't a version's to change. */
export function isIgnoredField(key: string, discriminator = "type"): boolean {
  return key === discriminator || key === "id" || key === "_key" || key === "_variants";
}

/** `value` without `_key` and `_variants` at any depth: nothing in a version is a section. */
function withoutSectionKeys(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(withoutSectionKeys);
  if (!isPlainObject(value)) return value;
  // fromEntries defines each key, so a key named __proto__ stays a key.
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== "_key" && key !== "_variants")
      .map(([key, item]) => [key, withoutSectionKeys(item)] as const),
  );
}

/** `over` laid on `base`: where both hold a plain object they merge the same way; anything else in `over` replaces. */
function laidOver(base: JsonObject, over: JsonObject): JsonObject {
  // A Map and fromEntries, so a key named __proto__ stays a key.
  const out = new Map(Object.entries(base));

  for (const [key, value] of Object.entries(over)) {
    const current = out.get(key);

    out.set(key, isPlainObject(current) && isPlainObject(value) ? laidOver(current, value) : value);
  }
  return Object.fromEntries(out);
}

/**
 * The section as `variant`'s audience sees it. A version that changes only
 * `cta.label` still follows a later edit to the section's `cta.href`. The
 * discriminator, `id`, `_key` and `_variants` in `fields` are ignored, and
 * so are `_key` and `_variants` at any depth inside it: nothing in a version
 * is a section, so the sections nested in it have no keys of their own. The
 * result keeps the section's `_key` and never has `_variants`, so a
 * component that renders versions can't render them again. Neither input
 * is changed.
 */
export function mergeVariant(section: JsonObject, variant: SectionVariant, discriminator = "type"): JsonObject {
  const own = Object.entries(section).filter(([key]) => key !== "_variants");
  const changes = Object.entries(variant.fields ?? {})
    .filter(([key]) => !isIgnoredField(key, discriminator))
    .map(([key, value]) => [key, withoutSectionKeys(value)] as const);

  return laidOver(Object.fromEntries(own), Object.fromEntries(changes));
}
