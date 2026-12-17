/**
 * Scheduled publishing domain contract shared by @galley/core, @galley/server,
 * @galley/cli, and @galley/web. Kept free of Node/DOM imports.
 */

export type ScheduledReleaseState = "scheduled" | "publishing" | "published" | "failed" | "cancelled";

export interface ScheduledFileSnapshot {
  path: string;
  status: "added" | "modified" | "deleted";
  summary?: string;
  /** Base64 file bytes the release puts live (omitted when status === "deleted"). */
  contentBase64?: string;
  /**
   * The published version's file id at the path when it was scheduled; null when the path wasn't there.
   * With `sealed`, absent only from a release an earlier version saved: such a release can't run.
   */
  base?: string | null;
  /** The id of the file as scheduled (as git would store it, so the site's line-ending rules apply); null for a deletion. */
  sealed?: string | null;
  /**
   * Set only by upgrading a release an earlier version saved: that version
   * took the file out of the working copy, and the upgrade couldn't put it
   * back (a release before it has the path, or writing it failed), while no
   * later edit or publish took its place. Unschedule puts it back in Proof.
   */
  outOfProof?: true;
}

/** A new media file an entry release puts live with its post. It is read from the working copy when the release fires, and only while it is still these bytes. */
export interface EntryReleaseMedia {
  path: string;
  /** SHA-256 of the file's bytes when the post was scheduled, in hex. */
  sha256: string;
}

/**
 * What makes a release one post's: the post's file (its only file in
 * `files`), the version the person scheduled, and the new media its text
 * used then. The post goes live through the same checks as publishing it
 * from its page: its draft field off, refused while it links to an entry
 * that isn't live.
 */
export interface EntryOfRelease {
  path: string;
  /** The post's title in that version: what the release is named by. */
  title: string;
  version: string;
  media: EntryReleaseMedia[];
}

export interface ScheduledRelease {
  id: string;
  siteId: string;
  createdAt: string;
  /** ISO-8601 UTC timestamp when this release should publish. */
  scheduledAt: string;
  /** Optional IANA timezone used when scheduling (e.g. "America/Los_Angeles"). */
  timezone?: string;
  message: string;
  author: { name: string; email: string };
  /** Hosted account ID that scheduled this release (checked before background publish). */
  createdByAccountId?: string;
  /** True when any file in this release modifies site settings (galley.config.json). */
  touchesSiteSettings?: boolean;
  deployAfterPublish: boolean;
  state: ScheduledReleaseState;
  /** With state "failed": the step that failed. After "deploy" the changes are published (`commit`) and only the deploy is tried again. */
  failedStep?: "publish" | "deploy";
  files: ScheduledFileSnapshot[];
  /** Set for a release of one post. */
  entry?: EntryOfRelease;
  /**
   * Posts that go live in the same version as `entry`: ones it links to, or
   * that those link to, that weren't live when it was scheduled. Each post's
   * own file is in `files` after `entry`'s, and each goes live through the
   * same checks, its links to the others counting as live.
   */
  together?: EntryOfRelease[];
  publishedAt?: string;
  commit?: string;
  /** On a site that sends its changes for review: the pull request it opened, when there is an address for it. */
  pullRequestUrl?: string;
  deployUrl?: string;
  /** Why it failed, in words for a person. */
  error?: string;
  /** What lies behind `error`, for "Technical details" (the code host's own reply). */
  detail?: string;
  /**
   * With state "publishing": the run taking it live (`id`: the claim's own;
   * `space`: the set of process ids its pid belongs to), and when it claimed
   * it, brought up to date while the run goes on. Cleared once it settles.
   */
  claimedBy?: { id: string; pid: number; hostname: string; space: string | null; claimedAt: string };
}

/** A release as the API sends it: never a file's bytes, nor which process is taking it live. */
export type ScheduledReleaseResponse = Omit<ScheduledRelease, "claimedBy" | "files"> & { files: Omit<ScheduledFileSnapshot, "contentBase64">[] };

export interface CreateScheduleInput {
  message?: string;
  /** Paths from Proof to include. Over HTTP, omit to schedule every pending file that isn't a page's or a post's; a page's or post's own file is refused there. */
  paths?: string[];
  /** Target publish time (ISO-8601 date-time string, must be in the future). */
  scheduledAt: string;
  timezone?: string;
  deployAfterPublish?: boolean;
  /** Accepted from older clients and ignored: scheduling never changes a file. */
  holdOutOfWorkingTree?: boolean;
}

export interface CreateEntryScheduleInput {
  /** The post's file, site-relative. */
  entry: string;
  /** The version of the post the person was looking at. */
  expect: string;
  /** Posts it links to that aren't live, to go live with it in the same version: each post's file and the version the person was looking at. */
  together?: Array<{ entry: string; expect: string }>;
  /** Target publish time (ISO-8601 date-time string, must be in the future). */
  scheduledAt: string;
  timezone?: string;
  message?: string;
  deployAfterPublish?: boolean;
}

export interface UpdateScheduleInput {
  scheduledAt?: string;
  timezone?: string;
  message?: string;
  deployAfterPublish?: boolean;
}

export interface CancelScheduleInput {
  /** Accepted from older clients and ignored. */
  restoreToProof?: boolean;
}

export interface ScheduleWorkflowResult {
  path: string;
  cron: string;
  created: boolean;
}
