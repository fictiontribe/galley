/**
 * Where each pending path belongs: to one post, or to the site. Proof's count,
 * the site-wide Publish and every post's state read this one split, so they
 * can't disagree about what is waiting.
 *
 * A post is an entry of an entries collection. It gets its own file, waiting
 * in Proof or held by a scheduled release, and the new media its text uses.
 * Everything else belongs to the site: data collection files, the site kit's
 * forms, settings and code, media changed in place or deleted, new media no
 * pending post uses, and files held by a release that aren't a post's own. A held file says
 * nothing about whether it is new, and its release puts it live anyway.
 *
 * New media is counted in one place, but a post's `uses` lists every new
 * media file its text uses, wherever that file is counted: publishing the
 * post ships them all. New media a waiting site file uses is counted with
 * the site, so the site-wide Publish ships it with that file. Media a waiting
 * post and a scheduled post both use is counted with the waiting post, the
 * one whose publish ships it.
 *
 * Whether a file uses a new media file is plain text matching, which reads
 * every entry format alike, Markdown, MDX, JSON, YAML and TOML. Its text must
 * hold one of these as a whole reference: an address the media file is
 * served at, that address on the site's own domain when its addresses are
 * known, its path in the repository after a slash, or a path to it from the
 * file's own folder, which can be its bare name. Escaped slashes, as JSON
 * writes them, and percent escapes in any case are read as what they stand
 * for. An import through an alias, such as `@/` or `~/`, isn't matched: the
 * alias is a build setting this doesn't read.
 */
import { posix } from "node:path";
import { formatForPath } from "../content/document/parse";
import { collectionForPath } from "../content/entries/paths";
import { movedFrom, movesWithPlacing, type FolderMove } from "../site/model-files";
import type { ChangeSet, FileChange, HeldChange, SiteModel } from "../types";
import { publicUrlsOf } from "../workspace/media";
import { parseEntryKey, type EntryKey, type PendingFile, type PostPending, type SitePending } from "./types";

export type { PendingFile, PostPending, SitePending } from "./types";

export type SplitModel = Pick<SiteModel, "collections" | "templates" | "media" | "urls">;

/** Characters that carry a path on, so a reference next to one isn't a whole reference. A dot only does when more follows it. */
const BEFORE = "(?<![A-Za-z0-9._~%/+-])";
const AFTER = "(?![A-Za-z0-9_~%/+-]|\\.[A-Za-z0-9_~%/+-])";

function entryOf(model: SplitModel, path: string, moves: readonly FolderMove[] = []): EntryKey | null {
  // A deleted page that moved with its folder is what it was on the live site.
  const collection = collectionForPath(model, path) ?? movedFrom(moves, path);

  // The site kit's forms are the site's, as its settings are: they publish from Proof. The kit marks its collection.
  return collection?.kind === "entries" && collection.kit !== "forms" && formatForPath(path) !== null ? parseEntryKey(path) : null;
}

/** The site's own hosts, from its production and staging addresses, each as `//host`, the part every absolute address on it holds. */
function hostsOf(urls: SiteModel["urls"]): string[] {
  return [urls.production, urls.staging].flatMap((url) => {
    if (!url) return [];
    try {
      return [`//${new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`).host}`];
    } catch {
      return [];
    }
  });
}

/** How a file may refer to a media file, each form as written: see the top of this file. */
function referencesTo(model: SplitModel, from: string, path: string): string[] {
  const relative = posix.relative(posix.dirname(from), path);
  const addresses = publicUrlsOf(model.media, path);
  const onSite = hostsOf(model.urls).flatMap((host) => addresses.filter((address) => address.startsWith("/")).map((address) => `${host}${address}`));

  return [...new Set([...addresses, ...onSite, `/${path}`, relative, ...(relative.startsWith("../") ? [] : [`./${relative}`])])];
}

/** The text as its references are read: JSON's escaped slashes and percent escapes, in any case, as what they stand for. A run of escapes that isn't UTF-8 is left as written. */
function decoded(text: string | null): string | null {
  if (text === null) return null;
  return text.replace(/\\\//g, "/").replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

function uses(text: string, references: readonly string[]): boolean {
  return references.some((reference) => new RegExp(`${BEFORE}${reference.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${AFTER}`).test(text));
}

/** Whether `text`, the text of the file at `from`, refers to the media file at `path`, read as the split reads references. */
export function refersTo(model: SplitModel, from: string, text: string, path: string): boolean {
  return uses(decoded(text) ?? "", referencesTo(model, from, path));
}

function totalsOf(files: readonly FileChange[]): ChangeSet["totals"] {
  return { files: files.length, additions: files.reduce((sum, file) => sum + file.additions, 0), deletions: files.reduce((sum, file) => sum + file.deletions, 0) };
}

/**
 * Splits the pending changes. `readText` gives a file's text as it is now, or
 * null when the file is gone or isn't text. It is asked about posts and the
 * site's waiting text files, and only while there is new media they might use.
 *
 * `moves` are the collections' folders that moved (site/model-files.ts). A
 * page that moved with its folder is a post at both places, as it was on the
 * live site. While a file that can say where its collection is waits, the
 * moved pages are the site's: the live site may read them where they were
 * until that file goes live, so they go with it.
 */
export async function splitPending(changes: ChangeSet, model: SplitModel, readText: (path: string) => Promise<string | null>, moves: readonly FolderMove[] = []): Promise<SitePending> {
  const found: Array<{ entry: EntryKey; file: PendingFile }> = [];
  const siteHeld: HeldChange[] = [];
  const newMedia: FileChange[] = [];
  const siteTexts: string[] = [];
  const withPlacing = movesWithPlacing(moves);

  for (const change of changes.files) {
    const entry = withPlacing.has(change.path) ? null : entryOf(model, change.path, change.status === "deleted" ? moves : []);

    if (entry !== null) found.push({ entry, file: { kind: "waiting", change } });
    // A name that can't be a path here (a backslash, say) has no address to look for.
    else if (change.status === "added" && change.kind === "media" && parseEntryKey(change.path) === change.path) newMedia.push(change);
    else if (change.status !== "deleted" && !change.binary) siteTexts.push(change.path);
  }
  for (const held of changes.held ?? []) {
    const entry = entryOf(model, held.path);

    if (entry !== null) found.push({ entry, file: { kind: "held", held } });
    else siteHeld.push(held);
  }
  found.sort((a, b) => (a.entry < b.entry ? -1 : a.entry > b.entry ? 1 : 0));

  const counted = new Map<EntryKey, FileChange[]>();
  const used = new Map<EntryKey, FileChange[]>();
  const withPost = new Set<string>(found.map((post) => (post.file.kind === "waiting" ? post.file.change.path : post.file.held.path)));
  const add = (into: Map<EntryKey, FileChange[]>, entry: EntryKey, file: FileChange) => into.set(entry, [...(into.get(entry) ?? []), file]);

  if (newMedia.length > 0) {
    const readable = found.filter((post) => post.file.kind === "held" || post.file.change.status !== "deleted");
    const [texts, site] = await Promise.all([
      Promise.all(readable.map(async (post) => ({ entry: post.entry, waiting: post.file.kind === "waiting", text: decoded(await readText(post.entry)) }))),
      Promise.all(siteTexts.map(async (path) => ({ path, text: decoded(await readText(path)) }))),
    ]);

    for (const file of newMedia) {
      const users = texts.filter(({ entry, text }) => text !== null && uses(text, referencesTo(model, entry, file.path)));
      const owner = users.find((user) => user.waiting) ?? users[0];

      for (const user of users) add(used, user.entry, file);
      if (owner === undefined || site.some(({ path, text }) => text !== null && uses(text, referencesTo(model, path, file.path)))) continue;
      add(counted, owner.entry, file);
      withPost.add(file.path);
    }
  }

  const files = changes.files.filter((change) => !withPost.has(change.path));
  const site: ChangeSet = { ...changes, files, totals: totalsOf(files) };

  if (siteHeld.length > 0) site.held = siteHeld;
  else delete site.held;
  return { posts: new Map(found.map(({ entry, file }) => [entry, { entry, file, media: counted.get(entry) ?? [], uses: used.get(entry) ?? [] }])), site };
}
