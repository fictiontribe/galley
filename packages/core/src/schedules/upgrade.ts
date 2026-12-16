/**
 * Bringing releases an earlier version saved up to this one. That version
 * kept no file ids, and took a scheduled file out of the working copy until
 * its time. Here a release keeps its files in the working copy and goes live
 * from its sealed ids, so each release is decided from file ids alone (never
 * raw bytes: under the site's line-ending rules one file has many):
 *
 * - Releases waiting or going live, earliest first. A file already in an
 *   earlier one fails the later release, its base that release's sealed id,
 *   so Try again applies it on top once the earlier one is live.
 * - Otherwise each working file is the sealed one (there), the published one
 *   (put back), or neither (changed: the whole release fails). A release
 *   kept holds its paths, its base the published id.
 * - A failed release, failed already or here, holds nothing and gets its
 *   ids, for Try again. Its files still at the published one are put back,
 *   earliest release first, where no kept release has the path: they wait
 *   in Proof as pending changes, so Unschedule, which writes nothing, loses
 *   none of them. One failed at its deploy is published, so it has none.
 * - Published and cancelled releases stay as they are.
 *
 * Decided again after a stop part way, a file already put back is there, so
 * the end is the same.
 */
import { speak } from "../messages/language";
import { say, type Said } from "../messages/said";
import type { ScheduledFileSnapshot, ScheduledRelease } from "./types";

export interface UpgradeIds {
  /** HEAD's file id at each path; null where it has none. */
  head: ReadonlyMap<string, string | null>;
  /** The working file's id at each path; null where there is none. A folder or a link has none. */
  working: ReadonlyMap<string, string | null>;
  /** By release id, then path: the id of the file as the release has it; null for a deletion. */
  sealed: ReadonlyMap<string, ReadonlyMap<string, string | null>>;
}

export interface Upgrade {
  /** Every release, as this version keeps it. */
  releases: ScheduledRelease[];
  /** The files the earlier version had taken out of the working copy, to be written back (null: deleted). */
  putBack: Array<{ path: string; bytes: Uint8Array | null }>;
}

// i18n: Why a scheduled release saved by an earlier version of the app failed when the app was updated: one of its files was edited after it was scheduled.
const CHANGED_SINCE = say({ id: "op3qkmzf", defaultMessage: "This file changed after it was scheduled. Check it, then schedule it again." });
// i18n: Why a scheduled release saved by an earlier version of the app failed when the app was updated: a release due before it changes the same file. Try again is the button beside it.
const ANOTHER_FIRST = say({ id: "uvn0lkw0", defaultMessage: "Another scheduled release changes this file first. Try again after it goes live." });

export function planUpgrade(releases: readonly ScheduledRelease[], ids: UpgradeIds): Upgrade {
  /** Path to the sealed id of the kept release that has it. */
  const claimed = new Map<string, string | null>();
  const decided = new Map<string, ScheduledRelease>();
  const putBack: Upgrade["putBack"] = [];
  const withIds = (release: ScheduledRelease): ScheduledFileSnapshot[] =>
    release.files.map((file) => ({ ...file, base: claimed.has(file.path) ? claimed.get(file.path)! : (ids.head.get(file.path) ?? null), sealed: ids.sealed.get(release.id)?.get(file.path) ?? null }));
  const failed = (release: ScheduledRelease, files: ScheduledFileSnapshot[], why: Said): ScheduledRelease => ({
    ...release,
    files,
    state: "failed",
    failedStep: "publish",
    error: speak(why),
    detail: undefined,
    claimedBy: undefined,
  });
  const bytesOf = (file: ScheduledFileSnapshot) => (file.status === "deleted" ? null : Buffer.from(file.contentBase64 ?? "", "base64"));
  const earliestFirst = (a: ScheduledRelease, b: ScheduledRelease) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt);
  const active = releases.filter((release) => release.state === "scheduled" || release.state === "publishing").sort(earliestFirst);

  for (const release of active) {
    const files = withIds(release);

    if (release.files.some((file) => claimed.has(file.path))) {
      decided.set(release.id, failed(release, files, ANOTHER_FIRST));
      continue;
    }
    const put = files.filter((file) => ids.working.get(file.path) !== file.sealed && ids.working.get(file.path) === file.base);

    if (files.some((file) => ids.working.get(file.path) !== file.sealed && ids.working.get(file.path) !== file.base)) {
      decided.set(release.id, failed(release, files, CHANGED_SINCE));
      continue;
    }
    decided.set(release.id, { ...release, files });
    for (const file of files) claimed.set(file.path, file.sealed ?? null);
    for (const file of put) putBack.push({ path: file.path, bytes: bytesOf(file) });
  }
  for (const release of releases) if (release.state === "failed") decided.set(release.id, { ...release, files: withIds(release) });
  const putting = new Set(putBack.map((file) => file.path));

  for (const release of [...decided.values()].filter((release) => release.state === "failed" && release.failedStep !== "deploy").sort(earliestFirst)) {
    for (const file of release.files) {
      const working = ids.working.get(file.path);

      if (working !== (ids.head.get(file.path) ?? null) || working === file.sealed || claimed.has(file.path) || putting.has(file.path)) continue;
      putting.add(file.path);
      putBack.push({ path: file.path, bytes: bytesOf(file) });
    }
  }
  return { releases: releases.map((release) => decided.get(release.id) ?? release), putBack };
}
