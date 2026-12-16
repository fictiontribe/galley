/**
 * Which paths scheduled releases hold, and the sentences that say so. A held
 * path is in a release that is waiting for its time, or going live now: it
 * is listed under Scheduled, and nothing else publishes or discards it.
 */
import { say, type Said } from "../messages/said";
import { releaseTime } from "./dates";
import type { ScheduledFileSnapshot, ScheduledRelease } from "./types";

/** What holding needs of a release: never its bytes. */
export type HoldingRelease = Pick<ScheduledRelease, "id" | "state" | "scheduledAt" | "timezone" | "claimedBy"> & { files: Array<Pick<ScheduledFileSnapshot, "path" | "sealed">> };

/** The process taking a release live: its id, on the machine named. */
export type Claimant = NonNullable<ScheduledRelease["claimedBy"]>;

/**
 * Path to the release that holds it. A scheduled release holds its paths. A
 * publishing one holds them while the process taking it live still runs
 * (`alive` decides); one a stopped process left publishing holds nothing.
 * Should two releases name one path, the one due first holds it.
 */
export function heldPaths(releases: readonly HoldingRelease[], alive: (claimant: Claimant) => boolean): Map<string, HoldingRelease> {
  const held = new Map<string, HoldingRelease>();
  const holding = releases.filter((release) => release.state === "scheduled" || (release.state === "publishing" && release.claimedBy !== undefined && alive(release.claimedBy)));

  for (const release of [...holding].sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))) {
    for (const file of release.files) if (!held.has(file.path)) held.set(file.path, release);
  }
  return held;
}

/** A path's file name, for a sentence. */
function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** Up to three file names, comma-separated, for a sentence. */
function namesOf(paths: string[]): string {
  return `${paths.slice(0, 3).map(nameOf).join(", ")}${paths.length > 3 ? ", …" : ""}`;
}

/** Why `path` can't go in another release: `holder` has it. */
export function alreadyScheduled(path: string, holder: Pick<HoldingRelease, "scheduledAt" | "timezone">): Said {
  // i18n: Refusal to schedule a file, or to publish or reschedule a scheduled release, because another scheduled release already has the file. {file} is a file name, {time} when that release goes live (a weekday, date and time with its zone). Unschedule is a button on a scheduled release.
  return say({ id: "k5fjw66e", defaultMessage: "{file} is already in a release scheduled for {time}. Unschedule that release first, or publish it now." }, { file: nameOf(path), time: releaseTime(holder) });
}

/**
 * Why `release` can't hold its paths: another release holds one of them,
 * named with that release's time. Null when it can. `all` may include
 * `release` itself.
 */
export function holdRefusal(release: HoldingRelease, all: readonly HoldingRelease[], alive: (claimant: Claimant) => boolean): Said | null {
  const held = heldPaths(
    all.filter((other) => other.id !== release.id),
    alive
  );

  for (const file of release.files) {
    const holder = held.get(file.path);

    if (holder) return alreadyScheduled(file.path, holder);
  }
  return null;
}

/** Said when every pending change is in a scheduled release. */
// i18n: After Publish, when every waiting change is in a scheduled release, which goes live by itself at its time.
export const ALL_HELD = say({ id: "tf42soa0", defaultMessage: "Every change is scheduled, so there's nothing else to publish." });

/**
 * Why an action that would change these held paths was refused, naming when
 * the release that holds the first one goes live. `paths` are held in `held`.
 */
export function heldInTheWay(action: "publish" | "discard" | "undo" | "latest", paths: string[], held: ReadonlyMap<string, HoldingRelease>): Said {
  const holder = held.get(paths[0] ?? "");
  const time = holder ? releaseTime(holder) : "";
  const files = namesOf(paths);
  const count = paths.length;

  switch (action) {
    case "publish":
      // i18n: Refusal to publish files that are in a scheduled release. {files} is up to three file names, comma-separated; {time} when the release goes live (a weekday, date and time with its zone). Publish now and Unschedule are buttons on a scheduled release.
      return say({ id: "rww02jcb", defaultMessage: "{files} {count, plural, =1 {is} other {are}} scheduled to go live {time}, so nothing was published. Use Publish now on the scheduled release, or unschedule it first." }, { files, count, time });
    case "discard":
      // i18n: Refusal to discard files that are in a scheduled release. {files} is up to three file names, comma-separated; {time} when the release goes live (a weekday, date and time with its zone). Unschedule is a button on a scheduled release.
      return say({ id: "lz87p4hl", defaultMessage: "{files} {count, plural, =1 {is} other {are}} scheduled to go live {time}, so nothing was discarded. Unschedule first, then discard." }, { files, count, time });
    case "undo":
      // i18n: Refusal of Undo publish, because files it would change are in a scheduled release. {files} is up to three file names, comma-separated; {time} when the release goes live (a weekday, date and time with its zone). Unschedule is a button on a scheduled release.
      return say({ id: "tp7t0ksx", defaultMessage: "Some files this would undo are scheduled to go live {time} ({files}). Unschedule first, then try again." }, { files, time });
    case "latest":
      // i18n: Why Get the latest can't bring newer versions in: they change files that are in a scheduled release. {files} is up to three file names, comma-separated; {time} when the release goes live (a weekday, date and time with its zone). Unschedule is a button on a scheduled release.
      return say({ id: "kpozl6yp", defaultMessage: "{files} {count, plural, =1 {is} other {are}} scheduled to go live {time}, and the newer versions change {count, plural, =1 {it} other {them}} too. Unschedule first, then get the latest versions." }, { files, count, time });
  }
}
