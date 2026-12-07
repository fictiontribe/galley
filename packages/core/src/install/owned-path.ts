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
import { accessSync, constants, lstatSync, readlinkSync, realpathSync, statSync, type Stats } from "node:fs";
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

function describeOwnerProblem(info: Stats, uid: number): string | null {
  if (info.uid !== 0 && info.uid !== uid) return "belongs to another user";
  if ((info.mode & 0o022) !== 0) return (info.mode & 0o002) !== 0 ? "is writable by others" : "is writable by its group";
  return null;
}

/** The most links followed on the way to one path, as the system's own limit (ELOOP) about. */
export const MAX_LINK_HOPS = 40;

/** What the editor tells an operator on Windows, where none of these checks mean anything. */
export const NOT_ON_WINDOWS = "On Windows this editor can't check who may change the files it trusts (file modes and owners aren't kept there), so it doesn't use them. Run it on Linux or macOS; the container image is Linux.";

/**
 * Nobody but its owner can change `path`: the path **as given** is walked
 * from `/`, one name at a time, and every folder passed through and every
 * link followed (to {@link MAX_LINK_HOPS}) must belong to root or to the
 * server's user, and every folder must be writable by its owner alone. A link
 * is followed where it points, from the folder it sits in, and that way is
 * walked the same. So a link anyone else could swap, or a folder on the
 * configured way that anyone else could write, fails, whatever it resolves
 * to now. A root-owned link in a root-owned folder (`/bin -> /usr/bin`,
 * `/tmp -> /private/tmp`) passes.
 *
 * With `missingOk`, a path that doesn't exist is judged by the walk up to its
 * nearest existing folder. With `stickyParentOk`, a folder of root's with the
 * sticky bit (the system's temporary folder) may stand on the way above the
 * path: only for a folder the editor makes itself and checks again once made.
 */
export function checkOwnedPath(path: string, options: { missingOk?: boolean; stickyParentOk?: boolean } = {}): OwnedPathResult {
  if (process.platform === "win32") return { ok: false, reason: NOT_ON_WINDOWS };
  const uid = serverUid();
  const fail = (reason: string, at?: string): OwnedPathResult => ({ ok: false, reason: at ? `${reason} (${at})` : reason });
  let ownedByServerUser = false;
  /** A sticky, everyone-writable folder of root's passed with `stickyParentOk`: allowed above the path, never as the path itself. */
  let stickyTarget: string | null = null;
  const judge = (at: string, info: Stats): string | null => {
    if (info.uid === uid && uid !== 0) ownedByServerUser = true;
    if (info.isSymbolicLink()) return info.uid !== 0 && info.uid !== uid ? "belongs to another user" : null;
    const problem = describeOwnerProblem(info, uid);

    if (!problem) return null;
    if (options.stickyParentOk && info.isDirectory() && info.uid === 0 && (info.mode & 0o1000) !== 0) {
      stickyTarget = at;
      return null;
    }
    return problem;
  };
  let rootInfo: Stats;

  try {
    rootInfo = lstatSync("/");
  } catch {
    return fail("can't be read", "/");
  }
  const rootProblem = judge("/", rootInfo);

  if (rootProblem) return fail(rootProblem, "/");
  let current = "/";
  const todo = resolve(path).split("/").filter(Boolean);
  let hops = 0;

  while (todo.length > 0) {
    const name = todo.shift()!;

    if (name === ".") continue;
    if (name === "..") {
      current = dirname(current);
      continue;
    }
    const next = join(current, name);
    let info: Stats;

    try {
      info = lstatSync(next);
    } catch {
      if (!options.missingOk) return fail("doesn't exist", next);
      // Missing from here on: nobody but the owner of `current` (checked) can make it.
      return { ok: true, ownedByServerUser, real: join(next, ...todo) };
    }
    const problem = judge(next, info);

    if (problem) return fail(problem, next);
    if (info.isSymbolicLink()) {
      hops += 1;
      if (hops > MAX_LINK_HOPS) return fail(`has more than ${MAX_LINK_HOPS} links on its way`, next);
      let target: string;

      try {
        target = readlinkSync(next);
      } catch {
        return fail("can't be read", next);
      }
      // Where the link points, walked from the folder it sits in (or from `/`).
      if (isAbsolute(target)) current = "/";
      todo.unshift(...target.split("/").filter(Boolean));
      continue;
    }
    if (todo.length > 0 && !info.isDirectory()) return fail("isn't a folder", next);
    current = next;
  }
  // The path itself may never be the everyone-writable folder: only stand above it.
  if (stickyTarget === current) return fail("is writable by others", current);
  return { ok: true, ownedByServerUser, real: current };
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
  if (process.platform === "win32") return NOT_ON_WINDOWS;
  if (info.uid !== serverUid()) return "belongs to another user";
  if ((info.mode & 0o777) !== 0o700) return `has mode ${(info.mode & 0o777).toString(8)}, not 700`;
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

