/**
 * Where an access key waits for the one git call that needs it: a folder in
 * memory outside the data folder (`/dev/shm` where there is one, else the
 * system's temporary folder when that is outside the data folder), made with
 * `mkdtemp` at start, 0700, removed at stop.
 *
 * For each call that needs the key the editor writes two files there, both
 * 0600, created without following links: the answer (`username=`,
 * `password=`) and a short `sh` script that holds no secret and hands the
 * answer out once, only for the repository's own protocol and host. git is
 * pointed at it for that call only (`credential.helper=!/bin/sh '<path>'`,
 * appended after the operator's GIT_CONFIG_*), so nothing in the folder is
 * ever executed: Docker mounts `/dev/shm` and its tmpfs folders `noexec`.
 * When the code host refuses the key, git runs the helper with `erase`, which
 * leaves a mark the editor reads after the call.
 */
import { createHash, randomBytes } from "node:crypto";
import { constants, existsSync, lstatSync, readdirSync } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, open, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { say } from "../messages/said";
import { shellQuote } from "./access";
import { checkOwnedPath, insideDataFolder, ownPrivateFolderProblem, serverUid } from "./owned-path";

/** The programs the helper runs, by absolute path. */
export const HELPER_PROGRAMS = ["/bin/sh", "/bin/mv", "/bin/cat", "/bin/rm"] as const;

// i18n: Said on a hosted editor when publishing or getting the latest versions couldn't start: the editor has no safe place to put the repository's access key for git (a developer's tool that sends the site's versions).
export const NOWHERE_SAFE = say({ id: "mbgnnnnf", defaultMessage: "This editor has nowhere safe to hand git its access key." });

/** Created with O_EXCL and O_NOFOLLOW, never through a link, with `mode`. */
export async function writeExclusive(path: string, content: string | Uint8Array, mode = 0o600): Promise<void> {
  const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), mode);

  try {
    await handle.writeFile(content);
    await handle.chmod(mode);
  } finally {
    await handle.close();
  }
}

export interface CallCredential {
  /** Appended after the operator's GIT_CONFIG_* for this call: the empty helper (dropping any before), then the editor's. */
  config: Array<[string, string]>;
  /** Whether git said the key was refused (the helper's `erase` left its mark). */
  refused(): boolean;
  /** Both files go, whatever happened. */
  dispose(): Promise<void>;
}

export interface KeyFolder {
  /** Where the folder was made (`/dev/shm`, or the temporary folder). */
  readonly base: string;
  readonly dir: string;
  /** Checks the folder (a folder, not a link, the server's user's, 0700). Throws with the reason. */
  check(): void;
  /** The files for one call. */
  prepare(input: { protocol: "https"; host: string; username: string; password: string }): Promise<CallCredential>;
  /** A folder for one pre-push run's input, 0711, under the base, outside the data folder. */
  inputFolder(): Promise<string>;
  dispose(): Promise<void>;
}

export type KeyFolderResult = { ok: true; folder: KeyFolder } | { ok: false; problem: string };

function installHash(dataDir: string): string {
  return createHash("sha256").update(dataDir).digest("hex").slice(0, 12);
}

function prefixFor(dataDir: string): string {
  return `galley-k-${installHash(dataDir)}-`;
}

/** The pre-push input folders of this install: `galley-p-<hash>-`, so its leftovers can be told from another install's. */
function inputPrefixFor(dataDir: string): string {
  return `galley-p-${installHash(dataDir)}-`;
}

/**
 * A folder for one pre-push run's input: 0711, under `base` (in memory,
 * outside the data folder), the server's user's. Removed by the caller.
 */
export async function makeInputFolder(base: string, dataDir: string): Promise<string> {
  const made = await mkdtemp(join(base, inputPrefixFor(dataDir)));

  // Readable by the site's user (under two users, its group), writable by the editor alone.
  await chmod(made, 0o711);
  const info = await lstat(made);

  if (info.isSymbolicLink() || !info.isDirectory() || info.uid !== serverUid()) throw new Error(`${made} isn't a folder of the server's user's.`);
  return made;
}

/**
 * A pre-push input folder when there is no key folder (an install reached
 * with its deploy key, where no key file is ever written): under the same
 * base, outside the data folder.
 */
export async function inputFolderWithoutKeys(dataDir: string, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const base = keyFolderBase(dataDir, env);

  if (!base) throw new Error("neither /dev/shm nor the system's temporary folder is outside the data folder");
  return makeInputFolder(base, dataDir);
}

/** Where key files can live for this data folder: in memory first, never inside the data folder. */
export function keyFolderBase(dataDir: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const candidates = ["/dev/shm", env.TMPDIR?.trim() || tmpdir()];

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      if (!lstatSync(candidate).isDirectory() && !existsSync(join(candidate, "."))) continue;
    } catch {
      continue;
    }
    if (insideDataFolder(candidate, dataDir)) continue;
    return candidate;
  }
  return null;
}

/** The programs the per-call helper names (/bin/sh, mv, cat, rm): they exist, and nobody but root (or the server's user) can change them. Null, or why not. */
export function helperProgramsProblem(): string | null {
  for (const program of HELPER_PROGRAMS) {
    if (!existsSync(program)) return `${program} doesn't exist`;
    const owned = checkOwnedPath(program);

    if (!owned.ok) return `${program} ${owned.reason}`;
  }
  return null;
}

/**
 * Makes the install's key folder. Leftovers of a crash of the same install
 * (folders with this install's name, the server's user's) are removed first,
 * without following any link; anything else with that name is left alone.
 */
export async function createKeyFolder(dataDir: string, env: NodeJS.ProcessEnv = process.env): Promise<KeyFolderResult> {
  if (process.platform === "win32") return { ok: false, problem: "key files can't be kept safely on Windows" };
  const base = keyFolderBase(dataDir, env);

  if (!base) return { ok: false, problem: "neither /dev/shm nor the system's temporary folder is outside the data folder" };
  const programs = helperProgramsProblem();

  if (programs) return { ok: false, problem: programs };
  const prefix = prefixFor(dataDir);
  const inputPrefix = inputPrefixFor(dataDir);

  // This install's leftovers of a crash: key folders and pre-push input folders.
  for (const name of readdirSafe(base)) {
    if (!name.startsWith(prefix) && !name.startsWith(inputPrefix)) continue;
    const path = join(base, name);

    try {
      const info = lstatSync(path);

      if (info.isDirectory() && !info.isSymbolicLink() && info.uid === serverUid()) await rm(path, { recursive: true, force: true });
    } catch {
      // Not ours to judge: left alone.
    }
  }
  let dir: string;

  try {
    dir = await mkdtemp(join(base, prefix));
  } catch (error) {
    return { ok: false, problem: `a folder couldn't be made in ${base} (${(error as NodeJS.ErrnoException).code ?? "error"})` };
  }
  const problem = ownPrivateFolderProblem(dir);

  if (problem) return { ok: false, problem: `${dir} ${problem}` };
  // A file written there is read back, so a folder that can't hold one is found now, not at the first call.
  const probe = join(dir, `probe-${randomBytes(6).toString("hex")}`);

  try {
    await writeExclusive(probe, "probe\n");
    if ((await readFile(probe, "utf8")) !== "probe\n") throw new Error("read back something else");
    await rm(probe, { force: true });
  } catch (error) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    return { ok: false, problem: `a file written in ${base} couldn't be read back (${error instanceof Error ? error.message : String(error)})` };
  }

  const check = () => {
    const why = ownPrivateFolderProblem(dir);

    if (why) throw new Error(`The key folder ${dir} ${why}.`);
  };

  const folder: KeyFolder = {
    base,
    dir,
    check,
    async prepare(input) {
      check();
      const call = join(dir, `c-${randomBytes(9).toString("hex")}`);

      await mkdir(call, { mode: 0o700 });
      const answer = join(call, "answer");
      const taken = join(call, "taken");
      const mark = join(call, "refused");
      const helper = join(call, "helper");

      if (/[\r\n]/.test(input.username) || /[\r\n]/.test(input.password) || /[\r\n']/.test(input.host)) throw new Error("A key or user name with a line break can't be handed to git.");
      await writeExclusive(answer, `username=${input.username}\npassword=${input.password}\n`);
      await writeExclusive(
        helper,
        [
          "# Written by the editor for one git call. Holds no secret.",
          'case "$1" in',
          "  get) ;;",
          `  erase) : > ${shellQuote(mark)}; exit 0 ;;`,
          "  *) exit 0 ;;",
          "esac",
          "protocol= host= user=no",
          'while IFS= read -r line && [ -n "$line" ]; do',
          '  case "$line" in',
          "    protocol=*) protocol=${line#protocol=} ;;",
          "    host=*) host=${line#host=} ;;",
          "    username=*) user=yes ;;",
          "  esac",
          "done",
          `[ "$protocol" = ${shellQuote(input.protocol)} ] && [ "$host" = ${shellQuote(input.host)} ] && [ "$user" = no ] || exit 0`,
          `/bin/mv -- ${shellQuote(answer)} ${shellQuote(taken)} 2>/dev/null || exit 0`,
          `/bin/cat -- ${shellQuote(taken)}`,
          `/bin/rm -f -- ${shellQuote(taken)}`,
          "",
        ].join("\n")
      );
      return {
        config: [
          ["credential.helper", ""],
          ["credential.helper", `!/bin/sh ${shellQuote(helper)}`],
        ],
        refused: () => existsSync(mark),
        dispose: () => rm(call, { recursive: true, force: true }),
      };
    },
    inputFolder() {
      return makeInputFolder(base, dataDir);
    },
    async dispose() {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    },
  };

  return { ok: true, folder };
}

function readdirSafe(path: string): string[] {
  try {
    return readdirSync(path);
  } catch {
    return [];
  }
}
