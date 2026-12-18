/**
 * Scheduled releases, as the site sees them: sealing a release's files, so
 * what goes live at its time is the file as it was when it was scheduled,
 * named by its git file id, and the paths releases hold, as Proof lists them.
 *
 * The path in is a symbol on the open site, not a method of SiteService, as
 * RECORD_SETTINGS is: the scheduler calls it, and no route, assistant or
 * plugin's tool is offered it.
 */
import { lstat } from "node:fs/promises";
import { hashContent } from "../content/index";
import { GalleyError, saidOf } from "../errors";
import { speak } from "../messages/language";
import { english, say } from "../messages/said";
import type { HoldingRelease } from "../schedules/held";
import type { ChangeSet, Entry, HeldChange, SiteService, SiteVersionResult, VersionCheck } from "../types";
import { diffOf, readBaseBlobs, versionChanges, type ChangeEnricher, type VersionChange } from "../workspace/changes";
import { bytesId, headIds, idsAt, pointIndex, workingIds, type VersionFile } from "../workspace/commit-version";
import { isBinary } from "../workspace/files";
import type { Git } from "../workspace/git";
import { normalizeRepoPath } from "../workspace/paths";
import type { Workspace } from "../workspace/workspace";

/** One file as it was sealed: `bytes` null for a deletion. `base` is HEAD's file id at the path (null: none); `sealed` the bytes' id (null: a deletion). */
export interface SealedFile {
  path: string;
  base: string | null;
  sealed: string | null;
  bytes: Uint8Array | null;
}

export interface Releases {
  /**
   * Seals the working files at `paths` (site-relative) and hands them to
   * `record`, all inside one hold of the site's save lock, so nothing the
   * app writes lands between reading a file and recording it. `record` must
   * not write to the site. Throws "forbidden" for a path reached through a
   * link, "invalid" for a folder.
   */
  seal<T>(paths: string[], record: (files: SealedFile[]) => Promise<T>): Promise<T>;
  /** The published version, when it has each of `files` as sealed (a deletion, absent); null otherwise, and for a file sealed with no id. Reads only. */
  live(files: ReadonlyArray<{ path: string; sealed?: string | null }>): Promise<string | null>;
  /**
   * Points the index at the published version for `paths` alone, inside one
   * hold of the save lock, as putting a version live does: a run that
   * stopped after moving the branch left the index behind. Writes no working
   * file and sends nothing. Says why it couldn't; null when it could.
   */
  indexAtHead(paths: string[]): Promise<string | null>;
  /** Runs `work` inside one hold of the save lock, with what putting a release's files back in the working copy reads and writes: upgrading an earlier version's releases, and Unschedule. */
  files<T>(work: (files: ReleaseFiles) => Promise<T>): Promise<T>;
  /**
   * The files' bytes in the commit `commit`, read together in one git
   * process: null where it has none. A commit's files never change, so what
   * was read for the last commit asked about is kept, and read again only for
   * paths not read yet. Reads only.
   */
  bases(paths: readonly string[], commit: string): Promise<Map<string, Uint8Array | null>>;
}

/** What putting a release's files back in the working copy reads and writes. Each works only inside the hold it was handed in. */
export interface ReleaseFiles {
  /** HEAD's file id at each path, and the working file's, through the site's clean filters: null where there is no file. A working path that is a folder or a link has none. */
  ids(paths: string[]): Promise<{ head: Map<string, string | null>; working: Map<string, string | null> }>;
  /**
   * The file id each path had in the published version at `time` (an ISO
   * date): what the checked-out branch pointed at then, by its reflog, which
   * records when each version arrived here. Where the reflog doesn't reach
   * back that far, the last version on the branch's main line dated by then.
   * Null where it had none, or where no version was made by then. Throws
   * when the site's history may not reach back that far.
   */
  idsWhen(paths: string[], time: string): Promise<Map<string, string | null>>;
  /** The file id `bytes` would have at `path`. */
  idOf(path: string, bytes: Uint8Array): Promise<string>;
  /** The working file's bytes; null where there is no file, or a folder or a link. */
  read(path: string): Promise<Uint8Array | null>;
  /** Writes the file into the working copy as the app's own (null deletes it): inside the site, never a denied path. */
  putBack(path: string, bytes: Uint8Array | null): Promise<void>;
}

export const RELEASES: unique symbol = Symbol("site releases");

/** The engine's own release work on an open site. Throws for a stand-in that has none. */
export function releasesOf(site: SiteService): Releases {
  const releases = (site as unknown as Record<symbol, Releases | undefined>)[RELEASES];

  if (!releases) throw new GalleyError("internal", english("This site has no release support."));
  return releases;
}

export function createReleases(workspace: Workspace, repo: Git): Releases {
  let read: { commit: string; files: Map<string, Uint8Array | null> } | null = null;

  return {
    async bases(paths, commit) {
      const info = await repo.info();

      if (!info) return new Map(paths.map((path) => [path, null]));
      if (read?.commit !== commit) read = { commit, files: new Map() };
      const kept = read;
      const missing = paths.filter((path) => !kept.files.has(path));

      if (missing.length > 0) for (const [path, bytes] of await readBaseBlobs(repo, info, missing, commit)) kept.files.set(path, bytes ? new Uint8Array(bytes) : null);
      return new Map(paths.map((path) => [path, kept.files.get(path) ?? null]));
    },

    seal(paths, record) {
      return workspace.exclusive(async () => {
        const read: Array<{ path: string; bytes: Uint8Array | null }> = [];

        for (const named of paths) {
          const path = normalizeRepoPath(named);
          const kind = await lstat(workspace.resolvePath(path)).catch(() => null);

          if (kind?.isSymbolicLink() || workspace.realPathOf(path) !== path) {
            throw new GalleyError("forbidden", say({ id: "cpsgogh9", defaultMessage: "Scheduled publishing can't read or write through a symbolic link." }), path);
          }
          if (kind?.isDirectory()) throw new GalleyError("invalid", say({ id: "gqq2wnj9", defaultMessage: "That's a folder, not a file." }), path);
          read.push({ path, bytes: kind ? await workspace.readBytes(path) : null });
        }
        const bases = await headIds(repo, read.map((file) => file.path));
        const files: SealedFile[] = [];

        for (const file of read) {
          files.push({ ...file, base: bases.get(file.path) ?? null, sealed: file.bytes ? await bytesId(repo, file.path, file.bytes) : null });
        }
        return record(files);
      });
    },

    async live(files) {
      if (files.some((file) => file.sealed === undefined)) return null;
      const heads = await headIds(repo, files.map((file) => file.path));

      return files.every((file) => (heads.get(file.path) ?? null) === file.sealed) ? repo.head() : null;
    },

    indexAtHead(paths) {
      return workspace.exclusive(async () => {
        const [info, branch, head] = await Promise.all([repo.info(), repo.currentBranch(), repo.head()]);

        if (!info || !branch || !head) return "the checkout isn't on a branch with a version, so the index was left alone";
        return (await pointIndex(repo, info, branch, head, paths.map((path) => normalizeRepoPath(path)))).problem ?? null;
      });
    },

    files(work) {
      return workspace.exclusive((write) =>
        work({
          async ids(paths) {
            const [head, working] = await Promise.all([headIds(repo, paths), workingIds(repo, workspace.root, paths)]);

            return { head, working };
          },
          async idsWhen(paths, time) {
            if (!(await repo.head())) return idsAt(repo, null, paths);
            const at = Date.parse(time);
            const then = (await branchAt(repo, at)) ?? (await repo.run(["rev-list", "-1", "--first-parent", `--before=${new Date(at).toISOString()}`, "HEAD"], { readOnly: true })).text.trim();

            // With no version that old, a copy holding only recent history can't say what was published then.
            if (!then && (await repo.run(["rev-parse", "--is-shallow-repository"], { readOnly: true })).text.trim() === "true") {
              // i18n: Why a scheduled release saved by an earlier version of the app failed when the app was updated: this copy of the site keeps only its recent versions, so which version the release was scheduled on can't be known. Unschedule is the button beside it.
              throw new GalleyError("invalid", say({ id: "uivthjo7", defaultMessage: "This copy of the site doesn't keep versions from when this was scheduled, so it couldn't be checked. Unschedule it, then schedule the change again." }));
            }
            return idsAt(repo, then || null, paths);
          },
          idOf: (path, bytes) => bytesId(repo, path, bytes),
          async read(named) {
            const path = normalizeRepoPath(named);
            const kind = await lstat(workspace.resolvePath(path)).catch(() => null);

            return kind?.isFile() && workspace.realPathOf(path) === path ? workspace.readBytes(path) : null;
          },
          putBack: (path, bytes) => write(path, bytes),
        })
      );
    },
  };
}

/**
 * What the checked-out branch pointed at `at` (ms), by its reflog. A version
 * pulled in later can be dated earlier, so its date can't say. Null with no
 * branch, and when the reflog has no entry that old (a copy cloned or
 * pruned since).
 */
async function branchAt(repo: Git, at: number): Promise<string | null> {
  const branch = await repo.currentBranch();

  if (!branch) return null;
  const listed = await repo.run(["log", "--walk-reflogs", "--date=unix", "--format=%H %gd", `refs/heads/${branch}`, "--"], { readOnly: true, allowFailure: true });

  if (listed.code !== 0) return null;
  for (const line of listed.text.split("\n")) {
    const [commit, entry = ""] = line.split(" ");
    const when = Number(/@\{(\d+)\}$/.exec(entry)?.[1] ?? Number.NaN) * 1000;

    if (commit && when <= at) return commit;
  }
  return null;
}

/**
 * The change set with the paths releases hold taken out of `files` and
 * `totals` and listed under `held`, each saying whether its working file is
 * still the one sealed. When the holds can't be read, `heldProblem` says so
 * and `files` lists every pending path.
 */
export async function withHeld(changes: ChangeSet, held: () => Promise<Map<string, HoldingRelease>>, repo: Git, root: string): Promise<ChangeSet> {
  let holders: Map<string, HoldingRelease>;

  try {
    holders = await held();
  } catch (error) {
    return { ...changes, heldProblem: speak(saidOf(error, english(error instanceof Error ? error.message : String(error)))) };
  }
  if (holders.size === 0) return changes;
  const paths = [...holders.keys()].sort();
  const working = await workingIds(repo, root, paths);
  const listed: HeldChange[] = paths.map((path) => {
    const holder = holders.get(path)!;
    const sealed = holder.files.find((file) => file.path === path)?.sealed;

    return { path, releaseId: holder.id, scheduledAt: holder.scheduledAt, ...(holder.timezone ? { timezone: holder.timezone } : {}), changed: sealed !== undefined && working.get(path) !== sealed, ...(sealed === null ? { deleted: true as const } : {}) };
  });
  const files = changes.files.filter((file) => !holders.has(file.path));

  return {
    ...changes,
    files,
    totals: { files: files.length, additions: files.reduce((sum, file) => sum + file.additions, 0), deletions: files.reduce((sum, file) => sum + file.deletions, 0) },
    held: listed,
  };
}

/** What judging a version needs of the site beyond its members: an entry read from text, and how Proof describes a change. */
export interface VersionReading {
  repo: Git;
  /** The entry at `path` as `text` has it. Throws, as readEntry does, for a path that isn't an entry. */
  entryOf: (path: string, text: string) => Promise<Entry>;
  enrich: ChangeEnricher;
}

/**
 * Hands `check` the site as the version has it and what putting the version
 * live changes (its paths already live left out), and says what stopped it.
 * Null when nothing did, or when the version changes nothing.
 */
export async function judgeVersion(site: SiteService, files: VersionFile[], check: VersionCheck, reading: VersionReading): Promise<Extract<SiteVersionResult, { reason: "stopped" }> | null> {
  const { repo } = reading;
  const info = await repo.info();
  const paths = files.map((file) => normalizeRepoPath(file.path));
  const [heads, befores, branch, head] = await Promise.all([headIds(repo, paths), info ? readBaseBlobs(repo, info, paths) : new Map<string, Buffer | null>(), repo.currentBranch(), repo.head()]);
  const version = new Map<string, VersionChange>();
  const pending: VersionChange[] = [];

  for (const [at, file] of files.entries()) {
    const path = paths[at]!;
    const after = "deleted" in file ? null : file.bytes;
    const change: VersionChange = { path, before: befores.get(path) ?? null, after };

    version.set(path, change);
    if ((heads.get(path) ?? null) !== (after ? await bytesId(repo, path, after) : null)) pending.push(change);
  }
  if (pending.length === 0) return null;
  const changes = await versionChanges({ branch: branch ?? "", baseCommit: head }, pending, reading.enrich);
  const verdict = await check(versionView(site, version, changes, reading.entryOf), changes);

  return verdict ? { ok: false, reason: "stopped", ...verdict } : null;
}

const NO_FILE = say({ id: "ah1a8dzm", defaultMessage: "That file doesn't exist." });

/** The site, read-only for what the version has: its files, entries, diffs and changes answer from the version; everything else is the site's own. */
function versionView(site: SiteService, version: ReadonlyMap<string, VersionChange>, changes: ChangeSet, entryOf: VersionReading["entryOf"]): SiteService {
  const inVersion = (path: string): VersionChange | undefined => {
    try {
      return version.get(normalizeRepoPath(path));
    } catch {
      return undefined;
    }
  };
  const after = (change: VersionChange): Uint8Array => {
    if (!change.after) throw new GalleyError("not-found", NO_FILE, change.path);
    return change.after;
  };
  const own: Partial<SiteService> = {
    async readFile(path) {
      const change = inVersion(path);

      if (!change) return site.readFile(path);
      const bytes = after(change);

      if (isBinary(bytes)) {
        throw new GalleyError("invalid", say({ id: "xdi1d1bl", defaultMessage: "This file isn't text (it may be an image or another kind of file), so it can't be opened here." }), change.path);
      }
      return { path: change.path, content: Buffer.from(bytes).toString("utf8"), hash: hashContent(bytes), binary: false };
    },
    async readEntry(path) {
      const change = inVersion(path);

      return change ? entryOf(change.path, Buffer.from(after(change)).toString("utf8")) : site.readEntry(path);
    },
    async diff(path) {
      const change = inVersion(path);

      return change ? diffOf(change.path, change.before, change.after) : site.diff(path);
    },
    changes: async () => changes,
    pendingPaths: () => changes.files.map((file) => file.path),
  };

  const member = (target: SiteService, property: PropertyKey, value: unknown): unknown => {
    if (typeof property === "string" && Object.hasOwn(own, property)) return own[property as keyof SiteService];
    return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
  };

  return new Proxy(site, {
    get: (target, property, receiver) => member(target, property, Reflect.get(target, property, receiver)),
    // A plugin reading a member through its descriptor gets the same member as one reading it directly.
    getOwnPropertyDescriptor(target, property) {
      const described = Reflect.getOwnPropertyDescriptor(target, property);

      return described && "value" in described ? { ...described, value: member(target, property, described.value) } : described;
    },
  });
}
