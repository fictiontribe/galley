/**
 * What each list action is, as edits: the ops it sends, the ops that undo
 * it, and how it reorders the list's items (so cards and the page keep track
 * of which item is which). The form's section cards and the page builder
 * both act through these, so the two can never produce different edits.
 */
import { newSectionKey, SECTION_KEY, SECTION_VARIANTS } from "@galley/core/sections";
import type { FieldPath, JsonValue } from "@galley/core/types";
import { insertOp, moveOp, removeOp, type DataOp } from "../../form/ops";
import { isObject } from "../../form/paths";

/** How the list's items moved: the permutation item keys follow. */
export type ListChange = { kind: "move"; from: number; to: number } | { kind: "insert"; index: number } | { kind: "remove"; index: number };

export interface ListPlan {
  kind: "move" | "duplicate" | "remove" | "insert";
  ops: DataOp[];
  /** The ops that put the list back (used when the file can't be restored byte for byte). */
  undo: DataOp[];
  change: ListChange;
  undoChange: ListChange;
  /** Where the item the person acted on is afterwards (null once it's gone). */
  index: number | null;
}

export function planMove(path: FieldPath, length: number, from: number, to: number): ListPlan | null {
  if (from === to || from < 0 || to < 0 || from >= length || to >= length) return null;
  return { kind: "move", ops: [moveOp(path, from, to)], undo: [moveOp(path, to, from)], change: { kind: "move", from, to }, undoChange: { kind: "move", from: to, to: from }, index: to };
}

/** One place up (-1) or down (+1); null at the ends. */
export function planStep(path: FieldPath, length: number, index: number, delta: -1 | 1): ListPlan | null {
  return planMove(path, length, index, index + delta);
}

/**
 * A copy right below the original. The copy, and every section inside it,
 * gets a `_key` that no key anywhere in the list has, when it has one.
 */
export function planDuplicate(path: FieldPath, list: readonly JsonValue[], index: number): ListPlan | null {
  const item = list[index];
  if (item === undefined) return null;
  const copy = structuredClone(item);
  rekey(copy, keysIn(list), true);
  return {
    kind: "duplicate",
    ops: [insertOp(path, index + 1, copy)],
    undo: [removeOp(path, index + 1)],
    change: { kind: "insert", index: index + 1 },
    undoChange: { kind: "remove", index: index + 1 },
    index: index + 1,
  };
}

/** Every `_key` in `values`, at any depth. */
function keysIn(values: readonly JsonValue[], keys = new Set<string>()): Set<string> {
  for (const value of values) {
    if (Array.isArray(value)) keysIn(value, keys);
    else if (isObject(value)) {
      if (typeof value[SECTION_KEY] === "string") keys.add(value[SECTION_KEY]);
      keysIn(Object.values(value), keys);
    }
  }
  return keys;
}

/** Gives `value` (when it is an item of a list) and each list item inside it a fresh `_key` where it has one. `_variants` stay as they are. */
function rekey(value: JsonValue, taken: Set<string>, listed: boolean): void {
  if (Array.isArray(value)) {
    for (const item of value) rekey(item, taken, true);
    return;
  }
  if (!isObject(value)) return;
  if (listed && typeof value[SECTION_KEY] === "string") {
    const fresh = newSectionKey(taken);
    taken.add(fresh);
    value[SECTION_KEY] = fresh;
  }
  for (const [key, child] of Object.entries(value)) if (key !== SECTION_VARIANTS) rekey(child, taken, false);
}

export function planRemove(path: FieldPath, list: readonly JsonValue[], index: number): ListPlan | null {
  const item = list[index];
  if (item === undefined) return null;
  return { kind: "remove", ops: [removeOp(path, index)], undo: [insertOp(path, index, item)], change: { kind: "remove", index }, undoChange: { kind: "insert", index }, index: null };
}

/** A new item at `index` (index === length appends). */
export function planInsert(path: FieldPath, length: number, index: number, value: JsonValue): ListPlan | null {
  if (index < 0 || index > length) return null;
  return { kind: "insert", ops: [insertOp(path, index, value)], undo: [removeOp(path, index)], change: { kind: "insert", index }, undoChange: { kind: "remove", index }, index };
}

/** Where an item at `index` is after `change` (null when it was the one removed). */
export function followIndex(index: number, change: ListChange): number | null {
  switch (change.kind) {
    case "move":
      if (index === change.from) return change.to;
      if (change.from < index && index <= change.to) return index - 1;
      if (change.to <= index && index < change.from) return index + 1;
      return index;
    case "insert":
      return index >= change.index ? index + 1 : index;
    case "remove":
      if (index === change.index) return null;
      return index > change.index ? index - 1 : index;
  }
}
