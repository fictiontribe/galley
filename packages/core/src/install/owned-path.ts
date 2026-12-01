/**
 * Where a path really is, and whether anyone but its owner could change it:
 * the checks every path outside the data folder that the editor trusts goes
 * through (the repository key's program, its home folder, the editor's own
 * copy of the repository).
 *
 * - **Not inside the data folder**, links followed: the site's code can write
 *   anything there.
 * - **Nobody else can change it**: the path and every folder on its way
 *   belong to root or to the server's user and aren't writable by their
 *   group or by others. A path that doesn't exist yet is judged by its
 *   nearest existing parent, so nobody but that parent's owner can make it
 *   later (as a link into the data folder, say).
 */
import { accessSync, constants, lstatSync, realpathSync, statSync, type Stats } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

export interface OwnedPathResult {
  ok: boolean;
  /** Why not, in a few words that fit after the path ("is writable by others"). */
  reason?: string;
  /** The path or a folder on its way belongs to the server's user (not root). */
  ownedByServerUser?: boolean;
  /** The real path, links followed (of the nearest existing parent, joined with what is still missing, when `missingOk`). */
  real?: string;
}

/** The server's own user id; -1 where there are no user ids (Windows). */
export function serverUid(): number {
  return typeof process.getuid === "function" ? process.getuid() : -1;
}

/** `path`'s real path, or, when it doesn't exist, its nearest existing parent's real path joined with the rest. */
export function realPathNearest(path: string): { real: string; exists: boolean } {
  const absolute = resolve(path);

  try {
    return { real: realpathSync(absolute), exists: true };
  } catch {
    // Missing: walk up to the nearest parent that exists.
  }
  let current = absolute;
  const rest: string[] = [];

  for (;;) {
    const parent = dirname(current);

    rest.unshift(current.slice(parent.length).replace(/^[\\/]+/, ""));
    if (parent === current) return { real: absolute, exists: false };
    current = parent;
    try {
      return { real: join(realpathSync(current), ...rest), exists: false };
    } catch {
      // Keep walking up.
    }
  }
}

/** Whether `child` is `parent` or inside it, both taken as they are (call with real paths). */
export function isInsideOrSame(child: string, parent: string): boolean {
  const rel = relative(parent, child);

  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** Whether `path`, links followed, is the data folder or inside it. */
export function insideDataFolder(path: string, dataDir: string): boolean {
  const real = realPathNearest(path).real;
  const data = realPathNearest(dataDir).real;

  return isInsideOrSame(real, data) || isInsideOrSame(resolve(path), resolve(dataDir));
}

/** Every folder from `/` down to `path` (inclusive), as given. */
function chain(path: string): string[] {
  const out: string[] = [];
  let current = path;

  for (;;) {
    out.unshift(current);
    const parent = dirname(current);

    if (parent === current) return out;
    current = parent;
  }
}

function describeOwnerProblem(info: Stats, uid: number): string | null {
  if (info.uid !== 0 && info.uid !== uid) return "belongs to another user";
  if ((info.mode & 0o022) !== 0) return (info.mode & 0o002) !== 0 ? "is writable by others" : "is writable by its group";
  return null;
}

/**
 * Rule 5: `path` (links followed) and every folder on its way belong to root
 * or to the server's user and aren't writable by group or others. With
 * `missingOk`, a path that doesn't exist is judged by its nearest existing
 * parent. With `stickyParentOk`, that nearest parent may be root's with the
 * sticky bit (the system's temporary folder): only for a folder the editor
 * makes itself and checks again once made (and, once made, it may stand above
 * it).
 */
export function checkOwnedPath(path: string, options: { missingOk?: boolean; stickyParentOk?: boolean } = {}): OwnedPathResult {
  if (process.platform === "win32") return { ok: false, reason: "can't be checked on Windows" };
  const uid = serverUid();
  const { real, exists } = realPathNearest(path);

  if (!exists && !options.missingOk) return { ok: false, reason: "doesn't exist" };
  let existing = real;

  if (!exists) {
    // The nearest parent that exists.
    while (!pathExists(existing)) {
      const parent = dirname(existing);

      if (parent === existing) break;
      existing = parent;
    }
  }
  let ownedByServerUser = false;

  for (const step of chain(existing)) {
    let info: Stats;

    try {
      info = lstatSync(step);
    } catch {
      return { ok: false, reason: `can't be read (${step})`, real };
    }
    if (info.isSymbolicLink()) return { ok: false, reason: `has a link on its way (${step})`, real };
    const problem = describeOwnerProblem(info, uid);
    const sticky = (info.mode & 0o1000) !== 0 && info.uid === 0;

    // The system's temporary folder (root's, sticky) may stand above a folder the editor makes and owns itself: nobody else can replace what is in it.
    const stickyAllowed = options.stickyParentOk && sticky && problem !== "belongs to another user" && (exists ? step !== real : step === existing);

    if (problem && !stickyAllowed) {
      return { ok: false, reason: step === real ? problem : `${problem} (${step})`, real };
    }
    if (info.uid === uid && uid !== 0) ownedByServerUser = true;
  }
  return { ok: true, ownedByServerUser, real };
}

function pathExists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/** The path as the operator would recognise it in a sentence: the real one, when it differs. */
export function shownPath(path: string): string {
  const real = realPathNearest(path).real;

  return real === resolve(path) ? path : `${path} (${real})`;
}

/** A folder exactly as the editor keeps its own: a folder, not a link, the server's user's, mode 0700. Null when it is, else why not. */
export function ownPrivateFolderProblem(path: string): string | null {
  let info: Stats;

  try {
    info = lstatSync(path);
  } catch {
    return "is missing";
  }
  if (info.isSymbolicLink()) return "is a link";
  if (!info.isDirectory()) return "isn't a folder";
  if (process.platform !== "win32" && info.uid !== serverUid()) return "belongs to another user";
  if (process.platform !== "win32" && (info.mode & 0o777) !== 0o700) return `has mode ${(info.mode & 0o777).toString(8)}, not 700`;
  return null;
}

/** A regular file the server's user may run, links followed. */
export function isRunnableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

