/**
 * Where each pending path belongs: to one post, or to the site. Proof's count,
 * the site-wide Publish and every post's state read this one split, so they
 * can't disagree about what is waiting.
 *
 * A post is an entry of an entries collection. It gets its own file, waiting
 * in Proof or held by a scheduled release, and the new media its text uses.
 * Everything else belongs to the site: data collection files, settings and
 * code, media changed in place or deleted, new media no pending post uses,
 * and files held by a release that aren't a post's own.
 */
import type { ChangeSet, FileChange, HeldChange, SiteModel } from "../types";
import type { EntryKey } from "./types";

/** A post's own file: waiting in Proof, or held by a scheduled release until it goes live. */
export type PendingFile = { kind: "waiting"; change: FileChange } | { kind: "held"; held: HeldChange };

export interface PostPending {
  entry: EntryKey;
  file: PendingFile;
  /** New media this post's text uses, waiting in Proof. Publishing the post ships them. */
  media: readonly FileChange[];
}

export interface SitePending {
  /** In path order. */
  posts: ReadonlyMap<EntryKey, PostPending>;
  /** What is left, as a ChangeSet of its own, with its totals counted again. */
  site: ChangeSet;
}

export type SplitModel = Pick<SiteModel, "collections" | "templates" | "media">;

/**
 * Splits the pending changes. `readText` gives a post's text as it is now, or
 * null when its file is gone; it is asked only while there is new media a
 * post might use.
 */
export async function splitPending(changes: ChangeSet, model: SplitModel, readText: (path: string) => Promise<string | null>): Promise<SitePending> {
  throw new Error(`not implemented: ${changes.files.length} ${model.collections.length} ${typeof readText}`);
}
