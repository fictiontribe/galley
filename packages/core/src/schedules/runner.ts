/**
 * Scheduled publishing engine: seals chosen Proof changes into scheduled
 * releases, which hold their paths so nothing else publishes or discards
 * them, and puts each live from its sealed files at its time, alongside
 * whatever else waits in Proof.
 */
import { randomUUID } from "node:crypto";
import { GalleyError, saidOf } from "../errors";
import { currentCaller, isSiteSettingsPath, requireLevel, requireSiteSettings } from "../install/caller";
import { collectionForPath } from "../content/entries/paths";
import { releasesOf, type ReleaseFiles, type SealedFile } from "../site/releases";
import type { EventBus, SettingsService, SiteRegistry, SiteService, SiteVersionResult } from "../types";
import { versionAuthor } from "../workspace/author";
import type { VersionFile } from "../workspace/commit-version";
import { guardVersionPaths } from "../workspace/policy";
import { fileList } from "../workspace/publish";
import { normalizeFutureSchedule, releaseTime } from "./dates";
import { alreadyScheduled, heldPaths, holdRefusal } from "./held";
import { claimStands, stoppedGoingLive, takingLive, underClaim, type Claimant } from "./claims";
import { createScheduleStore, deletesAFile, EARLIER_PUBLISHING, type ScheduleStore } from "./store";
import type {
  CreateEntryScheduleInput,
  CreateScheduleInput,
  ScheduledFileSnapshot,
  ScheduledRelease,
  ScheduledReleaseState,
  ScheduleWorkflowResult,
  UpdateScheduleInput,
} from "./types";
import { adoptReleases, bytesOf } from "./upgrade";
import { setupScheduleWorkflow } from "./workflow";
import { english, say, type Said } from "../messages/said";
import { inSharedLanguage, speak } from "../messages/language";
import { asWentLive, changedSince, draftOffInWorkingCopy, entryReleaseFiles, idOf, linkedEntries, linkedNotLive, memberChanged, memberUsesHeld, needsDirectPublish, onlyLinkedTogether, pendingPost, publishMessage, refuseFormDeletion, refuseFormInUse, sha256Of, stopsLinking, textOf, usesScheduledDeletion } from "../workflow/publish-entry";
import { parseEntryKey } from "../workflow/types";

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
  /**
   * Schedules one post, as `expect` names its version: its own file, held as
   * any scheduled file is, and the new media its text uses, read again when
   * it fires (workflow/publish-entry.ts). Refused on a site that sends its
   * changes for review.
   */
  createEntry(site: SiteService, input: CreateEntryScheduleInput): Promise<ScheduledRelease>;
  update(site: SiteService, scheduleId: string, input: UpdateScheduleInput): Promise<ScheduledRelease>;
  /**
   * Unschedule: lets the release's paths go, and writes no file but those
   * an upgrade left out of the working copy (outOfProof), which it puts back
   * in Proof. Refused, changing nothing, when another change waits in one.
   */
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

function neededBy(post: string, name: string): GalleyError {
  // i18n: Scheduling a release was refused. A page's or post's release set for the same time uses a file this release puts live, but this release also deletes a file, and a release that deletes a file goes after the others at its time. {post} is that page's title, {name} the title of what it uses, such as a form.
  return new GalleyError(
    "conflict",
    say({ id: "oumfbzbg", defaultMessage: "“{post}” goes live at the same time and needs “{name}”, which this release puts live. This release also deletes a file, so it would go after that page. Schedule the deletion on its own." }, { post, name })
  );
}

function needsLater(name: string): GalleyError {
  // i18n: Scheduling one post was refused. It uses something a release set for the same time puts live, but that release also deletes a file, and a release that deletes a file goes after the others at its time. {name} is the title of what the post uses, such as a form.
  return new GalleyError(
    "conflict",
    say({ id: "9tg5g59g", defaultMessage: "This post needs “{name}”, which a release at the same time puts live. That release also deletes a file, so it would go after this post. Schedule the deletion on its own, or this post later." }, { name })
  );
}

function usedUntilThen(name: string, deletion: Pick<ScheduledRelease, "scheduledAt" | "timezone">): GalleyError {
  // i18n: Moving a post's scheduled release to a later time was refused. The post on the live site uses a form until this release goes live, and a release set for before the new time deletes that form. {name} is the form's title, {time} when the deletion goes live (a weekday, date and time with its zone).
  return new GalleyError(
    "conflict",
    say({ id: "hua616di", defaultMessage: "This post uses “{name}” on the live site until this release goes live, and a release at {time} deletes it. Keep this release at {time} or earlier, or move the deletion later." }, { name, time: releaseTime(deletion) })
  );
}

/** A release as the order of its time reads it: its own files, as it holds them, and its post when it has one. */
type Timed = Pick<ScheduledRelease, "id" | "scheduledAt" | "entry"> & { state?: ScheduledRelease["state"]; files: ReadonlyArray<{ path: string; status: string; contentBase64?: string }> };

/** The entries a release's posts link to, read from the files it holds. */
async function linksOfRelease(site: SiteService, release: Timed): Promise<Array<{ path: string; title: string }>> {
  if (release.entry === undefined) return [];
  const links: Array<{ path: string; title: string }> = [];

  for (const file of release.files) {
    if (file.status !== "deleted" && file.contentBase64 !== undefined) links.push(...(await linkedEntries(site, file.path, Buffer.from(file.contentBase64, "base64").toString("utf8"))));
  }
  return links;
}

/**
 * Refuses a release whose time would put a post's release before a file it
 * needs. At the same time a release that deletes a file goes after posts'
 * releases (schedules/store.ts), so a post's release can't need a file that
 * such a release puts live: it would go live without it.
 */
async function refuseOutOfOrder(site: SiteService, release: Timed, all: readonly ScheduledRelease[]): Promise<void> {
  const same = all.filter((other) => other.id !== release.id && other.state === "scheduled" && Date.parse(other.scheduledAt) === Date.parse(release.scheduledAt));
  // Only a file that isn't live yet can be missing when the post goes first.
  const putsLive = (other: Timed) => new Set(deletesAFile(other) ? other.files.filter((file) => file.status === "added").map((file) => file.path) : []);
  const mine = putsLive(release);

  for (const post of mine.size > 0 ? same : []) {
    if (post.entry === undefined || deletesAFile(post)) continue;
    const link = (await linksOfRelease(site, post)).find((candidate) => mine.has(candidate.path));

    if (link) throw neededBy(post.entry.title, link.title);
  }
  if (release.entry === undefined || deletesAFile(release)) return;
  const links = await linksOfRelease(site, release);

  for (const other of same) {
    const theirs = putsLive(other);
    const link = links.find((candidate) => theirs.has(candidate.path));

    if (link) throw needsLater(link.title);
  }
}

/**
 * At its time, a release that deletes a form fails while a page live on the
 * site still uses the form. Releases at the same time that go before it are
 * live by then. One that was to stop the page using it may have been
 * unscheduled, or have failed.
 */
async function refuseUsedForms(site: SiteService, release: ScheduledRelease): Promise<void> {
  const deleted = release.files.filter((file) => file.status === "deleted");

  if (deleted.length === 0) return;
  const model = await site.model();
  const forms = deleted.flatMap((file) => {
    const collection = collectionForPath(model, file.path);

    return collection?.kind === "entries" && collection.kit === "forms" ? [{ collection, path: file.path }] : [];
  });

  if (forms.length === 0) return;
  const changes = await site.changes();

  for (const form of forms) await refuseFormInUse(site, model, changes, form.collection, form.path);
}

/**
 * A new schedule's checks for a release moved to another time: a form's
 * deletion before the pages stop using it, either way round, and the order
 * of its time.
 */
async function refuseAtTime(site: SiteService, release: ScheduledRelease, all: readonly ScheduledRelease[]): Promise<void> {
  const model = await site.model();
  const isForm = (path: string) => {
    const collection = collectionForPath(model, path);

    return collection?.kind === "entries" && collection.kit === "forms" ? collection : null;
  };
  const deleted = release.files.filter((file) => file.status === "deleted");

  if (deleted.some((file) => isForm(file.path))) {
    const changes = await site.changes();

    for (const file of deleted) {
      const collection = isForm(file.path);

      if (collection) await refuseFormDeletion(site, model, changes, collection, file.path, { action: "schedule", at: release.scheduledAt });
    }
  }
  // A post's release that takes a form away from its post can't go after the form's deletion. At the same time it goes first.
  const before = release.entry === undefined ? [] : all.filter((other) => other.id !== release.id && other.state === "scheduled" && Date.parse(other.scheduledAt) < Date.parse(release.scheduledAt));

  for (const deletion of before) {
    for (const form of deletion.files.filter((file) => file.status === "deleted" && isForm(file.path))) {
      for (const file of release.files) {
        // What the release puts at the file's path: nothing for its deletion.
        const text = file.status === "deleted" ? null : file.contentBase64 === undefined ? undefined : Buffer.from(file.contentBase64, "base64").toString("utf8");
        const name = text === undefined ? null : await stopsLinking(site, model, file.path, text, form.path);

        if (name !== null) throw usedUntilThen(name, deletion);
      }
    }
  }
  await refuseOutOfOrder(site, release, all);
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

/**
 * Why a release's version wasn't put live: the published files at `paths`
 * aren't the ones it was scheduled on. Said without "published again", as
 * the release before it may have been unscheduled instead.
 */
function notScheduledOn(paths: string[]): Said {
  // i18n: Why a scheduled release wasn't published: the live version of some of its files isn't the one the release was made from (they were published again, or a release it was scheduled after was unscheduled). {files} is up to three file names, comma-separated.
  return say(
    {
      id: "u2hga4ht",
      defaultMessage:
        "{count, plural, =1 {The published {files} isn't the one this release was scheduled on, so publishing it would write over what's live now. Nothing was published.} other {The published files aren't the ones this release was scheduled on ({files}), so publishing it would write over what's live now. Nothing was published.}}",
    },
    { count: paths.length, files: fileList(paths) }
  );
}

/** Why a release's copy of `path` can't be put back yet: `holder`, due before it, has the file. */
function heldByAnother(path: string, holder: Pick<ScheduledRelease, "message" | "scheduledAt" | "timezone">): Said {
  // i18n: Refusal to unschedule a scheduled release saved by an earlier version of the app: its copy of a file can't be put back in Proof while another release, still to go live, has that file. {file} is a file name, {note} that release's name, {time} when it goes live (a weekday, date and time with its zone). Unschedule is the button that was pressed.
  return say(
    { id: "q3bmv7hz", defaultMessage: "{file} is in “{note}”, scheduled for {time}, so this release's copy of it can't be put back yet. Unschedule or publish that release first." },
    { file: path.slice(path.lastIndexOf("/") + 1), note: holder.message, time: releaseTime(holder) }
  );
}

/** Why Unschedule was refused: other changes wait in the files at `paths`, where the release's own copy would be put back. */
function otherChangesWaiting(paths: string[]): Said {
  // i18n: Refusal to unschedule a scheduled release saved by an earlier version of the app: its copy of some files isn't in Proof, and can't be put back there, as other changes to those files wait there. {files} is up to three file names, comma-separated. Proof is the screen of changes waiting to be published. Unschedule is the button that was pressed.
  return say(
    {
      id: "zne7p3f5",
      defaultMessage:
        "{count, plural, =1 {{files} has other changes waiting in Proof, so this release's copy of it can't be put back there. Publish or discard those changes, then unschedule again.} other {{files} have other changes waiting in Proof, so this release's copies of them can't be put back there. Publish or discard those changes, then unschedule again.}}",
    },
    { count: paths.length, files: fileList(paths) }
  );
}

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

  /**
   * Takes up what earlier versions left for the site (schedules/upgrade.ts),
   * before anything that writes to its releases: on every touch, as an
   * earlier version running beside this one may save a list again. One that
   * finds the old place closed costs one look at the disk; `everything`
   * looks over it anyway, as a server's start does. Read only, releases are
   * used as they are.
   */
  async function ready(site: SiteService, everything = false): Promise<void> {
    for (const release of await adoptReleases(site, store, log, everything)) options.events?.emit({ type: "schedules.updated", siteId: site.id, releaseId: release.id, state: release.state });
  }

  /** Writes a release's change under the store's lock and announces its state. Every change of state goes through here. */
  async function change<T extends ScheduledRelease | null>(siteId: string, scheduleId: string, next: (current: ScheduledRelease | null, all: readonly ScheduledRelease[]) => T): Promise<T> {
    const written = await store.update(siteId, scheduleId, next);

    if (written) options.events?.emit({ type: "schedules.updated", siteId, releaseId: written.id, state: written.state });
    return written;
  }

  /**
   * The release as it is now, with `patch` over it, while it is still
   * publishing under this run's `claim`. Out of publishing, no process is
   * taking it live. One settled meanwhile (by another process that took the
   * run for one a stop left, and maybe unscheduled or rescheduled since) is
   * written nothing, and comes back as it is.
   */
  async function settle(siteId: string, scheduleId: string, claim: Claimant, patch: Partial<ScheduledRelease>): Promise<ScheduledRelease> {
    const written = await change(siteId, scheduleId, (current) => {
      if (!current) throw missing();
      if (!underClaim(current, claim)) return null;
      const next = { ...current, ...patch };

      return next.state === "publishing" ? next : { ...next, claimedBy: undefined };
    });
    const stored = written ?? (await store.get(siteId, scheduleId));

    if (!stored) throw missing();
    return stored;
  }

  /**
   * Puts back in the working copy each file of `release` an upgrade left out
   * of it (outOfProof) and not there yet, so unscheduling it loses none. The
   * working file must still be what the release was made on (its base: for
   * one chained on a release unscheduled since, that one's copy) or the
   * published one. Throws, writing nothing, when another change waits in one,
   * or while a release due before it still has one: one waiting or going
   * live, whose copy is there, or one failed with its own copy still to put
   * back. A release due after it never blocks it: this one's copy is what
   * that one goes on top of.
   */
  async function putBackLeftOut(release: ScheduledRelease, files: ReleaseFiles): Promise<void> {
    const left = release.files.filter((file) => file.outOfProof);
    const { head, working } = await files.ids(left.map((file) => file.path));
    const now = (file: ScheduledFileSnapshot) => working.get(file.path) ?? null;
    const owed = left.filter((file) => now(file) !== file.sealed);
    const all = await store.list(release.siteId);
    // Due first, ties in the order they are kept, as heldPaths takes them.
    const place = (other: ScheduledRelease) => [Date.parse(other.scheduledAt), all.findIndex((one) => one.id === other.id)] as const;
    const [at, index] = place(release);
    const before = all.filter((other) => {
      const [otherAt, otherIndex] = place(other);

      return other.id !== release.id && (otherAt < at || (otherAt === at && otherIndex < index));
    });
    const held = heldPaths(before, claimStands);
    const stillOwing = (path: string) => before.find((other) => other.state === "failed" && other.failedStep !== "deploy" && other.files.some((file) => file.path === path && file.outOfProof));

    for (const file of owed) {
      const holder = held.get(file.path) ?? stillOwing(file.path);

      if (holder) throw new GalleyError("conflict", heldByAnother(file.path, holder));
    }
    const blocked = owed.filter((file) => now(file) !== file.base && now(file) !== (head.get(file.path) ?? null));

    if (blocked.length > 0) throw new GalleyError("conflict", otherChangesWaiting(blocked.map((file) => file.path)));
    for (const file of owed) await files.putBack(file.path, bytesOf(file));
  }

  /** Deploys a release whose changes are published. They stay published whatever the deploy does. */
  async function deploy(site: SiteService, scheduleId: string, claim: Claimant, retry: boolean): Promise<ScheduledRelease> {
    let deployed: { url?: string } | void;

    try {
      deployed = await options.deploySite?.(site, { retry });
    } catch (error) {
      return settle(site.id, scheduleId, claim, { state: "failed", failedStep: "deploy", error: sentenceOf(error) });
    }
    return settle(site.id, scheduleId, claim, { state: "published", error: undefined, detail: undefined, failedStep: undefined, ...(deployed?.url ? { deployUrl: deployed.url } : {}) });
  }

  /**
   * Claims the release for this process (to publishing, only when `mayRun`
   * still says so of it as it is now; null otherwise) and takes it live.
   * The claim stands while this runs, so nothing settles it as an orphan,
   * and every write after it is made only while the claim is still this
   * run's. Should this throw, the release is recorded failed where the store
   * lets it be. When another release holds one of its paths, `held` says
   * what happens: Publish now and Try again throw, a due release fails.
   */
  async function execute(site: SiteService, scheduleId: string, mayRun: (current: ScheduledRelease) => boolean, held: "throw" | "fail", runOptions?: ScheduleRunOptions): Promise<ScheduledRelease | null> {
    return takingLive(store, site.id, scheduleId, async (claim) => {
      const schedule = await change(site.id, scheduleId, (current, all) => {
        if (!current || !mayRun(current)) return null;
        // Only deployed again, it publishes no file.
        const refusal = current.failedStep === "deploy" ? null : holdRefusal(current, all, claimStands);

        if (refusal && held === "throw") throw new GalleyError("conflict", refusal);
        if (refusal) return { ...current, state: "failed" as const, failedStep: "publish" as const, error: speak(refusal), detail: undefined };
        // The last failure goes; its step stays, for a release only to be deployed again.
        return { ...current, state: "publishing" as const, claimedBy: claim, error: undefined, detail: undefined };
      });

      if (schedule?.state !== "publishing") return schedule;
      try {
        return await takeLive(site, schedule, claim, runOptions);
      } catch (error) {
        // Should this fail too, the claim ends with this run, and the next tick settles the release.
        await change(site.id, schedule.id, (current) =>
          current && underClaim(current, claim) ? { ...current, state: "failed" as const, failedStep: current.commit ? ("deploy" as const) : ("publish" as const), error: sentenceOf(error), claimedBy: undefined } : null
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
    const orphaned = (release: ScheduledRelease | null) => release?.state === "publishing" && !claimStands(release);
    const settled: ScheduledRelease[] = [];

    for (const item of (await store.list(siteId)).filter(orphaned)) {
      // A publish that went through just before the stop, its version not noted yet. A post went live with its draft field off.
      const going = item.entry && site ? await Promise.all(item.files.map((file) => asWentLive(site, file))).catch(() => item.files) : item.files;
      const live = !item.commit && site ? await releasesOf(site).live(going).catch(() => null) : null;

      // A stop after the branch moved may have left the index behind. Set before it is recorded, so a stop here leaves it to the next tick.
      if (live && site) {
        const problem = await releasesOf(site)
          .indexAtHead(item.files.map((file) => file.path))
          .catch((error: unknown) => (error instanceof Error ? error.message : String(error)));

        if (problem) log(`${item.id}'s files in the index couldn't be set to the published version: ${problem}`);
      }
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
          error: speak(stoppedGoingLive()),
        };
      });

      if (done) settled.push(done);
    }
    return settled;
  }

  /** Takes a claimed release live from its sealed files. One whose deploy failed after its publish is only deployed again. */
  async function takeLive(site: SiteService, schedule: ScheduledRelease, claim: Claimant, runOptions?: ScheduleRunOptions): Promise<ScheduledRelease> {
    if (schedule.failedStep === "deploy") return deploy(site, schedule.id, claim, true);
    const guard = runOptions?.canPublish ?? options.canPublishSchedule;
    let result: SiteVersionResult;

    try {
      const verdict = guard ? await guard(schedule) : true;

      if (verdict !== true) {
        const refusal = typeof verdict === "string" && verdict.trim() ? verdict.trim() : "The account that scheduled this release no longer has permission to publish it.";

        return settle(site.id, schedule.id, claim, { state: "failed", failedStep: "publish", error: refusal });
      }
      const files = versionOf(schedule);

      if (!files) return settle(site.id, schedule.id, claim, { state: "failed", failedStep: "publish", error: speak(CANT_RUN) });
      await refuseUsedForms(site, schedule);
      result = await site.publishVersion({
        files: schedule.entry ? await entryReleaseFiles(site, schedule.entry, files, schedule.together) : files,
        message: schedule.message,
        author: schedule.author,
        release: schedule.id,
        ...(schedule.entry ? { entry: schedule.entry.path } : {}),
        ...(schedule.entry && schedule.together?.length ? { together: schedule.together.map((item) => item.path) } : {}),
      });
    } catch (error) {
      return settle(site.id, schedule.id, claim, { state: "failed", failedStep: "publish", error: sentenceOf(error), ...(error instanceof GalleyError && error.detail ? { detail: error.detail } : {}) });
    }
    if (!result.ok) {
      const error = result.reason === "moved" && result.inTheWay?.length ? speak(notScheduledOn(result.inTheWay)) : result.sentence;

      return settle(site.id, schedule.id, claim, { state: "failed", failedStep: "publish", error, ...(result.detail ? { detail: result.detail } : {}) });
    }
    if (result.detail) log(`${schedule.id} went live as ${result.commit}: ${result.detail}`);
    // Its posts went live with their draft fields off. Turned off where they wait too, they aren't offered to be put back to draft; this can't fail the release.
    if (schedule.entry && !result.sentForReview) {
      for (const post of [schedule.entry, ...(schedule.together ?? [])]) await draftOffInWorkingCopy(site, post.path).catch(() => undefined);
    }
    return wentLive(site, schedule, claim, result);
  }

  /** Records the release published as `result` says, then deploys it when it is to be deployed. */
  async function wentLive(site: SiteService, schedule: ScheduledRelease, claim: Claimant, result: Extract<SiteVersionResult, { ok: true }>): Promise<ScheduledRelease> {
    const published = { publishedAt: now().toISOString(), commit: result.commit, ...(result.pullRequestUrl ? { pullRequestUrl: result.pullRequestUrl } : {}) };

    // Sent for review, nothing is live until someone merges it on the code host, and the site deploys from there.
    if (!schedule.deployAfterPublish || !options.deploySite || result.sentForReview) return settle(site.id, schedule.id, claim, { ...published, state: "published", error: undefined, detail: undefined, failedStep: undefined });
    // Kept before the deploy: should this process stop during it, the release is known to be published.
    const recorded = await settle(site.id, schedule.id, claim, published);

    if (!underClaim(recorded, claim)) return recorded;
    // Unchanged: its files were live already, so this run published nothing and the site's own deploy after a publish didn't start.
    return deploy(site, schedule.id, claim, result.unchanged);
  }

  return {
    list: (site) => store.list(site.id),

    async create(site, input) {
      requireLevel("publish");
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
      await refuseOutOfOrder(site, { id: "", scheduledAt: checkedTime.iso, files: selected }, await store.list(site.id));
      const author = await versionAuthor(site, options.settings);
      const caller = currentCaller();
      const id = `sched-${randomUUID().slice(0, 8)}`;
      const summaries = new Map(selected.map((file) => [file.path, file.summary]));

      // Sealed and saved in one hold of the save lock: from then on, publish and discard leave these paths alone.
      return releasesOf(site).seal(paths, (sealed) =>
        change(site.id, id, (_, all) => {
          // A file published since Proof was read has nothing left to schedule.
          const files = sealed.filter((file) => file.sealed !== file.base);

          if (files.length === 0) throw nothingSelected();
          const only = files.length === 1 ? files[0]! : null;
          const release: ScheduledRelease = {
            id,
            siteId: site.id,
            createdAt: now().toISOString(),
            scheduledAt: checkedTime.iso,
            ...(input.timezone?.trim() ? { timezone: input.timezone.trim() } : {}),
            message: input.message?.trim() || inSharedLanguage(() => (only ? summaries.get(only.path) || speak(updateOne(only.path)) : speak(scheduledUpdate(files.length)))),
            author,
            ...(caller?.accountId ? { createdByAccountId: caller.accountId } : {}),
            ...(files.some((file) => isSiteSettingsPath(file.path)) ? { touchesSiteSettings: true } : {}),
            deployAfterPublish: input.deployAfterPublish ?? Boolean(model.deploy?.autoDeploy ?? model.deploy),
            state: "scheduled",
            files: files.map((file) => snapshotOf(file, summaries.get(file.path))),
          };
          const refusal = holdRefusal(release, all, claimStands);

          if (refusal) throw new GalleyError("conflict", refusal);
          return release;
        })
      );
    },

    async createEntry(site, input) {
      requireLevel("publish");
      const checkedTime = normalizeFutureSchedule(input.scheduledAt, now());

      if (!checkedTime.ok) throw new GalleyError("invalid", checkedTime.message);
      // The post, then the new posts it links to that go live with it.
      const wanted = [{ entry: input.entry, expect: input.expect }, ...(input.together ?? [])].map((item) => ({ entry: parseEntryKey(item.entry), expect: item.expect }));
      const keys = wanted.map((item) => item.entry);

      if (keys.some((key) => key === null) || new Set(keys).size !== keys.length) throw nothingSelected();
      await ready(site);
      const model = await site.model();

      // A pull request has no time of its own to go live: it goes live when someone merges it.
      if (model.publish.mode === "pull-request") throw needsDirectPublish();
      const own = await inSharedLanguage(() => pendingPost(site, wanted[0]!.entry!));

      // Whether each post sent along may go with it, before anything about that post: a refusal names the real cause.
      if (wanted.length > 1) {
        const linked = new Set<string>((await linkedNotLive(site, wanted[0]!.entry!)).map((link) => link.entry));

        if (wanted.slice(1).some((item) => !linked.has(item.entry!))) throw onlyLinkedTogether();
      }
      const posts = [own, ...(await inSharedLanguage(() => Promise.all(wanted.slice(1).map((item) => pendingPost(site, item.entry!)))))];

      for (const [index, post] of posts.entries()) {
        // Its release would go live without a file another release holds.
        const deletion = post.held.find((file) => file.deleted);

        if (index > 0 && post.held.length > 0) throw memberUsesHeld(post.title, post.held, "schedule");
        if (deletion) throw usesScheduledDeletion(deletion);
        if (post.held[0]) throw new GalleyError("conflict", alreadyScheduled(post.held[0].path, post.held[0]));
      }
      const paths = [...new Set(posts.flatMap((post) => post.paths))];

      guardVersionPaths(paths, model.writable);
      const files = await Promise.all(
        posts.map(async (post) => {
          const text = await textOf(site, post.paths[0]!);

          return text === null ? { path: post.paths[0]!, status: "deleted" } : { path: post.paths[0]!, status: "modified", contentBase64: Buffer.from(text).toString("base64") };
        })
      );

      await refuseOutOfOrder(site, { id: "", scheduledAt: checkedTime.iso, entry: { path: posts[0]!.paths[0]!, title: posts[0]!.title, version: wanted[0]!.expect, media: [] }, files }, await store.list(site.id));
      const author = await versionAuthor(site, options.settings);
      const caller = currentCaller();
      const id = `sched-${randomUUID().slice(0, 8)}`;

      return releasesOf(site).seal(paths, async (sealed) => {
        const byPath = new Map(sealed.map((file) => [file.path, file]));
        // Each post's own file first, then the new media its text uses: the files its version is of.
        const filesOf = (post: (typeof posts)[number]) => post.paths.flatMap((path) => byPath.get(path) ?? []);

        for (const [index, post] of posts.entries()) {
          const expect = wanted[index]!.expect;

          if (idOf(filesOf(post)) !== expect) throw index === 0 ? await changedSince(site, expect, filesOf(post)) : memberChanged(post.title);
        }
        return change(site.id, id, (_, all) => {
          const own = posts.map((post) => byPath.get(post.paths[0]!));

          if (own.some((file) => !file || file.sealed === file.base)) throw nothingSelected();
          const entryOf = (post: (typeof posts)[number], index: number) => {
            const [, ...media] = filesOf(post);

            return { path: post.paths[0]!, title: post.title, version: wanted[index]!.expect, media: media.flatMap((item) => (item.bytes ? [{ path: item.path, sha256: sha256Of(item.bytes) }] : [])) };
          };
          const release: ScheduledRelease = {
            id,
            siteId: site.id,
            createdAt: now().toISOString(),
            scheduledAt: checkedTime.iso,
            ...(input.timezone?.trim() ? { timezone: input.timezone.trim() } : {}),
            message: input.message?.trim() || publishMessage(posts.map((post) => post.title).join("”, “")),
            author,
            ...(caller?.accountId ? { createdByAccountId: caller.accountId } : {}),
            deployAfterPublish: input.deployAfterPublish ?? Boolean(model.deploy?.autoDeploy ?? model.deploy),
            state: "scheduled",
            files: posts.map((post, index) => snapshotOf(own[index]!, post.summary)),
            entry: entryOf(posts[0]!, 0),
            ...(posts.length > 1 ? { together: posts.slice(1).map((post, index) => entryOf(post, index + 1)) } : {}),
          };
          const refusal = holdRefusal(release, all, claimStands);

          if (refusal) throw new GalleyError("conflict", refusal);
          return release;
        });
      });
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
        // Only a release that can move is checked: the others are refused below, as they were.
        if (existing.state === "scheduled" || existing.state === "failed") await refuseAtTime(site, { ...existing, scheduledAt }, await store.list(site.id));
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
        const refusal = current.state === "failed" ? holdRefusal(next, all, claimStands) : null;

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
      const unschedule = () =>
        change(site.id, scheduleId, (current) => {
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

      if (existing.failedStep === "deploy" || !existing.files.some((file) => file.outOfProof)) return unschedule();
      // Put back first, then unscheduled: a stop between the two leaves a release that, unscheduled again, finds its files there.
      return releasesOf(site).files(async (files) => {
        const current = await store.get(site.id, scheduleId);

        if ((current?.state === "scheduled" || current?.state === "failed") && current.failedStep !== "deploy") await putBackLeftOut(current, files);
        return unschedule();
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

      try {
        await ready(site);
      } catch (error) {
        // Left to an earlier version still taking a release live here, until it is done or 15 minutes after its last save (store.ts).
        if (!(error instanceof GalleyError && error.says(EARLIER_PUBLISHING))) throw error;
        log(`${site.id}'s scheduled releases wait: an earlier version is still publishing one of them`);
        return [];
      }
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

          if (site) await ready(site, true);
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
