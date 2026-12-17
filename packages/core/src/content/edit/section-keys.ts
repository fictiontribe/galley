/**
 * Keeps sections' reserved keys (sections.ts) safe through a batch of edits.
 * A section is an object in a list that carries `_key` or `_variants`; the
 * data says so, not the field definitions. A `_key` is unique in the whole
 * entry, since a page can show several lists and a host finds a section by
 * its `_key`.
 *
 * Each op is judged on the file as it is when that op runs:
 * - An inserted section, or one inside it, whose `_key` another section of
 *   the entry has gets a fresh one, which stands in for it until the end.
 * - A whole section written over another keeps its `_key`, and its
 *   `_variants` when it is the same section (carrySectionKeys).
 * - A `_key` is an identity: a section that has one keeps it, unless the
 *   entry repeats it, and then it may get a new one. A `_key` that is empty
 *   or isn't text, one another section of the entry has, and unsetting the
 *   `_key` of a section with other versions are refused.
 *
 * The end state is judged on the batch as a whole, because a swap made of
 * two sets has a moment where one section is written twice. A section is
 * its `_key` in its own list, so a repeat in another list (which validation
 * flags) is still another section. A list inside an item is named by the
 * item's `_key`, not its place, so an insert higher up doesn't change which
 * section is which. Items without a `_key` share a place, so their sections
 * can share an id.
 * - The batch knows what it means the sections of each id to be: how many
 *   there are, and the set of versions of each one that has them. At the
 *   start, that is the sections as they are. An op changes that on purpose
 *   for the sections it touches only: an edit inside a section's
 *   `_variants` or a repair of its `_key` (the section as it was becomes the
 *   section as it is after the op), a remove or unset (the sections it takes
 *   away go), and an insert (the sections it brings come, under the stand-in
 *   keys it gave them).
 * - At the end, each id still has every set. If not, the id lost versions:
 *   a set that wrote over them is refused, and the batch runs again without
 *   it. The one exception is an id that had at most one section at the start
 *   and means to have one at the end: that section was written with versions
 *   of its own, or it gets the set back when it left `_variants` out. When
 *   more than one section had the id at the start, nothing says which is
 *   which, so no set is carried back.
 *   A known limit, where nothing is lost: a batch that drops a section's
 *   versions with a set the batch doesn't count as on purpose, then removes
 *   the section, then writes a new section with the old `_key` (by an insert
 *   or a set) carries those versions onto the new section.
 * - A repeat of a `_key` the batch made, in any list, gets a fresh one.
 * - A stand-in `_key` an insert gave goes back to the `_key` it stood in for
 *   when no other section has that any more: the insert and a remove were a
 *   move. Otherwise the insert was a copy, and the fresh one stays.
 * - A section a remove or unset took with versions, whose `_key` one section
 *   holds again at the end, was moved: by an insert and a remove, either
 *   way round, or by a rewrite. When that one left `_variants` out, it gets
 *   the versions the remove took, as a whole-list rewrite would give them.
 *   This needs at most one section with that `_key` at the start, and a
 *   section written with `_variants`, even null or empty, keeps them. A
 *   `_key` set on its own names a section; it doesn't move one there.
 *
 * A section's `_variants` are data it owns: nothing in them is a section,
 * and their keys are copies of the section's, kept as written.
 *
 * Nothing gets a `_key` it didn't have. A batch with a source edit (raw) is
 * judged op by op only: the person is writing the file themselves.
 */
import { speak } from "../../messages/language";
import { say, type Said } from "../../messages/said";
import { carrySectionKeys, newSectionKey, SECTION_KEY, SECTION_VARIANTS } from "../../sections";
import type { EditOp, EditRefusal, EditRefusalKind, EntryFormat, FieldPath, JsonValue } from "../../types";
import { parseDocument } from "../document/parse";
import { deepEqual, getIn, isObject, type JsonObject } from "../util/json";
import { applyEdits, type ApplyResult } from "./apply";
import type { DataOp } from "./expected";

/* i18n: An edit was refused: it would remove the other versions of a section of a page, which a site can show in its place. _key and _variants
   are names in the page's file, kept as written. Mostly read by the assistant's tools. */
const DROPS_VERSIONS = say({ id: "o59ghs3b", defaultMessage: "This change would drop the other versions of a section. Keep each section's _key and _variants in the new value, or unset _variants first." });
// i18n: An edit was refused: it gives a section of a page the same _key (its id, a name in the page's file, kept as written) as another section of the page, in any of its lists.
const KEY_TAKEN = say({ id: "n2rblefo", defaultMessage: "Another section on this page already has that _key. Give each section its own." });
/* i18n: An edit was refused: it removes the _key (a section's id) of a section of a page that has other versions, which a site finds by that
   _key. _key and _variants are names in the page's file, kept as written. Mostly read by the assistant's tools. */
const UNSET_VERSIONS_FIRST = say({ id: "empjqx4h", defaultMessage: "This section has other versions, and they need its _key. Unset _variants first." });
/* i18n: An edit was refused: it gives a section of a page that already has a _key (its id, a name in the page's file, kept as written) a
   different one. A site finds a section by its _key. Mostly read by the assistant's tools. */
const KEEPS_KEY = say({ id: "ry2oup5s", defaultMessage: "A section keeps its _key, so a site can keep finding it. Add a new section instead." });
/* i18n: An edit was refused: it gives a section of a page a _key (its id, a name in the page's file, kept as written) that is empty or isn't
   text. k7mq2xab is an example value, kept as written. Mostly read by the assistant's tools. */
const BAD_KEY = say({ id: "halwhj91", defaultMessage: "A section's _key has to be text that isn't empty, such as k7mq2xab." });

/** Where a value sits, as a section's id names it: a field by its name, an item by its `_key` in brackets, or [] for an item without one. */
type Place = Array<string | string[]>;

/** A section in a value: an object in a list with a `_key`, at `path`. `id` names it through a batch (sectionId). */
interface Found {
  path: FieldPath;
  key: string;
  id: string;
  section: JsonObject;
}

/** A fresh `_key` an insert gave a section, and the `_key` it stands in for. */
interface StandIn {
  fresh: string;
  original: string;
}

/** What the batch means the sections of one id to be: how many there are, and the set of versions of each one that has them. */
interface Meant {
  count: number;
  sets: JsonValue[];
}

/**
 * What an op changes on purpose in what the batch means sections to be:
 * the sections it takes away (`gone`), the ones it changes in place
 * (`changed`: read again at `at` once it has run; `before`, as it found
 * them), and the sections it brings (`brought`).
 */
interface Purpose {
  gone: Found[];
  changed: Array<{ at: FieldPath; before: Found | undefined }>;
  brought: Found[];
}

/** An op as it is applied, what it changes on purpose, the sections with versions it writes over (`replaced`, by id), and the stand-in keys it gave. */
type Judged = { op: EditOp; purpose: Purpose; replaced: string[]; stand: StandIn[] } | { refuse: Said };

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

/**
 * A copy of `value` (an item of a list when `listed`) in which no section's
 * `_key` is held twice, or held in `others`: each repeat after the first,
 * and each section with a `_key` of `others`, gets a fresh one. `stand`
 * names the `_key` of `others` each fresh one stands in for.
 */
function freshKeyed(value: JsonValue, others: ReadonlySet<string>, listed: boolean): { value: JsonValue; stand: StandIn[] } {
  const taken = new Set([...others, ...sectionsIn(value).map((found) => found.key)]);
  const seen = new Set<string>();
  const stand: StandIn[] = [];
  const copy = (item: JsonValue, inList: boolean): JsonValue => {
    if (Array.isArray(item)) return item.map((inner) => copy(inner, true));
    if (!isObject(item)) return item;
    const key = inList ? keyOf(item) : null;
    const repeat = key !== null && seen.has(key);

    if (key !== null) seen.add(key);
    const out = Object.fromEntries(Object.entries(item).map(([name, inner]) => [name, name === SECTION_VARIANTS ? inner : copy(inner, false)]));

    if (key === null || (!repeat && !others.has(key))) return out;
    const fresh = newSectionKey(taken);

    taken.add(fresh);
    if (others.has(key)) stand.push({ fresh, original: key });
    return { ...out, [SECTION_KEY]: fresh };
  };

  return { value: copy(value, listed), stand };
}

/** A copy of `value` in which no `_key` is held twice, in one list or across lists: each repeat after the first gets a fresh one. */
export function unrepeated(value: JsonObject): JsonObject;
export function unrepeated(value: JsonValue): JsonValue;
export function unrepeated(value: JsonValue): JsonValue {
  return freshKeyed(value, new Set(), false).value;
}

function isListed(data: JsonObject, path: FieldPath): boolean {
  return typeof path.at(-1) === "number" && Array.isArray(getIn(data, path.slice(0, -1)));
}

/** Whether `path` is `prefix` or inside it. */
function within(path: FieldPath, prefix: FieldPath): boolean {
  return prefix.length <= path.length && prefix.every((segment, index) => path[index] === segment);
}

function samePath(a: FieldPath, b: FieldPath): boolean {
  return a.length === b.length && within(a, b);
}

function sectionId(list: Place, key: string): string {
  return JSON.stringify([list, key]);
}

function placeOf(data: JsonObject, path: FieldPath): Place {
  return path.map((segment, index) => {
    const key = typeof segment === "number" ? keyOf(getIn(data, path.slice(0, index + 1))) : null;

    return typeof segment === "string" ? segment : key === null ? [] : [key];
  });
}

/** Every section in `value`, which sits at `at` (`place`, as ids name it), but none inside a section's `_variants`. */
function sectionsIn(value: JsonValue | undefined, at: FieldPath = [], place: Place = [], out: Found[] = []): Found[] {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      const key = keyOf(item);

      if (isObject(item) && key !== null) out.push({ path: [...at, index], key, id: sectionId(place, key), section: item });
      sectionsIn(item, [...at, index], [...place, key === null ? [] : [key]], out);
    });
  } else if (isObject(value)) {
    for (const [name, item] of Object.entries(value)) if (name !== SECTION_VARIANTS) sectionsIn(item, [...at, name], [...place, name], out);
  }
  return out;
}

/** Every section `_key` in the entry's `data`, but the one of the section at `except`. */
function keysIn(data: JsonObject, except?: FieldPath): Set<string> {
  const other = except ? JSON.stringify(except) : null;

  return new Set(sectionsIn(data).flatMap((found) => (JSON.stringify(found.path) === other ? [] : [found.key])));
}

/** The sections at `path` and inside it. */
function sectionsAt(data: JsonObject, path: FieldPath): Found[] {
  return sectionsIn(data).filter((found) => within(found.path, path));
}

/** What an op at `path` changes on purpose, as an edit there: the sections whose `_variants` it goes through, and the section at `self`. */
function inPlace(data: JsonObject, path: FieldPath, self?: FieldPath): Purpose {
  const all = sectionsIn(data);
  const on = all.filter((found) => path[found.path.length] === SECTION_VARIANTS && within(path, found.path)).map((found) => found.path);
  const at = self ? [...on, self] : on;

  return { gone: [], changed: at.map((place) => ({ at: place, before: all.find((found) => samePath(found.path, place)) })), brought: [] };
}

/** `expected` with one section fewer under `found`'s id, and without `found`'s versions; false when it has no such section or versions. */
function take(expected: Map<string, Meant>, found: Found): boolean {
  const meant = expected.get(found.id);
  const index = hasVersions(found.section) ? (meant?.sets.findIndex((set) => deepEqual(set, found.section[SECTION_VARIANTS])) ?? -1) : null;

  if (!meant || meant.count === 0 || index === -1) return false;
  if (index !== null) meant.sets.splice(index, 1);
  meant.count -= 1;
  return true;
}

function bring(expected: Map<string, Meant>, found: Found): void {
  const meant = expected.get(found.id) ?? { count: 0, sets: [] };

  meant.count += 1;
  if (hasVersions(found.section)) meant.sets.push(found.section[SECTION_VARIANTS]!);
  expected.set(found.id, meant);
}

/** Those of `items` left once each of `against` takes away one equal to it. */
function unmatched(items: JsonValue[], against: JsonValue[]): JsonValue[] {
  const left = [...items];

  for (const value of against) {
    const index = left.findIndex((item) => deepEqual(item, value));

    if (index >= 0) left.splice(index, 1);
  }
  return left;
}

/** One op, on the file's data as it is when the op runs. */
function judge(op: DataOp, data: JsonObject): Judged {
  const last = op.path.at(-1);
  const at = op.path.slice(0, -1);
  const owner = isListed(data, at) ? getIn(data, at) : undefined;
  const ownerKey = keyOf(owner);
  const edit = inPlace(data, op.path);

  // Inside a section's versions: their data, with no keys of a section to keep.
  if (edit.changed.length > 0) return { op, purpose: edit, replaced: [], stand: [] };
  switch (op.op) {
    case "move":
      return { op, purpose: edit, replaced: [], stand: [] };
    case "insert": {
      if (hasBadKey(op.value)) return { refuse: BAD_KEY };
      const { value, stand } = freshKeyed(op.value, keysIn(data), true);

      // Brought under the stand-in keys, as the end check finds them.
      return { op: { ...op, value }, purpose: { ...edit, brought: sectionsIn([value], op.path, placeOf(data, op.path)) }, replaced: [], stand };
    }
    case "remove":
      return { op, purpose: { ...edit, gone: sectionsAt(data, [...op.path, op.index]) }, replaced: [], stand: [] };
    case "unset":
      if (last === SECTION_KEY && hasVersions(owner)) return { refuse: UNSET_VERSIONS_FIRST };
      return { op, purpose: { ...edit, gone: sectionsAt(data, op.path) }, replaced: [], stand: [] };
    case "set": {
      const outer = getIn(data, op.path.slice(0, -2));
      const index = op.path.at(-2);
      const old = getIn(data, op.path);
      const whole = isListed(data, op.path);
      let purpose = edit;

      if (whole && hasBadKey(op.value)) return { refuse: BAD_KEY };
      if (last === SECTION_KEY && typeof index === "number" && Array.isArray(outer)) {
        if (!isUsableKey(op.value)) return { refuse: BAD_KEY };
        // A key is an identity: it changes only to repair one the entry repeats.
        if (isUsableKey(ownerKey) && ownerKey !== op.value && sectionsIn(data).filter((found) => found.key === ownerKey).length < 2) return { refuse: KEEPS_KEY };
        if (keysIn(data, at).has(op.value)) return { refuse: KEY_TAKEN };
        // The section's versions go to its new key; the other holder of a repaired one keeps only its own.
        purpose = inPlace(data, op.path, at);
      }
      return { op: { ...op, value: unrepeated(whole ? carrySectionKeys(old, op.value) : op.value) }, purpose, replaced: sectionsAt(data, op.path).flatMap((found) => (hasVersions(found.section) ? [found.id] : [])), stand: [] };
    }
  }
}

/**
 * One run of the batch, with the ops in `skipped` refused: what it means
 * the sections of each id to be, starting from `start`, the sections with
 * versions each op that applied wrote over, the stand-in keys its inserts
 * gave, and the versions removes took, by `_key`.
 */
function run(raw: string, format: EntryFormat, ops: EditOp[], skipped: ReadonlySet<number>, start: ReadonlyMap<string, Meant>) {
  const expected = new Map<string, Meant>();

  for (const [id, meant] of start) expected.set(id, { count: meant.count, sets: [...meant.sets] });
  const replaced = new Map<number, string[]>();
  const stands = new Map<number, StandIn[]>();
  const took = new Map<string, JsonValue>();
  let pending: { content: string; purpose: Purpose } | null = null;
  // applyEdits shows each op the content the op before left; an op that changed nothing (refused, or a no-op) changed no versions.
  const settle = (content: string) => {
    if (pending && pending.content !== content) {
      const found = sectionsIn(parseDocument(content, format).data);

      for (const item of pending.purpose.gone) {
        take(expected, item);
        if (hasVersions(item.section)) took.set(item.key, item.section[SECTION_VARIANTS]!);
      }
      for (const { at, before } of pending.purpose.changed) {
        const after = found.find((item) => samePath(item.path, at));

        // A section this batch wrote outright, not as it started: the end check judges it.
        if (before && !take(expected, before)) continue;
        if (after) bring(expected, after);
      }
      for (const item of pending.purpose.brought) bring(expected, item);
    }
    pending = null;
  };
  const result = applyEdits(raw, format, ops, (op, content, index) => {
    settle(content);
    if (skipped.has(index)) return { refuse: DROPS_VERSIONS, kind: "drops-variants" };
    if (op.op === "body" || op.op === "body-replace" || op.op === "raw" || !Array.isArray(op.path) || op.path.length === 0) return { op };
    const outcome = judge(op, parseDocument(content, format).data);

    if ("refuse" in outcome) return outcome;
    replaced.set(index, outcome.replaced);
    stands.set(index, outcome.stand);
    pending = { content, purpose: outcome.purpose };
    return { op: outcome.op };
  });

  settle(result.content);
  for (const refusal of result.refused) {
    replaced.delete(refusal.index);
    stands.delete(refusal.index);
  }
  return { result, expected, replaced, stand: [...stands.values()].flat(), took };
}

/**
 * The sections of `end` that repeat a `_key` in the entry more often than
 * `start` did, each with a fresh one. As many sections as held the `_key` at
 * the start keep it: those at the places that held it, then the first others.
 */
function repeatsMade(start: Found[], end: Found[]): Array<{ path: FieldPath; key: string }> {
  const taken = new Set(end.map((item) => item.key));
  const fresh: Array<{ path: FieldPath; key: string }> = [];

  for (const key of new Set(taken)) {
    const holders = end.filter((item) => item.key === key);
    const places = new Set(start.filter((item) => item.key === key).map((item) => JSON.stringify(item.path)));

    if (holders.length <= Math.max(1, places.size)) continue;
    const stayed = (item: Found) => places.has(JSON.stringify(item.path));
    const keepers = [...holders.filter(stayed), ...holders.filter((item) => !stayed(item))].slice(0, Math.max(1, places.size));

    for (const item of holders) {
      if (keepers.includes(item)) continue;
      const next = newSectionKey(taken);

      taken.add(next);
      fresh.push({ path: item.path, key: next });
    }
  }
  return fresh;
}

/** The sections of `end` holding a stand-in `_key`, each with the `_key` it stood in for when no other section holds that any more. */
function movedBack(end: Found[], stand: StandIn[]): Array<{ path: FieldPath; key: string }> {
  const held = new Set(end.map((found) => found.key));
  const back: Array<{ path: FieldPath; key: string }> = [];

  for (const { fresh, original } of stand) {
    const holder = end.find((found) => found.key === fresh);

    if (!holder || held.has(original)) continue;
    held.add(original);
    back.push({ path: holder.path, key: original });
  }
  return back;
}

/**
 * Each section of `end` that holds again a `_key` a remove took versions
 * from (`took`), with those versions: when it left `_variants` out, it is
 * the one holder, at most one section had the `_key` at the start, and no
 * op sets a `_key` to it (`named`). `keys` are the `_key`s the end gives
 * back or anew, by path.
 */
function moved(start: Found[], end: Found[], keys: ReadonlyMap<string, string>, took: ReadonlyMap<string, JsonValue>, named: ReadonlySet<JsonValue>): Array<{ path: FieldPath; versions: JsonValue }> {
  return [...took].flatMap(([key, versions]) => {
    const holders = end.filter((found) => (keys.get(JSON.stringify(found.path)) ?? found.key) === key);
    const [holder] = holders;
    const one = holders.length === 1 && start.filter((found) => found.key === key).length <= 1;

    return holder && one && !named.has(key) && !Object.hasOwn(holder.section, SECTION_VARIANTS) ? [{ path: holder.path, versions }] : [];
  });
}

/** The batch refused as a whole, beside the ops already refused on their own. */
function refuseAll(raw: string, ops: EditOp[], refused: EditRefusal[], reason: string, kind?: EditRefusalKind): ApplyResult {
  const own = new Set(refused.map((refusal) => refusal.index));
  const rest = ops.flatMap((op, index) => (own.has(index) ? [] : [{ index, op, reason, ...(kind ? { kind } : {}) }]));

  return { content: raw, applied: 0, refused: [...refused, ...rest].sort((a, b) => a.index - b.index) };
}

/** applyEdits for a file in `format`, keeping its sections' reserved keys safe (see the top of this file). Refusals name each op as sent, at its index in `ops`. */
export function applyEditsKeepingSectionKeys(raw: string, format: EntryFormat, ops: EditOp[]): ApplyResult {
  const start = sectionsIn(parseDocument(raw, format).data);
  const meant = new Map<string, Meant>();
  const skipped = new Set<number>();
  const named = new Set(ops.flatMap((op) => (op?.op === "set" && op.path.at(-1) === SECTION_KEY ? [op.value] : [])));

  for (const found of start) bring(meant, found);
  // Each round refuses at least one more op, or ends.
  for (;;) {
    const { result, expected, replaced, stand, took } = run(raw, format, ops, skipped, meant);

    if (result.applied === 0 || ops.some((op) => op?.op === "raw")) return result;
    const end = sectionsIn(parseDocument(result.content, format).data);
    const fresh = repeatsMade(start, end);
    const rekeyed = new Set(fresh.map((item) => JSON.stringify(item.path)));
    const fixes: EditOp[] = fresh.map((item) => ({ op: "set", path: [...item.path, SECTION_KEY], value: item.key }));
    const lost = new Set<string>();
    const carried = new Map<string, { path: FieldPath; versions: JsonValue }>();

    for (const [id, { count, sets }] of expected) {
      const holders = end.filter((found) => found.id === id && !rekeyed.has(JSON.stringify(found.path)));
      const missing = unmatched(sets, holders.flatMap((found) => (hasVersions(found.section) ? [found.section[SECTION_VARIANTS]!] : [])));
      const only = holders.length === 1 && count === 1 && (meant.get(id)?.count ?? 0) <= 1 ? holders[0] : undefined;

      if (missing.length === 0 || (only && hasVersions(only.section))) continue;
      if (only && !Object.hasOwn(only.section, SECTION_VARIANTS)) {
        carried.set(JSON.stringify(only.path), { path: only.path, versions: missing[0]! });
        continue;
      }
      lost.add(id);
    }
    if (lost.size === 0) {
      const keys = new Map(fresh.map((item) => [JSON.stringify(item.path), item.key]));

      for (const item of movedBack(end, stand)) {
        keys.set(JSON.stringify(item.path), item.key);
        fixes.push({ op: "set", path: [...item.path, SECTION_KEY], value: item.key });
      }
      // A carry the check above found wins: the versions a remove took are older.
      for (const item of moved(start, end, keys, took, named)) {
        const at = JSON.stringify(item.path);

        if (!carried.has(at)) carried.set(at, item);
      }
      for (const { path, versions } of carried.values()) fixes.push({ op: "set", path: [...path, SECTION_VARIANTS], value: versions });
      const fixed = applyEdits(result.content, format, fixes);

      return fixed.refused.length > 0 ? refuseAll(raw, ops, result.refused, fixed.refused[0]!.reason) : { ...result, content: fixed.content };
    }
    const blamed = [...replaced].filter(([, ids]) => ids.some((id) => lost.has(id)));

    if (blamed.length === 0) return refuseAll(raw, ops, result.refused, speak(DROPS_VERSIONS), "drops-variants");
    for (const [index] of blamed) skipped.add(index);
  }
}
