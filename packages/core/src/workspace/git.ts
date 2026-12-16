/**
 * A thin wrapper over the `git` binary.
 *
 * Every call: an argument array (never a shell string), `core.quotepath=off`
 * so unusual filenames come back as their bytes, literal pathspecs so a file
 * called `*.md` or `:x` means that file, no prompts (GIT_TERMINAL_PROMPT=0 and
 * no controlling terminal — see exec.ts), no pager, no editor, the C locale so
 * messages can be classified, and a timeout.
 */
import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { GalleyError } from "../errors";
import { withoutHiddenVariables } from "./command";
import { runCommand, type RunResult } from "./exec";
import { redactRemoteUrl } from "./remote";
import type { Said } from "../messages/said";
import { say } from "../messages/said";

export const GIT_TIMEOUT_MS = 30_000;
export const GIT_NETWORK_TIMEOUT_MS = 120_000;

export interface GitRunOptions {
  timeoutMs?: number;
  input?: string | Uint8Array;
  env?: Record<string, string>;
  /** Extra `-c key=value` settings for this call only. */
  config?: string[];
  /** Return the result instead of throwing when git exits non-zero. */
  allowFailure?: boolean;
  /**
   * Read-only call: sets GIT_OPTIONAL_LOCKS=0 so `status` does not rewrite the
   * index (which would wake the watcher and race with the user's own git).
   */
  readOnly?: boolean;
  onLine?: (line: string, stream: "stdout" | "stderr") => void;
  /**
   * A call that talks to the code host and carries a key. Only the editor's
   * own copy of the repository makes such calls (install/copy.ts, which runs
   * git itself): `runGit` refuses them, so nothing in a site's repository is
   * ever given a key.
   */
  network?: boolean;
}

export interface GitResult {
  code: number;
  stdout: Buffer;
  /** stdout decoded as UTF-8. */
  text: string;
  stderr: string;
  timedOut: boolean;
}

export interface RepoInfo {
  /** Absolute path of the repository's top level. */
  topLevel: string;
  /** The site root's position inside the repo, "" or "apps/site/" (POSIX, trailing slash). */
  prefix: string;
  /** Absolute path of the git directory. */
  gitDir: string;
}

export interface Git {
  readonly root: string;
  /** Run `git <args>` in the root. Throws GitCommandError on failure unless allowFailure. */
  run(args: string[], options?: GitRunOptions): Promise<GitResult>;
  isRepository(): Promise<boolean>;
  /** null when the root is not inside a work tree. */
  info(): Promise<RepoInfo | null>;
  /** Checked-out branch name; null when HEAD is detached or the root is not a repo. */
  currentBranch(): Promise<string | null>;
  /** Full hash of HEAD; null in a repo with no commits yet. */
  head(): Promise<string | null>;
  remotes(): Promise<string[]>;
  remoteUrl(remote: string): Promise<string | null>;
}

/** A git command that failed. `message` is plain; `detail` has git's own words. */
export class GitCommandError extends GalleyError {
  readonly exitCode: number;
  readonly stderr: string;
  readonly timedOut: boolean;

  constructor(said: Said, result: Pick<GitResult, "code" | "stderr" | "timedOut">, args: string[]) {
    // The detail is shown behind "Technical details": an address in it never carries what signs in to it.
    super("git", said, redactRemoteUrl(`git ${args.join(" ")} → exit ${result.code}${result.timedOut ? " (timed out)" : ""}\n${result.stderr.trim()}`));
    this.name = "GitCommandError";
    this.exitCode = result.code;
    this.stderr = result.stderr;
    this.timedOut = result.timedOut;
  }
}

const BASE_CONFIG = [
  "core.quotepath=off",
  "color.ui=never",
  // A repository's own config could name an fsmonitor program that git would
  // execute on every status. Opening a folder must not run its code.
  "core.fsmonitor=false",
  "advice.detachedHead=false",
  "protocol.ext.allow=never",
];

/**
 * How a hosted install reaches its site's code host: never from the site's
 * own repository. A hosted install registers, for its one site's folder, a
 * `SiteRemote` (install/copy.ts): looks and pushes then go through the
 * editor's own copy of the repository, outside the data folder, where git
 * reads no settings of the site's, and the site's repository only exchanges
 * versions with that copy, with no key in reach. Without one (local mode, the
 * desktop app, a repository on the server's own disk) the site's own remote
 * is used, as always. No git call in the site's folder is ever given a key,
 * a helper, an askpass or an SSH key.
 */
export type SiteRemoteLook = { ok: true } | { ok: false; stderr: string; timedOut: boolean; problem?: string };

export interface SitePush {
  pushed: boolean;
  pushError?: string;
  detail?: string;
}

export interface SiteRemote {
  /** The address the editor is pinned to: what compare links and `gh --repo` name. */
  address(): string | null;
  /** Fetches `branch` into the copy, then hands it to the site's `ref`. */
  look(input: { top: string; remote: string; branch: string; ref: string }): Promise<SiteRemoteLook>;
  /**
   * Sends the site's `commit` to `branch`: the site's pre-push hook, the
   * hand-over into the copy, the ancestry check, the push by object id with
   * its lease, and the site's `refs/remotes/<remote>/<branch>` brought up.
   */
  push(input: { top: string; remote: string; branch: string; commit: string; localRef: string; newBranch: boolean; review?: boolean }): Promise<SitePush>;
}

const siteRemotes = new Map<string, SiteRemote>();

function folderKey(path: string): string {
  let real = resolve(path);

  try {
    real = realpathSync(real);
  } catch {
    // A folder that doesn't exist yet is matched by its resolved path.
  }
  return real;
}

/** Looks and pushes for the repository at `root` (or a folder inside it) go through `remote`. Returns the way to take it back. */
export function registerSiteRemote(root: string, remote: SiteRemote): () => void {
  const keys = [...new Set([resolve(root), folderKey(root)])];

  for (const key of keys) siteRemotes.set(key, remote);
  return () => {
    for (const key of keys) if (siteRemotes.get(key) === remote) siteRemotes.delete(key);
  };
}

/** The site remote registered for `cwd`'s repository, if any. */
export function siteRemoteFor(cwd: string | undefined): SiteRemote | undefined {
  if (!cwd || siteRemotes.size === 0) return undefined;
  for (const candidate of new Set([resolve(cwd), folderKey(cwd)])) {
    for (const [root, remote] of siteRemotes) {
      const rel = relative(root, candidate);

      if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) return remote;
    }
  }
  return undefined;
}

/**
 * The environment of every git call in a site's repository: the process's,
 * without the names hidden from the site's commands (a hosted install's
 * secrets, and the repository key program's variables). A repository's hooks
 * (husky's, say) are the site's code: they get what the site's commands get.
 */
export function gitEnv(extra?: Record<string, string>, readOnly = false): NodeJS.ProcessEnv {
  return {
    ...withoutHiddenVariables(process.env),
    GIT_TERMINAL_PROMPT: "0",
    GIT_LITERAL_PATHSPECS: "1",
    GIT_PAGER: "cat",
    PAGER: "cat",
    GIT_EDITOR: ":",
    GIT_MERGE_AUTOEDIT: "no",
    LC_ALL: "C",
    LANG: "C",
    ...(readOnly ? { GIT_OPTIONAL_LOCKS: "0" } : {}),
    ...extra,
  };
}

export const INDEX_LOCKED = say({ id: "l538ladd", defaultMessage: "Another program is using this site's version history right now. Wait a moment and try again." });

function plainFailure(result: RunResult, args: string[]): Said {
  const stderr = result.stderr;

  // i18n: Version history is the app's name for the site's saved versions (glossary).
  if (result.timedOut) return say({ id: "ofg0y1ia", defaultMessage: "Version history took too long to respond, so the action was stopped. Try again." });
  if (/dubious ownership/i.test(stderr)) {
    return say({ id: "m4jbteg3", defaultMessage: "This folder belongs to a different user on this computer, so its version history can't be used safely." });
  }
  if (/index\.lock/.test(stderr)) return INDEX_LOCKED;
  // i18n: {command} is the git command that failed, such as push or fetch; it stays as written.
  return say({ id: "p2896aem", defaultMessage: "The site's version history couldn't do that ({command}). The technical details say why." }, { command: args[0] ?? "git" });
}

export const NETWORK_ONLY_IN_COPY = say({ id: "h261np17", defaultMessage: "A git call that carries a key runs only in the editor's own copy of the repository." });

export async function runGit(cwd: string, args: string[], options: GitRunOptions = {}): Promise<GitResult> {
  if (options.network) throw new GalleyError("internal", NETWORK_ONLY_IN_COPY, `git ${args[0] ?? ""} in ${cwd}`);
  const fullArgs = [...[...BASE_CONFIG, ...(options.config ?? [])].flatMap((c) => ["-c", c]), ...args];
  const result = await runCommand("git", fullArgs, {
    cwd,
    env: gitEnv(options.env, options.readOnly),
    timeoutMs: options.timeoutMs ?? GIT_TIMEOUT_MS,
    input: options.input,
    onLine: options.onLine,
  });

  if (result.spawnError) {
    if (result.spawnError.code === "ENOENT") {
      throw new GalleyError(
        "unconfigured",
        say({ id: "n37d6x0x", defaultMessage: "Git isn't installed on this computer. Install it from git-scm.com, then try again." }),
        result.spawnError.message
      );
    }
    throw new GalleyError("git", say({ id: "esau9yfb", defaultMessage: "Version history couldn't be started." }), result.spawnError.message);
  }
  const out: GitResult = {
    code: result.code,
    stdout: result.stdout,
    text: result.stdout.toString("utf8"),
    stderr: result.stderr,
    timedOut: result.timedOut,
  };

  if (out.code !== 0 && !options.allowFailure) throw new GitCommandError(plainFailure(result, args), out, args);
  return out;
}

/**
 * `git -C <root> <args>` started from `/`: a step in the site's repository
 * whose path is resolved by git itself, not by the process that starts it
 * (so that, run as another user, it follows no link with the editor's
 * rights). Hooks off.
 */
export async function runGitAt(root: string, args: string[], options: GitRunOptions = {}): Promise<GitResult> {
  if (options.network) throw new GalleyError("internal", NETWORK_ONLY_IN_COPY, `git ${args[0] ?? ""} in ${root}`);
  const fullArgs = ["-C", root, ...[...BASE_CONFIG, "core.hooksPath=/dev/null", ...(options.config ?? [])].flatMap((c) => ["-c", c]), ...args];
  const result = await runCommand("git", fullArgs, {
    cwd: "/",
    env: gitEnv(options.env, options.readOnly),
    timeoutMs: options.timeoutMs ?? GIT_TIMEOUT_MS,
    input: options.input,
    onLine: options.onLine,
  });

  if (result.spawnError) throw new GalleyError("git", say({ id: "esau9yfb", defaultMessage: "Version history couldn't be started." }), result.spawnError.message);
  const out: GitResult = { code: result.code, stdout: result.stdout, text: result.stdout.toString("utf8"), stderr: result.stderr, timedOut: result.timedOut };

  if (out.code !== 0 && !options.allowFailure) throw new GitCommandError(plainFailure(result, args), out, args);
  return out;
}

/** Splits NUL-terminated output, dropping the trailing empty record. */
export function splitNul(text: string): string[] {
  const parts = text.split("\0");

  if (parts[parts.length - 1] === "") parts.pop();
  return parts;
}

export function git(root: string): Git {
  let cachedInfo: RepoInfo | null | undefined;

  const run = (args: string[], options?: GitRunOptions) => runGit(root, args, options);

  return {
    root,
    run,
    async isRepository() {
      return (await this.info()) !== null;
    },
    async info() {
      // Cached once positive: a work tree does not stop being one under us in
      // a way we could recover from anyway. Negative answers are re-checked so
      // a `git init` in a terminal is noticed.
      if (cachedInfo) return cachedInfo;
      const result = await run(
        ["rev-parse", "--is-inside-work-tree", "--show-toplevel", "--show-prefix", "--absolute-git-dir"],
        { allowFailure: true, readOnly: true }
      );

      if (result.code !== 0) return null;
      const [inside, topLevel, prefix, gitDir] = result.text.split("\n");

      if (inside?.trim() !== "true" || !topLevel || !gitDir) return null;
      cachedInfo = { topLevel: topLevel.trim(), prefix: (prefix ?? "").trim(), gitDir: gitDir.trim() };
      return cachedInfo;
    },
    async currentBranch() {
      const result = await run(["symbolic-ref", "-q", "--short", "HEAD"], { allowFailure: true, readOnly: true });

      return result.code === 0 ? result.text.trim() || null : null;
    },
    async head() {
      const result = await run(["rev-parse", "-q", "--verify", "HEAD^{commit}"], {
        allowFailure: true,
        readOnly: true,
      });

      return result.code === 0 ? result.text.trim() || null : null;
    },
    async remotes() {
      const result = await run(["remote"], { allowFailure: true, readOnly: true });

      return result.code === 0 ? result.text.split("\n").map((r) => r.trim()).filter(Boolean) : [];
    },
    async remoteUrl(remote: string) {
      const result = await run(["remote", "get-url", "--", remote], { allowFailure: true, readOnly: true });

      return result.code === 0 ? result.text.trim() || null : null;
    },
  };
}
