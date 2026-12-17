/**
 * What a person sees of one post: its state, whether it is live, and its
 * flags. It is worked out from facts every time, never stored, so git, the
 * scheduled releases and the workflow record can't disagree about it.
 */
import type { ScheduledReleaseResponse } from "../schedules/types";
import type { PostPending } from "./types";
import type { Actor, EntryKey, IsoDate, IsoTime, ReviewTarget, TeamReview, WorkflowRecord } from "./types";

export type PostState = "draft" | "in_review" | "scheduled" | "published";

/** What derivePost reads of a release that names the post's file. */
export type ReleaseFact = Pick<ScheduledReleaseResponse, "id" | "state" | "scheduledAt" | "timezone" | "failedStep" | "error">;

export interface PostFacts {
  entry: EntryKey;
  title: string;
  /** The post's file in the last commit: whether it is there, and whether its draft field is true there. */
  head: { exists: boolean; draft: boolean };
  pending: PostPending | null;
  record: WorkflowRecord | null;
  /** The releases that name the post's file, in any state. */
  releases: readonly ReleaseFact[];
  liveSince?: IsoTime;
}

export type Flag =
  | { kind: "changes_requested"; by: Actor; note: string; at: IsoTime }
  | { kind: "unpublished_changes" }
  /** The post changed after its release was scheduled. The release still puts live what was approved. */
  | { kind: "changed_since_approval"; releaseId: string }
  | { kind: "failed"; releaseId: string; step: "publish" | "deploy"; reason?: string };

export interface PostView {
  entry: EntryKey;
  title: string;
  state: PostState;
  live: boolean;
  flags: readonly Flag[];
  /** Who the review waits on, while the post is in review. */
  waitingOn?: ReviewTarget;
  dates: { liveSince?: IsoTime; goesLive?: string; sent?: IsoTime; neededBy?: IsoDate };
}

/**
 * Whether the release still holds the post's future: it goes live, is going
 * live, or failed to publish and waits for Try again. One that failed at its
 * deploy has its commit in, so only the deploy is left.
 */
function active(release: ReleaseFact): boolean {
  switch (release.state) {
    case "scheduled":
    case "publishing":
      return true;
    case "failed":
      return release.failedStep !== "deploy";
    case "published":
    case "cancelled":
      return false;
  }
}

/** What the team's review adds: who it waits on and when it was sent while in review, and a send-back's note until the post is sent again or published. */
function fromReview(review: TeamReview | undefined, state: PostState): { flag?: Flag; waitingOn?: ReviewTarget; sent?: IsoTime; neededBy?: IsoDate } {
  if (review === undefined) return {};
  switch (review.kind) {
    case "in_review":
      return state === "in_review" ? { waitingOn: review.to, sent: review.at, ...(review.neededBy ? { neededBy: review.neededBy } : {}) } : {};
    case "sent_back":
      return { flag: { kind: "changes_requested", by: review.by, note: review.note, at: review.at }, ...(review.neededBy ? { neededBy: review.neededBy } : {}) };
    case "approved":
      return {};
  }
}

/**
 * The state is the first that holds: scheduled while a release names the
 * post and hasn't gone live, in review while the team's review is open,
 * published while it is live, and a draft otherwise.
 */
export function derivePost(facts: PostFacts): PostView {
  const live = facts.head.exists && !facts.head.draft;
  const releases = facts.releases.filter(active);
  const review = facts.record?.review;
  const state: PostState = releases.length > 0 ? "scheduled" : review?.kind === "in_review" ? "in_review" : live ? "published" : "draft";
  const reviewed = fromReview(review, state);
  const file = facts.pending?.file;
  const flags: Flag[] = [];

  if (reviewed.flag) flags.push(reviewed.flag);
  if (state === "published" && file?.kind === "waiting") flags.push({ kind: "unpublished_changes" });
  if (file?.kind === "held" && file.held.changed) flags.push({ kind: "changed_since_approval", releaseId: file.held.releaseId });
  for (const release of facts.releases) {
    if (release.state === "failed") flags.push({ kind: "failed", releaseId: release.id, step: release.failedStep ?? "publish", ...(release.error ? { reason: release.error } : {}) });
  }
  const goesLive = releases
    .filter((release) => release.state !== "failed")
    .map((release) => release.scheduledAt)
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0];

  return {
    entry: facts.entry,
    title: facts.title,
    state,
    live,
    flags,
    ...(reviewed.waitingOn ? { waitingOn: reviewed.waitingOn } : {}),
    dates: {
      ...(facts.liveSince ? { liveSince: facts.liveSince } : {}),
      ...(goesLive ? { goesLive } : {}),
      ...(reviewed.sent ? { sent: reviewed.sent } : {}),
      ...(reviewed.neededBy ? { neededBy: reviewed.neededBy } : {}),
    },
  };
}
