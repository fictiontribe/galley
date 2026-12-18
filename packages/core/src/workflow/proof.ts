/**
 * Proof's side of the split (workflow/split.ts): what waits outside posts,
 * which the site-wide Publish puts live. Posts publish from their own page
 * (workflow/publish-entry.ts), so a post's file is never in Proof's publish,
 * and another writer's half-done post never goes out with it.
 */
import { GalleyError } from "../errors";
import { say } from "../messages/said";
import { movedFrom, type FolderMove } from "../site/model-files";
import type { SiteService } from "../types";
import { normalizeRepoPath } from "../workspace/paths";
import { collectionForPath } from "../content/entries/paths";
import { readPending, refuseFormDeletion, textOf } from "./publish-entry";
import { splitPending } from "./split";
import { parseEntryKey, type PendingResponse, type SitePending } from "./types";

/** What Proof does with the paths: publish them now, or schedule them. */
export type ProofAction = "publish" | "schedule";

function postsOwnPage(action: ProofAction, path: string): GalleyError {
  if (action === "publish") {
    // i18n: Publishing from Proof was refused because one of the files named is a post. Posts are published from their own page.
    return new GalleyError("invalid", say({ id: "8nbh8yjw", defaultMessage: "Posts publish from their own page." }), path);
  }
  // i18n: Scheduling from Proof was refused because one of the files named is a post. Posts are scheduled from their own page.
  return new GalleyError("invalid", say({ id: "fg2a2qqt", defaultMessage: "Posts are scheduled from their own page." }), path);
}

function onlyPosts(action: ProofAction): GalleyError {
  if (action === "publish") {
    // i18n: Publishing from Proof was refused because everything waiting is posts, which are published from their own page.
    return new GalleyError("conflict", say({ id: "1kj9k5xa", defaultMessage: "Nothing but posts is waiting. Posts publish from their own page." }));
  }
  // i18n: Scheduling from Proof was refused because everything waiting is posts, which are scheduled from their own page.
  return new GalleyError("conflict", say({ id: "b6xxxcxo", defaultMessage: "Nothing but posts is waiting. Posts are scheduled from their own page." }));
}

/** Proof was asked for part of a folder's move and the files that can say where its collection is, but not all of it. `file` is one left out, or else one named. */
function movesTogether(action: ProofAction, move: FolderMove, file: string): GalleyError {
  const values = { from: move.from, to: move.to, file };

  if (action === "publish") {
    // i18n: Publishing from Proof was refused because the files named split a collection's move. {from} and {to} are folders, {file} is a settings file such as the content config. Live, the site reads the pages where they were until that file goes live.
    return new GalleyError("invalid", say({ id: "ug4d31w4", defaultMessage: "The pages in {from} moved to {to} while {file} waits. Publish them together." }, values));
  }
  // i18n: Scheduling from Proof was refused because the files named split a collection's move. {from} and {to} are folders, {file} is a settings file such as the content config. Live, the site reads the pages where they were until that file goes live.
  return new GalleyError("invalid", say({ id: "qirr7tfg", defaultMessage: "The pages in {from} moved to {to} while {file} waits. Schedule them together." }, values));
}

/** Proof was asked for a folder's move, or a part of it, while a page it moves was edited: that page waits as a post, and the live site would lose it. `title` is the page's, `to` the folder it moved to. */
function editedInMove(action: ProofAction, title: string, to: string): GalleyError {
  const values = { title, to };

  if (action === "publish") {
    // i18n: Publishing from Proof was refused. A collection's folder moved and one of its pages was also edited, so that page waits as a post of its own. Put live first, the move would take the page off the live site. {title} is the page's title, {to} the folder it moved to.
    return new GalleyError("conflict", say({ id: "toqbhrvr", defaultMessage: "“{title}” was edited as it moved to {to}. Publish it from its own page first, then publish the move." }, values));
  }
  // i18n: Scheduling from Proof was refused. A collection's folder moved and one of its pages was also edited, so that page waits as a post of its own. Put live first, the move would take the page off the live site. {title} is the page's title, {to} the folder it moved to.
  return new GalleyError("conflict", say({ id: "cgkmuhbe", defaultMessage: "“{title}” was edited as it moved to {to}. Publish it from its own page first, then schedule the move." }, values));
}

function normalizedOrSame(path: string): string {
  try {
    return normalizeRepoPath(path);
  } catch {
    return path;
  }
}

export async function splitOf(site: SiteService): Promise<SitePending> {
  const { changes, model, moves } = await readPending(site);

  return splitPending(changes, model, (path) => textOf(site, path), moves);
}

/** Pending work split by post, each post with its title. */
export async function pendingOf(site: SiteService): Promise<PendingResponse> {
  const split = await splitOf(site);
  const posts = await Promise.all(
    [...split.posts.values()].map(async (post) => ({
      ...post,
      title: post.file.kind === "waiting" ? (post.file.change.title ?? post.entry) : await site.readEntry(post.entry).then((entry) => entry.title, () => post.entry),
    }))
  );

  return { posts, site: split.site };
}

/**
 * The paths Proof's publish puts live, or its Schedule… holds: those named,
 * or with none named every pending file that isn't a post's. Refused when
 * one named is a post's own file, when nothing but posts waits, since
 * naming no paths would take everything, when the paths split a folder's
 * move from a waiting file that can say where collections are, when they
 * take part of a move one of whose pages was edited as it moved, and for a
 * form's deletion while a page live on the site uses the form. A schedule's
 * time is `at`.
 */
export async function proofPaths(site: SiteService, paths?: readonly string[], action: ProofAction = "publish", at?: string): Promise<string[]> {
  const { changes, model, moves } = await readPending(site);
  const split = await splitPending(changes, model, (path) => textOf(site, path), moves);

  for (const path of paths ?? []) {
    // As publish reads it: a path written another way still names the post.
    const key = parseEntryKey(normalizedOrSame(path));

    if (key !== null && split.posts.has(key)) throw postsOwnPage(action, path);
  }
  const chosen = paths && paths.length > 0 ? [...paths] : split.site.files.map((file) => file.path);

  if (chosen.length === 0) throw onlyPosts(action);
  const named = new Set(chosen.map(normalizedOrSame));
  for (const move of moves) {
    const moving = move.placing.length > 0 ? [...move.placing, ...move.pages.flatMap((page) => [page.from, page.to])] : [];

    if (moving.some((path) => named.has(path)) && !moving.every((path) => named.has(path))) {
      throw movesTogether(action, move, move.placing.find((path) => !named.has(path)) ?? move.placing[0]!);
    }
    // A page edited as it moved isn't live at its new place yet. The move, or its deletion from the old one, would take it off the site.
    if (move.edited.length > 0 && [...move.placing, ...move.edited.map((page) => page.from)].some((path) => named.has(path))) {
      const page = move.edited.find((edited) => named.has(edited.from)) ?? move.edited[0]!;

      throw editedInMove(action, changes.files.find((change) => change.path === page.to)?.title ?? page.to, move.to);
    }
  }
  for (const change of changes.files) {
    if (change.status !== "deleted" || !named.has(change.path)) continue;
    // What the file was when live: the forms' folder may have moved since.
    const collection = collectionForPath(model, change.path) ?? movedFrom(moves, change.path);

    if (collection?.kind === "entries" && collection.kit === "forms") {
      await refuseFormDeletion(site, model, changes, collection, change.path, action === "publish" ? { action } : { action, at: at ?? new Date().toISOString() });
    }
  }
  return chosen;
}

/**
 * The paths a discard throws away: those named, or with none named what
 * Proof lists, every pending file that isn't a post's, as the web's Discard
 * all. A post's work, perhaps another writer's, goes only when named.
 */
export async function discardPaths(site: SiteService, paths?: readonly string[]): Promise<string[]> {
  if (paths) return [...paths];
  return (await splitOf(site)).site.files.map((file) => file.path);
}
