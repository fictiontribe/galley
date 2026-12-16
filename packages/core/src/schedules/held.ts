/**
 * Which paths scheduled releases hold. A held path is in a release that is
 * waiting for its time, or going live now: it is listed under Scheduled, and
 * nothing else publishes or discards it. Pure, and free of Node imports.
 */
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
