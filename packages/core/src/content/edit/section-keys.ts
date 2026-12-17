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
 * section is which.
 * - The batch knows which versions it means each section to have. At the
 *   start, that is the versions each section has. An op that edits inside a
 *   section's `_variants`, or removes or unsets the section, or repairs its
 *   `_key`, changes that on purpose: after it runs, the section's versions
 *   are read again, and a section left without any is let go.
 * - At the end, each section keeps those versions under its `_key`.
 *   Versions a new value left out are carried onto it. A set that loses
 *   them is refused, and the batch runs again without it.
 * - A repeat of a `_key` the batch made, in any list, gets a fresh one.
 * - A stand-in `_key` an insert gave goes back to the `_key` it stood in for
 *   when no other section has that any more: the insert and a remove were a
 *   move. Otherwise the insert was a copy, and the fresh one stays.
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
import { getIn, isObject, type JsonObject } from "../util/json";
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

/**
 * An op as it is applied, the sections whose versions it changes on purpose
 * (`pending`, read again once it has run), the sections with versions it
 * writes over (`replaced`), by id, and the stand-in keys it gave.
 */
type Judged = { op: EditOp; pending: string[]; replaced: string[]; stand: StandIn[] } | { refuse: Said };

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
 * `_key` is held twice, or held in `held`: each repeat after the first, and
 * each section with a `_key` of `held`, gets a fresh one. `stand` names the
 * `_key` of `held` each fresh one stands in for.
 */
function rekeyed(value: JsonValue, held: ReadonlySet<string>, listed: boolean): { value: JsonValue; stand: StandIn[] } {
  const taken = new Set([...held, ...sectionsIn(value).map((found) => found.key)]);
  const seen = new Set<string>();
  const stand: StandIn[] = [];
  const copy = (item: JsonValue, inList: boolean): JsonValue => {
    if (Array.isArray(item)) return item.map((inner) => copy(inner, true));
    if (!isObject(item)) return item;
    const key = inList ? keyOf(item) : null;
    const repeat = key !== null && seen.has(key);

    if (key !== null) seen.add(key);
    const out = Object.fromEntries(Object.entries(item).map(([name, inner]) => [name, name === SECTION_VARIANTS ? inner : copy(inner, false)]));

    if (key === null || (!repeat && !held.has(key))) return out;
    const fresh = newSectionKey(taken);

    taken.add(fresh);
    if (held.has(key)) stand.push({ fresh, original: key });
    return { ...out, [SECTION_KEY]: fresh };
  };

  return { value: copy(value, listed), stand };
}

/** A copy of `value` in which no `_key` is held twice, in one list or across lists: each repeat after the first gets a fresh one. */
export function unrepeated(value: JsonObject): JsonObject;
export function unrepeated(value: JsonValue): JsonValue;
export function unrepeated(value: JsonValue): JsonValue {
  return rekeyed(value, new Set(), false).value;
}

function isListed(data: JsonObject, path: FieldPath): boolean {
  return typeof path.at(-1) === "number" && Array.isArray(getIn(data, path.slice(0, -1)));
}

/** Whether `path` is `prefix` or inside it. */
function within(path: FieldPath, prefix: FieldPath): boolean {
  return prefix.length <= path.length && prefix.every((segment, index) => path[index] === segment);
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

/** The ids of the sections at `path` and inside it; `versioned`: only those with other versions. */
function idsAt(data: JsonObject, path: FieldPath, versioned = false): string[] {
  return sectionsIn(data)
    .filter((found) => within(found.path, path) && (!versioned || hasVersions(found.section)))
    .map((found) => found.id);
}

/** The ids of the sections whose `_variants` `path` goes through: an edit there changes their versions on purpose. */
function versionsOn(data: JsonObject, path: FieldPath): string[] {
  return sectionsIn(data)
    .filter((found) => path[found.path.length] === SECTION_VARIANTS && within(path, found.path))
    .map((found) => found.id);
}

/** One op, on the file's data as it is when the op runs. */
function judge(op: DataOp, data: JsonObject): Judged {
  const last = op.path.at(-1);
  const at = op.path.slice(0, -1);
  const owner = isListed(data, at) ? getIn(data, at) : undefined;
  const ownerKey = keyOf(owner);
  const onPurpose = versionsOn(data, op.path);

  // Inside a section's versions: their data, with no keys of a section to keep.
  if (onPurpose.length > 0) return { op, pending: onPurpose, replaced: [], stand: [] };
  switch (op.op) {
    case "move":
      return { op, pending: onPurpose, replaced: [], stand: [] };
    case "insert": {
      if (hasBadKey(op.value)) return { refuse: BAD_KEY };
      const { value, stand } = rekeyed(op.value, keysIn(data), true);

      return { op: { ...op, value }, pending: onPurpose, replaced: [], stand };
    }
    case "remove":
      return { op, pending: [...idsAt(data, [...op.path, op.index]), ...onPurpose], replaced: [], stand: [] };
    case "unset":
      if (last === SECTION_KEY && hasVersions(owner)) return { refuse: UNSET_VERSIONS_FIRST };
      return { op, pending: [...idsAt(data, op.path), ...onPurpose], replaced: [], stand: [] };
    case "set": {
      const outer = getIn(data, op.path.slice(0, -2));
      const index = op.path.at(-2);
      const old = getIn(data, op.path);
      const whole = isListed(data, op.path);
      let keyed: string[] = [];

      if (whole && hasBadKey(op.value)) return { refuse: BAD_KEY };
      if (last === SECTION_KEY && typeof index === "number" && Array.isArray(outer)) {
        if (!isUsableKey(op.value)) return { refuse: BAD_KEY };
        // A key is an identity: it changes only to repair one the entry repeats.
        if (isUsableKey(ownerKey) && ownerKey !== op.value && sectionsIn(data).filter((found) => found.key === ownerKey).length < 2) return { refuse: KEEPS_KEY };
        if (keysIn(data, at).has(op.value)) return { refuse: KEY_TAKEN };
        const list = placeOf(data, op.path.slice(0, -2));

        // The section's versions go to its new key; the other holder of a repaired one keeps only its own.
        keyed = isUsableKey(ownerKey) ? [sectionId(list, ownerKey), sectionId(list, op.value)] : [sectionId(list, op.value)];
      }
      return { op: { ...op, value: unrepeated(whole ? carrySectionKeys(old, op.value) : op.value) }, pending: [...onPurpose, ...keyed], replaced: idsAt(data, op.path, true), stand: [] };
    }
  }
}

/**
 * One run of the batch, with the ops in `skipped` refused: the versions it
 * means each section to have, starting from `start`, and the sections with
 * versions each op that applied wrote over, and the stand-in keys its
 * inserts gave.
 */
function run(raw: string, format: EntryFormat, ops: EditOp[], skipped: ReadonlySet<number>, start: ReadonlyMap<string, JsonValue>) {
  const expected = new Map(start);
  const replaced = new Map<number, string[]>();
  const stands = new Map<number, StandIn[]>();
  let pending: { content: string; ids: string[] } | null = null;
  // applyEdits shows each op the content the op before left; an op that changed nothing (refused, or a no-op) changed no versions.
  const settle = (content: string) => {
    if (pending && pending.content !== content) {
      const found = sectionsIn(parseDocument(content, format).data);

      for (const id of pending.ids) {
        const kept = found.find((item) => item.id === id && hasVersions(item.section))?.section[SECTION_VARIANTS];

        if (kept === undefined) expected.delete(id);
        else expected.set(id, kept);
      }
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
    pending = { content, ids: outcome.pending };
    return { op: outcome.op };
  });

  settle(result.content);
  for (const refusal of result.refused) {
    replaced.delete(refusal.index);
    stands.delete(refusal.index);
  }
  return { result, expected, replaced, stand: [...stands.values()].flat() };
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

/** The batch refused as a whole, beside the ops already refused on their own. */
function refuseAll(raw: string, ops: EditOp[], refused: EditRefusal[], reason: string, kind?: EditRefusalKind): ApplyResult {
  const own = new Set(refused.map((refusal) => refusal.index));
  const rest = ops.flatMap((op, index) => (own.has(index) ? [] : [{ index, op, reason, ...(kind ? { kind } : {}) }]));

  return { content: raw, applied: 0, refused: [...refused, ...rest].sort((a, b) => a.index - b.index) };
}

/** applyEdits for a file in `format`, keeping its sections' reserved keys safe (see the top of this file). Refusals name each op as sent, at its index in `ops`. */
export function applyEditsKeepingSectionKeys(raw: string, format: EntryFormat, ops: EditOp[]): ApplyResult {
  const start = sectionsIn(parseDocument(raw, format).data);
  const versions = new Map<string, JsonValue>();
  const skipped = new Set<number>();

  for (const found of start) if (hasVersions(found.section) && !versions.has(found.id)) versions.set(found.id, found.section[SECTION_VARIANTS]!);
  // Each round refuses at least one more op, or ends.
  for (;;) {
    const { result, expected, replaced, stand } = run(raw, format, ops, skipped, versions);

    if (result.applied === 0 || ops.some((op) => op?.op === "raw")) return result;
    const end = sectionsIn(parseDocument(result.content, format).data);
    const fresh = repeatsMade(start, end);
    const rekeyed = new Set(fresh.map((item) => JSON.stringify(item.path)));
    const fixes: EditOp[] = fresh.map((item) => ({ op: "set", path: [...item.path, SECTION_KEY], value: item.key }));
    const lost = new Set<string>();

    for (const [id, kept] of expected) {
      const holders = end.filter((found) => found.id === id && !rekeyed.has(JSON.stringify(found.path)));
      const bare = holders.find((found) => !Object.hasOwn(found.section, SECTION_VARIANTS));

      if (holders.some((found) => hasVersions(found.section))) continue;
      if (bare) fixes.push({ op: "set", path: [...bare.path, SECTION_VARIANTS], value: kept });
      else lost.add(id);
    }
    if (lost.size === 0) {
      for (const item of movedBack(end, stand)) fixes.push({ op: "set", path: [...item.path, SECTION_KEY], value: item.key });
      const fixed = applyEdits(result.content, format, fixes);

      return fixed.refused.length > 0 ? refuseAll(raw, ops, result.refused, fixed.refused[0]!.reason) : { ...result, content: fixed.content };
    }
    const blamed = [...replaced].filter(([, ids]) => ids.some((id) => lost.has(id)));

    if (blamed.length === 0) return refuseAll(raw, ops, result.refused, speak(DROPS_VERSIONS), "drops-variants");
    for (const [index] of blamed) skipped.add(index);
  }
}
