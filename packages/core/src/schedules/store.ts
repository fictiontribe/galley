/**
 * Scheduled releases, one file a site: `<galleyHome>/schedules/<siteId>.json`,
 * written whole (temp file + rename, 0o600) so a reader never sees half of one.
 *
 * Every read and every change runs under the site's lock: a keyed lock in this
 * process, and `<siteId>.lock` beside the file across processes (a server and
 * `galley schedule --run-due`). The lock file is made with `wx` and held only
 * while the file is read and written. One whose process is gone from this
 * machine, or that is older than a read and a write could take, was left by a
 * process that stopped half-way, and is taken over (one that can't be read, by
 * its age alone). A change that can't take the lock in time is refused.
 *
 * A file that isn't a list of releases is set aside as
 * `<siteId>.json.unreadable-<time>` and never written over. One that can't be
 * opened (a permission or disk problem), or is from a newer version, is
 * refused and left where it is. One an earlier version saved is read as it
 * is, and only `upgrade` writes over it (schedules/upgrade.ts).
 *
 * What the releases hold (`holds`) is read without the lock: a write replaces
 * the file whole, so a reader sees the one before or the one after. It is
 * read again only once the file has changed.
 */
import { randomUUID } from "node:crypto";
import { link, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { z } from "zod";
import { PRODUCT } from "../brand";
import { GalleyError } from "../errors";
import { alive } from "../install/lock";
import { say } from "../messages/said";
import { createKeyedLock } from "../site/util";
import { heldPaths, type Claimant, type HoldingRelease } from "./held";
import type { ScheduledRelease } from "./types";

const SAFE_SITE_ID = /^[A-Za-z0-9._-]{1,128}$/;
/** Version 1 kept no file ids, and took a scheduled file out of the working copy until its time. */
const VERSION = 2;
const HOLD_STALE_MS = 10_000;
const HOLD_WAIT_MS = 30_000;

const releaseFields = {
  id: z.string(),
  siteId: z.string(),
  createdAt: z.string(),
  scheduledAt: z.string(),
  timezone: z.string().optional(),
  message: z.string(),
  author: z.object({ name: z.string(), email: z.string() }),
  createdByAccountId: z.string().optional(),
  touchesSiteSettings: z.boolean().optional(),
  deployAfterPublish: z.boolean(),
  state: z.enum(["scheduled", "publishing", "published", "failed", "cancelled"]),
  failedStep: z.enum(["publish", "deploy"]).optional(),
  files: z.array(
    z.object({
      path: z.string(),
      status: z.enum(["added", "modified", "deleted"]),
      summary: z.string().optional(),
      contentBase64: z.string().optional(),
      base: z.string().nullable().optional(),
      sealed: z.string().nullable().optional(),
    })
  ),
  publishedAt: z.string().optional(),
  commit: z.string().optional(),
  pullRequestUrl: z.string().optional(),
  deployUrl: z.string().optional(),
  error: z.string().optional(),
  detail: z.string().optional(),
  claimedBy: z.object({ pid: z.number(), hostname: z.string(), instance: z.string() }).optional(),
} satisfies Record<keyof ScheduledRelease, z.ZodType>;
const StoredFile = z.object({ version: z.union([z.literal(1), z.literal(VERSION)]), schedules: z.array(z.object(releaseFields) satisfies z.ZodType<ScheduledRelease>) });
const Versioned = z.object({ version: z.number() });

/** A site's releases as read: `upgraded` false for a file an earlier version saved. */
interface Stored {
  upgraded: boolean;
  releases: ScheduledRelease[];
}
const Holder = z.object({ pid: z.number(), hostname: z.string() });

export interface ScheduleStoreOptions {
  /** How long a read or change waits for another's hold on a site's releases before it is refused. Default 30 s. */
  waitMs?: number;
}

export interface ScheduleStore {
  list(siteId: string): Promise<ScheduledRelease[]>;
  listAllSiteIds(): Promise<string[]>;
  get(siteId: string, scheduleId: string): Promise<ScheduledRelease | null>;
  /**
   * Hands `change` the release as it is now (null when there is none) and
   * every release of the site, and writes what it returns, all under the
   * site's lock, so a change made meanwhile is never lost. Null writes
   * nothing; `change` throws to refuse. Returns what `change` returned.
   * `change` is synchronous: nothing else is waited for while the lock is
   * held, so the site's save lock, when it is held too, is always taken first.
   */
  update<T extends ScheduledRelease | null>(siteId: string, scheduleId: string, change: (current: ScheduledRelease | null, all: readonly ScheduledRelease[]) => T): Promise<T>;
  /**
   * The site's releases, and whether they are upgraded: false for a file an
   * earlier version saved, which `update` refuses until `upgrade` has written
   * over it.
   */
  stored(siteId: string): Promise<{ upgraded: boolean; releases: ScheduledRelease[] }>;
  /**
   * Writes what `migrate` makes of an earlier version's releases, as this
   * version's, under the site's lock. Does nothing to a file that is
   * upgraded already. `migrate` is synchronous, as `update`'s change is.
   * True when it wrote.
   */
  upgrade(siteId: string, migrate: (releases: readonly ScheduledRelease[]) => ScheduledRelease[]): Promise<boolean>;
  /** The site's scheduled and publishing releases, without their bytes. Read without the lock; throws the store's own sentence when the file can't be read. */
  holds(siteId: string): Promise<readonly HoldingRelease[]>;
}

/** This process's own start, so a later process given the same id (a container started again) isn't taken for it. */
const INSTANCE = randomUUID();

/** This process, as it claims a release to take it live. */
export function thisProcess(): Claimant {
  return { pid: process.pid, hostname: hostname(), instance: INSTANCE };
}

/** Whether the process taking a release live still runs. One on another machine can't be asked, so it counts as running. */
export function claimantAlive(claimant: Claimant): boolean {
  if (claimant.hostname !== hostname()) return true;
  return claimant.pid === process.pid ? claimant.instance === INSTANCE : alive(claimant.pid);
}

/** What holds the site's paths now (SiteDeps.held). */
export function heldIn(store: Pick<ScheduleStore, "holds">, siteId: string): () => Promise<Map<string, HoldingRelease>> {
  return async () => heldPaths(await store.holds(siteId), claimantAlive);
}

function holdingOf(releases: readonly ScheduledRelease[]): HoldingRelease[] {
  return releases
    .filter((release) => release.state === "scheduled" || release.state === "publishing")
    .map((release) => ({
      id: release.id,
      state: release.state,
      scheduledAt: release.scheduledAt,
      ...(release.timezone ? { timezone: release.timezone } : {}),
      ...(release.claimedBy ? { claimedBy: release.claimedBy } : {}),
      files: release.files.map((file) => ({ path: file.path, ...(file.sealed !== undefined ? { sealed: file.sealed } : {}) })),
    }));
}

function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

/** Takes the lock file, waiting while someone else holds it, for at most `waitMs`. Resolves to its release. */
async function hold(file: string, waitMs: number): Promise<() => Promise<void>> {
  const mine = `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: randomUUID() })}\n`;
  const ours = async () => (await readFile(file, "utf8").catch(() => null)) === mine;
  const deadline = Date.now() + waitMs;

  for (;;) {
    try {
      await writeFile(file, mine, { flag: "wx", mode: 0o600 });
      return async () => {
        if (await ours()) await rm(file, { force: true });
      };
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
    }
    await dropIfStale(file);
    if (Date.now() >= deadline) {
      // i18n: When a site's scheduled releases are being read or changed by another part of the app for too long.
      throw new GalleyError("busy", say({ id: "hkkdzj9y", defaultMessage: "This site's scheduled releases are busy right now. Nothing was changed. Try again in a moment." }));
    }
    await pause(5 + Math.random() * 20);
  }
}

async function dropIfStale(file: string): Promise<void> {
  const [text, info] = await Promise.all([readFile(file, "utf8").catch(() => null), stat(file).catch(() => null)]);

  if (info === null) return;
  const holder = text === null ? undefined : Holder.safeParse(jsonOf(text)).data;
  const gone = holder !== undefined && holder.hostname === hostname() && !alive(holder.pid);

  if (!gone && Date.now() - info.mtimeMs < HOLD_STALE_MS) return;
  // Only the hold that was judged stale: another process may have taken it over and made its own since.
  // Moved to a name of this process's own first, so what is looked at again is what goes.
  const aside = `${file}.${randomUUID()}.stale`;

  try {
    await rename(file, aside);
  } catch (error) {
    if (hasCode(error, "ENOENT")) return;
    throw error;
  }
  try {
    const [movedText, moved] = await Promise.all([readFile(aside, "utf8").catch(() => null), stat(aside)]);

    if (movedText === text && moved.ino === info.ino && moved.mtimeMs === info.mtimeMs) return;
    // Another process's own hold: put back, never over one made meanwhile.
    await link(aside, file).catch((error: unknown) => {
      if (!hasCode(error, "EEXIST")) throw error;
    });
  } finally {
    await rm(aside, { force: true });
  }
}

export function createScheduleStore(home?: string, options: ScheduleStoreOptions = {}): ScheduleStore {
  const memory = new Map<string, ScheduledRelease[]>();
  const dir = home ? join(home, "schedules") : null;
  const inProcess = createKeyedLock();

  const filePath = (siteId: string): string | null => (dir && SAFE_SITE_ID.test(siteId) ? join(dir, `${siteId}.json`) : null);

  function locked<T>(siteId: string, work: (file: string | null) => Promise<T>): Promise<T> {
    return inProcess(siteId, async () => {
      const file = filePath(siteId);

      if (!dir || !file) return work(null);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const release = await hold(join(dir, `${siteId}.lock`), options.waitMs ?? HOLD_WAIT_MS);

      try {
        return await work(file);
      } finally {
        await release();
      }
    });
  }

  async function setAside(file: string): Promise<GalleyError> {
    const aside = `${file}.unreadable-${new Date().toISOString().replace(/[:.]/g, "-")}`;

    await rename(file, aside);
    return new GalleyError(
      "internal",
      // i18n: When the saved list of a site's scheduled releases is damaged. {file} is the name it was moved to in the editor's data folder.
      say({ id: "d3artfbe", defaultMessage: "This site's list of scheduled releases couldn't be read, so it was set aside as {file}. Nothing in it was published." }, { file: basename(aside) }),
      aside
    );
  }

  function cantOpen(error: unknown): GalleyError {
    return new GalleyError(
      "internal",
      // i18n: When the saved list of a site's scheduled releases couldn't be opened (a permission or disk problem). It is left as it is.
      say({ id: "b9gc0xmg", defaultMessage: "This site's list of scheduled releases couldn't be opened, so nothing in it was published or changed." }),
      error instanceof Error ? error.message : String(error)
    );
  }

  /** The releases in a file's text; null when it isn't a list of releases. Throws for a newer version's file. */
  function parse(text: string, file: string): Stored | null {
    const raw = jsonOf(text);
    const version = Versioned.safeParse(raw).data?.version;

    if (version !== undefined && version > VERSION) {
      throw new GalleyError(
        "conflict",
        // i18n: When a site's scheduled releases were saved by a newer version of the app than the one running. {product} is the app's name.
        say({ id: "d5xy2fkp", defaultMessage: "This site's scheduled releases were saved by a newer version of {product}. Update {product} to use them. Nothing was published or changed." }, { product: PRODUCT.name }),
        file
      );
    }
    const stored = StoredFile.safeParse(raw).data;

    return stored ? { upgraded: stored.version === VERSION, releases: stored.schedules } : null;
  }

  async function read(siteId: string, file: string | null): Promise<Stored> {
    if (!file) return { upgraded: true, releases: [...(memory.get(siteId) ?? [])] };
    let text: string;

    try {
      text = await readFile(file, "utf8");
    } catch (error) {
      if (hasCode(error, "ENOENT")) return { upgraded: true, releases: [] };
      throw cantOpen(error);
    }
    const stored = parse(text, file);

    if (!stored) throw await setAside(file);
    return stored;
  }

  /** What each site's file held when last read for `holds`, by the file it was read from. */
  const seen = new Map<string, { file: string; holds: readonly HoldingRelease[] }>();

  async function holds(siteId: string): Promise<readonly HoldingRelease[]> {
    const file = filePath(siteId);

    if (!file) return holdingOf(memory.get(siteId) ?? []);
    let handle: Awaited<ReturnType<typeof open>>;

    try {
      handle = await open(file, "r");
    } catch (error) {
      if (hasCode(error, "ENOENT")) return [];
      throw cantOpen(error);
    }
    try {
      // Read from the file that was opened, so what is kept is what its stat describes.
      const info = await handle.stat().catch((error: unknown) => {
        throw cantOpen(error);
      });
      const which = `${info.ino}:${info.size}:${info.mtimeMs}`;
      const known = seen.get(siteId);

      if (known?.file === which) return known.holds;
      const text = await handle.readFile("utf8").catch((error: unknown) => {
        throw cantOpen(error);
      });
      const releases = parse(text, file)?.releases;

      if (!releases) {
        // i18n: When the saved list of a site's scheduled releases is damaged, said where scheduled changes are listed. It is set aside the next time the list is opened.
        throw new GalleyError("internal", say({ id: "ehssgg6e", defaultMessage: "This site's list of scheduled releases couldn't be read, so nothing in it was published or changed." }), file);
      }
      const holding = holdingOf(releases);

      seen.set(siteId, { file: which, holds: holding });
      return holding;
    } finally {
      await handle.close();
    }
  }

  async function write(siteId: string, file: string | null, schedules: ScheduledRelease[]): Promise<void> {
    const ordered = [...schedules].sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));

    if (!dir || !file) {
      memory.set(siteId, ordered);
      return;
    }
    const tmp = join(dir, `.${siteId}-${randomUUID()}.tmp`);

    await writeFile(tmp, `${JSON.stringify({ version: VERSION, schedules: ordered }, null, 2)}\n`, { mode: 0o600 });
    await rename(tmp, file);
  }

  return {
    list: (siteId) => locked(siteId, async (file) => (await read(siteId, file)).releases),
    async listAllSiteIds() {
      if (!dir) return [...memory.keys()];
      try {
        const names = await readdir(dir);

        return names
          .filter((name) => name.endsWith(".json") && !name.startsWith("."))
          .map((name) => name.slice(0, -5))
          .filter((id) => SAFE_SITE_ID.test(id));
      } catch {
        return [];
      }
    },
    get: (siteId, scheduleId) => locked(siteId, async (file) => (await read(siteId, file)).releases.find((item) => item.id === scheduleId) ?? null),
    update: (siteId, scheduleId, change) =>
      locked(siteId, async (file) => {
        const { upgraded, releases: list } = await read(siteId, file);

        // Written over before it is upgraded, an earlier version's file would pass for this version's with no file ids in it.
        if (!upgraded) {
          // i18n: An internal error: a change to a site's scheduled releases was asked for before the list an earlier version of the app saved was brought up to date.
          throw new GalleyError("internal", say({ id: "mbk35bof", defaultMessage: "This site's scheduled releases were saved by an earlier version and haven't been brought up to date yet, so nothing was changed. Try again." }), file ?? undefined);
        }
        const next = change(list.find((item) => item.id === scheduleId) ?? null, list);

        if (next !== null) await write(siteId, file, [...list.filter((item) => item.id !== scheduleId), next]);
        return next;
      }),
    stored: (siteId) => locked(siteId, (file) => read(siteId, file)),
    upgrade: (siteId, migrate) =>
      locked(siteId, async (file) => {
        const { upgraded, releases } = await read(siteId, file);

        if (upgraded) return false;
        await write(siteId, file, migrate(releases));
        return true;
      }),
    holds,
  };
}
