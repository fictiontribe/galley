/**
 * Keeps sections' reserved keys (sections.ts) safe through a batch of edits.
 * A section is an object in a list that carries `_key` or `_variants`; the
 * data says so, not the field definitions. A `_key` is unique in the whole
 * entry, since a page can show several lists and a host finds a section by
 * its `_key`.
 *
 * Each op is judged on the file as it is when that op runs:
 * - An inserted section gets a `_key` no other section of the entry has.
 * - A whole section written over another keeps its `_key`, and its
 *   `_variants` when it is the same section (carrySectionKeys).
 * - Giving a section a `_key` another section of the entry has is refused,
 *   and so is unsetting the `_key` of a section with other versions.
 *
 * The end state is judged on the batch as a whole, because a swap made of
 * two sets has a moment where one section is written twice:
 * - A section with other versions keeps them under its `_key`, unless the
 *   batch removed it, unset it or set its `_variants`. Versions a new value
 *   left out are carried onto it. A set that loses them is refused, and the
 *   batch runs again without it.
 * - A repeat of a `_key` the batch made, in any list, gets a fresh one.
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
// i18n: An edit was refused: it gives a section of a page the same _key (its id, a name in the page's file, kept as written) as another section of the page, in any of its lists.
const KEY_TAKEN = say({ id: "n2rblefo", defaultMessage: "Another section on this page already has that _key. Give each section its own." });
/* i18n: An edit was refused: it removes the _key (a section's id) of a section of a page that has other versions, which a site finds by that
   _key. _key and _variants are names in the page's file, kept as written. Mostly read by the assistant's tools. */
const UNSET_VERSIONS_FIRST = say({ id: "empjqx4h", defaultMessage: "This section has other versions, and they need its _key. Unset _variants first." });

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

function hasVersions(value: JsonValue | undefined): boolean {
  const versions = isObject(value) ? value[SECTION_VARIANTS] : undefined;

  return Array.isArray(versions) && versions.length > 0;
}

/** `value` with a fresh `_key` when another section already has its own. */
function ownKey(value: JsonValue, taken: Set<string>): JsonValue {
  const key = keyOf(value);

  return isObject(value) && key !== null && taken.has(key) ? { ...value, [SECTION_KEY]: newSectionKey(taken) } : value;
}

/** A copy of `value` in which no `_key` is held twice, in one list or across lists: each repeat after the first gets a fresh one. */
export function unrepeated(value: JsonObject): JsonObject;
export function unrepeated(value: JsonValue): JsonValue;
export function unrepeated(value: JsonValue): JsonValue {
  const taken = new Set(sectionsIn(value, [], false).map((found) => found.key));
  const seen = new Set<string>();
  const copy = (item: JsonValue, listed: boolean): JsonValue => {
    if (Array.isArray(item)) return item.map((inner) => copy(inner, true));
    if (!isObject(item)) return item;
    const key = keyOf(item);
    const repeat = listed && key !== null && seen.has(key);

    if (listed && key !== null) seen.add(key);
    const out = Object.fromEntries(Object.entries(item).map(([name, inner]) => [name, copy(inner, false)]));

    if (!repeat) return out;
    const fresh = newSectionKey(taken);

    taken.add(fresh);
    return { ...out, [SECTION_KEY]: fresh };
  };

  return copy(value, false);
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

/** Every section `_key` in the entry's `data`, but the one of the section at `except`. */
function keysIn(data: JsonObject, except?: FieldPath): Set<string> {
  const other = except ? JSON.stringify(except) : null;

  return new Set(sectionsIn(data, [], false).flatMap((found) => (JSON.stringify(found.path) === other ? [] : [found.key])));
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
    case "insert":
      return { op: { ...op, value: ownKey(unrepeated(op.value), keysIn(data)) }, dropped: [], replaced: [] };
    case "remove":
      return { op, dropped: [...keysAt(data, [...op.path, op.index]), ...ownVersions], replaced: [] };
    case "unset":
      if (last === SECTION_KEY && hasVersions(owner)) return { refuse: UNSET_VERSIONS_FIRST };
      return { op, dropped: [...keysAt(data, op.path), ...ownVersions], replaced: [] };
    case "set": {
      if (last === SECTION_KEY && typeof op.value === "string" && owner !== undefined && keysIn(data, at).has(op.value)) return { refuse: KEY_TAKEN };
      const old = getIn(data, op.path);
      const whole = isListed(data, op.path);
      // A section given a new `_key` on purpose keeps its versions under it.
      const renamed = last === SECTION_KEY && ownerKey !== null && ownerKey !== op.value ? [ownerKey] : [];

      return { op: { ...op, value: unrepeated(whole ? carrySectionKeys(old, op.value) : op.value) }, dropped: [...ownVersions, ...renamed], replaced: keysAt(data, op.path, true) };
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
 * The sections of `end` that repeat a `_key` in the entry more often than
 * `start` did, each with a fresh one. The section at the place that held the
 * `_key` at the start keeps it, if it still does; otherwise the first does.
 */
function repeatsMade(start: Found[], end: Found[]): Array<{ path: FieldPath; key: string }> {
  const taken = new Set(end.map((item) => item.key));
  const fresh: Array<{ path: FieldPath; key: string }> = [];

  for (const key of taken) {
    const holders = end.filter((item) => item.key === key);
    const held = start.filter((item) => item.key === key);

    if (holders.length <= Math.max(1, held.length)) continue;
    const keeper = holders.find((item) => JSON.stringify(item.path) === JSON.stringify(held[0]?.path)) ?? holders[0];

    for (const item of holders) {
      if (item === keeper) continue;
      const next = newSectionKey(taken);

      taken.add(next);
      fresh.push({ path: item.path, key: next });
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
