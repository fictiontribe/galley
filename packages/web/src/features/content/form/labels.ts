/**
 * Plain names for field paths: ["sections", 0, "heading"] → "Sections › Hero › Heading",
 * using the site's own labels and section types.
 */
import type { Field, FieldPath, JsonValue } from "@galley/core/types";
import { quoted } from "@/lib/format";
import { currentIntl } from "@/lib/intl";
import { applyOpsLocal, type DataOp } from "./ops";
import { getAt, type JsonObject } from "./paths";
import { blockLabel, blockTypeOf } from "./summary";

function humanKey(key: string): string {
  const words = key.replace(/[-_]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function labelForPath(fields: readonly Field[], data: JsonValue, path: FieldPath): string {
  const parts: string[] = [];
  let level: readonly Field[] | undefined = fields;
  let current: Field | undefined;
  for (let index = 0; index < path.length; index++) {
    const segment = path[index];
    if (typeof segment === "number") {
      const item = getAt(data, path.slice(0, index + 1));
      if (current?.type === "blocks") {
        parts.push(blockLabel(item, current));
        level = blockTypeOf(item, current)?.fields;
      } else {
        const label = current?.of?.label;
        parts.push(
          label === undefined
            ? /* i18n: One step of a field's place, such as “Links › Item 2 › URL”, for an item of a list whose items the site's config doesn't name. {number} is its place, counted from 1. Short. */ currentIntl().formatMessage({ id: "c3gnqf58", defaultMessage: "Item {number}" }, { number: segment + 1 })
            : /* i18n: One step of a field's place, such as “Links › Link 2 › URL”: an item of a list. {item} is what the site's config calls one item; {number} is its place, counted from 1. Short. */ currentIntl().formatMessage({ id: "il3m5mfm", defaultMessage: "{item} {number}" }, { item: label, number: segment + 1 }),
        );
        level = current?.of?.fields;
      }
      current = undefined;
      continue;
    }
    current = level?.find((field) => field.key === segment);
    parts.push(current?.label ?? humanKey(String(segment)));
    level = current?.fields;
  }
  return parts.join(" › ");
}

/** A short, readable version of a value for "what you typed" lists. */
export function previewValue(value: JsonValue | undefined): string {
  if (value === undefined) return /* i18n: In the list of edits that weren't saved, beside a field the person emptied. */ currentIntl().formatMessage({ id: "f98qwxf6", defaultMessage: "cleared" });
  if (typeof value === "string") return quoted(value.length > 80 ? `${value.slice(0, 78)}…` : value);
  if (typeof value === "boolean")
    return value
      ? /* i18n: In the list of edits that weren't saved, beside a switch the person turned on. */ currentIntl().formatMessage({ id: "c8vrx5cj", defaultMessage: "on" })
      : /* i18n: In the list of edits that weren't saved, beside a switch the person turned off. */ currentIntl().formatMessage({ id: "cns4dapf", defaultMessage: "off" });
  if (typeof value === "number") return currentIntl().formatNumber(value, { useGrouping: false, maximumFractionDigits: 20 });
  if (Array.isArray(value))
    return value.every((item) => typeof item === "string")
      ? currentIntl().formatList(value, { style: "narrow" })
      : /* i18n: In the list of edits that weren't saved, beside a list the person changed: how many items it has. English says “items” even for one, as it always has. */ currentIntl().formatMessage({ id: "wacidki7", defaultMessage: "{count, plural, other {# items}}" }, { count: value.length });
  // i18n: In the list of edits that weren't saved, beside a group of fields the person changed.
  return currentIntl().formatMessage({ id: "y5nrej6b", defaultMessage: "a group of fields" });
}

/** A reorder, addition or removal that a conflict kept from being saved, with the data it was made on. */
export interface StructureLoss {
  op: Extract<DataOp, { op: "insert" | "move" | "remove" }>;
  /** The entry as it was just before this op. */
  data: JsonObject;
}

const lastPart = (label: string) => label.split(" › ").pop() ?? label;

/**
 * One lost reorder, addition or removal in plain words: “Moved “Hero” in
 * Sections”, “Added “Steps” to Sections”, “Removed “Item 2” from Features”.
 */
export function describeStructureLoss(fields: readonly Field[], loss: StructureLoss): string {
  const { op, data } = loss;
  const list = labelForPath(fields, data, op.path);
  if (op.op === "insert") {
    const after = applyOpsLocal(data, [op]);
    const item = lastPart(labelForPath(fields, after, [...op.path, op.index]));
    // i18n: One addition that wasn't saved, in the form's notice about a file that changed while editing. {item} is the section or item's label, such as “Steps”; {list} is where, such as “Sections” or “Links › Item 2”.
    return currentIntl().formatMessage({ id: "c9ms0kv0", defaultMessage: "Added “{item}” to {list}" }, { item, list });
  }
  if (op.op === "move") {
    const item = lastPart(labelForPath(fields, data, [...op.path, op.from]));
    // i18n: One move that wasn't saved, in the form's notice about a file that changed while editing. {item} is the section or item's label, such as “Hero”; {list} is where, such as “Sections”; {position} is the place it was moved to, counted from 1.
    return currentIntl().formatMessage({ id: "krzl0ao6", defaultMessage: "Moved “{item}” in {list} (to position {position})" }, { item, list, position: op.to + 1 });
  }
  const item = lastPart(labelForPath(fields, data, [...op.path, op.index]));
  // i18n: One removal that wasn't saved, in the form's notice about a file that changed while editing. {item} is the section or item's label, such as “Item 2”; {list} is where, such as “Features”.
  return currentIntl().formatMessage({ id: "nw75874d", defaultMessage: "Removed “{item}” from {list}" }, { item, list });
}
