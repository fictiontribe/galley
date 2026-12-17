/**
 * Team publishing records shared by @galley/core, @galley/server and
 * @galley/web: who asked for a review, who sent a post back or approved it,
 * and who changed it while it waited. Kept free of Node and DOM imports.
 *
 * A record keeps no state and no schedule time. Whether a post is a draft,
 * in review, scheduled or published is worked out from git, the scheduled
 * releases and this record, so a stored state could only fall out of step
 * with them. When a post goes live belongs to its scheduled release.
 *
 * Every id is a branded string made only by its parse function, which
 * returns null for anything it refuses.
 */
import { ACCOUNT_ID } from "../install/accounts";
import type { ChangeSet, FileChange, HeldChange } from "../types";

type Brand<T, Name extends string> = T & { readonly __brand: Name };

/** A normalized site-relative path: an entry's identity, or a file in a version. */
export type EntryKey = Brand<string, "EntryKey">;
/** An account's id. */
export type PersonId = Brand<string, "PersonId">;
/** A saved version's id: the SHA-256 of its files, 64 lowercase hex digits. */
export type VersionId = Brand<string, "VersionId">;
/** A review link's id (never its secret). */
export type ReviewLinkId = Brand<string, "ReviewLinkId">;
/** A UTC timestamp as `Date.prototype.toISOString` writes it. */
export type IsoTime = Brand<string, "IsoTime">;
/** A calendar day, YYYY-MM-DD. */
export type IsoDate = Brand<string, "IsoDate">;

const CONTROL = /\p{Cc}/u;

/**
 * The rules of normalizeRepoPath (workspace/paths.ts), whose module needs
 * Node: empty and `.` segments are dropped, and an absolute path, `..`, a
 * backslash or a control character is refused. So is the site's top.
 */
export function parseEntryKey(value: unknown): EntryKey | null {
  if (typeof value !== "string" || value.includes("\\") || CONTROL.test(value)) return null;
  if (value.startsWith("/") || value.startsWith("~") || /^[a-zA-Z]:/.test(value)) return null;
  const segments = value.split("/").filter((segment) => segment !== "" && segment !== ".");

  if (segments.length === 0 || segments.includes("..")) return null;
  return segments.join("/") as EntryKey;
}

export function parsePersonId(value: unknown): PersonId | null {
  return typeof value === "string" && ACCOUNT_ID.test(value) ? (value as PersonId) : null;
}

/** A review link's id takes an account id's shape. */
export function parseReviewLinkId(value: unknown): ReviewLinkId | null {
  return typeof value === "string" && ACCOUNT_ID.test(value) ? (value as ReviewLinkId) : null;
}

export function parseVersionId(value: unknown): VersionId | null {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value) ? (value as VersionId) : null;
}

export function parseIsoTime(value: unknown): IsoTime | null {
  if (typeof value !== "string") return null;
  const time = new Date(value);

  return !Number.isNaN(time.getTime()) && time.toISOString() === value ? (value as IsoTime) : null;
}

export function parseIsoDate(value: unknown): IsoDate | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  // Date rolls a day past the month's end into the next month, so only a real day comes back as written.
  const day = new Date(`${value}T00:00:00.000Z`);

  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value ? (value as IsoDate) : null;
}

/** A client, through the review link they were sent. */
export interface ClientRef {
  kind: "client";
  link: ReviewLinkId;
  name: string;
}
/** Who sends a post back: a team member, or a client through a review link. */
export type Actor = { kind: "person"; person: PersonId } | ClientRef;
/** Who caused an event: also the timer that publishes scheduled releases. */
export type EventActor = Actor | { kind: "schedule" };

export type ReviewTarget = { kind: "editors" } | { kind: "people"; people: readonly [PersonId, ...PersonId[]] };

/** Sent to the team for review, and waiting on them. */
export interface ReviewRequest {
  kind: "in_review";
  by: PersonId;
  to: ReviewTarget;
  note?: string;
  neededBy?: IsoDate;
  at: IsoTime;
  /** The version sent for review. */
  version: VersionId;
}

/** Sent back with a note, by a team member or a client. It stands until the post is sent again or published. */
export interface SendBack {
  kind: "sent_back";
  by: Actor;
  /** What to change. Never empty. */
  note: string;
  /** The day the review it ended was needed by, kept for sending it again. */
  neededBy?: IsoDate;
  at: IsoTime;
  version: VersionId;
}

/** Approved by a team member. A client's approval never stands for the team's. */
export interface Approval {
  kind: "approved";
  by: PersonId;
  at: IsoTime;
  version: VersionId;
}

/** Where the team's review of a post stands: one step at a time, so a post is never in review and approved at once. */
export type TeamReview = ReviewRequest | SendBack | Approval;

/** A client's approval through a review link. It leaves the team's review where it was. */
export interface ClientApproval {
  by: ClientRef;
  at: IsoTime;
  version: VersionId;
}

export type WorkflowEventKind = "submitted" | "withdrawn" | "sent_back" | "approved" | "scheduled" | "unscheduled" | "published" | "failed" | "unpublished";

export interface WorkflowEvent {
  kind: WorkflowEventKind;
  by: EventActor;
  at: IsoTime;
  version?: VersionId;
}

export interface WorkflowRecord {
  entry: EntryKey;
  /** None when nothing is open with the team. */
  review?: TeamReview;
  clientApprovals: readonly ClientApproval[];
  /**
   * Everyone who changed the post since it last went live. Kept beside the
   * review, not in one of its steps: the owner's approval rule reads it at
   * every step and with no review at all, and only publishing clears it.
   */
  pendingAuthors: readonly PersonId[];
  /** Oldest first. Keeps no version alive. */
  history: readonly WorkflowEvent[];
}

// ─────────────────────────────────────────────────────────────── pending work by post (workflow/split.ts)

/** A post's own file: waiting in Proof, or held by a scheduled release until it goes live. */
export type PendingFile = { kind: "waiting"; change: FileChange } | { kind: "held"; held: HeldChange };

export interface PostPending {
  entry: EntryKey;
  file: PendingFile;
  /** The new media counted with this post, so each pending path is in one place. Not what publishing the post ships: that is `uses`. */
  media: readonly FileChange[];
  /** Every new media file waiting in Proof that the post's text uses, wherever it is counted. Publishing the post ships them. */
  uses: readonly FileChange[];
}

export interface SitePending {
  /** In path order. */
  posts: ReadonlyMap<EntryKey, PostPending>;
  /** What is left, as a ChangeSet of its own, with its totals counted again. */
  site: ChangeSet;
}

/** A post's pending work as the API sends it, with the post's title. */
export interface PostPendingView extends PostPending {
  title: string;
}

/** Pending work split by post, as `GET /api/sites/:siteId/pending` answers. */
export interface PendingResponse {
  /** In path order. */
  posts: PostPendingView[];
  /** What Proof shows and the site-wide Publish puts live. */
  site: ChangeSet;
}
