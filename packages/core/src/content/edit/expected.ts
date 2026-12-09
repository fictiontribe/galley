/**
 * What an edit op means, computed on plain JSON values. Every text-level edit
 * is checked against this: after splicing, the file is parsed again and must
 * equal exactly the value computed here, or the edit is not applied.
 */
import { say, type Said } from "../../messages/said";
import type { EditOp, FieldPath, JsonValue } from "../../types";
import { cloneJson, deepEqual, isObject, type JsonObject } from "../util/json";
import { labelForKey } from "../util/text";

export type DataOp = Extract<EditOp, { path: FieldPath }>;

export type Expected = { ok: true; value: JsonValue; changed: boolean } | { ok: false; reason: Said };

/** An edit refused, with the sentence that says why. */
export function refuse(reason: Said): { ok: false; reason: Said } {
  return { ok: false, reason };
}

/**
 * The field a path ends in, as a refusal names it: `place` is "field" with its
 * label, or "list" when the path names no field (an item of a list file, by
 * position, or the file's list itself).
 */
function describe(path: FieldPath): { place: "field" | "list"; field: string } {
  const named = [...path].reverse().find((segment) => typeof segment === "string");

  return named === undefined ? { place: "list", field: "" } : { place: "field", field: labelForKey(String(named)) };
}

// i18n: An edit to a file's fields was refused: an edit tool asked for the fields of a file that is a list, without the list's own key. {key} is that key, written as it is.
export const FILE_IS_A_LIST = (key: string): Said => say({ id: "tkjm9fa0", defaultMessage: "This file is a list; edit paths start with “{key}”." }, { key });
// i18n: An edit to a file's fields was refused because the file holds one value or a list, not named fields.
export const NOT_A_SET_OF_FIELDS = say({ id: "nj8ttjby", defaultMessage: "This file does not hold a set of fields, so its fields can't be edited one by one." });
// i18n: An edit was refused because it named no field.
export const SAY_WHICH_FIELD = say({ id: "ercfny6n", defaultMessage: "Say which field to change." });
// i18n: An edit was refused: it adds a list item to a file that isn't a list.
const FILE_NOT_A_LIST = say({ id: "h22wrtke", defaultMessage: "This file is not a list." });

function noItem(path: FieldPath, number: number): Said {
  // i18n: An edit was refused: the list has no item at that place. {number} is the item's place, from 1; {field} is the list's label (place "list": the path named no field).
  return say({ id: "aprztff7", defaultMessage: "{place, select, list {There is no item {number} in this list.} other {There is no item {number} in “{field}”.}}" }, { ...describe(path), number });
}

function child(container: JsonValue, segment: string | number): JsonValue | undefined {
  if (Array.isArray(container)) return typeof segment === "number" ? container[segment] : undefined;
  if (isObject(container)) return Object.hasOwn(container, String(segment)) ? container[String(segment)] : undefined;
  return undefined;
}

/**
 * Walks to the container that holds the last segment, creating empty objects
 * for missing (or null) named levels so `set` can add nested fields.
 */
function containerFor(
  root: JsonValue,
  path: FieldPath,
  create: boolean
): { ok: true; container: JsonObject | JsonValue[] } | { ok: false; reason: Said } {
  let current: JsonValue = root;

  for (let i = 0; i < path.length - 1; i += 1) {
    const segment = path[i]!;
    const nextSegment = path[i + 1]!;
    let next = child(current, segment);

    if (next === undefined || next === null) {
      // i18n: An edit was refused: the field it changes isn't there. {field} is the field's label; place "list": the path named no field, only an item of a list file by its position.
      if (!create) return refuse(say({ id: "rqm40lo7", defaultMessage: "{place, select, list {That item does not exist.} other {“{field}” does not exist.}}" }, describe(path.slice(0, i + 1))));
      if (Array.isArray(current)) {
        // i18n: An edit was refused: the list item it changes isn't there. {number} is the item's place in the list, from 1; {field} is the list's label (place "list": the path named no field).
        const reason = say({ id: "iahbe4nq", defaultMessage: "{place, select, list {Item {number} of this list does not exist.} other {Item {number} of “{field}” does not exist.}}" }, { ...describe(path.slice(0, i)), number: Number(segment) + 1 });

        return { ok: false, reason };
      }
      if (typeof nextSegment === "number") {
        // i18n: An edit was refused: it changes an item of a list that isn't there yet. {field} is the list's label (place "list": the path named no field, only an item of a list file by its position).
        return refuse(say({ id: "aa6luohd", defaultMessage: "{place, select, list {That item is not a list yet.} other {“{field}” is not a list yet.}}" }, describe(path.slice(0, i + 1))));
      }
      next = {};
      (current as JsonObject)[String(segment)] = next;
    }
    if (!Array.isArray(next) && !isObject(next)) {
      const outer = describe(path.slice(0, i + 1));
      const inner = describe([nextSegment]);
      /* i18n: An edit was refused: it changes something inside a field that holds one value, not fields or a list. {field} is that
         field's label, {child} the label of what the edit names inside it. place "list": the path named no field there, only an item of a
         list file by its position; innerPlace "list": the edit names an item inside it by its position, as if it were a list. */
      const reason = say(
        {
          id: "gnyq797z",
          defaultMessage:
            "{place, select, list {{innerPlace, select, list {That item holds a single value, not a list.} other {That item holds a single value, so it has no “{child}” inside it.}}} other {{innerPlace, select, list {“{field}” holds a single value, not a list.} other {“{field}” holds a single value, so it has no “{child}” inside it.}}}}",
        },
        { ...outer, innerPlace: inner.place, child: inner.field }
      );

      return { ok: false, reason };
    }
    current = next;
  }
  if (!Array.isArray(current) && !isObject(current)) {
    // i18n: An edit was refused: what it names sits inside a field that holds one value. {field} is the field's label (place "list": the path named no field, only an item of a list file by its position).
    return refuse(say({ id: "lxl0cbof", defaultMessage: "{place, select, list {That item cannot be set here.} other {“{field}” cannot be set here.}}" }, describe(path)));
  }
  return { ok: true, container: current };
}

function listAt(root: JsonValue, path: FieldPath): { ok: true; list: JsonValue[] | undefined } | { ok: false; reason: Said } {
  let current: JsonValue | undefined = root;

  for (const segment of path) {
    current = current === undefined || current === null ? undefined : child(current, segment);
  }
  if (current === undefined || current === null) return { ok: true, list: undefined };
  if (Array.isArray(current)) return { ok: true, list: current };
  if (path.length === 0) return refuse(FILE_NOT_A_LIST);
  // i18n: An edit to a list was refused because the field isn't a list. {field} is the field's label (place "list": the path named no field, only an item of a list file by its position).
  return refuse(say({ id: "zu9z9soo", defaultMessage: "{place, select, list {That item is not a list.} other {“{field}” is not a list.}}" }, describe(path)));
}

export function expectedAfter(before: JsonValue, op: DataOp): Expected {
  const root = cloneJson(before ?? {});

  switch (op.op) {
    case "set": {
      if (op.path.length === 0) return { ok: false, reason: SAY_WHICH_FIELD };
      const found = containerFor(root, op.path, true);

      if (!found.ok) return found;
      const last = op.path[op.path.length - 1]!;

      if (Array.isArray(found.container)) {
        if (typeof last !== "number" || last < 0 || last > found.container.length) {
          return { ok: false, reason: noItem(op.path, Number(last) + 1) };
        }
        if (deepEqual(found.container[last], op.value)) return { ok: true, value: before, changed: false };
        found.container[last] = op.value;
      } else {
        const key = String(last);

        if (Object.hasOwn(found.container, key) && deepEqual(found.container[key], op.value)) {
          return { ok: true, value: before, changed: false };
        }
        found.container[key] = op.value;
      }
      return { ok: true, value: root, changed: true };
    }
    case "unset": {
      // i18n: An edit was refused because it named no field to remove.
      if (op.path.length === 0) return refuse(say({ id: "tishnbzg", defaultMessage: "Say which field to remove." }));
      const found = containerFor(root, op.path, false);

      if (!found.ok) return { ok: true, value: before, changed: false };
      const last = op.path[op.path.length - 1]!;

      if (Array.isArray(found.container)) {
        // i18n: An edit was refused: it removed a list item the way a field is removed. Mostly read by the assistant's tools.
        return refuse(say({ id: "sc2itdqo", defaultMessage: "Remove list items by position rather than unsetting them." }));
      }
      if (!Object.hasOwn(found.container, String(last))) return { ok: true, value: before, changed: false };
      delete found.container[String(last)];
      return { ok: true, value: root, changed: true };
    }
    case "insert": {
      const found = listAt(root, op.path);

      if (!found.ok) return found;
      const length = found.list?.length ?? 0;

      if (!Number.isInteger(op.index) || op.index < 0 || op.index > length) {
        // i18n: An edit was refused: it adds an item at a place past the list's end. {number} is that place, from 1; {field} the list's label (place "list": the path named no field); {count} how many items the list has.
        const reason = say({ id: "atmidlb7", defaultMessage: "{place, select, list {Position {number} is outside this list (it has {count, plural, other {#}}).} other {Position {number} is outside “{field}” (it has {count, plural, other {#}}).}}" }, { ...describe(op.path), number: op.index + 1, count: length });

        return { ok: false, reason };
      }
      if (!found.list) {
        if (op.path.length === 0) return refuse(FILE_NOT_A_LIST);
        return expectedAfter(before, { op: "set", path: op.path, value: [op.value] });
      }
      found.list.splice(op.index, 0, op.value);
      return { ok: true, value: root, changed: true };
    }
    case "move": {
      const found = listAt(root, op.path);

      if (!found.ok) return found;
      const list = found.list ?? [];
      const inRange = (n: number) => Number.isInteger(n) && n >= 0 && n < list.length;

      if (!inRange(op.from) || !inRange(op.to)) {
        // i18n: An edit was refused: it moves a list item from or to a place the list doesn't have. {field} is the list's label (place "list": the path named no field, so the list is the file's own or an item of it); {count} how many items it has.
        const reason = say({ id: "cobjuz33", defaultMessage: "{place, select, list {The list has {count, plural, one {# item} other {# items}}, so that move is not possible.} other {“{field}” has {count, plural, one {# item} other {# items}}, so that move is not possible.}}" }, { ...describe(op.path), count: list.length });

        return { ok: false, reason };
      }
      if (op.from === op.to) return { ok: true, value: before, changed: false };
      const [item] = list.splice(op.from, 1);

      list.splice(op.to, 0, item!);
      return { ok: true, value: root, changed: true };
    }
    case "remove": {
      const found = listAt(root, op.path);

      if (!found.ok) return found;
      const list = found.list ?? [];

      if (!Number.isInteger(op.index) || op.index < 0 || op.index >= list.length) {
        return { ok: false, reason: noItem(op.path, op.index + 1) };
      }
      list.splice(op.index, 1);
      return { ok: true, value: root, changed: true };
    }
  }
}
