/**
 * Scheduled publishing engine: seals chosen Proof changes into scheduled
 * releases, which hold their paths so nothing else publishes or discards
 * them, and puts each live from its sealed files at its time, alongside
 * whatever else waits in Proof.
 */
import { randomUUID } from "node:crypto";
import { lstat, mkdir, rm, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { dirname, relative, resolve, sep } from "node:path";
import { PRODUCT } from "../brand";
import { GalleyError, saidOf } from "../errors";
import { currentCaller, isSiteSettingsPath, requireBuildMode, requireLevel, requireSiteSettings } from "../install/caller";
import { releasesOf, type SealedFile } from "../site/releases";
import type { EventBus, SettingsService, SiteModel, SiteRegistry, SiteService } from "../types";
import { currentAccountAuthor } from "../workspace/author";
import type { CommitVersionResult, VersionFile } from "../workspace/commit-version";
import { deniedReason, guardVersionPaths, mayBeShown, writeRefusal } from "../workspace/policy";
import { normalizeFutureSchedule } from "./dates";
import { alreadyScheduled, holdRefusal } from "./held";
import { claimantAlive, createScheduleStore, type ScheduleStore } from "./store";
import type {
  CancelScheduleInput,
  CreateScheduleInput,
  ScheduledFileSnapshot,
  ScheduledRelease,
  ScheduledReleaseState,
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
  /** Publish now, and Try again: a release whose deploy failed after it was published is only deployed again. */
  runNow(site: SiteService, scheduleId: string, options?: ScheduleRunOptions): Promise<ScheduledRelease>;
  runDueForSite(site: SiteService, now?: Date, options?: ScheduleRunOptions): Promise<ScheduledRelease[]>;
  runDueAll(now?: Date, options?: ScheduleRunOptions): Promise<ScheduledRelease[]>;
  /**
   * Settles every release a stopped process left publishing: published when
   * its changes went out and it wasn't to be deployed (known only with a
   * registry to look at the site), failed otherwise, so it can be tried
   * again. Never one this process is taking live. For a server's start; a
   * second run changes nothing. Returns the releases it failed.
   */
  reconcile(): Promise<ScheduledRelease[]>;
  setupWorkflow(site: SiteService, cron?: string): Promise<ScheduleWorkflowResult>;
}

export interface ScheduleServiceOptions {
  home?: string;
  /** The store to keep releases in: the one the sites read their holds from. Default: one in `home`. */
  store?: ScheduleStore;
  registry?: Pick<SiteRegistry, "get">;
  settings?: Pick<SettingsService, "get">;
  events?: EventBus;
  /**
   * Optional hook invoked after a scheduled publish succeeds when `deployAfterPublish` is true. Resolves when the deploy is done; throws when it failed.
   * `retry`: this run published nothing (Try again after a failed deploy, or changes found already published), so nothing deployed by
   * itself after a publish: deploy, or throw why it can't.
   */
  deploySite?: (site: SiteService, run: { retry: boolean }) => Promise<{ url?: string } | void>;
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

function nothingSelected(): GalleyError {
  return new GalleyError("invalid", say({ id: "dbffgztf", defaultMessage: "There are no pending changes selected to schedule." }));
}

function missing(): GalleyError {
  return new GalleyError("not-found", say({ id: "et51zbi1", defaultMessage: "That scheduled release doesn't exist." }));
}

/** Why Publish now can't take a release in this state, or null when it can. */
function runRefusal(state: ScheduledReleaseState): GalleyError | null {
  switch (state) {
    case "scheduled":
    case "failed":
      return null;
    case "publishing":
      return new GalleyError("busy", say({ id: "wgih1w82", defaultMessage: "That scheduled release is already publishing." }));
    case "published":
      return new GalleyError("invalid", say({ id: "rjqfzbru", defaultMessage: "That scheduled release has already been published." }));
    case "cancelled":
      return new GalleyError("invalid", say({ id: "z0yka83n", defaultMessage: "That scheduled release was cancelled." }));
  }
}

function onlyDeployFailed(): GalleyError {
  // i18n: Refusal to reschedule a scheduled release, or put it back in Proof, when its changes were published and only the deploy after failed. Version history is the list of published versions.
  return new GalleyError("invalid", say({ id: "p0cixqe0", defaultMessage: "This release's changes are already published, in Version history. Only the live site wasn't updated, so it can't be rescheduled or put back in Proof." }));
}

/**
 * The published version, when every file of the release already is in it as
 * the release has it (a publish that went through just before a stop). Null
 * otherwise.
 */
async function publishedAlready(site: SiteService, files: ScheduledFileSnapshot[]): Promise<string | null> {
  for (const file of files) {
    const base = await site.readBase(file.path);
    const same = file.status === "deleted" ? base === null : base !== null && Buffer.from(file.contentBase64 ?? "", "base64").equals(base);

    if (!same) return null;
  }
  return (await site.gitStatus()).lastCommit?.commit ?? null;
}

// i18n: Why a scheduled release can't go live: it was saved before the app recorded which version of each file it changes. Unschedule is the button beside it.
const CANT_RUN = say({ id: "frjto05p", defaultMessage: "This release was saved by an earlier version and couldn't be checked, so it can't go live. Unschedule it, then schedule the change again." });

/** The release's files as a version to put live, or null for one saved without the file ids that check it. */
function versionOf(release: ScheduledRelease): VersionFile[] | null {
  const files: VersionFile[] = [];

  for (const file of release.files) {
    if (file.base === undefined || file.sealed === undefined) return null;
    files.push(file.status === "deleted" ? { path: file.path, base: file.base, deleted: true } : { path: file.path, base: file.base, bytes: Buffer.from(file.contentBase64 ?? "", "base64") });
  }
  return files;
}

/** A sealed file as the release keeps it. */
function snapshotOf(file: SealedFile, summary: string | undefined): ScheduledFileSnapshot {
  const status = file.bytes === null ? "deleted" : file.base === null ? "added" : "modified";

  return { path: file.path, status, ...(summary ? { summary } : {}), ...(file.bytes ? { contentBase64: Buffer.from(file.bytes).toString("base64") } : {}), base: file.base, sealed: file.sealed };
}

/** A failure in words for the release's reason: the error's own sentence when it has one. */
function sentenceOf(error: unknown): string {
  return speak(saidOf(error, english(error instanceof Error ? error.message : String(error))));
}

export function createScheduleService(options: ScheduleServiceOptions = {}): ScheduleService {
  const store: ScheduleStore = options.store ?? createScheduleStore(options.home);
  const now = options.now ?? (() => new Date());
  const log = options.logger ?? ((line: string) => process.stderr.write(`[schedules] ${line}\n`));
  /** The releases this process has claimed and is taking live: publishing, but not left so by a stop. */
  const claimed = new Set<string>();
  const claimKey = (siteId: string, scheduleId: string) => `${siteId}/${scheduleId}`;

  /** Writes a release's change under the store's lock and announces its state. Every change of state goes through here. */
  async function change<T extends ScheduledRelease | null>(siteId: string, scheduleId: string, next: (current: ScheduledRelease | null, all: readonly ScheduledRelease[]) => T): Promise<T> {
    const written = await store.update(siteId, scheduleId, next);

    if (written) options.events?.emit({ type: "schedules.updated", siteId, releaseId: written.id, state: written.state });
    return written;
  }

  /** The release as it is now, with `patch` over it. Out of publishing, no process is taking it live. */
  function settle(siteId: string, scheduleId: string, patch: Partial<ScheduledRelease>): Promise<ScheduledRelease> {
    return change(siteId, scheduleId, (current) => {
      if (!current) throw missing();
      const next = { ...current, ...patch };

      return next.state === "publishing" ? next : { ...next, claimedBy: undefined };
    });
  }

  /** Deploys a release whose changes are published. They stay published whatever the deploy does. */
  async function deploy(site: SiteService, scheduleId: string, retry: boolean): Promise<ScheduledRelease> {
    let deployed: { url?: string } | void;

    try {
      deployed = await options.deploySite?.(site, { retry });
    } catch (error) {
      return settle(site.id, scheduleId, { state: "failed", failedStep: "deploy", error: sentenceOf(error) });
    }
    return settle(site.id, scheduleId, { state: "published", error: undefined, detail: undefined, failedStep: undefined, ...(deployed?.url ? { deployUrl: deployed.url } : {}) });
  }

  /**
   * Claims the release (to publishing, only when `mayRun` still says so of
   * it as it is now; null otherwise) and takes it live. Until that settles
   * the claim is this process's own, and `reconcile` leaves it alone. When
   * another release holds one of its paths, `held` says what happens: Publish
   * now and Try again throw, a due release fails.
   */
  async function execute(site: SiteService, scheduleId: string, mayRun: (current: ScheduledRelease) => boolean, held: "throw" | "fail", runOptions?: ScheduleRunOptions): Promise<ScheduledRelease | null> {
    const key = claimKey(site.id, scheduleId);
    let mine = false;

    try {
      const schedule = await change(site.id, scheduleId, (current, all) => {
        if (!current || !mayRun(current)) return null;
        // Only deployed again, it publishes no file.
        const refusal = current.failedStep === "deploy" ? null : holdRefusal(current, all, claimantAlive);

        if (refusal && held === "throw") throw new GalleyError("conflict", refusal);
        if (refusal) return { ...current, state: "failed" as const, failedStep: "publish" as const, error: speak(refusal), detail: undefined };
        claimed.add(key);
        mine = true;
        // The last failure goes; its step stays, for a release only to be deployed again.
        return { ...current, state: "publishing" as const, claimedBy: { pid: process.pid, hostname: hostname() }, error: undefined, detail: undefined };
      });

      return schedule?.state === "publishing" ? await takeLive(site, schedule, runOptions) : schedule;
    } finally {
      if (mine) claimed.delete(key);
    }
  }

  /** Takes a claimed release live from its sealed files. One whose deploy failed after its publish is only deployed again. */
  async function takeLive(site: SiteService, schedule: ScheduledRelease, runOptions?: ScheduleRunOptions): Promise<ScheduledRelease> {
    if (schedule.failedStep === "deploy") return deploy(site, schedule.id, true);
    const guard = runOptions?.canPublish ?? options.canPublishSchedule;
    let result: CommitVersionResult;

    try {
      const verdict = guard ? await guard(schedule) : true;

      if (verdict !== true) {
        const refusal = typeof verdict === "string" && verdict.trim() ? verdict.trim() : "The account that scheduled this release no longer has permission to publish it.";

        return settle(site.id, schedule.id, { state: "failed", failedStep: "publish", error: refusal });
      }
      const files = versionOf(schedule);

      if (!files) return settle(site.id, schedule.id, { state: "failed", failedStep: "publish", error: speak(CANT_RUN) });
      result = await site.publishVersion({ files, message: schedule.message, author: schedule.author, follow: true });
    } catch (error) {
      return settle(site.id, schedule.id, { state: "failed", failedStep: "publish", error: sentenceOf(error), ...(error instanceof GalleyError && error.detail ? { detail: error.detail } : {}) });
    }
    if (!result.ok) return settle(site.id, schedule.id, { state: "failed", failedStep: "publish", error: result.sentence, ...(result.detail ? { detail: result.detail } : {}) });
    if (result.detail) log(`${schedule.id} went live as ${result.commit}: ${result.detail}`);
    // Unchanged: its files were live already, so this run published nothing and the site's own deploy after a publish didn't start.
    return wentLive(site, schedule, result.commit, result.unchanged);
  }

  /** Records the release published at `commit`, then deploys it when it is to be deployed (`retry`: not published by this run). */
  async function wentLive(site: SiteService, schedule: ScheduledRelease, commit: string | undefined, retry: boolean): Promise<ScheduledRelease> {
    const published = { publishedAt: now().toISOString(), ...(commit ? { commit } : {}) };

    if (!schedule.deployAfterPublish || !options.deploySite) return settle(site.id, schedule.id, { ...published, state: "published", error: undefined, detail: undefined, failedStep: undefined });
    // Kept before the deploy: should this process stop during it, the release is known to be published.
    await settle(site.id, schedule.id, published);
    return deploy(site, schedule.id, retry);
  }

  return {
    list: (site) => store.list(site.id),

    async create(site, input) {
      const checkedTime = normalizeFutureSchedule(input.scheduledAt, now());

      if (!checkedTime.ok) throw new GalleyError("invalid", checkedTime.message);
      // The release's files keep their summaries for everyone, and one may become its commit message: said in the shared language.
      const [changes, model] = await Promise.all([inSharedLanguage(() => site.changes()), site.model()]);
      const wanted = input.paths?.length ? new Set(input.paths) : null;
      const taken = wanted ? changes.held?.find((held) => wanted.has(held.path)) : undefined;

      // Held paths aren't in `files`: named, one is refused here, with the time of the release that has it.
      if (taken) throw new GalleyError("conflict", alreadyScheduled(taken.path, taken));
      const selected = changes.files.filter((file) => !wanted || wanted.has(file.path));

      if (selected.length === 0) throw nothingSelected();

      const paths = selected.map((file) => file.path);

      // Who may change these files is asked before anything is sealed or saved.
      guardVersionPaths(paths, model.writable);
      requireLevel("publish");
      const author = await resolveAuthor(site, options.settings);
      const caller = currentCaller();
      const defaultMessage = inSharedLanguage(() => (selected.length === 1 ? selected[0]!.summary || speak(updateOne(selected[0]!.path)) : speak(scheduledUpdate(selected.length))));
      const id = `sched-${randomUUID().slice(0, 8)}`;
      const summaries = new Map(selected.map((file) => [file.path, file.summary]));

      // Sealed and saved in one hold of the save lock: from then on, publish and discard leave these paths alone.
      return releasesOf(site).seal(paths, (sealed) =>
        change(site.id, id, (_, all) => {
          // A file published since Proof was read has nothing left to schedule.
          const files = sealed.filter((file) => file.sealed !== file.base);

          if (files.length === 0) throw nothingSelected();
          const release: ScheduledRelease = {
            id,
            siteId: site.id,
            createdAt: now().toISOString(),
            scheduledAt: checkedTime.iso,
            ...(input.timezone?.trim() ? { timezone: input.timezone.trim() } : {}),
            message: input.message?.trim() || defaultMessage,
            author,
            ...(caller?.accountId ? { createdByAccountId: caller.accountId } : {}),
            ...(files.some((file) => isSiteSettingsPath(file.path)) ? { touchesSiteSettings: true } : {}),
            deployAfterPublish: input.deployAfterPublish ?? Boolean(model.deploy?.autoDeploy ?? model.deploy),
            state: "scheduled",
            files: files.map((file) => snapshotOf(file, summaries.get(file.path))),
          };
          const refusal = holdRefusal(release, all, claimantAlive);

          if (refusal) throw new GalleyError("conflict", refusal);
          return release;
        })
      );
    },

    async update(site, scheduleId, input) {
      requireLevel("publish");
      const existing = await store.get(site.id, scheduleId);

      if (!existing) throw missing();
      if (existing.touchesSiteSettings || existing.files.some((file) => isSiteSettingsPath(file.path))) {
        requireSiteSettings();
      }
      let scheduledAt: string | undefined;

      if (input.scheduledAt !== undefined) {
        const checked = normalizeFutureSchedule(input.scheduledAt, now());

        if (!checked.ok) throw new GalleyError("invalid", checked.message);
        scheduledAt = checked.iso;
      }
      return change(site.id, scheduleId, (current, all) => {
        if (!current) throw missing();
        if (current.state !== "scheduled" && current.state !== "failed") {
          throw new GalleyError("invalid", say({ id: "dfnr1lqn", defaultMessage: "Only upcoming or failed scheduled releases can be rescheduled." }));
        }
        if (current.failedStep === "deploy") throw onlyDeployFailed();
        const next: ScheduledRelease = {
          ...current,
          ...(scheduledAt ? { scheduledAt } : {}),
          ...(input.timezone !== undefined ? { timezone: input.timezone.trim() || undefined } : {}),
          ...(input.message !== undefined && input.message.trim() ? { message: input.message.trim() } : {}),
          ...(input.deployAfterPublish !== undefined ? { deployAfterPublish: input.deployAfterPublish } : {}),
          state: "scheduled",
          error: undefined,
          failedStep: undefined,
        };
        // A failed release holds nothing: scheduled again, it takes its paths back only when no other release has one.
        const refusal = current.state === "failed" ? holdRefusal(next, all, claimantAlive) : null;

        if (refusal) throw new GalleyError("conflict", refusal);
        return next;
      });
    },

    async cancel(site, scheduleId, input = {}) {
      requireLevel("publish");
      const existing = await store.get(site.id, scheduleId);

      if (!existing) throw missing();
      const model = await site.model();

      if (existing.touchesSiteSettings || existing.files.some((file) => isSiteSettingsPath(file.path))) {
        requireSiteSettings();
      }
      if (input.restoreToProof !== false && existing.files.length > 0) guardVersionPaths(existing.files.map((file) => file.path), model.writable);

      const cancelled = await change(site.id, scheduleId, (current) => {
        if (!current) throw missing();
        if (current.state === "published") {
          throw new GalleyError("invalid", say({ id: "rjqfzbru", defaultMessage: "That scheduled release has already been published." }));
        }
        if (current.state === "publishing") {
          throw new GalleyError("busy", say({ id: "s747ntu6", defaultMessage: "That scheduled release is currently publishing." }));
        }
        if (current.failedStep === "deploy") throw onlyDeployFailed();
        return { ...current, state: "cancelled" as const };
      });

      if (input.restoreToProof !== false && cancelled.files.length > 0) {
        await writeSnapshotsToWorkingTree(site, cancelled.files, model);
        const paths = cancelled.files.map((f) => f.path);

        await site.changes().catch(() => undefined);
        options.events?.emit({ type: "changes.updated", siteId: site.id, paths, origin: "undo" });
      }

      return cancelled;
    },

    async runNow(site, scheduleId, runOptions) {
      requireLevel("publish");
      const existing = await store.get(site.id, scheduleId);

      if (!existing) throw missing();
      if (existing.state === "published") return existing;
      const refused = runRefusal(existing.state);

      if (refused) throw refused;
      const model = await site.model();

      if (existing.touchesSiteSettings || existing.files.some((file) => isSiteSettingsPath(file.path))) {
        requireSiteSettings();
      }
      guardVersionPaths(existing.files.map((file) => file.path), model.writable);
      const ran = await execute(
        site,
        scheduleId,
        (current) => {
          const refusal = runRefusal(current.state);

          if (refusal) throw refusal;
          return true;
        },
        "throw",
        runOptions
      );

      if (!ran) throw missing();
      return ran;
    },

    async runDueForSite(site, at = now(), runOptions) {
      const nowMs = at.getTime();
      const isDue = (item: ScheduledRelease) => item.state === "scheduled" && Date.parse(item.scheduledAt) <= nowMs;
      const results: ScheduledRelease[] = [];

      for (const item of (await store.list(site.id)).filter(isDue)) {
        // Checked again as it is claimed: cancelled or rescheduled meanwhile, it is left alone.
        const ran = await execute(site, item.id, isDue, "fail", runOptions);

        if (ran) results.push(ran);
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
        const ran = await this.runDueForSite(site, at, runOptions).catch((error: unknown) => {
          log(`due releases of ${siteId} couldn't run: ${error instanceof Error ? error.message : String(error)}`);
          return [];
        });

        results.push(...ran);
      }
      return results;
    },

    async reconcile() {
      const failed: ScheduledRelease[] = [];

      for (const siteId of await store.listAllSiteIds()) {
        try {
          const site = (await options.registry?.get(siteId).catch(() => null)) ?? null;

          for (const item of await store.list(siteId)) {
            if (item.state !== "publishing" || claimed.has(claimKey(siteId, item.id))) continue;
            // A publish that went through just before the stop, its commit not noted yet.
            const live = !item.commit && site ? await publishedAlready(site, item.files).catch(() => null) : null;
            const settled = await change(siteId, item.id, (current) => {
              // Checked again under the store's lock, where a claim is made.
              if (current?.state !== "publishing" || claimed.has(claimKey(siteId, current.id))) return null;
              const found = !current.commit && live ? { commit: live, publishedAt: now().toISOString() } : {};

              if (live && !(current.deployAfterPublish && options.deploySite)) return { ...current, ...found, state: "published" as const, claimedBy: undefined, error: undefined, failedStep: undefined };
              return {
                ...current,
                ...found,
                state: "failed" as const,
                claimedBy: undefined,
                // A release with a commit is published: only its deploy was cut short.
                failedStep: current.commit || live ? ("deploy" as const) : ("publish" as const),
                // i18n: Why a scheduled release failed: it was going live when the editor's server stopped or restarted. {product} is the app's name. Try again is the button beside it.
                error: speak(say({ id: "ntzvrgy9", defaultMessage: "{product} stopped while this was going live. Try again." }, { product: PRODUCT.name })),
              };
            });

            if (settled?.state === "failed") failed.push(settled);
          }
        } catch (error) {
          log(`scheduled releases of ${siteId} couldn't be checked: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return failed;
    },

    setupWorkflow: (site, cron) => setupScheduleWorkflow(site, cron),
  };
}
