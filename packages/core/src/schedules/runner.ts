/**
 * Scheduled publishing engine: seals chosen Proof changes into scheduled
 * releases, which hold their paths so nothing else publishes or discards
 * them, and puts each live from its sealed files at its time, alongside
 * whatever else waits in Proof.
 */
import { randomUUID } from "node:crypto";
import { PRODUCT } from "../brand";
import { GalleyError, saidOf } from "../errors";
import { currentCaller, isSiteSettingsPath, requireLevel, requireSiteSettings } from "../install/caller";
import { releasesOf, type SealedFile } from "../site/releases";
import type { EventBus, SettingsService, SiteRegistry, SiteService, SiteVersionResult } from "../types";
import { currentAccountAuthor } from "../workspace/author";
import type { VersionFile } from "../workspace/commit-version";
import { guardVersionPaths } from "../workspace/policy";
import { normalizeFutureSchedule } from "./dates";
import { alreadyScheduled, holdRefusal } from "./held";
import { claimNow, claimStands, takingLive } from "./claims";
import { createScheduleStore, type ScheduleStore } from "./store";
import type {
  CreateScheduleInput,
  ScheduledFileSnapshot,
  ScheduledRelease,
  ScheduledReleaseState,
  ScheduleWorkflowResult,
  UpdateScheduleInput,
} from "./types";
import { planUpgrade } from "./upgrade";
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
  /** Unschedule: lets the release's paths go and writes no file. */
  cancel(site: SiteService, scheduleId: string): Promise<ScheduledRelease>;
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
  // i18n: Refusal to reschedule or unschedule a scheduled release when its changes were published and only the deploy after failed. Version history is the list of published versions.
  return new GalleyError("invalid", say({ id: "k37c3je2", defaultMessage: "This release's changes are already published, in Version history. Only the live site wasn't updated, so it can't be rescheduled or unscheduled." }));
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

  /** By site: its releases upgraded by this process, or being upgraded. One that failed is forgotten, so the next touch tries again. */
  const upgrades = new Map<string, Promise<void>>();

  /**
   * Upgrades the site's releases once, should an earlier version have saved
   * them (schedules/upgrade.ts), before anything that writes to them. Read
   * only, they are used as they are.
   */
  function ready(site: SiteService): Promise<void> {
    let upgrading = upgrades.get(site.id);

    if (!upgrading) {
      upgrading = upgrade(site).catch((error: unknown) => {
        upgrades.delete(site.id);
        throw error;
      });
      upgrades.set(site.id, upgrading);
    }
    return upgrading;
  }

  /** Decides every release, writes back what is put back, and saves them, all in one hold of the site's save lock. */
  async function upgrade(site: SiteService): Promise<void> {
    if ((await store.stored(site.id)).upgraded) return;
    const changed = await releasesOf(site).upgrade(async (files) => {
      // Read again in the hold: another process may have upgraded them meanwhile.
      const { upgraded, releases } = await store.stored(site.id);

      if (upgraded) return [];
      const deciding = releases.filter((release) => release.state === "scheduled" || release.state === "publishing" || release.state === "failed");
      const { head, working } = await files.ids([...new Set(deciding.flatMap((release) => release.files.map((file) => file.path)))]);
      const sealed = new Map<string, Map<string, string | null>>();

      for (const release of deciding) {
        const own = new Map<string, string | null>();

        for (const file of release.files) own.set(file.path, file.status === "deleted" ? null : await files.idOf(file.path, Buffer.from(file.contentBase64 ?? "", "base64")));
        sealed.set(release.id, own);
      }
      const plan = planUpgrade(releases, { head, working, sealed });
      const seen = new Map(releases.map((release) => [release.id, release.state]));
      const decided = new Map(plan.releases.map((release) => [release.id, release]));

      await files.putBack(plan.putBack);
      let written: ScheduledRelease[] = [];

      // Checked again under the store's lock: a release no longer as it was seen is left as found, without ids, so it can't run.
      await store.upgrade(site.id, (current) => (written = current.map((release) => (seen.get(release.id) === release.state ? (decided.get(release.id) ?? release) : release))));
      return written.filter((release) => seen.get(release.id) !== undefined && release.state !== seen.get(release.id));
    });

    for (const release of changed) options.events?.emit({ type: "schedules.updated", siteId: site.id, releaseId: release.id, state: release.state });
  }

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
   * Claims the release for this process (to publishing, only when `mayRun`
   * still says so of it as it is now; null otherwise) and takes it live.
   * The claim stands while this runs, so nothing settles it as an orphan.
   * Should this throw, the release is recorded failed where the store lets
   * it be. When another release holds one of its paths, `held` says
   * what happens: Publish now and Try again throw, a due release fails.
   */
  async function execute(site: SiteService, scheduleId: string, mayRun: (current: ScheduledRelease) => boolean, held: "throw" | "fail", runOptions?: ScheduleRunOptions): Promise<ScheduledRelease | null> {
    return takingLive(site.id, scheduleId, async () => {
      const schedule = await change(site.id, scheduleId, (current, all) => {
        if (!current || !mayRun(current)) return null;
        // Only deployed again, it publishes no file.
        const refusal = current.failedStep === "deploy" ? null : holdRefusal(current, all, (other) => claimStands(site.id, other));

        if (refusal && held === "throw") throw new GalleyError("conflict", refusal);
        if (refusal) return { ...current, state: "failed" as const, failedStep: "publish" as const, error: speak(refusal), detail: undefined };
        // The last failure goes; its step stays, for a release only to be deployed again.
        return { ...current, state: "publishing" as const, claimedBy: claimNow(), error: undefined, detail: undefined };
      });

      if (schedule?.state !== "publishing") return schedule;
      try {
        return await takeLive(site, schedule, runOptions);
      } catch (error) {
        // Should this fail too, the claim ends with this run, and the next tick settles the release.
        await change(site.id, schedule.id, (current) =>
          current?.state === "publishing" ? { ...current, state: "failed" as const, failedStep: current.commit ? ("deploy" as const) : ("publish" as const), error: sentenceOf(error), claimedBy: undefined } : null
        ).catch(() => undefined);
        throw error;
      }
    });
  }

  /**
   * Settles the site's releases left publishing by a process that is gone:
   * published when their files are live already and they weren't to be
   * deployed (known only with the site to look at), failed otherwise, so they
   * can be tried again. A second run changes nothing. Returns what it settled.
   */
  async function settleOrphans(siteId: string, site: SiteService | null): Promise<ScheduledRelease[]> {
    const orphaned = (release: ScheduledRelease | null) => release?.state === "publishing" && !claimStands(siteId, release);
    const settled: ScheduledRelease[] = [];

    for (const item of (await store.list(siteId)).filter(orphaned)) {
      // A publish that went through just before the stop, its version not noted yet.
      const live = !item.commit && site ? await releasesOf(site).live(item.files).catch(() => null) : null;
      const done = await change(siteId, item.id, (current) => {
        // Checked again under the store's lock, where a claim is made.
        if (!current || !orphaned(current)) return null;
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

      if (done) settled.push(done);
    }
    return settled;
  }

  /** Takes a claimed release live from its sealed files. One whose deploy failed after its publish is only deployed again. */
  async function takeLive(site: SiteService, schedule: ScheduledRelease, runOptions?: ScheduleRunOptions): Promise<ScheduledRelease> {
    if (schedule.failedStep === "deploy") return deploy(site, schedule.id, true);
    const guard = runOptions?.canPublish ?? options.canPublishSchedule;
    let result: SiteVersionResult;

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
    return wentLive(site, schedule, result);
  }

  /** Records the release published as `result` says, then deploys it when it is to be deployed. */
  async function wentLive(site: SiteService, schedule: ScheduledRelease, result: Extract<SiteVersionResult, { ok: true }>): Promise<ScheduledRelease> {
    const published = { publishedAt: now().toISOString(), commit: result.commit, ...(result.pullRequestUrl ? { pullRequestUrl: result.pullRequestUrl } : {}) };

    // Sent for review, nothing is live until someone merges it on the code host, and the site deploys from there.
    if (!schedule.deployAfterPublish || !options.deploySite || result.sentForReview) return settle(site.id, schedule.id, { ...published, state: "published", error: undefined, detail: undefined, failedStep: undefined });
    // Kept before the deploy: should this process stop during it, the release is known to be published.
    await settle(site.id, schedule.id, published);
    // Unchanged: its files were live already, so this run published nothing and the site's own deploy after a publish didn't start.
    return deploy(site, schedule.id, result.unchanged);
  }

  return {
    list: (site) => store.list(site.id),

    async create(site, input) {
      const checkedTime = normalizeFutureSchedule(input.scheduledAt, now());

      if (!checkedTime.ok) throw new GalleyError("invalid", checkedTime.message);
      await ready(site);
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
          const refusal = holdRefusal(release, all, (other) => claimStands(site.id, other));

          if (refusal) throw new GalleyError("conflict", refusal);
          return release;
        })
      );
    },

    async update(site, scheduleId, input) {
      requireLevel("publish");
      await ready(site);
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
        const refusal = current.state === "failed" ? holdRefusal(next, all, (other) => claimStands(site.id, other)) : null;

        if (refusal) throw new GalleyError("conflict", refusal);
        return next;
      });
    },

    async cancel(site, scheduleId) {
      requireLevel("publish");
      await ready(site);
      const existing = await store.get(site.id, scheduleId);

      if (!existing) throw missing();
      if (existing.touchesSiteSettings || existing.files.some((file) => isSiteSettingsPath(file.path))) {
        requireSiteSettings();
      }
      return change(site.id, scheduleId, (current) => {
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
    },

    async runNow(site, scheduleId, runOptions) {
      requireLevel("publish");
      await ready(site);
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

      await ready(site);
      // A release a stopped process left publishing is settled on the next tick, not only when a server starts.
      const results: ScheduledRelease[] = await settleOrphans(site.id, site);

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

          if (site) await ready(site);
          failed.push(...(await settleOrphans(siteId, site)).filter((item) => item.state === "failed"));
        } catch (error) {
          log(`scheduled releases of ${siteId} couldn't be checked: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return failed;
    },

    setupWorkflow: (site, cron) => setupScheduleWorkflow(site, cron),
  };
}
