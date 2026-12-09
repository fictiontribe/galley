/**
 * Pending changes said in content terms: grouped the way an editor thinks of
 * them, values described in words, and the questions a discard asks.
 */
import type { Collection, Field, FieldChange, FileChange, JsonValue } from "@galley/core/types";
import { plainFieldLabel } from "@/features/preview/clickToEdit";
import { PRODUCT } from "@galley/core/brand";
import { scriptName } from "@/features/scripts/logic/entries";
import { entryName, fileName, friendlyLabel, numberText } from "@/lib/format";
import { currentIntl, message, type Descriptor } from "@/lib/intl";

export type ChangeGroupId = "content" | "media" | "code";

export interface ChangeGroup {
  id: ChangeGroupId;
  files: FileChange[];
}

/** Each group's name, formatted where it shows: the heading of its part of Proof's list, and the eyebrow over a change. */
export const GROUP_LABELS: Record<ChangeGroupId, Descriptor> = {
  // i18n: On Proof, the heading over the changes to pages and entries, and the label over one of them. Short.
  content: message({ id: "qqj7jw8u", defaultMessage: "Content" }),
  // i18n: On Proof, the heading over the changes to images and other media files, and the label over one of them. Short.
  media: message({ id: "a4nlzbe8", defaultMessage: "Media" }),
  // i18n: On Proof, the heading over the changes to the site's code and settings files, and the label over one of them. Short.
  code: message({ id: "vmums45h", defaultMessage: "Code & settings" }),
};

/** Site-wide data (settings, navigation) counts as settings, not as a page. */
const isSettings = (change: FileChange, collections: Collection[]) => collections.some((collection) => collection.id === change.collection && collection.kind === "data");

export function groupOf(change: FileChange, collections: Collection[] = []): ChangeGroupId {
  if (change.kind === "content") return isSettings(change, collections) ? "code" : "content";
  if (change.kind === "media") return "media";
  return "code";
}

/** Content, then media, then code & settings; empty groups left out; titles A–Z within a group. */
export function groupChanges(files: FileChange[], collections: Collection[] = []): ChangeGroup[] {
  const order: ChangeGroupId[] = ["content", "media", "code"];
  return order
    .map((id) => ({
      id,
      files: files.filter((file) => groupOf(file, collections) === id).sort((a, b) => titleOf(a, collections).localeCompare(titleOf(b, collections)) || a.path.localeCompare(b.path)),
    }))
    .filter((group) => group.files.length > 0);
}

/**
 * The name a person knows the file by: "Home page", a page's title (short
 * form), the settings' own name ("Site", "Navigation"), "Site settings" for
 * the site's settings file, an image's file name.
 */
export function titleOf(change: FileChange, collections: Collection[] = []): string {
  if (change.path === PRODUCT.configFile) return friendlyLabel(PRODUCT.configFile);
  const data = collections.find((collection) => collection.id === change.collection && collection.kind === "data");
  if (data) return data.label;
  if (change.title) return entryName(change.path, change.title);
  if (change.kind === "media" || change.kind === "code" || change.kind === "config" || change.kind === "other") return fileName(change.path);
  return friendlyLabel(change.path);
}

/**
 * Whether a row counts the change in lines (‸3 ꝺ1). A page, a settings entry
 * or an image has a summary in words instead ("Changed the eyebrow."), so
 * only code and other files are counted.
 */
export function showsLineTally(change: FileChange): boolean {
  return !change.binary && change.kind !== "content" && change.kind !== "media";
}

/** The order the list shows, flattened — for keyboard movement and the default selection. */
export function orderedPaths(groups: ChangeGroup[]): string[] {
  return groups.flatMap((group) => group.files.map((file) => file.path));
}

const NAME_KEYS = ["heading", "title", "name", "label", "question", "text", "quote", "caption"];

/** Every section type's label on the site, by its type ("faq" → "FAQ"), from the collections' fields. */
export function sectionLabels(collections: readonly Collection[]): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (fields: readonly Field[] | undefined) => {
    for (const field of fields ?? []) {
      for (const block of field.blocks ?? []) {
        if (!out.has(block.type)) out.set(block.type, block.label);
        walk(block.fields);
      }
      walk(field.fields);
      if (field.of) walk([field.of]);
    }
  };
  for (const collection of collections) walk(collection.fields);
  return out;
}

const isRecord = (value: JsonValue | undefined): value is { [key: string]: JsonValue } => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * What a person calls a list item that has no type and no title of its own:
 * a script (its `kind` and `settings`) by the name the Scripts screen gives
 * it, "Google Analytics 4". Null when the item isn't one of these.
 */
export function itemName(value: JsonValue | undefined): string | null {
  if (!isRecord(value) || typeof value.kind !== "string" || !isRecord(value.settings)) return null;
  return scriptName({ kind: value.kind, ...(typeof value.label === "string" ? { label: value.label } : {}) });
}

/**
 * One value in words, and whether the words are a summary ("3 items",
 * "7 details") rather than the value itself — a summary isn't the text that
 * was added, so it isn't marked as inserted text.
 */
export function valueWords(value: JsonValue | undefined, typeLabels?: ReadonlyMap<string, string>): { text: string; summary: boolean } {
  const intl = currentIntl();
  const plain = (text: string) => ({ text, summary: false });
  if (value === undefined || value === null || value === "") return plain(/* i18n: On Proof, a field's value before or after a change when it has none. */ intl.formatMessage({ id: "r62xhi6j", defaultMessage: "Empty" }));
  if (typeof value === "string") return plain(value);
  if (typeof value === "number") return plain(numberText(value));
  if (typeof value === "boolean") {
    return plain(
      value
        ? /* i18n: On Proof, the value of a switched-on yes/no field, before or after a change. */ intl.formatMessage({ id: "fclshk2o", defaultMessage: "Yes" })
        : /* i18n: On Proof, the value of a switched-off yes/no field, before or after a change. */ intl.formatMessage({ id: "epoaz8g9", defaultMessage: "No" }),
    );
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return plain(/* i18n: On Proof, the value of an empty list field, before or after a change. */ intl.formatMessage({ id: "pucrkzbw", defaultMessage: "None" }));
    if (value.every((item) => typeof item === "string" || typeof item === "number")) return plain(intl.formatList(value.map(String), { style: "narrow" }));
    return { text: /* i18n: On Proof, a list's value before or after a change, said as how many items it holds (sections, cards, links). */ intl.formatMessage({ id: "zhe90nw7", defaultMessage: "{count, plural, one {# item} other {# items}}" }, { count: value.length }), summary: true };
  }
  const type = typeof value.type === "string" ? value.type : typeof value._type === "string" ? value._type : null;
  const nameKey = NAME_KEYS.find((key) => typeof value[key] === "string" && value[key] !== "");
  const name = nameKey ? String(value[nameKey]) : null;
  const short = name && name.length > 60 ? `${name.slice(0, 57).trimEnd()}…` : name;
  const kind = type ? (typeLabels?.get(type) ?? `${type.charAt(0).toUpperCase()}${type.slice(1).replace(/[-_]/g, " ")}`) : null;
  if (kind && short) {
    return plain(
      intl.formatMessage(
        // i18n: On Proof, a section or list item before or after a change: {kind} is its type as the site names it (“Hero”, “FAQ”), {name} its heading or title, as written.
        { id: "pgvwzzp9", defaultMessage: "{kind} · “{name}”" },
        { kind, name: short },
      ),
    );
  }
  if (kind) return plain(kind);
  if (short) return plain(/* i18n: On Proof, a list item before or after a change, by its heading or title as written ({name}), in quotation marks. */ intl.formatMessage({ id: "qcpc9ndz", defaultMessage: "“{name}”" }, { name: short }));
  const named = itemName(value);
  if (named) return plain(named);
  return { text: /* i18n: On Proof, a group of fields' value before or after a change, said as how many details it holds. */ intl.formatMessage({ id: "a88r44du", defaultMessage: "{count, plural, one {# detail} other {# details}}" }, { count: Object.keys(value).length }), summary: true };
}

/**
 * One value in words: "Yes", "3 items", "Hero · “Make more of the home…”".
 * A section is named by its type's label when the site gives one ("FAQ"),
 * else by its type made readable; a script by its name.
 */
export function describeValue(value: JsonValue | undefined, typeLabels?: ReadonlyMap<string, string>): string {
  return valueWords(value, typeLabels).text;
}

/** Whether a value is text the word diff can proof (as opposed to a list or section). */
export function isText(value: JsonValue | undefined): value is string {
  return typeof value === "string";
}

/** The markdown body of an entry file: everything after the front matter. */
export function bodyOf(text: string | null): string {
  if (!text) return "";
  const match = /^(?:﻿)?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return (match ? text.slice(match[0].length) : text).replace(/^\s*\n/, "");
}

const OPENERS: Array<{ open: RegExp; close: RegExp }> = [
  { open: /^---[ \t]*(?:yaml|yml)?[ \t]*\r?\n/, close: /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m },
  { open: /^---[ \t]*(?:toml|json)[ \t]*\r?\n/, close: /^---[ \t]*(?:\r?\n|$)/m },
  { open: /^\+\+\+[ \t]*\r?\n/, close: /^\+\+\+[ \t]*(?:\r?\n|$)/m },
];

/**
 * An entry file split exactly where its main text starts — the same
 * boundary the engine uses — so `head + body` is the file, byte for byte.
 * Null when the file's layout isn't one this can split safely.
 */
export function splitBody(text: string): { head: string; body: string } | null {
  const bom = text.startsWith("\uFEFF") ? 1 : 0;
  const rest = text.slice(bom);
  for (const { open, close } of OPENERS) {
    const opened = open.exec(rest);
    if (!opened) continue;
    const start = bom + opened[0].length;
    const closed = close.exec(text.slice(start));
    if (!closed) return null;
    const bodyStart = start + closed.index + closed[0].length;
    return { head: text.slice(0, bodyStart), body: text.slice(bodyStart) };
  }
  // Bare JSON front matter is left to the source view.
  if (rest.startsWith("{")) return null;
  return { head: text.slice(0, bom), body: rest };
}

/**
 * The whole file with its main text put back to the published one, keeping
 * every field as it is now. Null when there's nothing to put back or the
 * files can't be split safely.
 */
export function withPublishedBody(current: string, published: string): string | null {
  const now = splitBody(current);
  const then = splitBody(published);
  if (!now || !then || now.body === then.body) return null;
  return now.head + then.body;
}

/** Visible text of a stored value: Markdown emphasis and links reduced to their words. */
export function visibleOf(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|\*|_)(\S(?:[^*_]*\S)?)\1/g, "$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** The new text of the first changed field, as it shows on the page — to find it there. */
export function firstChangedText(change: FileChange): string | null {
  for (const field of change.fieldChanges ?? []) {
    if (field.kind !== "removed" && typeof field.after === "string" && field.after.trim()) return visibleOf(field.after);
  }
  return null;
}

export interface DiscardCopy {
  title: string;
  body: string;
  confirmLabel: string;
  busyLabel: string;
}

/** The confirmation for discarding one file's changes, per voice.md (a deleted file is put back). */
export function discardCopy(change: FileChange, collections: Collection[] = []): DiscardCopy {
  const intl = currentIntl();
  const name = titleOf(change, collections);
  if (change.status === "deleted") {
    return {
      // i18n: Title of the dialog on Proof that brings back a file deleted since the last publish. {name} is the page or file's name.
      title: intl.formatMessage({ id: "od5z3d6l", defaultMessage: "Put back {name}?" }, { name }),
      // i18n: Body of the dialog on Proof that brings back a deleted file. {name} is the page or file's name.
      body: intl.formatMessage({ id: "bmu52yu9", defaultMessage: "{name} comes back as it was when it was last published." }, { name }),
      // i18n: Confirm button of the dialog on Proof that brings back a deleted file. Short.
      confirmLabel: intl.formatMessage({ id: "ojt1g5dy", defaultMessage: "Put back" }),
      // i18n: The same button while the file comes back. Short.
      busyLabel: intl.formatMessage({ id: "vtru1zdw", defaultMessage: "Putting back…" }),
    };
  }
  if (change.status === "added") {
    return {
      // i18n: Title of the dialog on Proof that throws away a page or file added since the last publish. {name} is its name.
      title: intl.formatMessage({ id: "cmn5p90y", defaultMessage: "Discard {name}?" }, { name }),
      // i18n: Body of the dialog on Proof that throws away a page or file never published. {name} is its name.
      body: intl.formatMessage({ id: "h4f59j1j", defaultMessage: "{name} hasn’t been published, so it will be removed. Everything else stays as it is." }, { name }),
      // i18n: Confirm button of the dialog on Proof that throws away a new page or file. Short.
      confirmLabel: intl.formatMessage({ id: "c3qwdtxz", defaultMessage: "Discard" }),
      // i18n: The same button while it is thrown away. Short.
      busyLabel: intl.formatMessage({ id: "xjxl1ntr", defaultMessage: "Discarding…" }),
    };
  }
  return {
    // i18n: Title of the dialog on Proof that throws away the unpublished changes to one page or file. {name} is its name.
    title: intl.formatMessage({ id: "pktczepc", defaultMessage: "Discard the changes to {name}?" }, { name }),
    // i18n: Body of the dialog on Proof that throws away the unpublished changes to one page or file. {name} is its name.
    body: intl.formatMessage({ id: "ebdc334n", defaultMessage: "This removes your unpublished edits to {name}. What’s already published stays as it is." }, { name }),
    // i18n: Confirm button of the dialog on Proof that throws away one file's changes. Short.
    confirmLabel: intl.formatMessage({ id: "mnpitjac", defaultMessage: "Discard changes" }),
    // i18n: The same button while the changes are thrown away. Short.
    busyLabel: intl.formatMessage({ id: "mzslnqie", defaultMessage: "Discarding…" }),
  };
}

/** The label of a field change with its section part emphasised, per the specimen: <b>Hero</b> › Heading. */
export function labelParts(label: string): { lead: string; rest: string } {
  const plain = plainFieldLabel(label);
  const parts = plain.split(" › ");
  // A whole section reads by its name ("Logo row"), not its place in the list.
  if (parts.length < 2) return { lead: "", rest: plain };
  return { lead: parts.slice(0, -1).join(" › "), rest: parts[parts.length - 1] ?? "" };
}

/* i18n: On Proof, the chip beside a change: a section, card or field was added (no place in a list to name). Short. */
const ADDED = message({ id: "jdv1kvde", defaultMessage: "Added" });
/* i18n: On Proof, the chip beside a change: a section, card or field was taken out (no place in a list to name). Short. */
const REMOVED = message({ id: "q4ktyxnk", defaultMessage: "Removed" });

/** Whether a change is about a whole list item (a section, a card) rather than one field. */
const isItem = (change: FieldChange) => change.kind !== "changed" && typeof change.field[change.field.length - 1] === "number";

/**
 * The note beside a change's name: "Added at 5", "Removed from 4", "Moved",
 * "Added"/"Removed" for a field; nothing for an edited field. Positions count
 * from 1, the way the form numbers sections.
 */
export function changeBadge(change: FieldChange): string | null {
  const intl = currentIntl();
  if (change.kind === "changed") return null;
  if (change.kind === "moved") return /* i18n: On Proof, the chip beside a section or card that moved to another place in its list. Short. */ intl.formatMessage({ id: "mziax8ew", defaultMessage: "Moved" });
  const at = change.field[change.field.length - 1];
  if (!isItem(change) || typeof at !== "number") return intl.formatMessage(change.kind === "added" ? ADDED : REMOVED);
  return change.kind === "added"
    ? /* i18n: On Proof, the chip beside a section or card added to a list. {position} is its place in the list, counted from 1. Short. */ intl.formatMessage({ id: "bfktc4hf", defaultMessage: "Added at {position}" }, { position: at + 1 })
    : /* i18n: On Proof, the chip beside a section or card taken out of a list. {position} is the place it had, counted from 1. Short. */ intl.formatMessage({ id: "ojrhsktt", defaultMessage: "Removed from {position}" }, { position: at + 1 });
}

/**
 * The heading of a change row: where it is ("Scripts") and what it is,
 * with the badge beside it. A whole item that has no type to name it
 * ("Scripts › 2", "Added at 2") is named by what it is instead
 * ("Scripts › Google Analytics 4", "Added"): a bare position says nothing.
 */
export function changeHeading(change: FieldChange): { lead: string; rest: string; badge: string | null } {
  const { lead, rest } = labelParts(change.label);
  const badge = changeBadge(change);
  const name = isItem(change) && /^\d+$/.test(rest) ? itemName(change.kind === "removed" ? change.before : change.after) : null;
  if (!name) return { lead, rest, badge };
  return { lead, rest: name, badge: currentIntl().formatMessage(change.kind === "added" ? ADDED : REMOVED) };
}

/**
 * What a move did, in positions counted from 1: "Moved from 2 to 3". When
 * something before it came or went, the number can stay the same while the
 * order around it changed — then it says so instead of "from 3 to 3".
 */
export function movedText(change: FieldChange): string {
  const intl = currentIntl();
  if (change.from === undefined || change.to === undefined) return /* i18n: On Proof, the line under a section or card that moved, when its old and new places aren't known. */ intl.formatMessage({ id: "utzs3wjq", defaultMessage: "Moved" });
  if (change.from === change.to) return /* i18n: On Proof, the line under a section or card whose place number stayed the same while the items around it changed. {position} is its place in the list, counted from 1. */ intl.formatMessage({ id: "kuh2366j", defaultMessage: "Changed order, still at {position}" }, { position: change.to + 1 });
  // i18n: On Proof, the line under a section or card that moved. {from} and {to} are its old and new places in the list, counted from 1.
  return intl.formatMessage({ id: "or8qj86o", defaultMessage: "Moved from {from} to {to}" }, { from: change.from + 1, to: change.to + 1 });
}

/**
 * What is waiting, in content terms rather than lines: "4 fields edited,
 * 1 new page, 1 image". Empty when there is nothing to add to the count.
 */
export function pendingSummary(files: readonly FileChange[]): string {
  const changesOf = (file: FileChange) => (file.status === "modified" ? (file.fieldChanges ?? []) : []);
  const moved = files.reduce((sum, file) => sum + changesOf(file).filter((change) => change.kind === "moved").length, 0);
  const fields = files.reduce((sum, file) => sum + changesOf(file).filter((change) => change.kind !== "moved").length, 0);
  const texts = files.filter((file) => file.status === "modified" && file.bodyChanged).length;
  const added = files.filter((file) => file.status === "added").length;
  const removed = files.filter((file) => file.status === "deleted").length;
  const intl = currentIntl();
  const parts: string[] = [];
  if (fields > 0) parts.push(/* i18n: On Site home, one part of the list of what is waiting to be published (“2 fields edited, 1 item moved, 1 new”), lower case. */ intl.formatMessage({ id: "jfejqugh", defaultMessage: "{count, plural, one {# field edited} other {# fields edited}}" }, { count: fields }));
  // A moved section isn't an edited field; say it as what it is.
  if (moved > 0) parts.push(/* i18n: On Site home, one part of the list of what is waiting to be published: sections or cards moved to another place in their list. Lower case. */ intl.formatMessage({ id: "hrr6xzg8", defaultMessage: "{count, plural, one {# item moved} other {# items moved}}" }, { count: moved }));
  if (texts > 0) parts.push(/* i18n: On Site home, one part of the list of what is waiting to be published: pages whose main text was edited. Lower case. */ intl.formatMessage({ id: "y756o59h", defaultMessage: "{count, plural, one {the text of # page edited} other {the text of # pages edited}}" }, { count: texts }));
  if (added > 0) parts.push(/* i18n: On Site home, one part of the list of what is waiting to be published: pages or files added. Lower case. */ intl.formatMessage({ id: "cun6ebjg", defaultMessage: "{count, plural, one {# new} other {# new}}" }, { count: added }));
  if (removed > 0) parts.push(/* i18n: On Site home, one part of the list of what is waiting to be published: pages or files deleted. Lower case. */ intl.formatMessage({ id: "h49gh6us", defaultMessage: "{count, plural, one {# removed} other {# removed}}" }, { count: removed }));
  // A list of amounts ("2 fields edited, 1 new"), with no "and", as it always was in English.
  return intl.formatList(parts, { style: "narrow" });
}
