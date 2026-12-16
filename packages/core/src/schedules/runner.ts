/**
 * Scheduled publishing engine: seals chosen Proof changes into immutable
 * scheduled releases, holds them out of the working tree so editors can keep
 * publishing immediate edits, restores them cleanly on cancel, and publishes
 * due releases (even alongside unrelated dirty files in Proof).
 */
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { GalleyError, saidOf } from "../errors";
import { currentCaller, isSiteSettingsPath, requireBuildMode, requireLevel, requireSiteSettings } from "../install/caller";
import type { EventBus, SettingsService, SiteModel, SiteRegistry, SiteService } from "../types";
import { currentAccountAuthor, withAccountAuthor } from "../workspace/author";
import { deniedReason, mayBeShown, writeRefusal } from "../workspace/policy";
import { normalizeFutureSchedule } from "./dates";
import { createScheduleStore, type ScheduleStore } from "./store";
import type {
  CancelScheduleInput,
  CreateScheduleInput,
  ScheduledFileSnapshot,
  ScheduledRelease,
  ScheduleWorkflowResult,
  UpdateScheduleInput,
} from "./types";
import { setupScheduleWorkflow } from "./workflow";
import { english, say, type Said } from "../messages/said";
import { inSharedLanguage, speak } from "../messages/language";

/**
 * Optional authorization check evaluated before executing a scheduled release.
 * Return `true` to allow publishing, or `false` / a refusal message to fail it.
 */
export type SchedulePublishGuard = (schedule: ScheduledRelease) => Promise<boolean | string> | boolean | string;

export interface ScheduleRunOptions {
  canPublish?: SchedulePublishGuard;
}

export interface ScheduleService {
  list(site: SiteService): Promise<ScheduledRelease[]>;
  create(site: SiteService, input: CreateScheduleInput): Promise<ScheduledRelease>;
  update(site: SiteService, scheduleId: string, input: UpdateScheduleInput): Promise<ScheduledRelease>;
  cancel(site: SiteService, scheduleId: string, input?: CancelScheduleInput): Promise<ScheduledRelease>;
  runNow(site: SiteService, scheduleId: string, options?: ScheduleRunOptions): Promise<ScheduledRelease>;
  runDueForSite(site: SiteService, now?: Date, options?: ScheduleRunOptions): Promise<ScheduledRelease[]>;
  runDueAll(now?: Date, options?: ScheduleRunOptions): Promise<ScheduledRelease[]>;
  setupWorkflow(site: SiteService, cron?: string): Promise<ScheduleWorkflowResult>;
  dispose(): void;
}

export interface ScheduleServiceOptions {
  home?: string;
  registry?: SiteRegistry;
  settings?: Pick<SettingsService, "get">;
  events?: EventBus;
  /** Optional hook invoked after a scheduled publish succeeds when `deployAfterPublish` is true. */
  deploySite?: (site: SiteService) => Promise<{ url?: string } | void>;
  /** Optional authorization guard run before executing a scheduled release (e.g. verify the creator is still active and permitted). */
  canPublishSchedule?: SchedulePublishGuard;
  now?: () => Date;
  logger?: (line: string) => void;
}

async function resolveAuthor(site: SiteService, settings?: Pick<SettingsService, "get">): Promise<{ name: string; email: string }> {
  const account = currentAccountAuthor();

  if (account?.name && account.email) return { name: account.name, email: account.email };
  const git = await site.gitStatus().catch(() => null);

  if (git?.author?.name && git.author.email) return { name: git.author.name, email: git.author.email };
  const saved = await settings?.get().catch(() => null);

  if (saved?.author?.name && saved.author.email) return { name: saved.author.name, email: saved.author.email };
  return { name: "Galley", email: "galley@localhost" };
}

function assertAllowedSnapshotPath(path: string): void {
  if (!mayBeShown(path)) {
    throw new GalleyError("forbidden", say({ id: "nr9vamtf", defaultMessage: "That file is protected and can't be included in a scheduled release." }), path);
  }
  const denied = deniedReason(path, "build");

  if (denied !== null) {
    throw new GalleyError("forbidden", denied, path);
  }
}

async function assertNoSymlinkPath(siteRoot: string, absTarget: string): Promise<void> {
  const root = resolve(siteRoot);
  const target = resolve(absTarget);
  const rel = relative(root, target);

  if (!rel || rel.startsWith("..") || rel.includes(`..${sep}`)) {
    throw new GalleyError("forbidden", say({ id: "ej2793w5", defaultMessage: "Scheduled publishing can only access files inside the site folder." }), rel);
  }
  const parts = rel.split(sep).filter(Boolean);
  let cursor = root;

  for (const part of parts) {
    cursor = resolve(cursor, part);
    try {
      const info = await lstat(cursor);

      if (info.isSymbolicLink()) {
        throw new GalleyError("forbidden", say({ id: "cpsgogh9", defaultMessage: "Scheduled publishing can't read or write through a symbolic link." }), rel);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") break;
      throw error;
    }
  }
}

function enforceScheduleFileAccess(paths: string[], model: SiteModel): { touchesSiteSettings: boolean } {
  let touchesSiteSettings = false;
  let needsBuildMode = false;

  for (const path of paths) {
    assertAllowedSnapshotPath(path);
    if (isSiteSettingsPath(path)) touchesSiteSettings = true;
    else if (writeRefusal(path, model.writable, "content") !== null) needsBuildMode = true;
  }
  if (touchesSiteSettings) requireSiteSettings();
  if (needsBuildMode) requireBuildMode();
  return { touchesSiteSettings };
}

async function writeSnapshotsToWorkingTree(site: SiteService, files: ScheduledFileSnapshot[], model: SiteModel): Promise<void> {
  for (const file of files) {
    assertAllowedSnapshotPath(file.path);
    const abs = site.resolvePath(file.path);

    await assertNoSymlinkPath(site.root, abs);
    const isContent = !isSiteSettingsPath(file.path) && writeRefusal(file.path, model.writable, "content") === null;
    const mode = isContent ? "content" : "build";

    if (file.status === "deleted") {
      if (mode === "content" || model.ai.allowBuild) {
        try {
          await site.deleteFile(file.path, { origin: "user", mode });
        } catch (error) {
          if (!(error instanceof GalleyError && error.code === "not-found")) throw error;
        }
      } else {
        requireBuildMode();
        if (isSiteSettingsPath(file.path)) requireSiteSettings();
        await assertNoSymlinkPath(site.root, abs);
        await rm(abs, { force: true });
      }
    } else {
      const bytes = Buffer.from(file.contentBase64 ?? "", "base64");

      if (mode === "content" || model.ai.allowBuild) {
        await site.writeFile(file.path, bytes, { origin: "user", mode });
      } else {
        requireBuildMode();
        if (isSiteSettingsPath(file.path)) requireSiteSettings();
        await assertNoSymlinkPath(site.root, abs);
        await mkdir(dirname(abs), { recursive: true });
        await assertNoSymlinkPath(site.root, abs);
        await writeFile(abs, bytes);
      }
    }
  }
}

/** The commit message of a scheduled release of one file that has no summary of its own. */
function updateOne(path: string): Said {
  // i18n: The commit message of a scheduled release of one file that has no summary of its own. {path} is the file's path in the site.
  return say({ id: "l5u5er9l", defaultMessage: "Update {path}" }, { path });
}

/** The commit message of a scheduled release of several files when no note was written. */
function scheduledUpdate(count: number): Said {
  // i18n: The commit message of a scheduled release of several files when no note was written. {count} is how many, at least 2.
  return say({ id: "m7s2dz2p", defaultMessage: "Scheduled update ({count, plural, one {# file} other {# files}})" }, { count });
}

export function createScheduleService(options: ScheduleServiceOptions = {}): ScheduleService {
  const store: ScheduleStore = createScheduleStore(options.home);
  const now = options.now ?? (() => new Date());
  const log = options.logger ?? ((line: string) => process.stderr.write(`[schedules] ${line}\n`));
  const inFlight = new Set<string>();

  async function executeRelease(site: SiteService, schedule: ScheduledRelease, runOptions?: ScheduleRunOptions): Promise<ScheduledRelease> {
    const lockKey = `${site.id}:${schedule.id}`;

    if (inFlight.has(lockKey)) {
      throw new GalleyError("busy", say({ id: "wgih1w82", defaultMessage: "That scheduled release is already publishing." }));
    }
    const guard = runOptions?.canPublish ?? options.canPublishSchedule;

    if (guard) {
      const verdict = await guard(schedule);

      if (verdict !== true) {
        const failed: ScheduledRelease = {
          ...schedule,
          state: "failed",
          error: typeof verdict === "string" && verdict.trim() ? verdict.trim() : "The account that scheduled this release no longer has permission to publish it.",
        };

        await store.update(site.id, failed.id, () => failed);
        return failed;
      }
    }

    inFlight.add(lockKey);
    const publishing: ScheduledRelease = { ...schedule, state: "publishing", error: undefined };

    await store.update(site.id, publishing.id, () => publishing);

    // Snapshot any overlapping working-tree files so we can restore them on failure without losing edits.
    const backup = new Map<string, Buffer | null>();

    try {
      const model = await site.model();

      for (const file of schedule.files) {
        assertAllowedSnapshotPath(file.path);
        const abs = site.resolvePath(file.path);

        await assertNoSymlinkPath(site.root, abs);
        try {
          backup.set(file.path, await readFile(abs));
        } catch {
          backup.set(file.path, null);
        }
      }

      await writeSnapshotsToWorkingTree(site, schedule.files, model);
      const paths = schedule.files.map((file) => file.path);
      const result = await withAccountAuthor(schedule.author, () => site.publish({ message: schedule.message, paths }));

      if (!result.ok) {
        throw new Error(result.error ?? "Publish was refused.");
      }

      let deployUrl: string | undefined;

      if (schedule.deployAfterPublish && options.deploySite) {
        try {
          const deployed = await options.deploySite(site);

          if (deployed?.url) deployUrl = deployed.url;
        } catch (deployError) {
          log(`scheduled deploy failed for ${site.id}/${schedule.id}: ${deployError instanceof Error ? deployError.message : String(deployError)}`);
        }
      }

      const done: ScheduledRelease = {
        ...publishing,
        state: "published",
        publishedAt: now().toISOString(),
        ...(result.commit ? { commit: result.commit } : {}),
        ...(deployUrl ? { deployUrl } : {}),
      };

      await store.update(site.id, done.id, () => done);
      options.events?.emit({ type: "changes.updated", siteId: site.id, paths, origin: "publish" });
      return done;
    } catch (error) {
      // Restore overlapping working-tree files on failure so nothing is corrupted (refusing symlinks).
      for (const [relPath, bytes] of backup.entries()) {
        try {
          assertAllowedSnapshotPath(relPath);
          const abs = site.resolvePath(relPath);

          await assertNoSymlinkPath(site.root, abs);
          if (bytes === null) {
            await rm(abs, { force: true });
          } else {
            await mkdir(dirname(abs), { recursive: true });
            await assertNoSymlinkPath(site.root, abs);
            await writeFile(abs, bytes);
          }
        } catch {
          // Best-effort rollback on failure.
        }
      }
      const failed: ScheduledRelease = {
        ...publishing,
        state: "failed",
        error: speak(saidOf(error, english(error instanceof Error ? error.message : String(error)))),
      };

      await store.update(site.id, failed.id, () => failed);
      return failed;
    } finally {
      inFlight.delete(lockKey);
    }
  }

  return {
    list: (site) => store.list(site.id),

    async create(site, input) {
      const checkedTime = normalizeFutureSchedule(input.scheduledAt, now());

      if (!checkedTime.ok) throw new GalleyError("invalid", checkedTime.message);
      // The release's files keep their summaries for everyone, and one may become its commit message: said in the shared language.
      const [changes, model] = await Promise.all([inSharedLanguage(() => site.changes()), site.model()]);
      const wanted = input.paths?.length ? new Set(input.paths) : null;
      const selected = changes.files.filter((file) => !wanted || wanted.has(file.path));

      if (selected.length === 0) {
        throw new GalleyError("invalid", say({ id: "dbffgztf", defaultMessage: "There are no pending changes selected to schedule." }));
      }

      // Enforce secrets/protected-file rules, site-settings ownership, and build-mode access BEFORE sealing or persisting.
      const { touchesSiteSettings } = enforceScheduleFileAccess(
        selected.map((file) => file.path),
        model
      );
      requireLevel("publish");

      const files: ScheduledFileSnapshot[] = [];

      for (const file of selected) {
        if (file.status === "deleted") {
          files.push({ path: file.path, status: "deleted", summary: file.summary });
        } else {
          const abs = site.resolvePath(file.path);

          await assertNoSymlinkPath(site.root, abs);
          const bytes = await readFile(abs);

          files.push({
            path: file.path,
            status: file.status === "added" ? "added" : "modified",
            summary: file.summary,
            contentBase64: bytes.toString("base64"),
          });
        }
      }

      const author = await resolveAuthor(site, options.settings);
      const caller = currentCaller();
      const defaultMessage = inSharedLanguage(() => (selected.length === 1 ? selected[0]!.summary || speak(updateOne(selected[0]!.path)) : speak(scheduledUpdate(selected.length))));
      const schedule: ScheduledRelease = {
        id: `sched-${randomUUID().slice(0, 8)}`,
        siteId: site.id,
        createdAt: now().toISOString(),
        scheduledAt: checkedTime.iso,
        ...(input.timezone?.trim() ? { timezone: input.timezone.trim() } : {}),
        message: input.message?.trim() || defaultMessage,
        author,
        ...(caller?.accountId ? { createdByAccountId: caller.accountId } : {}),
        ...(touchesSiteSettings ? { touchesSiteSettings: true } : {}),
        deployAfterPublish: input.deployAfterPublish ?? Boolean(model.deploy?.autoDeploy ?? model.deploy),
        state: "scheduled",
        files,
      };

      await store.update(site.id, schedule.id, () => schedule);

      if (input.holdOutOfWorkingTree !== false) {
        await site.discard(files.map((f) => f.path));
      }

      return schedule;
    },

    async update(site, scheduleId, input) {
      requireLevel("publish");
      const existing = await store.get(site.id, scheduleId);

      if (!existing) throw new GalleyError("not-found", say({ id: "et51zbi1", defaultMessage: "That scheduled release doesn't exist." }));
      if (existing.state !== "scheduled" && existing.state !== "failed") {
        throw new GalleyError("invalid", say({ id: "dfnr1lqn", defaultMessage: "Only upcoming or failed scheduled releases can be rescheduled." }));
      }
      if (existing.touchesSiteSettings || existing.files.some((file) => isSiteSettingsPath(file.path))) {
        requireSiteSettings();
      }
      let nextScheduledAt = existing.scheduledAt;

      if (input.scheduledAt !== undefined) {
        const checked = normalizeFutureSchedule(input.scheduledAt, now());

        if (!checked.ok) throw new GalleyError("invalid", checked.message);
        nextScheduledAt = checked.iso;
      }
      const next: ScheduledRelease = {
        ...existing,
        scheduledAt: nextScheduledAt,
        ...(input.timezone !== undefined ? { timezone: input.timezone.trim() || undefined } : {}),
        ...(input.message !== undefined && input.message.trim() ? { message: input.message.trim() } : {}),
        ...(input.deployAfterPublish !== undefined ? { deployAfterPublish: input.deployAfterPublish } : {}),
        state: "scheduled",
        error: undefined,
      };

      return store.update(site.id, next.id, () => next);
    },

    async cancel(site, scheduleId, input = {}) {
      requireLevel("publish");
      const existing = await store.get(site.id, scheduleId);

      if (!existing) throw new GalleyError("not-found", say({ id: "et51zbi1", defaultMessage: "That scheduled release doesn't exist." }));
      if (existing.state === "published") {
        throw new GalleyError("invalid", say({ id: "rjqfzbru", defaultMessage: "That scheduled release has already been published." }));
      }
      if (existing.state === "publishing") {
        throw new GalleyError("busy", say({ id: "s747ntu6", defaultMessage: "That scheduled release is currently publishing." }));
      }
      const model = await site.model();

      if (existing.touchesSiteSettings || existing.files.some((file) => isSiteSettingsPath(file.path))) {
        requireSiteSettings();
      }
      if (input.restoreToProof !== false && existing.files.length > 0) {
        enforceScheduleFileAccess(
          existing.files.map((file) => file.path),
          model
        );
      }

      const cancelled: ScheduledRelease = { ...existing, state: "cancelled" };

      await store.update(site.id, cancelled.id, () => cancelled);

      if (input.restoreToProof !== false && existing.files.length > 0) {
        await writeSnapshotsToWorkingTree(site, existing.files, model);
        const paths = existing.files.map((f) => f.path);

        await site.changes().catch(() => undefined);
        options.events?.emit({ type: "changes.updated", siteId: site.id, paths, origin: "undo" });
      }

      return cancelled;
    },

    async runNow(site, scheduleId, runOptions) {
      requireLevel("publish");
      const existing = await store.get(site.id, scheduleId);

      if (!existing) throw new GalleyError("not-found", say({ id: "et51zbi1", defaultMessage: "That scheduled release doesn't exist." }));
      if (existing.state === "published") return existing;
      if (existing.state === "cancelled") {
        throw new GalleyError("invalid", say({ id: "z0yka83n", defaultMessage: "That scheduled release was cancelled." }));
      }
      const model = await site.model();

      if (existing.touchesSiteSettings || existing.files.some((file) => isSiteSettingsPath(file.path))) {
        requireSiteSettings();
      }
      enforceScheduleFileAccess(
        existing.files.map((file) => file.path),
        model
      );
      return executeRelease(site, existing, runOptions);
    },

    async runDueForSite(site, at = now(), runOptions) {
      const list = await store.list(site.id);
      const nowMs = at.getTime();
      const due = list.filter((item) => item.state === "scheduled" && Date.parse(item.scheduledAt) <= nowMs);
      const results: ScheduledRelease[] = [];

      for (const item of due) {
        results.push(await executeRelease(site, item, runOptions));
      }
      return results;
    },

    async runDueAll(at = now(), runOptions) {
      if (!options.registry) return [];
      const siteIds = await store.listAllSiteIds();
      const results: ScheduledRelease[] = [];

      for (const siteId of siteIds) {
        const site = await options.registry.get(siteId).catch(() => null);

        if (!site) continue;
        const ran = await this.runDueForSite(site, at, runOptions).catch(() => []);

        results.push(...ran);
      }
      return results;
    },

    setupWorkflow: (site, cron) => setupScheduleWorkflow(site, cron),

    dispose() {
      inFlight.clear();
    },
  };
}
