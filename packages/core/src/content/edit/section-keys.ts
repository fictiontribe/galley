/**
 * Keeps sections' reserved keys (sections.ts) safe through a batch of edits.
 * A section is an object in a list that carries `_key` or `_variants`; the
 * data says so, not the field definitions.
 *
 * Each op is judged on the file as it is when that op runs:
 * - An inserted section gets a `_key` no other item of its list has.
 * - A whole section written over another keeps its `_key`, and its
 *   `_variants` when it is the same section (carrySectionKeys).
 * - A `_key` is an identity: a section that has one keeps it, unless its
 *   list repeats it, and then it may get a new one. A `_key` that is empty
 *   or isn't text, one another section of the list has, and unsetting the
 *   `_key` of a section with other versions are refused.
 *
 * The end state is judged on the batch as a whole, because a swap made of
 * two sets has a moment where one section is written twice:
 * - A section with other versions keeps them under its `_key`, unless the
 *   batch removed it, unset it or set its `_variants`. Versions a new value
 *   left out are carried onto it. A set that loses them is refused, and the
 *   batch runs again without it.
 * - A repeat of a `_key` the batch made in a list gets a fresh one.
 *
 * Nothing gets a `_key` it didn't have. A batch with a source edit (raw) is
 * judged op by op only: the person is writing the file themselves.
 */
import { speak } from "../../messages/language";
import { say, type Said } from "../../messages/said";
import { carrySectionKeys, newSectionKey, SECTION_KEY, SECTION_VARIANTS } from "../../sections";
import type { EditOp, EditRefusal, EntryFormat, FieldPath, JsonValue } from "../../types";
import { parseDocument } from "../document/parse";
import { getIn, isObject, type JsonObject } from "../util/json";
import { applyEdits, type ApplyResult } from "./apply";

/* i18n: An edit was refused: it would remove the other versions of a section of a page, which a site can show in its place. _key and _variants
   are names in the page's file, kept as written. Mostly read by the assistant's tools. */
const DROPS_VERSIONS = say({ id: "o59ghs3b", defaultMessage: "This change would drop the other versions of a section. Keep each section's _key and _variants in the new value, or unset _variants first." });
// i18n: An edit was refused: it gives a section of a page the same _key (its id, a name in the page's file, kept as written) as another section of the same list.
const KEY_TAKEN = say({ id: "n2rblefo", defaultMessage: "Another section in this list already has that _key. Give each section its own." });
/* i18n: An edit was refused: it removes the _key (a section's id) of a section of a page that has other versions, which a site finds by that
   _key. _key and _variants are names in the page's file, kept as written. Mostly read by the assistant's tools. */
const UNSET_VERSIONS_FIRST = say({ id: "empjqx4h", defaultMessage: "This section has other versions, and they need its _key. Unset _variants first." });
/* i18n: An edit was refused: it gives a section of a page that already has a _key (its id, a name in the page's file, kept as written) a
   different one. A site finds a section by its _key. Mostly read by the assistant's tools. */
const KEEPS_KEY = say({ id: "ry2oup5s", defaultMessage: "A section keeps its _key, so a site can keep finding it. Add a new section instead." });
/* i18n: An edit was refused: it gives a section of a page a _key (its id, a name in the page's file, kept as written) that is empty or isn't
   text. k7mq2xab is an example value, kept as written. Mostly read by the assistant's tools. */
const BAD_KEY = say({ id: "halwhj91", defaultMessage: "A section's _key has to be text that isn't empty, such as k7mq2xab." });

/** A section in a value: an object in a list with a `_key`, at `path`. */
interface Found {
  path: FieldPath;
  key: string;
  section: JsonObject;
}

/** An op as it is applied, and the `_key`s it may take away: on purpose (`dropped`), or by writing over sections with versions (`replaced`). */
type Judged = { op: EditOp; dropped: string[]; replaced: string[] } | { refuse: Said };

function keyOf(value: JsonValue | undefined): string | null {
  const key = isObject(value) ? value[SECTION_KEY] : undefined;

  return typeof key === "string" ? key : null;
}

function isUsableKey(key: JsonValue | undefined): key is string {
  return typeof key === "string" && key !== "";
}

/** Whether `value` is a section with a `_key` of its own that is empty or isn't text. */
function hasBadKey(value: JsonValue): boolean {
  return isObject(value) && Object.hasOwn(value, SECTION_KEY) && !isUsableKey(value[SECTION_KEY]);
}

function hasVersions(value: JsonValue | undefined): boolean {
  const versions = isObject(value) ? value[SECTION_VARIANTS] : undefined;

  return Array.isArray(versions) && versions.length > 0;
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
export function unrepeated(value: JsonObject): JsonObject;
export function unrepeated(value: JsonValue): JsonValue;
export function unrepeated(value: JsonValue): JsonValue {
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

function isListed(data: JsonObject, path: FieldPath): boolean {
  return typeof path.at(-1) === "number" && Array.isArray(getIn(data, path.slice(0, -1)));
}

/** Every section in `value`, which sits at `at`; `listed`: `value` is itself an item of a list. */
function sectionsIn(value: JsonValue | undefined, at: FieldPath, listed: boolean, out: Found[] = []): Found[] {
  if (Array.isArray(value)) value.forEach((item, index) => sectionsIn(item, [...at, index], true, out));
  else if (isObject(value)) {
    const key = keyOf(value);

    if (listed && key !== null) out.push({ path: at, key, section: value });
    for (const [name, item] of Object.entries(value)) sectionsIn(item, [...at, name], false, out);
  }
  return out;
}

/** The `_key`s of the sections at `path` and inside it; `versioned`: only those with other versions. */
function keysAt(data: JsonObject, path: FieldPath, versioned = false): string[] {
  return sectionsIn(getIn(data, path), path, isListed(data, path))
    .filter((found) => !versioned || hasVersions(found.section))
    .map((found) => found.key);
}

/** One op, on the file's data as it is when the op runs. */
function judge(op: Extract<EditOp, { op: "insert" | "set" | "unset" | "remove" }>, data: JsonObject): Judged {
  const last = op.path.at(-1);
  const at = op.path.slice(0, -1);
  const owner = isListed(data, at) ? getIn(data, at) : undefined;
  const ownerKey = keyOf(owner);
  const ownVersions = last === SECTION_VARIANTS && ownerKey !== null ? [ownerKey] : [];

  switch (op.op) {
    case "insert": {
      const list = getIn(data, op.path);

      if (hasBadKey(op.value)) return { refuse: BAD_KEY };
      return { op: { ...op, value: ownKey(unrepeated(op.value), Array.isArray(list) ? keysOf(list) : new Set()) }, dropped: [], replaced: [] };
    }
    case "remove":
      return { op, dropped: [...keysAt(data, [...op.path, op.index]), ...ownVersions], replaced: [] };
    case "unset":
      if (last === SECTION_KEY && hasVersions(owner)) return { refuse: UNSET_VERSIONS_FIRST };
      return { op, dropped: [...keysAt(data, op.path), ...ownVersions], replaced: [] };
    case "set": {
      const outer = getIn(data, op.path.slice(0, -2));
      const index = op.path.at(-2);
      const old = getIn(data, op.path);
      const whole = isListed(data, op.path);
      let repaired: string[] = [];

      if (whole && hasBadKey(op.value)) return { refuse: BAD_KEY };
      if (last === SECTION_KEY && typeof index === "number" && Array.isArray(outer)) {
        if (!isUsableKey(op.value)) return { refuse: BAD_KEY };
        // A key is an identity: it changes only to repair one its list repeats.
        if (isUsableKey(ownerKey) && ownerKey !== op.value) {
          if (outer.filter((item) => keyOf(item) === ownerKey).length < 2) return { refuse: KEEPS_KEY };
          repaired = [ownerKey];
        }
        if (keysOf(outer, index).has(op.value)) return { refuse: KEY_TAKEN };
      }
      return { op: { ...op, value: unrepeated(whole ? carrySectionKeys(old, op.value) : op.value) }, dropped: [...ownVersions, ...repaired], replaced: keysAt(data, op.path, true) };
    }
  }
}

/** One run of the batch, with the ops in `skipped` refused, and what the ops that applied took away. */
function run(raw: string, format: EntryFormat, ops: EditOp[], skipped: ReadonlySet<number>) {
  const judged = new Map<number, { dropped: string[]; replaced: string[] }>();
  const result = applyEdits(raw, format, ops, (op, content, index) => {
    if (skipped.has(index)) return { refuse: DROPS_VERSIONS };
    if ((op.op !== "insert" && op.op !== "set" && op.op !== "unset" && op.op !== "remove") || !Array.isArray(op.path) || op.path.length === 0) return { op };
    const outcome = judge(op, parseDocument(content, format).data);

    if ("op" in outcome) judged.set(index, outcome);
    return outcome;
  });

  for (const refusal of result.refused) judged.delete(refusal.index);
  return { result, dropped: new Set([...judged.values()].flatMap((item) => item.dropped)), replaced: judged };
}

/**
 * The sections of `end` that repeat a `_key` in their list more often than
 * `start` did, each with a fresh one. The item at the place that held the
 * `_key` at the start keeps it, if it still does; otherwise the first does.
 */
function repeatsMade(start: Found[], end: Found[]): Array<{ path: FieldPath; key: string }> {
  const byList = (found: Found[]) => {
    const lists = new Map<string, Found[]>();

    for (const item of found) {
      const list = JSON.stringify(item.path.slice(0, -1));

      lists.set(list, [...(lists.get(list) ?? []), item]);
    }
    return lists;
  };
  const before = byList(start);
  const fresh: Array<{ path: FieldPath; key: string }> = [];

  for (const [list, items] of byList(end)) {
    const taken = new Set(items.map((item) => item.key));

    for (const key of new Set(items.map((item) => item.key))) {
      const holders = items.filter((item) => item.key === key);
      const held = (before.get(list) ?? []).filter((item) => item.key === key);

      if (holders.length <= Math.max(1, held.length)) continue;
      const keeper = holders.find((item) => item.path.at(-1) === held[0]?.path.at(-1)) ?? holders[0];

      for (const item of holders) {
        if (item === keeper) continue;
        const next = newSectionKey(taken);

        taken.add(next);
        fresh.push({ path: item.path, key: next });
      }
    }
  }
  return fresh;
}

/** The batch refused as a whole, beside the ops already refused on their own. */
function refuseAll(raw: string, ops: EditOp[], refused: EditRefusal[], reason: string): ApplyResult {
  const own = new Set(refused.map((refusal) => refusal.index));
  const rest = ops.flatMap((op, index) => (own.has(index) ? [] : [{ index, op, reason }]));

  return { content: raw, applied: 0, refused: [...refused, ...rest].sort((a, b) => a.index - b.index) };
}

/** applyEdits for a file in `format`, keeping its sections' reserved keys safe (see the top of this file). Refusals name each op as sent, at its index in `ops`. */
export function applyEditsKeepingSectionKeys(raw: string, format: EntryFormat, ops: EditOp[]): ApplyResult {
  const start = sectionsIn(parseDocument(raw, format).data, [], false);
  const versions = new Map<string, JsonValue>();
  const skipped = new Set<number>();

  for (const found of start) if (hasVersions(found.section) && !versions.has(found.key)) versions.set(found.key, found.section[SECTION_VARIANTS]!);
  // Each round refuses at least one more op, or ends.
  for (;;) {
    const { result, dropped, replaced } = run(raw, format, ops, skipped);

    if (result.applied === 0 || ops.some((op) => op?.op === "raw")) return result;
    const end = sectionsIn(parseDocument(result.content, format).data, [], false);
    const fresh = repeatsMade(start, end);
    const rekeyed = new Set(fresh.map((item) => JSON.stringify(item.path)));
    const fixes: EditOp[] = fresh.map((item) => ({ op: "set", path: [...item.path, SECTION_KEY], value: item.key }));
    const lost = new Set<string>();

    for (const [key, kept] of versions) {
      if (dropped.has(key)) continue;
      const holders = end.filter((found) => found.key === key && !rekeyed.has(JSON.stringify(found.path)));
      const bare = holders.find((found) => !Object.hasOwn(found.section, SECTION_VARIANTS));

      if (holders.some((found) => hasVersions(found.section))) continue;
      if (bare) fixes.push({ op: "set", path: [...bare.path, SECTION_VARIANTS], value: kept });
      else lost.add(key);
    }
    if (lost.size === 0) {
      const fixed = applyEdits(result.content, format, fixes);

      return fixed.refused.length > 0 ? refuseAll(raw, ops, result.refused, fixed.refused[0]!.reason) : { ...result, content: fixed.content };
    }
    const blamed = [...replaced].filter(([, item]) => item.replaced.some((key) => lost.has(key)));

    if (blamed.length === 0) return refuseAll(raw, ops, result.refused, speak(DROPS_VERSIONS));
    for (const [index] of blamed) skipped.add(index);
  }
}
