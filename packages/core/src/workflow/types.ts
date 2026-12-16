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

/** What install/state.ts accepts as an account id. Review link ids take the same shape, safe in an address and a file name. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function parsePersonId(value: unknown): PersonId | null {
  return typeof value === "string" && ID.test(value) ? (value as PersonId) : null;
}

export function parseReviewLinkId(value: unknown): ReviewLinkId | null {
  return typeof value === "string" && ID.test(value) ? (value as ReviewLinkId) : null;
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

/** Who sends a post back or approves it: a team member, or a client through a review link. */
export type Actor = { kind: "person"; person: PersonId } | { kind: "client"; link: ReviewLinkId; name: string };
/** Who caused an event: also the timer that publishes scheduled releases. */
export type EventActor = Actor | { kind: "schedule" };

export type ReviewTarget = { kind: "editors" } | { kind: "people"; people: readonly [PersonId, ...PersonId[]] };

export interface ReviewRequest {
  by: PersonId;
  to: ReviewTarget;
  note?: string;
  neededBy?: IsoDate;
  at: IsoTime;
  /** The version sent for review. */
  version: VersionId;
}

export interface SendBack {
  by: Actor;
  /** What to change. Never empty. */
  note: string;
  at: IsoTime;
  version: VersionId;
}

export interface Approval {
  by: Actor;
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
  review?: ReviewRequest;
  sentBack?: SendBack;
  approval?: Approval;
  /** Approvals given through review links. */
  clientApprovals: readonly Approval[];
  /** People who changed the post while it waited for review. */
  pendingAuthors: readonly PersonId[];
  /** Oldest first. Keeps no version alive. */
  history: readonly WorkflowEvent[];
}
