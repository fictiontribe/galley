/**
 * Which process is taking a release live. A claim is made as a release goes
 * to publishing and cleared when it settles. While it stands, the release
 * holds its paths and nothing settles it as left by a stop.
 */
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { PRODUCT } from "../brand";
import { alive, pidSpace } from "../install/lock";
import { say, type Said } from "../messages/said";
import { heldPaths, type HoldingRelease } from "./held";
import type { ScheduleStore } from "./store";
import type { ScheduledRelease } from "./types";

/** The process taking a release live, and when it claimed it. */
export type Claimant = NonNullable<ScheduledRelease["claimedBy"]>;

/** This process's own start, so a later process given the same id (a container started again) isn't taken for it. */
const INSTANCE = randomUUID();
const SPACE = pidSpace();
// Longer than any publish takes, each of its git steps stopped after two minutes at most: a claim this old was left by a process that stopped.
const CLAIM_LIMIT_MS = 15 * 60_000;

/** By site and release: how many of this process's runs are claiming it or taking it live now. */
const taking = new Map<string, number>();

const keyOf = (siteId: string, releaseId: string) => `${siteId}/${releaseId}`;

/** Runs `work`, which claims the release and takes it live, with this process's claim on it standing until `work` ends. */
export async function takingLive<T>(siteId: string, releaseId: string, work: () => Promise<T>): Promise<T> {
  const key = keyOf(siteId, releaseId);

  taking.set(key, (taking.get(key) ?? 0) + 1);
  try {
    return await work();
  } finally {
    const left = (taking.get(key) ?? 1) - 1;

    if (left > 0) taking.set(key, left);
    else taking.delete(key);
  }
}

/** A claim on a release, by this process, now. */
export function claimNow(): Claimant {
  return { pid: process.pid, hostname: hostname(), space: SPACE, instance: INSTANCE, claimedAt: new Date().toISOString() };
}

/**
 * Whether the claim on `release`, a release of site `siteId`, still stands.
 * This process's own stands while it is taking the release live (one a run
 * that threw left behind doesn't). Any other stands until it is older than
 * any publish takes, and, made on this machine among these process ids,
 * while its process runs (one with this process's id was an earlier start's).
 */
export function claimStands(siteId: string, release: Pick<ScheduledRelease, "id" | "claimedBy">): boolean {
  const claim = release.claimedBy;

  if (!claim) return false;
  if (claim.instance === INSTANCE) return taking.has(keyOf(siteId, release.id));
  if (Date.now() - Date.parse(claim.claimedAt) >= CLAIM_LIMIT_MS) return false;
  if (claim.hostname !== hostname() || claim.space !== SPACE) return true;
  return claim.pid !== process.pid && alive(claim.pid);
}

/** Why a release failed that a stopped process was taking live. */
export function stoppedGoingLive(): Said {
  // i18n: Why a scheduled release failed: it was going live when the editor's server stopped or restarted. {product} is the app's name. Try again is the button beside it.
  return say({ id: "ntzvrgy9", defaultMessage: "{product} stopped while this was going live. Try again." }, { product: PRODUCT.name });
}

/** What holds the site's paths now (SiteDeps.held). */
export function heldIn(store: Pick<ScheduleStore, "holds">, siteId: string): () => Promise<Map<string, HoldingRelease>> {
  return async () => heldPaths(await store.holds(siteId), (release) => claimStands(siteId, release));
}
