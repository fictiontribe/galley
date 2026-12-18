/**
 * Scheduled releases, one list a site, kept beside the site's other state in
 * `<galleyHome>/state/<siteId>/releases.json`, written whole (temp file and
 * rename, 0600 in 0700 folders) so a reader never sees half of one.
 *
 * Every read and every change runs under the site's lock: a keyed lock in this
 * process, and `releases.lock` beside the list across processes (a server and
 * `galley schedule --run-due`), held as site/file-hold.ts describes. A change
 * that can't take the lock in time is refused. Each rename, and the folder and
 * note made in the old place, first checks that the lock is still this
 * call's, so one that stalled long enough to lose it changes nothing more.
 *
 * A list that isn't one is set aside as
 * `releases.json.unreadable-<time>-<random>` and never written over. One that
 * can't be opened (a permission or disk problem), or is from a newer version,
 * is refused and left where it is.
 *
 * Galley 0.5.3 and earlier kept the list in
 * `<galleyHome>/schedules/<siteId>.json`, never read its version, and took
 * live whatever was due there, writing its stored copies of files over newer
 * ones. So `adopt` closes that old place to them. It moves a list found there
 * aside, as `<siteId>.json.moving-<time>-<try>-<random>`, and makes a folder
 * with a note (`README.txt`) in its place, where an earlier version reads an
 * empty list and can't save one. It removes the temp files an earlier
 * version's saves left beside it for the site. Then it takes up the releases
 * moved aside in this version's shape (schedules/upgrade.ts decides them),
 * keeping this list's record of a release in both unless the other went
 * further (`further`), and deletes the moved copies, which hold the
 * releases' files. Each step can run again, so a stop
 * part way is picked up by the next `adopt`. The note is written last:
 * finding it is all a touch costs (`adopted`). A list in the old place with
 * a release going live, saved in the last 15 minutes, is left there and the
 * change refused: the earlier version may still be taking it live, and its
 * last save, refused, would put its copies of the files from before the
 * release back in the working copy.
 *
 * Reads take up nothing and leave what earlier versions left as it is (the
 * lock makes the site's state folder, and a damaged list is set aside, as on
 * any call). `list` and `get` also show the releases of a list still in the
 * old place or moved aside. For a release in both, this list's record wins,
 * unless it is still waiting where the other went further (`further`). What
 * the releases hold (`holds`) is read without the lock: a write replaces the
 * file whole, so a reader sees the one before or the one after. It is read
 * again only once the file has changed. It counts this list and the lists
 * moved aside and not taken up yet, whose files a stop may have put back
 * before their releases were saved here, but not a list in the old place:
 * version 1 kept those files out of the working copy.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { z } from "zod";
import { PRODUCT } from "../brand";
import { GalleyError } from "../errors";
import { inSharedLanguage, speak } from "../messages/language";
import { say, type Said } from "../messages/said";
import { hold, HOLD_WAIT_MS, type Hold } from "../site/file-hold";
import { createKeyedLock } from "../site/util";
import type { HoldingRelease } from "./held";
import type { ScheduledRelease } from "./types";

/** Site ids are hex digests (siteIdFor). Anything else can't name a folder here, and is kept in memory. */
const SAFE_SITE_ID = /^[A-Za-z0-9_-]{1,128}$/;
/**
 * Version 1 kept no file ids, and took a scheduled file out of the working
 * copy until its time. Version 2 had no release of one post (`entry`, with
 * the posts that go live `together` with it). An app that reads version 2
 * drops those fields, and would put such a release live as a plain one, so
 * lists are saved as version 3, which it refuses. A version 2 list is read
 * as it is, and saved as version 3 at its next change.
 */
const VERSION = 3;
/** The version before this one, whose releases are this version's without `entry` and `together`. */
const PLAIN = 2;
/** The version that moved the list out of the old place, named in the note left there. */
const MOVED_IN = "0.5.4";
/** How many times a list an earlier version saves again is moved aside before the folder is in its place, before the change is refused. */
const MOVE_TRIES = 5;
/** How long after an earlier version saved a list with a release going live that list is left in the old place: it may still be taking the release live. */
const EARLIER_PUBLISH_MS = 15 * 60_000;
/** What an earlier version names the temp file it saves a site's list through: `.<siteId>-<uuid>.tmp`. */
const EARLIER_TEMP = /^\.(.+)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/;

const entryOfRelease = z.object({ path: z.string(), title: z.string(), version: z.string(), media: z.array(z.object({ path: z.string(), sha256: z.string() })) });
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
      outOfProof: z.literal(true).optional(),
    })
  ),
  entry: entryOfRelease.optional(),
  together: z.array(entryOfRelease).optional(),
  publishedAt: z.string().optional(),
  commit: z.string().optional(),
  pullRequestUrl: z.string().optional(),
  deployUrl: z.string().optional(),
  error: z.string().optional(),
  detail: z.string().optional(),
  claimedBy: z.object({ id: z.string(), pid: z.number(), hostname: z.string(), space: z.string().nullable(), claimedAt: z.iso.datetime() }).optional(),
} satisfies Record<keyof ScheduledRelease, z.ZodType>;
const StoredFile = z.object({ version: z.union([z.literal(1), z.literal(PLAIN), z.literal(VERSION)]), schedules: z.array(z.object(releaseFields) satisfies z.ZodType<ScheduledRelease>) });
const Versioned = z.object({ version: z.number() });

/** A list as read: the version that saved it, and its releases. */
interface Stored {
  version: 1 | typeof PLAIN | typeof VERSION;
  releases: ScheduledRelease[];
}

/** Whether a list is in this version's shape: one this version or the one before saved. */
function thisShape(stored: Stored | null): stored is Stored & { version: typeof PLAIN | typeof VERSION } {
  return stored !== null && stored.version !== 1;
}

/** Every name the store keeps a site's releases under. */
interface SitePaths {
  dir: string;
  list: string;
  lock: string;
  /** The folder earlier versions kept every site's list in. */
  oldDir: string;
  /** Where an earlier version kept this site's list, and where the folder with the note goes. */
  old: string;
  note: string;
}

/** A site's names, and this call's hold on its lock. */
interface Held extends SitePaths {
  hold: Hold;
}

/** What `adopt` took up: the releases it added to the list, the ids of those this list had already whose record here was kept, and of those whose record here it replaced. */
export interface Adopted {
  added: ScheduledRelease[];
  kept: string[];
  replaced: string[];
}

export interface ScheduleStoreOptions {
  /** How long a read or change waits for another's hold on a site's releases before it is refused. Default 30 s. */
  waitMs?: number;
}

export interface ScheduleStore {
  list(siteId: string): Promise<ScheduledRelease[]>;
  /** The sites with releases: a list here, or one an earlier version left in the old place. */
  listAllSiteIds(): Promise<string[]>;
  get(siteId: string, scheduleId: string): Promise<ScheduledRelease | null>;
  /**
   * Hands `change` the release as it is now (null when there is none) and
   * every release of the site, and writes what it returns, all under the
   * site's lock, so a change made meanwhile is never lost. Null writes
   * nothing; `change` throws to refuse. Returns what `change` returned.
   * `change` is synchronous: nothing else is waited for while the lock is
   * held, so the site's save lock, when it is held too, is always taken first.
   * It sees this list alone: `adopt` first.
   */
  update<T extends ScheduledRelease | null>(siteId: string, scheduleId: string, change: (current: ScheduledRelease | null, all: readonly ScheduledRelease[]) => T): Promise<T>;
  /** Whether earlier versions left nothing to take up: the note is in the old place. One look at the disk. */
  adopted(siteId: string): Promise<boolean>;
  /**
   * Closes the old place to earlier versions and takes up what they left
   * there, as the top of this file says. `decide` gets the releases version
   * 1 saved that this list has none of, once their list is out of the old
   * place, and hands them as this version keeps them to `save`, which writes
   * them into this list under the store's lock. `decide` runs outside that
   * lock, so it may take the site's save lock, put files back, and call
   * `save` inside the same hold: a file put back is held by its release
   * before anything else may publish or discard it. Another take-up may
   * have saved some of them while it waited for that hold, and they may have
   * changed since, so it decides only those `unlisted` still finds missing. Throws, leaving the
   * rest to the next call, when a list can't be read or saved; one moved
   * aside that isn't a list is set aside as
   * `<siteId>.json.unreadable-<time>-<random>`, once. A release in this
   * list too is taken up only where it went further there (`further`).
   */
  adopt(siteId: string, decide: (earlier: ScheduledRelease[], save: (decided: ScheduledRelease[]) => Promise<Adopted>, unlisted: (releases: readonly ScheduledRelease[]) => Promise<ScheduledRelease[]>) => Promise<Adopted>): Promise<Adopted>;
  /** The site's scheduled and publishing releases, without their bytes. Read without the lock; throws the store's own sentence when the file can't be read. */
  holds(siteId: string): Promise<readonly HoldingRelease[]>;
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
      ...(release.commit ? { commit: release.commit } : {}),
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

/** Ignores a file someone else moved or removed first. */
function unlessGone(error: unknown): void {
  if (!hasCode(error, "ENOENT")) throw error;
}

async function exists(file: string): Promise<boolean> {
  return lstat(file).then(
    () => true,
    () => false
  );
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

/** Whether a release deletes a file, and so goes after the others at its time. */
export function deletesAFile(release: { files: ReadonlyArray<{ status: string }> }): boolean {
  return release.files.some((file) => file.status === "deleted");
}

/**
 * Earliest first. At the same time, additions go before the releases that
 * need them and deletions after the releases that stop using what they
 * delete: the site's releases that delete nothing first, so a form or a file
 * a post uses is live when the post goes, then posts', then every release
 * that deletes a file. Other ties in the order given.
 */
function ordered(releases: readonly ScheduledRelease[]): ScheduledRelease[] {
  const turn = (release: ScheduledRelease) => (deletesAFile(release) ? 2 : release.entry === undefined ? 0 : 1);

  return [...releases].sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt) || turn(a) - turn(b));
}

/**
 * Whether an earlier version's record of a release wins over this list's
 * (none, when this list has none): only when this list's is still waiting
 * and the other went live, is going live, or failed after its publish.
 * Otherwise, a cancel included, this list's record is the later word.
 */
function further(theirs: ScheduledRelease, ours: ScheduledRelease | undefined): boolean {
  if (!ours) return true;
  return ours.state === "scheduled" && (theirs.state === "publishing" || theirs.state === "published" || (theirs.state === "failed" && theirs.commit !== undefined));
}

/** `current`, with each release of `earlier` (oldest list first, a later list's record winning) that it has none of, or that went further there. */
function merged(current: readonly ScheduledRelease[], earlier: readonly Stored[]): ScheduledRelease[] {
  const theirs = new Map<string, ScheduledRelease>();

  for (const list of earlier) for (const release of list.releases) theirs.set(release.id, release);
  const shown = current.map((release) => {
    const other = theirs.get(release.id);

    theirs.delete(release.id);
    return other && further(other, release) ? other : release;
  });

  return ordered([...shown, ...theirs.values()]);
}

/** Said when an earlier version may still be taking a release live from the list in the old place. */
// i18n: Refusal to change a site's scheduled releases while an earlier version of the app, running on the same computer or server, is still putting one of them live. {product} is the app's name.
export const EARLIER_PUBLISHING = say({ id: "csnrntv2", defaultMessage: "An earlier version of {product} is still publishing a scheduled release on this site. Try again in a few minutes." }, { product: PRODUCT.name });

function busy(): Said {
  // i18n: When a site's scheduled releases are being read or changed by another part of the app for too long.
  return say({ id: "hkkdzj9y", defaultMessage: "This site's scheduled releases are busy right now. Nothing was changed. Try again in a moment." });
}

/** The note left where earlier versions kept the site's list. */
function note(siteId: string): string {
  return inSharedLanguage(() =>
    speak(
      // i18n: A text file the app leaves in its data folder, where earlier versions of the app kept a site's list of scheduled releases, for whoever looks there. {product} is the app's name. {version} is the version that moved the list (a version number such as 0.5.4). {path} is where the list is now, relative to the data folder. "Scheduled jobs" are tasks a computer runs by itself at set times.
      say(
        {
          id: "jl2o0276",
          defaultMessage:
            "Earlier versions of {product} kept this site's scheduled releases here. Since {product} {version}, they are kept in {path} instead.\n\nUpdate every copy of {product} that works on this site to {version} or later: the desktop app, the command line, scheduled jobs and servers. An earlier copy can't see this site's scheduled releases, and can't schedule new ones.\n\nLeave this folder where it is. It keeps an earlier copy from starting a list of its own here.\n",
        },
        { product: PRODUCT.name, version: MOVED_IN, path: `state/${siteId}/releases.json` }
      )
    )
  );
}

export function createScheduleStore(home?: string, options: ScheduleStoreOptions = {}): ScheduleStore {
  const memory = new Map<string, ScheduledRelease[]>();
  const inProcess = createKeyedLock();

  function pathsOf(siteId: string): SitePaths | null {
    if (!home || !SAFE_SITE_ID.test(siteId)) return null;
    const dir = join(home, "state", siteId);
    const oldDir = join(home, "schedules");
    const old = join(oldDir, `${siteId}.json`);

    return { dir, list: join(dir, "releases.json"), lock: join(dir, "releases.lock"), oldDir, old, note: join(old, "README.txt") };
  }

  function locked<T>(siteId: string, work: (paths: Held | null) => Promise<T>): Promise<T> {
    return inProcess(siteId, async () => {
      const paths = pathsOf(siteId);

      if (!paths) return work(null);
      await mkdir(paths.dir, { recursive: true, mode: 0o700 });
      const held = await hold(paths.lock, options.waitMs ?? HOLD_WAIT_MS, busy);

      try {
        return await work({ ...paths, hold: held });
      } finally {
        await held.release();
      }
    });
  }

  /** Moves `file` aside as `aside`.unreadable-<time>-<random> and says so: what the store does with a list that isn't one. */
  async function setAside(paths: Held, file: string, aside: string): Promise<GalleyError> {
    // The random part keeps two set aside in the same millisecond apart.
    const to = `${aside}.unreadable-${stamp()}-${randomUUID().slice(0, 8)}`;

    await paths.hold.check();
    await rename(file, to);
    return new GalleyError(
      "internal",
      // i18n: When the saved list of a site's scheduled releases is damaged. {file} is the name it was moved to in the editor's data folder.
      say({ id: "d3artfbe", defaultMessage: "This site's list of scheduled releases couldn't be read, so it was set aside as {file}. Nothing in it was published." }, { file: basename(to) }),
      to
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

    return stored ? { version: stored.version, releases: stored.schedules } : null;
  }

  /** This list's releases: none when there is no list yet. */
  async function readList(paths: Held): Promise<ScheduledRelease[]> {
    let text: string;

    try {
      text = await readFile(paths.list, "utf8");
    } catch (error) {
      if (hasCode(error, "ENOENT")) return [];
      throw cantOpen(error);
    }
    const stored = parse(text, paths.list);

    if (!thisShape(stored)) throw await setAside(paths, paths.list, paths.list);
    return stored.releases;
  }

  async function writeList(paths: Held, releases: readonly ScheduledRelease[]): Promise<void> {
    const temp = `${paths.list}.${randomUUID()}.tmp`;

    await mkdir(paths.dir, { recursive: true, mode: 0o700 });
    try {
      await writeFile(temp, `${JSON.stringify({ version: VERSION, schedules: ordered(releases) }, null, 2)}\n`, { mode: 0o600 });
      await paths.hold.check();
      await rename(temp, paths.list);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  /** The names in `dir`, or none when there is no such folder. */
  async function namesIn(dir: string): Promise<string[]> {
    return readdir(dir).catch((error: unknown) => {
      if (hasCode(error, "ENOENT")) return [];
      throw error;
    });
  }

  /** The site's lists moved aside, oldest first: each name ends in the time it was moved. */
  async function movingIn(paths: SitePaths): Promise<string[]> {
    const prefix = `${basename(paths.old)}.moving-`;

    return (await namesIn(paths.oldDir))
      .filter((name) => name.startsWith(prefix))
      .sort()
      .map((name) => join(paths.oldDir, name));
  }

  /** The text of a list an earlier version left, or null once it is gone. */
  async function textOf(file: string): Promise<string | null> {
    try {
      return await readFile(file, "utf8");
    } catch (error) {
      if (hasCode(error, "ENOENT")) return null;
      throw cantOpen(error);
    }
  }

  /** What earlier versions left for the site, as a read shows it: the lists moved aside, oldest first, then one in the old place. None once the note is there. */
  async function earlierLists(paths: SitePaths): Promise<Stored[]> {
    if (await exists(paths.note)) return [];
    const old = await lstat(paths.old).catch(() => null);
    const files = [...(await movingIn(paths)), ...(old && !old.isDirectory() ? [paths.old] : [])];
    const lists: Stored[] = [];

    for (const file of files) {
      const text = await textOf(file);
      // One that isn't a list is set aside by the next change, which says so.
      const stored = text === null ? null : parse(text, file);

      if (stored) lists.push(stored);
    }
    return lists;
  }

  /**
   * Under the lock: moves a list in the old place aside, puts the folder in
   * its place, removes the temp files an earlier version's saves left there
   * for the site, and reads the lists moved aside. With none, writes the
   * note. Returns them, and this list.
   */
  async function moveAside(paths: Held, siteId: string): Promise<{ moved: Array<{ file: string; stored: Stored }>; current: ScheduledRelease[] }> {
    await mkdir(paths.oldDir, { recursive: true, mode: 0o700 });
    for (let tries = 1; ; tries += 1) {
      const old = await lstat(paths.old).catch((error: unknown) => {
        unlessGone(error);
        return null;
      });

      if (old?.isDirectory()) break;
      // The try in the name keeps one saved in between after the first in the same millisecond, so it wins as the later.
      if (old) {
        await leftWhileEarlierPublishes(paths.old, old.mtimeMs);
        await paths.hold.check();
        await rename(paths.old, `${paths.old}.moving-${stamp()}-${tries}-${randomBytes(4).toString("hex")}`).catch(unlessGone);
      }
      await paths.hold.check();
      try {
        await mkdir(paths.old, { mode: 0o700 });
        break;
      } catch (error) {
        // An earlier version saved its list there again in between: that one is moved aside too.
        if (!hasCode(error, "EEXIST")) throw error;
      }
      if (tries >= MOVE_TRIES) throw new GalleyError("busy", busy());
    }
    for (const name of await namesIn(paths.oldDir)) {
      if (EARLIER_TEMP.exec(name)?.[1] === siteId) await rm(join(paths.oldDir, name), { force: true });
    }
    const moved: Array<{ file: string; stored: Stored }> = [];

    for (const file of await movingIn(paths)) {
      const text = await textOf(file);

      if (text === null) continue;
      const stored = parse(text, file);

      if (!stored) throw await setAside(paths, file, paths.old);
      moved.push({ file, stored });
    }
    if (moved.length === 0) await closeOldPlace(paths, siteId);
    return { moved, current: await readList(paths) };
  }

  /** Refuses, leaving it where it is, a list in the old place saved in the last 15 minutes with a release going live. */
  async function leftWhileEarlierPublishes(file: string, savedAtMs: number): Promise<void> {
    if (Date.now() - savedAtMs >= EARLIER_PUBLISH_MS) return;
    const text = await textOf(file);
    const stored = text === null ? null : parse(text, file);

    if (stored?.releases.some((release) => release.state === "publishing")) throw new GalleyError("busy", EARLIER_PUBLISHING);
  }

  /** Writes the note once no list of the site is moved aside: what `adopted` looks for. */
  async function closeOldPlace(paths: Held, siteId: string): Promise<void> {
    if ((await movingIn(paths)).length > 0) return;
    await paths.hold.check();
    // Gone since it was made: the next touch makes it again.
    await writeFile(paths.note, note(siteId), { mode: 0o600 }).catch(unlessGone);
  }

  /** What each site's file held when last read for `holds`, and the ids of every release in it, by the file it was read from. */
  const seen = new Map<string, { file: string; holds: readonly HoldingRelease[]; ids: ReadonlySet<string> }>();

  async function holds(siteId: string): Promise<readonly HoldingRelease[]> {
    const paths = pathsOf(siteId);

    if (!paths) return holdingOf(memory.get(siteId) ?? []);
    const own = await listHolds(siteId, paths);
    const moved = await movedHolds(paths, own.ids);

    return moved.length > 0 ? [...own.holds, ...moved] : own.holds;
  }

  /** What the releases in lists moved aside hold, those this list has none of. None once the note is there; one that can't be read holds nothing. */
  async function movedHolds(paths: SitePaths, listed: ReadonlySet<string>): Promise<HoldingRelease[]> {
    if (await exists(paths.note)) return [];
    const releases = new Map<string, ScheduledRelease>();

    for (const file of await movingIn(paths).catch(() => [])) {
      const text = await textOf(file).catch(() => null);
      let stored: Stored | null = null;

      try {
        stored = text === null ? null : parse(text, file);
      } catch {
        // A newer version's: the next change refuses it.
      }
      for (const release of stored?.releases ?? []) if (!listed.has(release.id)) releases.set(release.id, release);
    }
    return holdingOf([...releases.values()]);
  }

  /** What this list holds, and the ids of every release in it. */
  async function listHolds(siteId: string, paths: SitePaths): Promise<{ holds: readonly HoldingRelease[]; ids: ReadonlySet<string> }> {
    let handle: Awaited<ReturnType<typeof open>>;

    try {
      handle = await open(paths.list, "r");
    } catch (error) {
      if (hasCode(error, "ENOENT")) return { holds: [], ids: new Set() };
      throw cantOpen(error);
    }
    try {
      // Read from the file that was opened, so what is kept is what its stat describes.
      const info = await handle.stat().catch((error: unknown) => {
        throw cantOpen(error);
      });
      // The change time too: a write can keep the size and set the modified time back, but every write moves the change time.
      const which = `${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`;
      const known = seen.get(siteId);

      if (known?.file === which) return known;
      const text = await handle.readFile("utf8").catch((error: unknown) => {
        throw cantOpen(error);
      });
      const stored = parse(text, paths.list);

      if (!thisShape(stored)) {
        // i18n: When the saved list of a site's scheduled releases is damaged, said where scheduled changes are listed. It is set aside the next time the list is opened.
        throw new GalleyError("internal", say({ id: "ehssgg6e", defaultMessage: "This site's list of scheduled releases couldn't be read, so nothing in it was published or changed." }), paths.list);
      }
      const read = { file: which, holds: holdingOf(stored.releases), ids: new Set(stored.releases.map((release) => release.id)) };

      seen.set(siteId, read);
      return read;
    } finally {
      await handle.close();
    }
  }

  async function shown(siteId: string, paths: Held | null): Promise<ScheduledRelease[]> {
    if (!paths) return [...(memory.get(siteId) ?? [])];
    return merged(await readList(paths), await earlierLists(paths));
  }

  return {
    list: (siteId) => locked(siteId, (paths) => shown(siteId, paths)),
    async listAllSiteIds() {
      if (!home) return [...memory.keys()];
      const ids = new Set<string>();
      const state = join(home, "state");

      for (const id of await namesIn(state).catch(() => [])) {
        if (SAFE_SITE_ID.test(id) && (await lstat(join(state, id, "releases.json")).then((info) => info.isFile(), () => false))) ids.add(id);
      }
      for (const entry of await readdir(join(home, "schedules"), { withFileTypes: true }).catch(() => [])) {
        const moving = entry.name.indexOf(".json.moving-");
        const id = moving > 0 ? entry.name.slice(0, moving) : entry.name.endsWith(".json") && !entry.isDirectory() ? entry.name.slice(0, -".json".length) : "";

        if (SAFE_SITE_ID.test(id)) ids.add(id);
      }
      return [...ids];
    },
    get: (siteId, scheduleId) => locked(siteId, async (paths) => (await shown(siteId, paths)).find((item) => item.id === scheduleId) ?? null),
    update: (siteId, scheduleId, change) =>
      locked(siteId, async (paths) => {
        const list = paths ? await readList(paths) : [...(memory.get(siteId) ?? [])];
        const next = change(list.find((item) => item.id === scheduleId) ?? null, list);

        if (next === null) return next;
        const written = [...list.filter((item) => item.id !== scheduleId), next];

        if (paths) await writeList(paths, written);
        else memory.set(siteId, ordered(written));
        return next;
      }),
    async adopted(siteId) {
      const paths = pathsOf(siteId);

      return !paths || (await exists(paths.note));
    },
    async adopt(siteId, decide) {
      const paths = pathsOf(siteId);

      if (!paths) return { added: [], kept: [], replaced: [] };
      const { moved, current } = await locked(siteId, async (at) => (at ? moveAside(at, siteId) : { moved: [], current: [] }));

      if (moved.length === 0) return { added: [], kept: [], replaced: [] };
      const theirs = new Map<string, { release: ScheduledRelease; upgraded: boolean }>();

      for (const { stored } of moved) for (const release of stored.releases) theirs.set(release.id, { release, upgraded: thisShape(stored) });
      const have = new Map(current.map((release) => [release.id, release]));
      const waiting = [...theirs.values()].filter(({ release }) => further(release, have.get(release.id)));
      const earlier = waiting.filter((item) => !item.upgraded).map((item) => item.release);
      const save = (decided: ScheduledRelease[]) =>
        locked(siteId, async (at) => {
          if (!at) return { added: [], kept: [], replaced: [] };
          const list = await readList(at);
          const listed = new Map(list.map((release) => [release.id, release]));
          const added = [...waiting.filter((item) => item.upgraded).map((item) => item.release), ...decided].filter((release) => further(release, listed.get(release.id)));
          const taken = new Set(added.map((release) => release.id));

          if (added.length > 0) await writeList(at, [...list.filter((release) => !taken.has(release.id)), ...added]);
          for (const { file } of moved) await rm(file, { force: true });
          await closeOldPlace(at, siteId);
          return { added, kept: [...theirs.keys()].filter((id) => listed.has(id) && !taken.has(id)), replaced: [...taken].filter((id) => listed.has(id)) };
        });

      /** Those of `releases` this list has none of now, or that went further there (`further`), read under the lock. */
      const unlisted = (releases: readonly ScheduledRelease[]) =>
        locked(siteId, async (at) => {
          const listed = new Map((at ? await readList(at) : []).map((release) => [release.id, release]));

          return releases.filter((release) => further(release, listed.get(release.id)));
        });

      return earlier.length > 0 ? decide(earlier, save, unlisted) : save([]);
    },
    holds,
  };
}
