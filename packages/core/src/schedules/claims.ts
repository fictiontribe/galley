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

/** The process taking a release live, the claim's own id, and when it claimed it (brought up to date while the run goes on). */
export type Claimant = NonNullable<ScheduledRelease["claimedBy"]>;

const SPACE = pidSpace();
// Longer than any publish takes, each of its git steps stopped after two minutes at most: a claim this old was left by a process that stopped.
const CLAIM_LIMIT_MS = 15 * 60_000;
// Well inside the limit, so a slow run is never taken for one a stop left.
const REFRESH_MS = 60_000;

/** The ids of the claims this process's runs hold now. */
const running = new Set<string>();

/**
 * Runs `work` with a claim of its own, which `work` records as it claims
 * the release in `store`. The claim stands while `work` runs, and its time
 * is brought up every minute while the release is still publishing under
 * it, written straight to the store, so no state change is announced.
 */
export async function takingLive<T>(store: Pick<ScheduleStore, "update">, siteId: string, releaseId: string, work: (claim: Claimant) => Promise<T>): Promise<T> {
  const claim: Claimant = { id: randomUUID(), pid: process.pid, hostname: hostname(), space: SPACE, claimedAt: new Date().toISOString() };
  const refresh = setInterval(() => {
    store
      .update(siteId, releaseId, (current) => (current && underClaim(current, claim) ? { ...current, claimedBy: { ...current.claimedBy, claimedAt: new Date().toISOString() } } : null))
      .catch(() => undefined);
  }, REFRESH_MS);

  running.add(claim.id);
  try {
    return await work(claim);
  } finally {
    clearInterval(refresh);
    running.delete(claim.id);
  }
}

/** Whether `release` is still publishing under `claim`: nothing has settled it, or claimed it again, since. */
export function underClaim<R extends Pick<ScheduledRelease, "state" | "claimedBy">>(release: R, claim: Claimant): release is R & { claimedBy: Claimant } {
  return release.state === "publishing" && release.claimedBy?.id === claim.id;
}

/**
 * Whether the claim on `release` still stands. One of this process's runs'
 * stands while the run goes on. Any other stands until it is older than any
 * publish takes, and, made on this machine among these process ids, while
 * its process runs: one with this process's id is from an earlier start, or
 * from a run here that ended.
 */
export function claimStands(release: Pick<ScheduledRelease, "claimedBy">): boolean {
  const claim = release.claimedBy;

  if (!claim) return false;
  if (running.has(claim.id)) return true;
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
  return async () => heldPaths(await store.holds(siteId), claimStands);
}
