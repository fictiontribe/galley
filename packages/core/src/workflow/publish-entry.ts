/**
 * Putting one post live: its file and the new media its text uses, as they
 * were when the person looked at them, and nothing else that waits.
 *
 * The version is read under the site's save lock and published as a version
 * (workspace/commit-version.ts), so the working copy is never rewritten: an
 * edit made meanwhile stays waiting in Proof. `expect` is the version the
 * person was looking at. A post that changed since is refused, so nobody
 * publishes words they haven't seen.
 *
 * On the way live the post's draft field is turned off in what is published,
 * and only there. A post that links to an entry that isn't live, or uses a
 * media file deleted here, is refused in a sentence that says what to do
 * first. Entry releases go live through the same checks when they fire.
 */
import { createHash } from "node:crypto";
import { slug as githubSlug } from "github-slugger";
import { formatForPath, parseDocument } from "../content/document/parse";
import { applyEdits } from "../content/edit/apply";
import { entryTitle } from "../content/schema/samples";
import { collectionForPath, slugForPath } from "../content/entries/paths";
import { GalleyError } from "../errors";
import { requireLevel, currentCaller } from "../install/caller";
import { inSharedLanguage, speak } from "../messages/language";
import { say } from "../messages/said";
import { releaseTime } from "../schedules/dates";
import { heldInTheWay } from "../schedules/held";
import type { EntryOfRelease } from "../schedules/types";
import { movedFrom, movedPages, siteReads, type FolderMove } from "../site/model-files";
import { releasesOf, type SealedFile } from "../site/releases";
import type { ChangeSet, Collection, Field, HeldChange, JsonValue, SettingsService, SiteModel, SiteService, SiteVersionResult } from "../types";
import { versionAuthor } from "../workspace/author";
import type { VersionFile } from "../workspace/commit-version";
import { refersTo, splitPending } from "./split";
import { versionIdOf, type WorkflowStore } from "./store";
import { parseEntryKey, parseIsoTime, parsePersonId, type EntryKey, type VersionId } from "./types";

/** A post's version as it is now, read under the save lock. */
export interface EntryVersion {
  entry: EntryKey;
  id: VersionId;
  title: string;
  /** The post's own file first, then each new media file its text uses. */
  files: SealedFile[];
}

export interface PublishEntryInput {
  entry: EntryKey;
  /** The version the person was looking at. */
  expect: VersionId;
  /** Posts it links to that aren't live, to go live with it in the same version: each with the version the person was looking at. */
  together?: ReadonlyArray<{ entry: EntryKey; expect: VersionId }>;
  message?: string;
}

/** What a post's Publish can put live with it. */
export interface PostGroup {
  /** The posts it links to that aren't live, each able to go live with it, with its version now and the files of that version. */
  together: Array<{ entry: EntryKey; version: VersionId; title: string; files: string[] }>;
  /** Set when one of them can't go live with it: that post, and the sentence its link gets. Then none goes with it. */
  blocked?: { entry: EntryKey; title: string; sentence: string };
  /** Set when the post itself can't go live as it is: the sentence its Publish would get, to show before it is pressed. */
  refused?: string;
}

export interface PublishEntryDeps {
  /** The app's saved author, for a version nobody signed in puts live. */
  settings?: Pick<SettingsService, "get">;
  /** Where a `published` event is recorded, for a signed-in person. */
  workflow?: WorkflowStore;
  now?: () => Date;
}

function notWaiting(): GalleyError {
  // i18n: Publishing or scheduling one post was refused because nothing in it differs from the live site.
  return new GalleyError("conflict", say({ id: "o0cw68s2", defaultMessage: "Nothing in this post is waiting to be published." }));
}

function scheduled(): GalleyError {
  // i18n: Publishing or scheduling one post was refused because a scheduled release already holds it.
  return new GalleyError("conflict", say({ id: "hvs1mi2e", defaultMessage: "This post is scheduled already. Publish it from its release, or unschedule it first." }));
}

/** What each version read lately held, file id by path, per open site: the last 100, so a refusal can say which file changed. */
const lately = new WeakMap<SiteService, Map<string, Map<string, string | null>>>();
const LATELY = 100;

function remember(site: SiteService, id: VersionId, files: readonly SealedFile[]): void {
  const seen = lately.get(site) ?? new Map<string, Map<string, string | null>>();

  seen.delete(id);
  seen.set(id, new Map(files.map((file) => [file.path, file.sealed])));
  for (const old of seen.keys()) {
    if (seen.size <= LATELY) break;
    seen.delete(old);
  }
  lately.set(site, seen);
}

/**
 * Refused because the post's version isn't `expect`, the one the person
 * read. When that version was read here lately and only a media file the
 * post uses differs, the sentence names that file, and says it went live
 * when it has left the version because the last commit has it now.
 * Otherwise it says the post changed.
 */
export async function changedSince(site: SiteService, expect: string, files: readonly SealedFile[]): Promise<GalleyError> {
  const before = lately.get(site)?.get(expect);
  const [post, ...media] = files;

  if (before && post && before.get(post.path) === post.sealed) {
    const changed = media.find((file) => before.get(file.path) !== file.sealed)?.path;
    const left = changed === undefined ? [...before.keys()].find((path) => !files.some((file) => file.path === path)) : undefined;
    const name = (path: string) => path.slice(path.lastIndexOf("/") + 1);

    if (left !== undefined && (await site.readBase(left).catch(() => null)) !== null) {
      // i18n: Publishing or scheduling one post was refused because a new media file it uses was published while the person had the post open. {name} is the file's name, such as roof.png.
      return new GalleyError("conflict", say({ id: "qjmkstsv", defaultMessage: "{name}, which this post uses, went live while you were looking at it. Look at the post again, then publish." }, { name: name(left) }));
    }
    if ((changed ?? left) !== undefined) {
      // i18n: Publishing or scheduling one post was refused because a media file it uses changed after the person opened the post. {name} is the file's name, such as roof.png.
      return new GalleyError("conflict", say({ id: "lhj3t4fx", defaultMessage: "{name}, which this post uses, changed while you were looking at it. Look at the post again, then publish." }, { name: name((changed ?? left)!) }));
    }
  }
  // i18n: Publishing or scheduling one post was refused because it changed after the person opened it.
  return new GalleyError("conflict", say({ id: "xflxcrsh", defaultMessage: "This post changed while you were looking at it. Look at it again, then publish." }));
}

function usesDeleted(file: string): GalleyError {
  // i18n: Publishing one post was refused because its text uses a media file that was deleted. {file} is the file's path in the site.
  return new GalleyError("invalid", say({ id: "xie9x2uw", defaultMessage: "It uses {file}, which was deleted. Put the file back or take it out of the post, then publish." }, { file }));
}

function linksToUnpublished(title: string, collection: string): GalleyError {
  // i18n: Publishing one post was refused because a field links to an entry that isn't live. {title} is that entry's title, {collection} its collection's name, such as Authors.
  return new GalleyError("invalid", say({ id: "g8e5qx59", defaultMessage: "It links to “{title}” in {collection}, which isn't published yet. Publish that first." }, { title, collection }));
}

function usesUnpublishedForm(name: string): GalleyError {
  // i18n: Publishing one post was refused because it shows a form of the site's that isn't live yet. {name} is the form's name. Proof is the screen where the site's own changes, forms among them, are published.
  return new GalleyError("invalid", say({ id: "4kxf1gqt", defaultMessage: "This post uses the form “{name}”, which isn't published yet. Publish it from Proof first." }, { name }));
}

function stillLinked(titles: readonly string[]): GalleyError {
  // i18n: Publishing the deletion of an entry was refused because entries on the live site still link to it. {titles} lists their titles, each in quotes, joined by commas; {count} is how many.
  return new GalleyError(
    "invalid",
    say(
      { id: "tw3r9u6i", defaultMessage: "It can't be deleted yet: {titles} {count, plural, =1 {still links} other {still link}} to it on the live site. Publish {count, plural, =1 {it} other {them}} without the link first." },
      { titles: titles.join(", "), count: titles.length }
    )
  );
}

function formStillUsed(name: string, titles: readonly string[]): GalleyError {
  // i18n: A scheduled release that deletes a form failed at its time, because pages on the live site still use the form. A page release that was to stop using it may have been unscheduled or have failed. {name} is the form's title; {titles} lists the pages' titles, each in quotes, joined by commas; {count} is how many.
  return new GalleyError(
    "conflict",
    say(
      { id: "4oeazjw3", defaultMessage: "“{name}” wasn't deleted: {titles} still {count, plural, =1 {uses} other {use}} it on the live site. Publish {count, plural, =1 {that page} other {those pages}} without the form first, then try again." },
      { name, titles: titles.join(", "), count: titles.length }
    )
  );
}

function linkedUntil(titles: readonly string[], until: Pick<HeldChange, "scheduledAt" | "timezone">): GalleyError {
  // i18n: Publishing the deletion of an entry was refused because entries on the live site link to it until scheduled releases take those links away. {titles} lists their titles, each in quotes, joined by commas; {count} is how many; {time} is when the last of those releases goes live (a weekday, date and time with its zone).
  return new GalleyError(
    "invalid",
    say(
      { id: "qk8enbx3", defaultMessage: "It can't be deleted yet: {titles} {count, plural, =1 {links} other {link}} to it on the live site until {time}, when a scheduled release takes the link away. Schedule this deletion for then or later." },
      { titles: titles.join(", "), count: titles.length, time: releaseTime(until) }
    )
  );
}

function markedOff(field: string): GalleyError {
  // i18n: Publishing one post was refused because a field that keeps it off the site is on, and that field may not mean draft. {field} is the field's name in the post, such as private or hidden.
  return new GalleyError("invalid", say({ id: "8xsa1tz2", defaultMessage: "This post is marked {field}. Turn that off first, then publish." }, { field }));
}

function notTrueOrFalse(field: string, value: JsonValue): GalleyError {
  // i18n: Publishing one post was refused because its draft field holds something other than true or false, which the site's build would refuse. {field} is the field's name, such as draft; {value} what it says, such as yes.
  return new GalleyError("invalid", say({ id: "1rd5bzqa", defaultMessage: "This post's {field} field says “{value}”. Set it to true or false, then publish." }, { field, value: typeof value === "string" ? value : JSON.stringify(value) }));
}

/** Refused when the field holds something other than true or false, as `draft: yes` or `draft: "true"` would: the site's build refuses those. Absent or empty is off. */
function onOrOff(field: string, value: JsonValue | undefined): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value !== "boolean") throw notTrueOrFalse(field, value);
  return value;
}

function draftStuck(field: string): GalleyError {
  // i18n: Publishing one post was refused because its draft field couldn't be turned off in what goes live. {field} is the field's name in the post, such as draft.
  return new GalleyError("invalid", say({ id: "ripjsfg0", defaultMessage: "This post is marked as a draft in its {field} field, and that couldn't be turned off for publishing. Turn it off, then publish." }, { field }));
}

/** Refused: only the posts a post links to that aren't live can go live with it. Any other publishes on its own. */
/**
 * Why a post sent along with this one can't go, naming it: a file it uses is
 * in a scheduled release. `action` is what was asked, to publish now or to
 * schedule.
 */
export function memberUsesHeld(title: string, held: readonly HeldChange[], action: "publish" | "schedule"): GalleyError {
  const file = held.find((item) => item.deleted) ?? held[0]!;
  const name = file.path.slice(file.path.lastIndexOf("/") + 1);
  const time = releaseTime(file);

  if (file.deleted) {
    // i18n: Publishing or scheduling posts together was refused because a post that goes with the open one uses a file a scheduled release deletes. {title} is that post's title; {file} the file's name, such as roof.png; {time} when that release goes live (a weekday, date and time with its zone).
    return new GalleyError("conflict", say({ id: "ffw37b68", defaultMessage: "“{title}” uses {file}, which is scheduled to be deleted {time}. Take it out of that post, or unschedule that deletion first." }, { title, file: name, time }));
  }
  if (action === "publish") {
    // i18n: Publishing posts together was refused because a post that goes with the open one uses a file in a scheduled release. {title} is that post's title; {file} the file's name, such as roof.png; {time} when that release goes live (a weekday, date and time with its zone). Publish now and Unschedule are buttons on a scheduled release.
    return new GalleyError("conflict", say({ id: "col70uaw", defaultMessage: "“{title}” uses {file}, which is scheduled to go live {time}, so nothing was published. Use Publish now on the scheduled release, or unschedule it first." }, { title, file: name, time }));
  }
  // i18n: Scheduling posts together was refused because a post that goes with the open one uses a file another scheduled release already has. {title} is that post's title; {file} the file's name, such as roof.png; {time} when that release goes live (a weekday, date and time with its zone). Unschedule is a button on a scheduled release.
  return new GalleyError("conflict", say({ id: "zmq6evg5", defaultMessage: "“{title}” uses {file}, which is already in a release scheduled for {time}. Unschedule that release first, or publish it now." }, { title, file: name, time }));
}

/** Why posts can't go together: one sent along with this one changed after the person read it, named. */
export function memberChanged(title: string): GalleyError {
  // i18n: Publishing or scheduling posts together was refused because a post that goes with the open one changed after the person opened the dialog. {title} is that post's title.
  return new GalleyError("conflict", say({ id: "hyrxgdbj", defaultMessage: "“{title}”, which goes live with this post, changed while you were looking at it. Look at the post again, then publish." }, { title }));
}

export function onlyLinkedTogether(): GalleyError {
  // i18n: Publishing or scheduling posts together was refused because one of them isn't a post this one links to that isn't live yet.
  return new GalleyError("invalid", say({ id: "0m3h6f2g", defaultMessage: "Only posts this one links to that aren't live yet can go live with it." }));
}

export function needsDirectPublish(): GalleyError {
  // i18n: Scheduling one post was refused on a site whose changes go to the code host for review as pull requests.
  return new GalleyError("invalid", say({ id: "9dtcyb5f", defaultMessage: "Scheduling needs Publish to go live directly. This site sends changes for review on the code host." }));
}

function mediaChanged(file: string): GalleyError {
  // i18n: Why a scheduled post wasn't published: a new media file it uses was changed or removed after it was scheduled. {file} is the file's path in the site.
  return new GalleyError("conflict", say({ id: "zjkbwwr3", defaultMessage: "{file} changed or was removed after this post was scheduled, so the post wasn't published. Put the file back as it was, or unschedule the post and schedule it again." }, { file }));
}

/** The commit message when one post is published with no note. */
export function publishMessage(title: string): string {
  // i18n: The commit message when one post is published and no note was written. {title} is the post's title.
  return inSharedLanguage(() => speak(say({ id: "ycpdvb6n", defaultMessage: "Publish “{title}”" }, { title })));
}

export async function textOf(site: SiteService, path: string): Promise<string | null> {
  try {
    const file = await site.readFile(path);

    return file.binary ? null : file.content;
  } catch {
    return null;
  }
}

/** The id of the files as `expect` names them: deletions leave a file out. */
export function idOf(files: readonly SealedFile[]): VersionId {
  const bytes = new Map<EntryKey, Uint8Array>();

  for (const file of files) {
    const key = parseEntryKey(file.path);

    if (key !== null && file.bytes !== null) bytes.set(key, file.bytes);
  }
  return versionIdOf(bytes);
}

/** A post waiting in Proof, as publishing or scheduling it reads it. */
export interface PendingPost {
  title: string;
  summary: string;
  /** The paths of its version, its own file first. */
  paths: string[];
  /** Files its text uses that a scheduled release holds, so they aren't in its version. */
  held: HeldChange[];
}

/**
 * What waits, and the model that says which of it is a post's. A file just
 * written outside the app may change the model, so the model is read for
 * these changes, and the changes again when it moved, so each is described
 * by the model it is split by.
 */
export async function readPending(site: SiteService): Promise<{ changes: ChangeSet; model: SiteModel; moves: FolderMove[] }> {
  const before = await site.model();
  const read = await site.changes();
  const model = await site.modelFor(read);
  const changes = model === before ? read : await site.changes();

  return { changes, model, moves: await movedPages(model, changes, siteReads(site)) };
}

/** The post waiting in Proof. Refused when nothing in it waits, or when a release holds it. */
export async function pendingPost(site: SiteService, entry: EntryKey): Promise<PendingPost> {
  const { changes, model, moves } = await readPending(site);
  const post = (await splitPending(changes, model, (path) => textOf(site, path), moves)).posts.get(entry);

  if (post === undefined) throw notWaiting();
  if (post.file.kind === "held") throw scheduled();
  const text = post.file.change.status === "deleted" ? null : await textOf(site, entry);
  const held = text === null ? [] : (changes.held ?? []).filter((file) => collectionForPath(model, file.path)?.kind !== "entries" && refersTo(model, entry, text, file.path));

  return { title: post.file.change.title ?? entry, summary: post.file.change.summary, paths: [entry, ...post.uses.map((file) => file.path)], held };
}

async function versionOfPost(site: SiteService, entry: EntryKey, post: PendingPost): Promise<EntryVersion> {
  const files = await releasesOf(site).seal(post.paths, async (sealed) => sealed);
  const id = idOf(files);

  remember(site, id, files);
  return { entry, id, title: post.title, files };
}

/** The post's version as it is now. Refused when nothing in it waits, or when a release holds it. */
export async function readEntryVersion(site: SiteService, entry: EntryKey): Promise<EntryVersion> {
  return versionOfPost(site, entry, await pendingPost(site, entry));
}

/** Why a post can't go live with a file a release deletes, naming when. Publishing or scheduling it now would leave it with a missing file then. */
export function usesScheduledDeletion(file: HeldChange): GalleyError {
  // i18n: Publishing or scheduling one post was refused because it uses a file a scheduled release deletes. {file} is the file's name, such as roof.png; {time} when that release goes live (a weekday, date and time with its zone).
  return new GalleyError("conflict", say({ id: "32cq7wy0", defaultMessage: "It uses {file}, which is scheduled to be deleted {time}. Take it out of the post, or unschedule that deletion first." }, { file: file.path.slice(file.path.lastIndexOf("/") + 1), time: releaseTime(file) }));
}

/** Refused, naming when the release goes live, as publishing any file a release holds is: the post would go live without that file. */
function usesHeld(held: readonly HeldChange[]): GalleyError {
  const deletion = held.find((file) => file.deleted);

  if (deletion) return usesScheduledDeletion(deletion);
  const holders = new Map(held.map((file) => [file.path, { id: file.releaseId, state: "scheduled" as const, scheduledAt: file.scheduledAt, ...(file.timezone ? { timezone: file.timezone } : {}), files: [] }]));

  return new GalleyError("conflict", heldInTheWay("publish", held.map((file) => file.path), holders));
}

export function sha256Of(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The slug a reference holds: a string, or an object with an `id` or a `slug`. */
function slugIn(value: JsonValue): string | null {
  if (typeof value === "string") return value;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const named = value.id ?? value.slug;

  return typeof named === "string" ? named : null;
}

/**
 * Each slug a reference field holds, with the collection it points into, read
 * through lists, objects and blocks. A field left out holds its schema's
 * default, as the site's build reads it.
 */
function referencesIn(fields: readonly Field[], data: { [key: string]: JsonValue }): Array<{ collection: string; slug: string }> {
  const found: Array<{ collection: string; slug: string }> = [];
  const visit = (field: Field, given: JsonValue | undefined): void => {
    const value = given === undefined ? field.default : given;

    if (value === undefined || value === null) return;
    const slug = field.type === "reference" ? slugIn(value) : null;

    if (field.type === "reference" && field.collection && slug !== null) found.push({ collection: field.collection, slug });
    else if (field.type === "list" && field.of && Array.isArray(value)) for (const item of value) visit(field.of, item);
    else if (field.type === "object" && field.fields && typeof value === "object" && !Array.isArray(value)) for (const inner of field.fields) visit(inner, value[inner.key]);
    else if (field.type === "blocks" && Array.isArray(value)) {
      for (const item of value) {
        if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
        const block = field.blocks?.find((candidate) => candidate.type === item[field.discriminator ?? "type"]);

        for (const inner of block?.fields ?? []) visit(inner, item[inner.key]);
      }
    }
  };

  for (const field of fields) visit(field, data[field.key]);
  return found;
}

/** Names a draft field is guessed from that may mean something else: an owner can keep a post hidden or private on purpose. */
const GUESSED = new Set(["unpublished", "hidden", "private"]);

/**
 * The collection's draft field when it means draft: one called `draft`, one
 * the site's settings name, or one the site's framework declares under a
 * name that isn't guessed. Null for a field only guessed from a name like
 * `hidden`, which publishing never turns off.
 */
async function draftFieldOf(site: SiteService, collection: Collection): Promise<string | null> {
  const field = collection.draftField;

  if (!field) return null;
  if (field === "draft" || !GUESSED.has(field)) return field;
  const config = await site.readConfig().catch(() => null);

  return config?.collections?.some((item) => item.id === collection.id && item.draftField === field) ? field : null;
}

/** Whether the entry at `path` is live: in the last commit, with its draft field off there. A draft field that says neither true nor false doesn't build, so it isn't live. */
async function liveAtHead(site: SiteService, collection: Collection, path: string): Promise<boolean> {
  const head = await site.readBase(path);

  if (head === null) return false;
  const field = await draftFieldOf(site, collection);

  if (field === null) return true;
  const value = parseDocument(Buffer.from(head).toString("utf8"), formatForPath(path) ?? collection.format).data[field];

  return value === undefined || value === null || value === false;
}

type Listed = Map<string, Awaited<ReturnType<SiteService["listEntries"]>>["items"]>;

/** Each entry a reference field links to, with its collection: `found` unset when no entry has that slug. A data collection is one file of the site's, published with the site, so it is left out. */
async function linksIn(site: SiteService, model: SiteModel, collection: Collection, data: { [key: string]: JsonValue }, listed: Listed) {
  const links: Array<{ target: Collection; slug: string; found?: { path: string; title: string } }> = [];

  for (const { collection: id, slug } of referencesIn(collection.fields, data)) {
    const target = model.collections.find((candidate) => candidate.id === id);

    if (!target || target.kind !== "entries") continue;
    if (!listed.has(id)) listed.set(id, (await site.listEntries(id)).items);
    const items = listed.get(id) ?? [];
    const wanted = slug.toLowerCase();
    let found = items.find((item) => item.slug.toLowerCase() === wanted);

    // A front-matter `slug` names the entry too, as the site's framework reads it.
    for (const item of found === undefined ? items : []) {
      if (slugsOf(target, item.path, await dataAtHead(site, target, item.path)).has(wanted)) {
        found = item;
        break;
      }
    }
    links.push({ target, slug, ...(found ? { found: { path: found.path, title: found.title } } : {}) });
  }
  return links;
}

/** The entries the entry at `path` links to, read as `text`: each one's file and title. */
export async function linkedEntries(site: SiteService, path: string, text: string): Promise<Array<{ path: string; title: string }>> {
  const model = await site.model();
  const collection = collectionForPath(model, path);

  if (!collection || collection.kind !== "entries") return [];
  const data = parseDocument(text, formatForPath(path) ?? collection.format).data;

  return (await linksIn(site, model, collection, data, new Map())).flatMap((link) => (link.found ? [link.found] : []));
}

/** Refused while a reference field links to an entry that isn't live. One of `together`, the posts going live in the same version, counts as live. */
async function refuseUnpublishedLinks(site: SiteService, model: SiteModel, collection: Collection, data: { [key: string]: JsonValue }, together: ReadonlySet<string>): Promise<void> {
  for (const { target, slug, found } of await linksIn(site, model, collection, data, new Map())) {
    if (found !== undefined && together.has(found.path)) continue;
    if (found !== undefined && (await liveAtHead(site, target, found.path))) continue;
    // The site kit's forms publish from Proof, with the site's files, never with a post.
    if (target.kit === "forms") throw usesUnpublishedForm(found?.title ?? slug);
    throw linksToUnpublished(found?.title ?? slug, target.label);
  }
}

/** An entry a post links to that isn't live: its file, its title and its collection's name. */
export interface NotLiveLink {
  entry: EntryKey;
  title: string;
  collection: string;
}

/**
 * The entries that can go live with the post: those it links to that aren't
 * live, then those they link to that aren't, read from the working copy.
 * Whether each can go live is for publishing it to say.
 */
export async function linkedNotLive(site: SiteService, entry: EntryKey): Promise<NotLiveLink[]> {
  const model = await site.model();
  const listed: Listed = new Map();
  const seen = new Set<string>([entry]);
  const next: EntryKey[] = [entry];
  const found: NotLiveLink[] = [];

  for (let path = next.shift(); path !== undefined; path = next.shift()) {
    const collection = collectionForPath(model, path);
    const text = await textOf(site, path);

    if (!collection || collection.kind !== "entries" || text === null) continue;
    const data = parseDocument(text, formatForPath(path) ?? collection.format).data;

    for (const link of await linksIn(site, model, collection, data, listed)) {
      const key = link.found ? parseEntryKey(link.found.path) : null;

      // A form of the site kit's goes live from Proof, never with a post.
      if (key === null || seen.has(key) || link.target.kit === "forms") continue;
      seen.add(key);
      if (await liveAtHead(site, link.target, key)) continue;
      found.push({ entry: key, title: link.found!.title, collection: link.target.label });
      next.push(key);
    }
  }
  return found;
}

/** The post's text with its draft field turned off, when it has one that means draft (`draftFieldOf`) and it is on. */
function withoutDraft(collection: Collection, field: string | null, path: string, text: string): string {
  const format = formatForPath(path) ?? collection.format;

  if (!field || !onOrOff(field, parseDocument(text, format).data[field])) return text;
  const result = applyEdits(text, format, [{ op: "set", path: [field], value: false }]);

  if (result.refused.length > 0 || result.applied === 0) throw draftStuck(field);
  return result.content;
}

/** Whether any reference field among `fields`, at any depth, points into the collection `id`. */
function refersInto(fields: readonly Field[], id: string): boolean {
  return fields.some(
    (field) =>
      (field.type === "reference" && field.collection === id) ||
      (field.of !== undefined && refersInto([field.of], id)) ||
      refersInto(field.fields ?? [], id) ||
      (field.blocks ?? []).some((block) => refersInto(block.fields, id))
  );
}

/**
 * The slugs a reference to the entry at `path` can hold, lowercased: the one
 * its path gives, that path as Astro slugs it, and a front-matter `slug`.
 * Astro runs each folder and file name through github-slugger, the package
 * it uses, so `Ana Ruiz.md` is `ana-ruiz`.
 */
function slugsOf(collection: Collection, path: string, data: { [key: string]: JsonValue } | null): Set<string> {
  const fromPath = slugForPath(collection, path);
  const slugs = new Set([fromPath.toLowerCase(), fromPath.split("/").map((segment) => githubSlug(segment)).join("/")]);
  const own = data?.slug;

  if (typeof own === "string" && own.trim() !== "") slugs.add(own.trim().toLowerCase());
  return slugs;
}

/** The parsed data of the entry at `path` in the last commit; null when it isn't there. */
async function dataAtHead(site: SiteService, collection: Collection, path: string): Promise<{ [key: string]: JsonValue } | null> {
  const head = await site.readBase(path);

  return head === null ? null : parseDocument(Buffer.from(head).toString("utf8"), formatForPath(path) ?? collection.format).data;
}

/**
 * Refuses the deletion of an entry while an entry live on the site links to
 * it, naming those entries. What is live is what the last commit has, so an
 * entry deleted here, or held by a release, links until that goes live. When
 * the only links left are ones scheduled releases take away, by deleting the
 * entry or by an edit, the sentence says when the last of them goes live.
 */
async function refuseLinkedDeletion(site: SiteService, model: SiteModel, changes: ChangeSet, target: Collection, path: string): Promise<void> {
  const { titles, scheduled, until } = await linksToDeletion(site, model, changes, target, path);

  if (titles.length > 0) throw stillLinked(titles);
  if (until !== null) throw linkedUntil(scheduled, until);
}

/**
 * Refuses a form's deletion from Proof while a page live on the site uses
 * the form, with the sentence a post's deletion gets. A deletion scheduled
 * for `at` is refused while a page no scheduled release takes the form away
 * from uses it, and before the last release that does: at that time or
 * later it goes after them.
 */
export async function refuseFormDeletion(
  site: SiteService,
  model: SiteModel,
  changes: ChangeSet,
  form: Collection,
  path: string,
  when: { action: "publish" } | { action: "schedule"; at: string }
): Promise<void> {
  if (when.action === "publish") return refuseLinkedDeletion(site, model, changes, form, path);
  const { titles, scheduled, until } = await linksToDeletion(site, model, changes, form, path);

  if (titles.length > 0) throw stillLinked(titles);
  if (until !== null && Date.parse(when.at) < Date.parse(until.scheduledAt)) throw linkedUntil(scheduled, until);
}

/**
 * Refuses putting a form's deletion live, when a scheduled release fires,
 * while a page live on the site uses the form. Only what is live counts:
 * a release that was to take the form away may have been unscheduled, or
 * have failed.
 */
export async function refuseFormInUse(site: SiteService, model: SiteModel, changes: ChangeSet, form: Collection, path: string): Promise<void> {
  const { titles, scheduled } = await linksToDeletion(site, model, changes, form, path);
  const data = await dataAtHead(site, form, path);

  if (data !== null && titles.length + scheduled.length > 0) throw formStillUsed(entryTitle(data, path, form.titleField), [...titles, ...scheduled]);
}

/**
 * The live entries that link to the entry at `path`: in `titles` those that
 * keep the link, and in `scheduled` those a scheduled release takes it away
 * from, with the last of those releases in `until`.
 */
async function linksToDeletion(site: SiteService, model: SiteModel, changes: ChangeSet, target: Collection, path: string): Promise<{ titles: string[]; scheduled: string[]; until: HeldChange | null }> {
  const slugs = slugsOf(target, path, await dataAtHead(site, target, path));
  const held = new Map((changes.held ?? []).map((file) => [file.path, file]));
  const titles: string[] = [];
  const scheduled: string[] = [];
  let until: HeldChange | null = null;

  for (const collection of model.collections) {
    if (collection.kind !== "entries" || !refersInto(collection.fields, target.id)) continue;
    const inside = (candidate: string) => collectionForPath(model, candidate)?.id === collection.id;
    const listed = (await site.listEntries(collection.id)).items.map((item) => item.path);
    const gone = changes.files.filter((change) => change.status === "deleted" && inside(change.path)).map((change) => change.path);
    const links = (data: { [key: string]: JsonValue }) => referencesIn(collection.fields, data).some((ref) => ref.collection === target.id && slugs.has(ref.slug.toLowerCase()));
    const draft = await draftFieldOf(site, collection);
    const entries = [...new Set([...listed, ...gone, ...[...held.keys()].filter(inside)])].filter((entry) => entry !== path);
    // What each is live, read together.
    const live = changes.baseCommit === null ? new Map<string, string | null>() : await siteReads(site).bases(entries, changes.baseCommit);

    for (const entry of entries) {
      const published = live.get(entry) ?? null;
      const data = published === null ? null : parseDocument(published, formatForPath(entry) ?? collection.format).data;

      if (data === null || (draft !== null && data[draft] === true) || !links(data)) continue;
      const title = `“${entryTitle(data, entry, collection.titleField)}”`;
      const release = held.get(entry);
      // While the working file is still the one scheduled, it is what the release puts live.
      const text = release && !release.changed ? await textOf(site, entry) : null;
      const takenAway = release !== undefined && !release.changed && (text === null || !links(parseDocument(text, formatForPath(entry) ?? collection.format).data));

      if (!takenAway) titles.push(title);
      else {
        scheduled.push(title);
        if (until === null || Date.parse(release.scheduledAt) > Date.parse(until.scheduledAt)) until = release;
      }
    }
  }
  return { titles, scheduled, until };
}

/**
 * The live title of the entry at `target` when the live entry at `path` links
 * to it and `text`, what a release puts at `path`, doesn't: null for the
 * release's deletion of it. Null when the live entry doesn't link to it, or
 * the release keeps the link.
 */
export async function stopsLinking(site: SiteService, model: SiteModel, path: string, text: string | null, target: string): Promise<string | null> {
  const collection = collectionForPath(model, path);
  const into = collectionForPath(model, target);

  if (collection?.kind !== "entries" || into?.kind !== "entries" || !refersInto(collection.fields, into.id)) return null;
  const was = await dataAtHead(site, into, target);
  const slugs = slugsOf(into, target, was);
  const links = (data: { [key: string]: JsonValue }) => referencesIn(collection.fields, data).some((ref) => ref.collection === into.id && slugs.has(ref.slug.toLowerCase()));
  const live = await dataAtHead(site, collection, path);
  const draft = await draftFieldOf(site, collection);

  if (was === null || live === null || (draft !== null && live[draft] === true) || !links(live)) return null;
  if (text !== null && links(parseDocument(text, formatForPath(path) ?? collection.format).data)) return null;
  return entryTitle(was, target, into.titleField);
}

/**
 * The post's file as it goes live: its draft field off. Refused with a
 * sentence when it links to an entry that isn't live, uses a media file
 * deleted here, or is marked with a field that keeps it off the site and
 * may not mean draft, such as `private`. A deletion goes as it is, refused
 * while an entry live on the site links to it.
 */
export async function goingLive(site: SiteService, post: VersionFile, together: ReadonlySet<string> = new Set()): Promise<VersionFile> {
  const [model, changes] = await Promise.all([site.model(), site.changes()]);
  // A deletion is what it was when live: its collection's folder may have moved since.
  const collection = collectionForPath(model, post.path) ?? ("deleted" in post ? movedFrom(await movedPages(model, changes, siteReads(site)), post.path) : null);

  if (!collection || collection.kind !== "entries") throw notWaiting();
  if ("deleted" in post) {
    await refuseLinkedDeletion(site, model, changes, collection, post.path);
    return post;
  }
  const text = Buffer.from(post.bytes).toString("utf8");

  for (const change of changes.files) {
    if (change.status === "deleted" && change.kind === "media" && refersTo(model, post.path, text, change.path)) throw usesDeleted(change.path);
  }
  const data = parseDocument(text, formatForPath(post.path) ?? collection.format).data;
  const draft = await draftFieldOf(site, collection);

  if (collection.draftField && draft === null && onOrOff(collection.draftField, data[collection.draftField])) throw markedOff(collection.draftField);
  await refuseUnpublishedLinks(site, model, collection, data, together);
  return { path: post.path, base: post.base, bytes: Buffer.from(withoutDraft(collection, draft, post.path, text)) };
}

/**
 * An entry release's own file as it went live, its draft field off, for
 * telling whether a release a stop cut short is live: `sealed` is that
 * file's id. The file as it was scheduled when nothing in it changes.
 */
export async function asWentLive<File extends { path: string; status: string; contentBase64?: string; sealed?: string | null }>(site: SiteService, file: File): Promise<File> {
  if (file.status === "deleted" || file.contentBase64 === undefined) return file;
  const collection = collectionForPath(await site.model(), file.path);

  if (!collection || collection.kind !== "entries") return file;
  const text = Buffer.from(file.contentBase64, "base64").toString("utf8");
  let live: string;

  try {
    live = withoutDraft(collection, await draftFieldOf(site, collection), file.path, text);
  } catch {
    return file;
  }
  if (live === text) return file;
  const sealed = await releasesOf(site).files((files) => files.idOf(file.path, Buffer.from(live)));

  return { ...file, sealed };
}

/**
 * What an entry release puts live when it fires: each of its posts as
 * `goingLive` makes it, the posts going `together` counting as live for each
 * other's links, and each media file they were scheduled with, read from the
 * working copy now. Refused in a sentence when one changed or is gone. One
 * already live is left out.
 */
export async function entryReleaseFiles(site: SiteService, entry: EntryOfRelease, files: readonly VersionFile[], together: readonly EntryOfRelease[] = []): Promise<VersionFile[]> {
  const posts = [entry, ...together];
  const group = new Set(posts.map((post) => post.path));
  const going: VersionFile[] = [];

  for (const post of posts) {
    const file = files.find((candidate) => candidate.path === post.path);

    if (file === undefined) throw notWaiting();
    going.push(await goingLive(site, file, group));
  }
  const rest = files.filter((file) => !group.has(file.path));
  // Two posts may use one new file: it goes once.
  const wanted = [...new Map(posts.flatMap((post) => post.media).map((file) => [file.path, file])).values()];
  const now = await releasesOf(site).seal(
    wanted.map((file) => file.path),
    async (sealed) => sealed
  );
  const media: VersionFile[] = [];

  for (const file of wanted) {
    const found = now.find((candidate) => candidate.path === file.path);

    if (!found?.bytes || sha256Of(found.bytes) !== file.sha256) throw mediaChanged(file.path);
    // A new file: anything published at its path since is in the way, unless it is this file.
    if (found.base !== found.sealed) media.push({ path: found.path, base: null, bytes: found.bytes });
  }
  return [...going, ...rest, ...media];
}

/**
 * After the post went live with its draft field off, turns it off in the
 * working copy too, while it is still on there, so the post doesn't wait in
 * Proof to be put back to draft. Read and written in one hold of the save
 * lock, so an edit made meanwhile is never written over. Any other edit
 * waiting in the file stays.
 */
export async function draftOffInWorkingCopy(site: SiteService, path: string): Promise<void> {
  const collection = collectionForPath(await site.model(), path);

  if (!collection || collection.kind !== "entries") return;
  const field = await draftFieldOf(site, collection);

  if (field === null) return;
  await releasesOf(site).files(async (files) => {
    const bytes = await files.read(path);

    if (bytes === null) return;
    const text = Buffer.from(bytes).toString("utf8");
    const next = withoutDraft(collection, field, path, text);

    if (next !== text) await files.putBack(path, Buffer.from(next));
  });
}

export function versionFileOf(file: SealedFile): VersionFile {
  return file.bytes === null ? { path: file.path, base: file.base, deleted: true } : { path: file.path, base: file.base, bytes: file.bytes };
}

/**
 * The posts that can go live with `post` when it links to posts that aren't
 * live: each waiting, held by no release, and able to go live as it is, its
 * links to the others counting as live. When one can't, it is named instead,
 * with the sentence its link gets. When the post itself can't go live as it
 * is, none goes, and the sentence its Publish would get is `refused`.
 */
export async function groupOf(site: SiteService, post: EntryVersion): Promise<PostGroup> {
  const linked = await linkedNotLive(site, post.entry);
  const group = new Set<string>([post.entry, ...linked.map((link) => link.entry)]);
  const together: PostGroup["together"] = [];

  for (const link of linked) {
    try {
      const pending = await pendingPost(site, link.entry);

      if (pending.held.length > 0) throw usesHeld(pending.held);
      const version = await versionOfPost(site, link.entry, pending);
      const [own] = version.files.map(versionFileOf);

      if (own === undefined) throw notWaiting();
      await goingLive(site, own, group);
      together.push({ entry: link.entry, version: version.id, title: version.title, files: version.files.map((file) => file.path) });
    } catch (error) {
      if (!(error instanceof GalleyError)) throw error;
      return { together: [], blocked: { entry: link.entry, title: link.title, sentence: linksToUnpublished(link.title, link.collection).message } };
    }
  }
  const [own] = post.files.map(versionFileOf);

  try {
    if (own !== undefined) await goingLive(site, own, group);
  } catch (error) {
    if (error instanceof GalleyError) return { together: [], refused: error.message };
    throw error;
  }
  return { together };
}

/**
 * Puts the post live as `expect` names it, with the posts it links to that
 * aren't live when they are given as `together`, all in one version. Refused,
 * changing nothing, when one changed since or can't go live as it is.
 */
export async function publishEntry(site: SiteService, input: PublishEntryInput, deps: PublishEntryDeps = {}): Promise<SiteVersionResult> {
  requireLevel("publish");
  const wanted = [{ entry: input.entry, expect: input.expect }, ...(input.together ?? [])];

  if (new Set(wanted.map((item) => item.entry)).size !== wanted.length) throw onlyLinkedTogether();
  const own = await pendingPost(site, input.entry);

  // Whether each post sent along may go with it, before anything about that post: a refusal names the real cause.
  if (wanted.length > 1) {
    const linked = new Set<string>((await linkedNotLive(site, input.entry)).map((link) => link.entry));

    if (wanted.slice(1).some((item) => !linked.has(item.entry))) throw onlyLinkedTogether();
  }
  const pendings = [own, ...(await Promise.all(wanted.slice(1).map((item) => pendingPost(site, item.entry))))];

  for (const [index, pending] of pendings.entries()) {
    if (pending.held.length > 0) throw index === 0 ? usesHeld(pending.held) : memberUsesHeld(pending.title, pending.held, "publish");
  }
  const versions: EntryVersion[] = [];

  for (const [index, pending] of pendings.entries()) {
    const { entry, expect } = wanted[index]!;
    const version = await versionOfPost(site, entry, pending);

    if (version.id !== expect) throw index === 0 ? await changedSince(site, expect, version.files) : memberChanged(pending.title);
    versions.push(version);
  }
  const group = new Set<string>(wanted.map((item) => item.entry));
  const posts: VersionFile[] = [];

  for (const version of versions) {
    const [own] = version.files.map(versionFileOf);

    if (own === undefined) throw notWaiting();
    posts.push(await goingLive(site, own, group));
  }
  // Two posts may use one new file: it goes once.
  const media = [...new Map(versions.flatMap((version) => version.files.slice(1).map(versionFileOf)).map((file) => [file.path, file])).values()];
  const author = await versionAuthor(site, deps.settings);
  const message = input.message?.trim() || publishMessage(versions.map((version) => version.title).join("”, “"));
  const result = await site.publishVersion({ files: [...posts, ...media], message, author, entry: input.entry, ...(wanted.length > 1 ? { together: wanted.slice(1).map((item) => item.entry) } : {}) });
  const person = parsePersonId(currentCaller()?.accountId);
  const at = parseIsoTime((deps.now?.() ?? new Date()).toISOString());

  for (const [index, post] of posts.entries()) {
    const { entry } = wanted[index]!;

    // The post is live already: what follows can't fail the publish.
    if (result.ok && !result.sentForReview && !("deleted" in post)) await draftOffInWorkingCopy(site, entry).catch(() => undefined);
    // A deletion takes the post off the site: there is no version of it to have published.
    if (result.ok && !result.unchanged && !result.sentForReview && !("deleted" in post) && deps.workflow && person !== null && at !== null) {
      await deps.workflow
        .update(site.id, entry, (current) => ({
          ...(current ?? { entry, clientApprovals: [], pendingAuthors: [] }),
          history: [...(current?.history ?? []), { kind: "published", by: { kind: "person", person }, at, version: versions[index]!.id }],
        }))
        .catch(() => undefined);
    }
  }
  return result;
}
