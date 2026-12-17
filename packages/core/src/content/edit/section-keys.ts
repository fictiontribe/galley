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
 * two sets has a moment where one section is written twice. A section is
 * its `_key` in its own list: the same `_key` in another list is another
 * section. A list inside an item is named by the item's `_key`, not its
 * place, so an insert higher up doesn't change which section is which.
 * Items without a `_key` share a place, so their sections can share an id:
 * each such section counts on its own.
 * - The batch knows what it means the sections of each id to be: the set of
 *   versions of each one that has them, and each other one as it is. At the
 *   start, that is the sections as they are. An op changes that on purpose
 *   for the sections it touches only: an edit inside a section's
 *   `_variants` or a repair of its `_key` (the section as it was becomes the
 *   section as it is after the op), a remove or unset (the sections it takes
 *   away go), and an insert (the sections it brings come).
 * - At the end, each id still has every set. If not, the id must have as
 *   many sections as it means to, so that one without versions can't stand
 *   in for one that lost them. A section without versions that is as it
 *   was is one of those that had none, and a section with versions was
 *   written with them. The sets the rest lack are carried onto them, when
 *   they left `_variants` out and that can only go one way. Otherwise the id
 *   lost versions: a set that wrote over them is refused, and the batch runs
 *   again without it.
 * - A repeat of a `_key` the batch made in a list gets a fresh one.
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

/** Where a value sits, as a section's id names it: a field by its name, an item by its `_key` in brackets, or [] for an item without one. */
type Place = Array<string | string[]>;

/** A section in a value: an object in a list with a `_key`, at `path`. `id` names it through a batch (sectionId). */
interface Found {
  path: FieldPath;
  key: string;
  id: string;
  section: JsonObject;
}

/** What the batch means the sections of one id to be: the set of versions of each one that has them, and each other one as it is. */
interface Meant {
  sets: JsonValue[];
  plain: JsonObject[];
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

/** An op as it is applied, what it changes on purpose, and the sections with versions it writes over (`replaced`), by id. */
type Judged = { op: EditOp; purpose: Purpose; replaced: string[] } | { refuse: Said };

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

/** Every section in `value`, which sits at `at` (`place`, as ids name it). */
function sectionsIn(value: JsonValue | undefined, at: FieldPath = [], place: Place = [], out: Found[] = []): Found[] {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      const key = keyOf(item);

      if (isObject(item) && key !== null) out.push({ path: [...at, index], key, id: sectionId(place, key), section: item });
      sectionsIn(item, [...at, index], [...place, key === null ? [] : [key]], out);
    });
  } else if (isObject(value)) for (const [name, item] of Object.entries(value)) sectionsIn(item, [...at, name], [...place, name], out);
  return out;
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

/** `expected` without `found` as it means it (its versions, or itself when it has none); false when it has no such one. */
function take(expected: Map<string, Meant>, found: Found): boolean {
  const meant = expected.get(found.id);
  const versioned = hasVersions(found.section);
  const list: JsonValue[] = (versioned ? meant?.sets : meant?.plain) ?? [];
  const index = list.findIndex((item) => deepEqual(item, versioned ? found.section[SECTION_VARIANTS] : found.section));

  if (!meant || index < 0) return false;
  list.splice(index, 1);
  if (meant.sets.length + meant.plain.length === 0) expected.delete(found.id);
  return true;
}

function bring(expected: Map<string, Meant>, found: Found): void {
  const meant = expected.get(found.id) ?? { sets: [], plain: [] };

  if (hasVersions(found.section)) meant.sets.push(found.section[SECTION_VARIANTS]!);
  else meant.plain.push(found.section);
  expected.set(found.id, meant);
}

/** Those of `items` left once each of `against` takes away one equal to it. */
function unmatched<T extends JsonValue>(items: T[], against: JsonValue[]): T[] {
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

  switch (op.op) {
    case "move":
      return { op, purpose: edit, replaced: [] };
    case "insert": {
      const list = getIn(data, op.path);

      if (hasBadKey(op.value)) return { refuse: BAD_KEY };
      const value = ownKey(unrepeated(op.value), Array.isArray(list) ? keysOf(list) : new Set());

      return { op: { ...op, value }, purpose: { ...edit, brought: sectionsIn([value], op.path, placeOf(data, op.path)) }, replaced: [] };
    }
    case "remove":
      return { op, purpose: { ...edit, gone: sectionsAt(data, [...op.path, op.index]) }, replaced: [] };
    case "unset":
      if (last === SECTION_KEY && hasVersions(owner)) return { refuse: UNSET_VERSIONS_FIRST };
      return { op, purpose: { ...edit, gone: sectionsAt(data, op.path) }, replaced: [] };
    case "set": {
      const outer = getIn(data, op.path.slice(0, -2));
      const index = op.path.at(-2);
      const old = getIn(data, op.path);
      const whole = isListed(data, op.path);
      let purpose = edit;

      if (whole && hasBadKey(op.value)) return { refuse: BAD_KEY };
      if (last === SECTION_KEY && typeof index === "number" && Array.isArray(outer)) {
        if (!isUsableKey(op.value)) return { refuse: BAD_KEY };
        // A key is an identity: it changes only to repair one its list repeats.
        if (isUsableKey(ownerKey) && ownerKey !== op.value && outer.filter((item) => keyOf(item) === ownerKey).length < 2) return { refuse: KEEPS_KEY };
        if (keysOf(outer, index).has(op.value)) return { refuse: KEY_TAKEN };
        // The section's versions go to its new key; the other holder of a repaired one keeps only its own.
        purpose = inPlace(data, op.path, at);
      }
      return { op: { ...op, value: unrepeated(whole ? carrySectionKeys(old, op.value) : op.value) }, purpose, replaced: sectionsAt(data, op.path).flatMap((found) => (hasVersions(found.section) ? [found.id] : [])) };
    }
  }
}

/**
 * One run of the batch, with the ops in `skipped` refused: what it means
 * the sections of each id to be, starting from `start`, and the sections
 * with versions each op that applied wrote over.
 */
function run(raw: string, format: EntryFormat, ops: EditOp[], skipped: ReadonlySet<number>, start: ReadonlyMap<string, Meant>) {
  const expected = new Map<string, Meant>();

  for (const [id, meant] of start) expected.set(id, { sets: [...meant.sets], plain: [...meant.plain] });
  const replaced = new Map<number, string[]>();
  let pending: { content: string; purpose: Purpose } | null = null;
  // applyEdits shows each op the content the op before left; an op that changed nothing (refused, or a no-op) changed no versions.
  const settle = (content: string) => {
    if (pending && pending.content !== content) {
      const found = sectionsIn(parseDocument(content, format).data);

      for (const item of pending.purpose.gone) take(expected, item);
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
    pending = { content, purpose: outcome.purpose };
    return { op: outcome.op };
  });

  settle(result.content);
  for (const refusal of result.refused) replaced.delete(refusal.index);
  return { result, expected, replaced };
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

  for (const found of start) bring(meant, found);
  // Each round refuses at least one more op, or ends.
  for (;;) {
    const { result, expected, replaced } = run(raw, format, ops, skipped, meant);

    if (result.applied === 0 || ops.some((op) => op?.op === "raw")) return result;
    const end = sectionsIn(parseDocument(result.content, format).data);
    const fresh = repeatsMade(start, end);
    const rekeyed = new Set(fresh.map((item) => JSON.stringify(item.path)));
    const fixes: EditOp[] = fresh.map((item) => ({ op: "set", path: [...item.path, SECTION_KEY], value: item.key }));
    const lost = new Set<string>();

    for (const [id, { sets, plain }] of expected) {
      const holders = end.filter((found) => found.id === id && !rekeyed.has(JSON.stringify(found.path)));
      const missing = unmatched(sets, holders.flatMap((found) => (hasVersions(found.section) ? [found.section[SECTION_VARIANTS]!] : [])));

      if (missing.length === 0) continue;
      if (holders.length === sets.length + plain.length) {
        // Those without versions that aren't as one that had none was; with none, each section with versions was written with them.
        const others = unmatched(holders.flatMap((found) => (hasVersions(found.section) ? [] : [found.section])), plain);
        const bare = holders.filter((found) => others.includes(found.section) && !Object.hasOwn(found.section, SECTION_VARIANTS));
        const oneWay = bare.length === others.length && others.length === missing.length && missing.every((item) => deepEqual(item, missing[0])) && !others.some((section) => plain.some((item) => deepEqual(item, section)));

        if (others.length === 0) continue;
        if (oneWay) {
          for (const found of bare) fixes.push({ op: "set", path: [...found.path, SECTION_VARIANTS], value: missing[0]! });
          continue;
        }
      }
      lost.add(id);
    }
    if (lost.size === 0) {
      const fixed = applyEdits(result.content, format, fixes);

      return fixed.refused.length > 0 ? refuseAll(raw, ops, result.refused, fixed.refused[0]!.reason) : { ...result, content: fixed.content };
    }
    const blamed = [...replaced].filter(([, ids]) => ids.some((id) => lost.has(id)));

    if (blamed.length === 0) return refuseAll(raw, ops, result.refused, speak(DROPS_VERSIONS), "drops-variants");
    for (const [index] of blamed) skipped.add(index);
  }
}
