/**
 * The workflow store: a site's review requests, send-backs, approvals and the
 * people who changed a post while it waited, kept beside the site's other
 * state (workflow/paths.ts) and never in its repository.
 *
 * `entries.json` holds every record and is written whole (temp file and
 * rename, 0600 in 0700 folders), so a reader never sees half of it. The
 * server and the command line both write here, so calls for a site run one at
 * a time: under a lock in this process, and under `store.lock` across
 * processes (site/file-hold.ts). A file that isn't valid is set aside as
 * `entries.json.unreadable-<time>-<random>` and the call fails in a sentence;
 * one a newer version saved is refused and left as it is. One an earlier version
 * saved is read in today's shape (workflow/layout.ts).
 *
 * `versions/<id>.json` holds the files a request, send-back or approval was
 * made on, stored once under their own id (`versionIdOf`). One whose bytes
 * don't match its id is set aside.
 *
 * Reconcile runs once a site, the first time a store is asked about it, and
 * whenever it is called. It drops the record of an entry whose file is gone
 * when nothing on it is open, and deletes the version files that no record
 * and no set-aside records file points at. It also removes the temp files an
 * hour old that a write left when it stopped half-way. Running it again
 * changes nothing.
 *
 * An owner who accepts what a set-aside file held is lost dismisses it: it is
 * kept as `entries.json.dismissed-<time>-<random>` for support, and what it
 * points at is no longer in use.
 */
import { createHash, randomUUID } from "node:crypto";
import { chmod, mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { z } from "zod";
import { PRODUCT } from "../brand";
import { GalleyError } from "../errors";
import { say, type Said } from "../messages/said";
import { hold, HOLD_WAIT_MS, type Hold } from "../site/file-hold";
import { createKeyedLock } from "../site/util";
import { readLayout, type Layouts } from "./layout";
import { workflowPaths, type WorkflowPaths } from "./paths";
import { parseEntryKey, parseIsoDate, parseIsoTime, parsePersonId, parseReviewLinkId, parseVersionId, type EntryKey, type VersionId, type WorkflowRecord } from "./types";

/** A version this new is kept even with no record pointing at it: putVersion runs before the update that points at it. So is a temp file this new. */
const FRESH_MS = 60 * 60 * 1000;

function branded<T>(parse: (value: unknown) => T | null) {
  return z.unknown().transform((value, ctx) => {
    const parsed = parse(value);

    if (parsed === null) {
      ctx.addIssue({ code: "custom", message: "refused by its parse function" });
      return z.NEVER;
    }
    return parsed;
  });
}

const Entry = branded(parseEntryKey);
const Person = branded(parsePersonId);
const Time = branded(parseIsoTime);
const Version = branded(parseVersionId);
const Text = z.string().regex(/\S/);
const Day = branded(parseIsoDate);
const Client = z.object({ kind: z.literal("client"), link: branded(parseReviewLinkId), name: Text });
const Actor = z.discriminatedUnion("kind", [z.object({ kind: z.literal("person"), person: Person }), Client]);
const Review = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("in_review"),
    by: Person,
    to: z.discriminatedUnion("kind", [z.object({ kind: z.literal("editors") }), z.object({ kind: z.literal("people"), people: z.tuple([Person], Person) })]),
    note: z.string().optional(),
    neededBy: Day.optional(),
    at: Time,
    version: Version,
  }),
  z.object({ kind: z.literal("sent_back"), by: Actor, note: Text, neededBy: Day.optional(), at: Time, version: Version }),
  z.object({ kind: z.literal("approved"), by: Person, at: Time, version: Version }),
]);
const RecordSchema = z.object({
  entry: Entry,
  review: Review.optional(),
  clientApprovals: z.array(z.object({ by: Client, at: Time, version: Version })),
  pendingAuthors: z.array(Person),
  history: z.array(
    z.object({
      kind: z.enum(["submitted", "withdrawn", "sent_back", "approved", "scheduled", "unscheduled", "published", "failed", "unpublished"]),
      by: z.discriminatedUnion("kind", [...Actor.options, z.object({ kind: z.literal("schedule") })]),
      at: Time,
      version: Version.optional(),
    })
  ),
}) satisfies z.ZodType<WorkflowRecord>;
const ENTRIES: Layouts<{ records: WorkflowRecord[] }> = [z.object({ version: z.literal(1), records: z.array(RecordSchema) })];
const VERSION_FILES: Layouts<{ files: Array<{ path: EntryKey; base64: string }> }> = [z.object({ version: z.literal(1), files: z.array(z.object({ path: Entry, base64: z.string() })) })];

export interface WorkflowStoreOptions {
  home: string;
  /** Whether an entry's file is in the site. Without it, reconcile drops no record. It must not call the store. */
  entryExists?: (siteId: string, entry: EntryKey) => Promise<boolean>;
}

export interface Reconciled {
  dropped: EntryKey[];
  deleted: VersionId[];
}

export interface WorkflowStore {
  get(siteId: string, entry: EntryKey): Promise<WorkflowRecord | null>;
  list(siteId: string): Promise<WorkflowRecord[]>;
  /**
   * Hands `change` the entry's record (null when there is none) and writes
   * what it returns under the site's lock, so a change made meanwhile is never
   * lost. Null deletes the record. `change` is synchronous, so nothing else is
   * waited for while the lock is held. Returns the record as written.
   */
  update(siteId: string, entry: EntryKey, change: (current: WorkflowRecord | null) => WorkflowRecord | null): Promise<WorkflowRecord | null>;
  putVersion(siteId: string, files: ReadonlyMap<EntryKey, Uint8Array>): Promise<VersionId>;
  /** Null when there is no such version. */
  readVersion(siteId: string, id: VersionId): Promise<ReadonlyMap<EntryKey, Uint8Array> | null>;
  reconcile(siteId: string): Promise<Reconciled>;
  /**
   * The names of the site's records files that couldn't be read and were set
   * aside, oldest first. While there are any, `list` and `update` don't know
   * what those files held, such as who changed a post. Show the owner a note,
   * and refuse anything that depends on who changed a post until this is
   * empty. It only lists the folder, so it needs no lock and still answers
   * when the records can't be read.
   */
  setAside(siteId: string): Promise<string[]>;
  /**
   * Accepts that what a set-aside records file held is lost: it leaves
   * `setAside`, and the versions only it pointed at may be deleted by the
   * next reconcile after the usual hour. The file is kept under a dismissed
   * name. Takes only a name `setAside` returned. It is an owner's action:
   * whatever offers it checks the role.
   */
  dismissSetAside(siteId: string, name: string): Promise<void>;
}

/** The SHA-256 of one line per file, `<path>:<SHA-256 of its bytes>\n`, with the lines sorted as JavaScript sorts strings. Stored ids depend on this never changing. */
export function versionIdOf(files: ReadonlyMap<EntryKey, Uint8Array>): VersionId {
  const lines = [...files].map(([path, bytes]) => `${path}:${createHash("sha256").update(bytes).digest("hex")}\n`).sort();
  const id = parseVersionId(createHash("sha256").update(lines.join("")).digest("hex"));

  if (id === null) throw new Error("A SHA-256 digest in hex is always a version id.");
  return id;
}

function isOpen(record: WorkflowRecord): boolean {
  return record.review !== undefined || record.clientApprovals.length > 0 || record.pendingAuthors.length > 0;
}

function pointsAt(record: WorkflowRecord): VersionId[] {
  return [record.review, ...record.clientApprovals].flatMap((item) => (item ? [item.version] : []));
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The names in `dir`, or none when there is no such folder. */
async function namesIn(dir: string): Promise<string[]> {
  return readdir(dir).catch((error: unknown) => {
    if (hasCode(error, "ENOENT")) return [];
    throw error;
  });
}

const UNREADABLE = ".unreadable-";
const DISMISSED = ".dismissed-";

/** The names of the records files that were set aside, oldest first. Each name has the time it was set aside before its random part. */
async function recordsSetAside(paths: WorkflowPaths): Promise<string[]> {
  const prefix = `${basename(paths.entries)}${UNREADABLE}`;

  return (await namesIn(paths.dir)).filter((name) => name.startsWith(prefix)).sort();
}

async function folder(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await chmod(dir, 0o700);
}

async function writeWhole(file: string, value: unknown, held: Hold): Promise<void> {
  const temp = `${file}.${randomUUID()}.tmp`;

  try {
    await writeFile(temp, `${JSON.stringify(value)}\n`, { mode: 0o600 });
    await held.check();
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

async function setAside(file: string, unreadable: (name: string) => Said, held: Hold): Promise<GalleyError> {
  const aside = `${file}${UNREADABLE}${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;

  await held.check();
  await rename(file, aside);
  return new GalleyError("internal", unreadable(basename(aside)), aside);
}

function recordsUnreadable(name: string): Said {
  // i18n: When the saved review requests and approvals of a site are damaged. {file} is the name they were moved to in the editor's data folder.
  return say({ id: "l4gmt6pu", defaultMessage: "This site's review requests and approvals couldn't be read, so they were set aside as {file}." }, { file: name });
}

function versionUnreadable(name: string): Said {
  // i18n: When a saved copy of a post sent for review, sent back or approved is damaged. {file} is the name it was moved to in the editor's data folder.
  return say({ id: "qusqymkf", defaultMessage: "A version saved for review couldn't be read, so it was set aside as {file}." }, { file: name });
}

function workflowBusy(): Said {
  // i18n: When a site's review requests and approvals are being read or changed by another part of the app for too long.
  return say({ id: "iwr5wnab", defaultMessage: "This site's review requests and approvals are busy right now. Nothing was changed. Try again in a moment." });
}

/** The file's contents as its layout reads them, or null when there is no file. */
async function readStored<T>(file: string, layouts: Layouts<T>, unreadable: (name: string) => Said, held: Hold): Promise<T | null> {
  let text: string;

  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (hasCode(error, "ENOENT")) return null;
    throw new GalleyError(
      "internal",
      // i18n: When a site's saved review requests and approvals couldn't be opened (a permission or disk problem). They are left as they are.
      say({ id: "f8989s4u", defaultMessage: "This site's review requests and approvals couldn't be opened, so nothing was changed." }),
      error instanceof Error ? error.message : String(error)
    );
  }
  const read = readLayout(jsonOf(text), layouts);

  switch (read.kind) {
    case "read":
      return read.value;
    case "newer":
      throw new GalleyError(
        "conflict",
        // i18n: When a site's review requests and approvals were saved by a newer version of the app than the one running. {product} is the app's name.
        say({ id: "g1kcrpc1", defaultMessage: "This site's review requests and approvals were saved by a newer version of {product}. Update {product} to use them. Nothing was changed." }, { product: PRODUCT.name }),
        file
      );
    case "unreadable":
      throw await setAside(file, unreadable, held);
  }
}

export function createWorkflowStore({ home, entryExists }: WorkflowStoreOptions): WorkflowStore {
  const inProcess = createKeyedLock();
  const loaded = new Map<string, Promise<Reconciled>>();

  function locked<T>(siteId: string, work: (held: Hold) => Promise<T>): Promise<T> {
    return inProcess(siteId, async () => {
      const paths = workflowPaths(home, siteId);

      await folder(paths.dir);
      const held = await hold(paths.lock, HOLD_WAIT_MS, workflowBusy);

      try {
        return await work(held);
      } finally {
        await held.release();
      }
    });
  }

  /** Null when there is no `entries.json`. */
  async function readRecords(paths: WorkflowPaths, held: Hold): Promise<WorkflowRecord[] | null> {
    return (await readStored(paths.entries, ENTRIES, recordsUnreadable, held))?.records ?? null;
  }

  async function writeRecords(paths: WorkflowPaths, records: readonly WorkflowRecord[], held: Hold): Promise<void> {
    await folder(paths.dir);
    await writeWhole(paths.entries, { version: ENTRIES.length, records: [...records].sort((a, b) => (a.entry < b.entry ? -1 : a.entry > b.entry ? 1 : 0)) }, held);
  }

  const versionFile = (paths: WorkflowPaths, id: VersionId) => join(paths.versions, `${id}.json`);

  async function deleteUnused(paths: WorkflowPaths, records: readonly WorkflowRecord[]): Promise<VersionId[]> {
    const used = new Set<string>(records.flatMap(pointsAt));

    // A set-aside file may be repaired and moved back, so every id in it stays in use. One that can't be read keeps every version.
    for (const name of await recordsSetAside(paths)) {
      const text = await readFile(join(paths.dir, name), "utf8").catch(() => null);

      if (text === null) return [];
      for (const id of text.match(/[0-9a-f]{64}/g) ?? []) used.add(id);
    }
    const deleted: VersionId[] = [];

    for (const name of await namesIn(paths.versions)) {
      const id = name.endsWith(".json") ? parseVersionId(name.slice(0, -".json".length)) : null;

      if (id === null || used.has(id)) continue;
      const file = join(paths.versions, name);

      if (Date.now() - (await stat(file)).mtimeMs < FRESH_MS) continue;
      await rm(file, { force: true });
      deleted.push(id);
    }
    return deleted;
  }

  /** A write that stopped half-way, as in a crash, leaves its temp file. */
  async function removeOldTemps(paths: WorkflowPaths): Promise<void> {
    for (const dir of [paths.dir, paths.versions]) {
      for (const name of await namesIn(dir)) {
        const file = join(dir, name);

        if (name.endsWith(".tmp") && Date.now() - (await stat(file)).mtimeMs >= FRESH_MS) await rm(file, { force: true });
      }
    }
  }

  async function reconcile(siteId: string): Promise<Reconciled> {
    const paths = workflowPaths(home, siteId);
    const gone = new Set<EntryKey>();

    // Asked outside the lock: entryExists may wait on locks of its own.
    if (entryExists) {
      for (const record of (await locked(siteId, (held) => readRecords(paths, held))) ?? []) {
        if (!isOpen(record) && !(await entryExists(siteId, record.entry))) gone.add(record.entry);
      }
    }
    return locked(siteId, async (held) => {
      await removeOldTemps(paths);
      const records = await readRecords(paths, held);

      // Without entries.json there is no telling which versions a record points at.
      if (records === null) return { dropped: [], deleted: [] };
      const drop = (record: WorkflowRecord) => !isOpen(record) && gone.has(record.entry);
      const kept = records.filter((record) => !drop(record));

      if (kept.length < records.length) await writeRecords(paths, kept, held);
      return { dropped: records.filter(drop).map((record) => record.entry), deleted: await deleteUnused(paths, kept) };
    });
  }

  /** The site's paths, once its first reconcile is done. A failed one is tried again on the next call. */
  async function ready(siteId: string): Promise<WorkflowPaths> {
    const paths = workflowPaths(home, siteId);

    if (!loaded.has(siteId)) {
      const started = reconcile(siteId);

      loaded.set(siteId, started);
      started.catch(() => {
        if (loaded.get(siteId) === started) loaded.delete(siteId);
      });
    }
    await loaded.get(siteId);
    return paths;
  }

  async function list(siteId: string): Promise<WorkflowRecord[]> {
    const paths = await ready(siteId);

    return locked(siteId, async (held) => (await readRecords(paths, held)) ?? []);
  }

  return {
    list,
    get: async (siteId, entry) => (await list(siteId)).find((record) => record.entry === entry) ?? null,
    async update(siteId, entry, change) {
      const paths = await ready(siteId);

      return locked(siteId, async (held) => {
        const records = (await readRecords(paths, held)) ?? [];
        const current = records.find((record) => record.entry === entry) ?? null;
        const next = change(current);

        if (next === null && current === null) return null;
        // Checked as it will be read, so a record that slipped past its type never gets the whole file set aside.
        const written = next === null ? null : RecordSchema.parse({ ...next, entry });
        const rest = records.filter((record) => record.entry !== entry);
        const now = new Date();

        // utimes finds out whether the version is there and makes it new, so reconcile spares it for an hour.
        for (const id of written === null ? [] : pointsAt(written)) {
          try {
            await utimes(versionFile(paths, id), now, now);
          } catch (error) {
            if (!hasCode(error, "ENOENT")) throw error;
            // One the record already pointed at may have been set aside, and the entry must stay editable.
            if (current === null || !pointsAt(current).includes(id)) {
              // i18n: When a review request, send-back or approval points at a saved copy of a post that is no longer there. Nothing was saved.
              throw new GalleyError("conflict", say({ id: "7evkkn2a", defaultMessage: "A saved version this change needs is gone, so nothing was changed. Try again." }));
            }
          }
        }

        await writeRecords(paths, written === null ? rest : [...rest, written], held);
        return written;
      });
    },
    async putVersion(siteId, files) {
      const paths = await ready(siteId);
      const id = versionIdOf(files);

      return locked(siteId, async (held) => {
        const file = versionFile(paths, id);
        const now = new Date();

        try {
          // Already stored: made new again, so reconcile spares it until the update that points at it.
          await utimes(file, now, now);
          return id;
        } catch (error) {
          if (!hasCode(error, "ENOENT")) throw error;
        }
        await folder(paths.dir);
        await folder(paths.versions);
        await writeWhole(file, { version: VERSION_FILES.length, files: [...files].map(([path, bytes]) => ({ path, base64: Buffer.from(bytes).toString("base64") })) }, held);
        return id;
      });
    },
    async readVersion(siteId, id) {
      const paths = await ready(siteId);

      return locked(siteId, async (held) => {
        const file = versionFile(paths, id);
        const stored = await readStored(file, VERSION_FILES, versionUnreadable, held);

        if (stored === null) return null;
        const files = new Map(stored.files.map((item) => [item.path, Buffer.from(item.base64, "base64")]));

        if (versionIdOf(files) !== id) throw await setAside(file, versionUnreadable, held);
        return files;
      });
    },
    reconcile,
    setAside: (siteId) => recordsSetAside(workflowPaths(home, siteId)),
    async dismissSetAside(siteId, name) {
      const paths = await ready(siteId);

      await locked(siteId, async (held) => {
        if (!(await recordsSetAside(paths)).includes(name)) {
          // i18n: When an owner dismisses the note about a site's set-aside review records, and the file it named was already dismissed or removed.
          throw new GalleyError("not-found", say({ id: "rhs7s3gt", defaultMessage: "That set-aside file of review records isn't there any more, so nothing was changed." }));
        }
        // With no records file, reconcile can't tell which versions are in use, so it deletes none. After a dismissal there are no records but those written since.
        if ((await readRecords(paths, held)) === null) await writeRecords(paths, [], held);
        await held.check();
        await rename(join(paths.dir, name), join(paths.dir, name.replace(UNREADABLE, DISMISSED)));
      });
    },
  };
}
