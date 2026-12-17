/**
 * Bringing releases an earlier version saved up to this one. That version
 * kept no file ids, and took a scheduled file out of the working copy until
 * its time. Here a release keeps its files in the working copy and goes live
 * from its sealed ids, so each release is decided from file ids alone (never
 * raw bytes: under the site's line-ending rules one file has many):
 *
 * - A file's base is what was published at its path when the release was
 *   made, as the earlier version took the file back to then.
 * - Releases waiting or going live, earliest first. A file already in an
 *   earlier one fails the later release, its base that release's sealed id,
 *   so Try again applies it on top once the earlier one is live.
 * - Otherwise a file published again since the release was made fails it:
 *   going live would undo that publish. Else each working file is the
 *   sealed one (there), the base (put back), or neither (changed: the whole
 *   release fails). A release kept holds its paths. One whose put-back
 *   write fails fails instead, its file marked outOfProof: nothing would
 *   write it back before its time, and Proof would hold a change undoing it.
 * - A failed release, failed already or here, holds nothing and gets its
 *   ids, for Try again. Its files still at the published one, where that is
 *   its base, are put back, earliest release first, where no kept release
 *   has the path: they wait in Proof as pending changes. One a kept release
 *   or an earlier put-back has the path of, or whose write fails, is marked
 *   outOfProof, so Unschedule puts it back; one a later edit or publish
 *   took the place of isn't. One failed at its deploy is published, so it
 *   has none.
 * - A release whose ids can't be read gets none, so it can't run, and
 *   Unschedule still works. One waiting or going live fails, saying why.
 * - One going live that was published already was cut short at its deploy:
 *   it fails there, so Try again deploys it, whatever its files are now.
 * - Published and cancelled releases stay as they are.
 *
 * Decided again after a stop part way, a file already put back is there, so
 * the end is the same. Their list is out of the old place before any file is
 * put back (store.ts), so an earlier version running beside this one finds
 * nothing to take live with stale copies.
 */
import { GalleyError, saidOf } from "../errors";
import { speak } from "../messages/language";
import { english, say, type Said } from "../messages/said";
import { releasesOf, type ReleaseFiles } from "../site/releases";
import type { SiteService } from "../types";
import { stoppedGoingLive } from "./claims";
import type { ScheduleStore } from "./store";
import type { ScheduledFileSnapshot, ScheduledRelease } from "./types";

export interface UpgradeIds {
  /** HEAD's file id at each path; null where it has none. */
  head: ReadonlyMap<string, string | null>;
  /** The working file's id at each path; null where there is none. A folder or a link has none. */
  working: ReadonlyMap<string, string | null>;
  /** By release id, then path: the id of the file as the release has it; null for a deletion. */
  sealed: ReadonlyMap<string, ReadonlyMap<string, string | null>>;
  /** By release id, then path: the published file's id when the release was made; null where there was none. */
  base: ReadonlyMap<string, ReadonlyMap<string, string | null>>;
  /** By release id: why its ids couldn't be read. Such a release gets none, so it can't run. */
  unreadable: ReadonlyMap<string, { why: Said; detail?: string }>;
}

export interface Upgrade {
  /** Every release, as this version keeps it. */
  releases: ScheduledRelease[];
  /** The files the earlier version had taken out of the working copy, to be written back (null: deleted), by the release that has them. */
  putBack: Array<{ releaseId: string; path: string; bytes: Uint8Array | null }>;
}

// i18n: Why a scheduled release saved by an earlier version of the app failed when the app was updated: one of its files was edited after it was scheduled.
const CHANGED_SINCE = say({ id: "op3qkmzf", defaultMessage: "This file changed after it was scheduled. Check it, then schedule it again." });
// i18n: Why a scheduled release saved by an earlier version of the app failed when the app was updated: one of its files was published again after it was scheduled, and putting the release live would undo that publish. Unschedule is the button beside it.
const PUBLISHED_SINCE = say({ id: "wni2ef9e", defaultMessage: "This file was published again after it was scheduled, and this release would undo that. Unschedule it, then make the change again." });
// i18n: Why a scheduled release saved by an earlier version of the app failed when the app was updated: the earlier version had taken one of its files out of Proof, and it couldn't be written back. Proof is the screen of changes waiting to be published; Unschedule is the button beside the release, and puts the release's changes back there.
const NOT_PUT_BACK = say({ id: "w8nfx2kd", defaultMessage: "This release was saved by an earlier version, and one of its files couldn't be put back in Proof, so it can't go live as it is. Unschedule it to bring its changes back to Proof, then schedule them again." });
// i18n: Why a scheduled release saved by an earlier version of the app failed when the app was updated: a release due before it changes the same file. Try again is the button beside it.
const ANOTHER_FIRST = say({ id: "uvn0lkw0", defaultMessage: "Another scheduled release changes this file first. Try again after it goes live." });

/** The file as the release has it; null for a deletion. */
export function bytesOf(file: ScheduledFileSnapshot): Uint8Array | null {
  return file.status === "deleted" ? null : Buffer.from(file.contentBase64 ?? "", "base64");
}

/**
 * Takes up the releases earlier versions left for the site, should there be
 * any (store.adopt). Once their list is out of the old place it reads their
 * ids, decides each, puts back what was taken out of the working copy, and
 * saves them, all in one hold of the site's save lock. One another take-up
 * saved first is left as that one keeps it. A release whose ids can't be read
 * fails without them, and a file that can't be put back is logged and marked
 * outOfProof, failing its release if it was still to go live: neither stops
 * the rest. A release this version's list has already keeps its record
 * there, unless it is waiting there and went further in the earlier list,
 * whose record then replaces it; either is logged. Returns the releases
 * whose state it changed, and those it replaced. Throws
 * only when a list can't be read or saved, which leaves the rest for the
 * next touch to pick up. Unless `everything`, a touch that finds the old
 * place closed looks no further: `everything` also removes what an earlier
 * version's failed saves left there since.
 */
export async function adoptReleases(site: SiteService, store: Pick<ScheduleStore, "adopted" | "adopt">, log: (line: string) => void, everything = false): Promise<ScheduledRelease[]> {
  if (!everything && (await store.adopted(site.id))) return [];
  const was = new Map<string, ScheduledRelease["state"]>();
  const { added, kept, replaced } = await store.adopt(site.id, (found, save, unlisted) =>
    releasesOf(site).files(async (files) => {
      // Asked again in the hold: taken up by another meanwhile, a release may since have been unscheduled and its change discarded.
      const earlier = await unlisted(found);

      for (const release of earlier) was.set(release.id, release.state);
      const plan = planUpgrade(earlier, await readIds(earlier, files));
      const unwritten = new Map<string, Set<string>>();

      for (const file of plan.putBack) {
        await files.putBack(file.path, file.bytes).catch((error: unknown) => {
          log(`${file.path} couldn't be put back in the working copy: ${error instanceof Error ? error.message : String(error)}`);
          unwritten.set(file.releaseId, (unwritten.get(file.releaseId) ?? new Set()).add(file.path));
        });
      }
      // Saved in the same hold, so nothing publishes or discards a file put back before its release holds it.
      return save(plan.releases.map((release) => notPutBack(release, unwritten.get(release.id))));
    })
  );

  for (const id of kept) log(`${id} is in this version's list and in one an earlier version saved: the record in this version's list was kept`);
  for (const id of replaced) log(`${id} went further in a list an earlier version saved than in this version's, where it was waiting: that record was taken`);
  return added.filter((release) => replaced.includes(release.id) || (was.has(release.id) && release.state !== was.get(release.id)));
}

/** The ids of every release still to be decided, each read on its own, so one that can't be read is only that one. */
async function readIds(releases: readonly ScheduledRelease[], files: ReleaseFiles): Promise<UpgradeIds> {
  const head = new Map<string, string | null>();
  const working = new Map<string, string | null>();
  const sealed = new Map<string, Map<string, string | null>>();
  const base = new Map<string, Map<string, string | null>>();
  const unreadable = new Map<string, { why: Said; detail?: string }>();

  for (const release of releases.filter((release) => release.state === "scheduled" || release.state === "publishing" || release.state === "failed")) {
    try {
      const paths = release.files.map((file) => file.path);
      const [read, then] = await Promise.all([files.ids(paths), files.idsWhen(paths, release.createdAt)]);
      const own = new Map<string, string | null>();

      for (const file of release.files) {
        const bytes = bytesOf(file);

        own.set(file.path, bytes ? await files.idOf(file.path, bytes) : null);
      }
      for (const [path, id] of read.head) head.set(path, id);
      for (const [path, id] of read.working) working.set(path, id);
      sealed.set(release.id, own);
      base.set(release.id, then);
    } catch (error) {
      unreadable.set(release.id, { why: saidOf(error, english(error instanceof Error ? error.message : String(error))), ...(error instanceof GalleyError && error.detail ? { detail: error.detail } : {}) });
    }
  }
  return { head, working, sealed, base, unreadable };
}

/** `release` with its files at `paths` marked as left out of the working copy. */
function outOfProof(release: ScheduledRelease, paths: ReadonlySet<string> = new Set()): ScheduledRelease {
  return paths.size ? { ...release, files: release.files.map((file) => (paths.has(file.path) ? { ...file, outOfProof: true } : file)) } : release;
}

/**
 * `release` with the files whose put-back failed marked. One still to go
 * live fails instead: nothing would write its copy back before its time, so
 * Proof would hold a change undoing it.
 */
function notPutBack(release: ScheduledRelease, paths: ReadonlySet<string> = new Set()): ScheduledRelease {
  const marked = outOfProof(release, paths);

  if (paths.size === 0 || (release.state !== "scheduled" && release.state !== "publishing")) return marked;
  return { ...marked, state: "failed", failedStep: "publish", error: speak(NOT_PUT_BACK), detail: undefined, claimedBy: undefined };
}

export function planUpgrade(releases: readonly ScheduledRelease[], ids: UpgradeIds): Upgrade {
  /** Path to the sealed id of the last release in line for it: a kept one, or one failed waiting behind it. */
  const claimed = new Map<string, string | null>();
  const decided = new Map<string, ScheduledRelease>();
  const putBack: Upgrade["putBack"] = [];
  const withIds = (release: ScheduledRelease): ScheduledFileSnapshot[] =>
    release.files.map((file) => ({ ...file, base: claimed.has(file.path) ? claimed.get(file.path)! : (ids.base.get(release.id)?.get(file.path) ?? null), sealed: ids.sealed.get(release.id)?.get(file.path) ?? null }));
  const headOf = (path: string) => ids.head.get(path) ?? null;
  const failed = (release: ScheduledRelease, files: ScheduledFileSnapshot[], why: Said, detail?: string): ScheduledRelease => ({
    ...release,
    files,
    state: "failed",
    failedStep: "publish",
    error: speak(why),
    detail,
    claimedBy: undefined,
  });
  const earliestFirst = (a: ScheduledRelease, b: ScheduledRelease) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt);
  const active = releases.filter((release) => release.state === "scheduled" || release.state === "publishing").sort(earliestFirst);

  for (const release of active) {
    const unreadable = ids.unreadable.get(release.id);

    if (release.commit) {
      decided.set(release.id, { ...failed(release, unreadable ? release.files : withIds(release), stoppedGoingLive()), failedStep: "deploy" });
      continue;
    }
    if (unreadable) {
      decided.set(release.id, failed(release, release.files, unreadable.why, unreadable.detail));
      continue;
    }
    const files = withIds(release);

    if (release.files.some((file) => claimed.has(file.path))) {
      decided.set(release.id, failed(release, files, ANOTHER_FIRST));
      // Next in line for the files it waits on: a later release on one goes on top of this one.
      for (const file of files) if (claimed.has(file.path)) claimed.set(file.path, file.sealed ?? null);
      continue;
    }
    if (files.some((file) => headOf(file.path) !== file.base && headOf(file.path) !== file.sealed)) {
      decided.set(release.id, failed(release, files, PUBLISHED_SINCE));
      continue;
    }
    const put = files.filter((file) => ids.working.get(file.path) !== file.sealed && ids.working.get(file.path) === file.base);

    if (files.some((file) => ids.working.get(file.path) !== file.sealed && ids.working.get(file.path) !== file.base)) {
      decided.set(release.id, failed(release, files, CHANGED_SINCE));
      continue;
    }
    decided.set(release.id, { ...release, files });
    for (const file of files) claimed.set(file.path, file.sealed ?? null);
    for (const file of put) putBack.push({ releaseId: release.id, path: file.path, bytes: bytesOf(file) });
  }
  for (const release of releases) if (release.state === "failed" && !ids.unreadable.has(release.id)) decided.set(release.id, { ...release, files: withIds(release) });
  const putting = new Set(putBack.map((file) => file.path));

  for (const release of [...decided.values()].filter((release) => release.state === "failed" && release.failedStep !== "deploy" && !ids.unreadable.has(release.id)).sort(earliestFirst)) {
    const left = new Set<string>();

    for (const file of release.files) {
      const working = ids.working.get(file.path);

      // In line behind an earlier release, whose copy the working file will be: its base.
      if (claimed.has(file.path)) {
        if (file.sealed !== file.base) left.add(file.path);
        continue;
      }
      // There already, or a later edit or a publish since the release was made took its place.
      if (working === file.sealed || working !== headOf(file.path) || headOf(file.path) !== file.base) continue;
      if (putting.has(file.path)) {
        left.add(file.path);
        continue;
      }
      putting.add(file.path);
      putBack.push({ releaseId: release.id, path: file.path, bytes: bytesOf(file) });
    }
    decided.set(release.id, outOfProof(release, left));
  }
  return { releases: releases.map((release) => decided.get(release.id) ?? release), putBack };
}
