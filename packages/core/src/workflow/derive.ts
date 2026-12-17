/**
 * What a person sees of one post: its state, whether it is live, and its
 * flags. It is worked out from facts every time, never stored, so git, the
 * scheduled releases and the workflow record can't disagree about it.
 */
import type { ScheduledReleaseResponse } from "../schedules/types";
import type { PostPending } from "./split";
import type { Actor, EntryKey, IsoDate, IsoTime, ReviewTarget, WorkflowRecord } from "./types";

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

export function derivePost(facts: PostFacts): PostView {
  throw new Error(`not implemented: ${facts.entry}`);
}
