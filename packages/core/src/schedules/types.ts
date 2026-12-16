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
   * With state "publishing": the process taking it live (`space`: the set of
   * process ids its pid belongs to; `instance`: which start of it), and when
   * it claimed it. Cleared once it settles.
   */
  claimedBy?: { pid: number; hostname: string; space: string | null; instance: string; claimedAt: string };
}

/** A release as the API sends it: never a file's bytes, nor which process is taking it live. */
export type ScheduledReleaseResponse = Omit<ScheduledRelease, "claimedBy" | "files"> & { files: Omit<ScheduledFileSnapshot, "contentBase64">[] };

export interface CreateScheduleInput {
  message?: string;
  /** Paths from Proof to include. Omit to schedule every pending file. */
  paths?: string[];
  /** Target publish time (ISO-8601 date-time string, must be in the future). */
  scheduledAt: string;
  timezone?: string;
  deployAfterPublish?: boolean;
  /** Accepted from older clients and ignored: scheduling never changes a file. */
  holdOutOfWorkingTree?: boolean;
}

export interface UpdateScheduleInput {
  scheduledAt?: string;
  timezone?: string;
  message?: string;
  deployAfterPublish?: boolean;
}

export interface CancelScheduleInput {
  /** Accepted from older clients and ignored: unscheduling never writes a file. */
  restoreToProof?: boolean;
}

export interface ScheduleWorkflowResult {
  path: string;
  cron: string;
  created: boolean;
}
