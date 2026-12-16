/**
 * Keeps sections' reserved keys (sections.ts) safe through edits, as
 * applyEdits' rewrite: each insert and set is judged on the file as it is
 * when that op runs, so an op refused before it never shifts what it sees.
 * A section is an object in a list that carries `_key` or `_variants`; the
 * data says so, not the field definitions.
 *
 * - A copied section gets a `_key` no other item of its list has.
 * - A whole section written over another keeps its `_key` and `_variants`.
 * - A section with other versions keeps them through any rewrite that keeps
 *   its `_key`. A rewrite that would lose them is refused.
 *
 * Nothing gets a `_key` it didn't have. unset, remove, move and the body and
 * source ops pass through: they say outright what they drop.
 */
import { say, type Said } from "../../messages/said";
import { carrySectionKeys, newSectionKey, SECTION_KEY, SECTION_VARIANTS } from "../../sections";
import type { EditOp, EntryFormat, JsonValue } from "../../types";
import { parseDocument } from "../document/parse";
import { getIn, isObject, type JsonObject } from "../util/json";
import type { EditRewrite } from "./apply";

/* i18n: An edit was refused: it would remove the other versions of a section of a page, which a site can show in its place. _key and _variants
   are names in the page's file, kept as written. Mostly read by the assistant's tools. */
const DROPS_VERSIONS = say({ id: "o59ghs3b", defaultMessage: "This change would drop the other versions of a section. Keep each section's _key and _variants in the new value, or unset _variants first." });
// i18n: An edit was refused: it gives a section of a page the same _key (its id, a name in the page's file, kept as written) as another section of the same list.
const KEY_TAKEN = say({ id: "n2rblefo", defaultMessage: "Another section in this list already has that _key. Give each section its own." });

type SetOp = Extract<EditOp, { op: "set" }>;

function keyOf(value: JsonValue | undefined): string | null {
  const key = isObject(value) ? value[SECTION_KEY] : undefined;

  return typeof key === "string" ? key : null;
}

/** The `_key`s of a list's items, but the one at `except`. */
function keysOf(list: JsonValue[], except = -1): Set<string> {
  const keys = new Set<string>();

  list.forEach((item, index) => {
    const key = keyOf(item);

    if (index !== except && key !== null) keys.add(key);
  });
  return keys;
}

/** `value` with a fresh `_key` when one of `siblings` already has its own. */
function ownKey(value: JsonValue, siblings: Set<string>): JsonValue {
  const key = keyOf(value);

  return isObject(value) && key !== null && siblings.has(key) ? { ...value, [SECTION_KEY]: newSectionKey(siblings) } : value;
}

/** A copy of `value` in which no list holds a `_key` twice: each repeat after the first gets a fresh one. */
function unrepeated(value: JsonValue): JsonValue {
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, unrepeated(item)]));
  if (!Array.isArray(value)) return value;
  const items = value.map(unrepeated);
  const taken = keysOf(items);
  const seen = new Set<string>();

  return items.map((item) => {
    const key = keyOf(item);

    if (!isObject(item) || key === null) return item;
    if (!seen.has(key)) {
      seen.add(key);
      return item;
    }
    const fresh = newSectionKey(taken);

    taken.add(fresh);
    return { ...item, [SECTION_KEY]: fresh };
  });
}

/** By `_key`, the `_variants` of each section in `value` that has other versions. `listed`: `value` is itself an item of a list. */
function versionsIn(value: JsonValue | undefined, listed: boolean, out = new Map<string, JsonValue>()): Map<string, JsonValue> {
  if (Array.isArray(value)) value.forEach((item) => versionsIn(item, true, out));
  else if (isObject(value)) {
    const key = keyOf(value);
    const versions = value[SECTION_VARIANTS];

    if (listed && key !== null && Array.isArray(versions) && versions.length > 0) out.set(key, versions);
    for (const item of Object.values(value)) versionsIn(item, false, out);
  }
  return out;
}

/** `value` with `versions` carried onto each section of theirs it keeps without `_variants`; null when it keeps one of those sections no more. */
function keepingVersions(value: JsonValue, listed: boolean, versions: Map<string, JsonValue>): JsonValue | null {
  if (versions.size === 0) return value;
  const found = new Set<string>();
  const carry = (item: JsonValue, inList: boolean): JsonValue => {
    if (Array.isArray(item)) return item.map((child) => carry(child, true));
    if (!isObject(item)) return item;
    const out: JsonObject = Object.fromEntries(Object.entries(item).map(([key, child]) => [key, carry(child, false)]));
    const key = keyOf(out);
    const kept = inList && key !== null && !found.has(key) ? versions.get(key) : undefined;

    if (key !== null && kept !== undefined) {
      found.add(key);
      if (!Object.hasOwn(out, SECTION_VARIANTS)) out[SECTION_VARIANTS] = kept;
    }
    return out;
  };
  const next = carry(value, listed);

  return found.size === versions.size ? next : null;
}

function keepOnSet(data: JsonObject, op: SetOp): { op: EditOp } | { refuse: Said } {
  const last = op.path.at(-1);
  const list = getIn(data, op.path.slice(0, -1));
  const siblings = typeof last === "number" && Array.isArray(list) ? keysOf(list, last) : null;

  if (last === SECTION_KEY && typeof op.value === "string") {
    const index = op.path.at(-2);
    const outer = getIn(data, op.path.slice(0, -2));

    if (typeof index === "number" && Array.isArray(outer) && keysOf(outer, index).has(op.value)) return { refuse: KEY_TAKEN };
  }
  const old = getIn(data, op.path);
  const whole = siblings !== null;
  const value = keepingVersions(whole ? carrySectionKeys(old, op.value) : op.value, whole, versionsIn(old, whole));

  if (value === null) return { refuse: DROPS_VERSIONS };
  const unique = unrepeated(value);

  return { op: { ...op, value: siblings === null ? unique : ownKey(unique, siblings) } };
}

/** applyEdits' rewrite for a file in `format`. */
export function keepSectionKeys(format: EntryFormat): EditRewrite {
  return (op, content) => {
    if ((op.op !== "insert" && op.op !== "set") || !Array.isArray(op.path) || op.path.length === 0) return { op };
    const data = parseDocument(content, format).data;

    if (op.op === "set") return keepOnSet(data, op);
    const list = getIn(data, op.path);

    return { op: { ...op, value: ownKey(unrepeated(op.value), Array.isArray(list) ? keysOf(list) : new Set()) } };
  };
}
