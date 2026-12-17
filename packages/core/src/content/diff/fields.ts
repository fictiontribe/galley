/**
 * Semantic field diffs for the Proof screen: what changed, in the words the
 * form uses ("Hero › Heading", "Sections › 2 (Feature grid) › Title"), not
 * as YAML lines. Lists of objects are aligned item by item (lists.ts) so
 * inserting a section reads as one added section, dragging one reads as one
 * move, and two different sections are never compared field by field.
 */
import { SECTION_KEY } from "../../sections";
import type { Collection, Field, FieldChange, FieldPath, FieldPlaceStep, JsonValue } from "../../types";
import { DISCRIMINATORS } from "../schema/infer";
import { deepEqual, isObject } from "../util/json";
import { labelForBlockType, labelForKey } from "../util/text";
import { planList } from "./lists";

interface Context {
  out: FieldChange[];
}

function fieldFor(fields: Field[] | undefined, key: string): Field | undefined {
  return fields?.find((field) => field.key === key);
}

/** A list item's step: its position, and the label of its type when it has one, else the site's name for one item of its list. */
function itemStep(item: JsonValue | undefined, field: Field | undefined, index: number): FieldPlaceStep {
  const untyped: FieldPlaceStep = field?.type === "list" && field.of?.label ? { kind: "item", index, item: field.of.label } : { kind: "item", index };

  if (!isObject(item)) return untyped;
  const discriminator = field?.discriminator ?? DISCRIMINATORS.find((key) => typeof item[key] === "string");

  if (!discriminator || typeof item[discriminator] !== "string") return untyped;
  const type = item[discriminator] as string;
  const block = field?.blocks?.find((candidate) => candidate.type === type);

  return { kind: "item", index, type: block?.label ?? labelForBlockType(type) };
}

function fieldStep(field: Field | undefined, key: string): FieldPlaceStep {
  return { kind: "field", label: field?.label ?? labelForKey(key) };
}

/** A place as one line, for agents and logs: "Sections › 2 (Feature grid) › Title". The app says it in its own words from the steps. */
export function labelOfPlace(place: readonly FieldPlaceStep[]): string {
  return place
    .map((step) => (step.kind === "field" ? step.label : step.type === undefined ? String(step.index + 1) : `${step.index + 1} (${step.type})`))
    .join(" › ");
}

function fieldsOfItem(item: JsonValue | undefined, field: Field | undefined): Field[] | undefined {
  if (!field) return undefined;
  if (field.type === "blocks" && isObject(item)) {
    const discriminator = field.discriminator ?? "type";
    const block = field.blocks?.find((candidate) => candidate.type === item[discriminator]);

    return block?.fields;
  }
  return field.of?.fields;
}

function push(ctx: Context, field: FieldPath, place: FieldPlaceStep[], kind: FieldChange["kind"], before: JsonValue | undefined, after: JsonValue | undefined): void {
  const change: FieldChange = { field, label: labelOfPlace(place), place, kind };

  if (before !== undefined) change.before = before;
  if (after !== undefined) change.after = after;
  ctx.out.push(change);
}

function diffValue(ctx: Context, field: Field | undefined, fields: Field[] | undefined, path: FieldPath, place: FieldPlaceStep[], before: JsonValue | undefined, after: JsonValue | undefined): void {
  if (deepEqual(before, after)) return;
  if (before === undefined) return push(ctx, path, place, "added", undefined, after);
  if (after === undefined) return push(ctx, path, place, "removed", before, undefined);
  if (isObject(before) && isObject(after)) {
    diffObject(ctx, field?.fields ?? fields, path, place, before, after);
    return;
  }
  if (Array.isArray(before) && Array.isArray(after) && [...before, ...after].some((item) => isObject(item))) {
    diffList(ctx, field, path, place, before, after);
    return;
  }
  // Scalars and lists of scalars (tags) change as one value.
  push(ctx, path, place, "changed", before, after);
}

/**
 * A list of objects, item by item (see lists.ts for how items are matched).
 * Rows that name an item now (moved, added, edited inside) use its current
 * position; a removed item uses the position it had, and its row sits just
 * after the unmoved item it used to follow.
 */
function diffList(ctx: Context, field: Field | undefined, path: FieldPath, place: FieldPlaceStep[], before: JsonValue[], after: JsonValue[]): void {
  const plan = planList(before, after, field);
  const groups: Array<{ at: number; order: number; rows: FieldChange[] }> = [];
  const stableTo = new Int32Array(before.length).fill(-1);

  for (const pair of plan.pairs) {
    if (!pair.moved) stableTo[pair.from] = pair.to;
    if (pair.exact && !pair.moved) continue;
    const item = after[pair.to];
    const itemPath = [...path, pair.to];
    const trail = [...place, itemStep(item, field, pair.to)];
    const sub: Context = { out: [] };

    if (pair.moved) sub.out.push({ field: itemPath, label: labelOfPlace(trail), place: trail, kind: "moved", from: pair.from, to: pair.to });
    // Edited pairs are always two objects of the same type (lists.ts pairs nothing else).
    if (!pair.exact) diffObject(sub, fieldsOfItem(item, field), itemPath, trail, before[pair.from] as never, after[pair.to] as never);
    groups.push({ at: pair.to, order: 0, rows: sub.out });
  }
  for (const to of plan.added) {
    const sub: Context = { out: [] };

    push(sub, [...path, to], [...place, itemStep(after[to], field, to)], "added", undefined, after[to]);
    groups.push({ at: to, order: 0, rows: sub.out });
  }
  let previous = -1;
  const removed = new Set(plan.removed);

  for (let from = 0; from < before.length; from += 1) {
    if (stableTo[from]! >= 0) previous = stableTo[from]!;
    if (!removed.has(from)) continue;
    const sub: Context = { out: [] };

    push(sub, [...path, from], [...place, itemStep(before[from], field, from)], "removed", before[from], undefined);
    groups.push({ at: previous + 0.5, order: from, rows: sub.out });
  }
  groups.sort((x, y) => x.at - y.at || x.order - y.order);
  for (const group of groups) ctx.out.push(...group.rows);
}

function diffObject(ctx: Context, fields: Field[] | undefined, path: FieldPath, trail: FieldPlaceStep[], before: { [key: string]: JsonValue }, after: { [key: string]: JsonValue }): void {
  const keys = [...new Set([...(fields ?? []).map((field) => field.key), ...Object.keys(before), ...Object.keys(after)])];

  for (const key of keys) {
    if (!Object.hasOwn(before, key) && !Object.hasOwn(after, key)) continue;
    // A section's first `_key` is written by Galley when it needs one, not by the person.
    if (key === SECTION_KEY && !Object.hasOwn(before, key)) continue;
    const field = fieldFor(fields, key);

    diffValue(ctx, field, undefined, [...path, key], [...trail, fieldStep(field, key)], before[key], after[key]);
  }
}

export function diffFields(collection: Collection | null, before: { [key: string]: JsonValue } | null, after: { [key: string]: JsonValue } | null): FieldChange[] {
  const ctx: Context = { out: [] };

  diffObject(ctx, collection?.fields, [], [], before ?? {}, after ?? {});
  return ctx.out;
}

/**
 * Where a path into an entry's data is, in the form's steps, e.g.
 * ["sections", 1, "title"] → Sections, item 2 (Feature grid), Title.
 */
export function placeForFieldPath(collection: Collection | null, data: { [key: string]: JsonValue }, path: FieldPath): FieldPlaceStep[] {
  const place: FieldPlaceStep[] = [];
  let fields: Field[] | undefined = collection?.fields;
  let field: Field | undefined;
  let value: JsonValue | undefined = data;

  for (const segment of path) {
    if (typeof segment === "number" && Array.isArray(value)) {
      const item: JsonValue | undefined = value[segment];

      place.push(itemStep(item, field, segment));
      fields = fieldsOfItem(item, field);
      field = field?.type === "list" ? field.of : undefined;
      value = item;
      continue;
    }
    field = fieldFor(fields, String(segment));
    place.push(fieldStep(field, String(segment)));
    fields = field?.fields;
    value = isObject(value) ? value[String(segment)] : undefined;
  }
  return place;
}

/**
 * The form's label for a path into an entry's data, e.g.
 * ["sections", 1, "title"] → "Sections › 2 (Feature grid) › Title".
 */
export function labelForFieldPath(collection: Collection | null, data: { [key: string]: JsonValue }, path: FieldPath): string {
  return labelOfPlace(placeForFieldPath(collection, data, path));
}
