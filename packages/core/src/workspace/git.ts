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
 * How git reaches a repository's remote, per folder: a hosted install
 * registers its own key or access key for its one site's folder (see
 * install/access.ts). Kept here rather than in the process environment so
 * that only git calls made in that folder get it — never the site's own
 * dev, build or install commands, and never another folder's git.
 */
const remoteAccess = new Map<string, Record<string, string>>();

function folderKey(path: string): string {
  let real = resolve(path);

  try {
    real = realpathSync(real);
  } catch {
    // A folder that doesn't exist yet (a clone's target) is matched by its resolved path.
  }
  return real;
}

/** Every git call whose working folder is `root` or inside it gets `env` added. Returns the way to take it back. */
export function registerGitAccess(root: string, env: Record<string, string>): () => void {
  const keys = [...new Set([resolve(root), folderKey(root)])];

  for (const key of keys) remoteAccess.set(key, env);
  return () => {
    for (const key of keys) if (remoteAccess.get(key) === env) remoteAccess.delete(key);
  };
}

function accessFor(cwd: string | undefined): Record<string, string> | undefined {
  if (!cwd || remoteAccess.size === 0) return undefined;
  for (const candidate of new Set([resolve(cwd), folderKey(cwd)])) {
    for (const [root, env] of remoteAccess) {
      const rel = relative(root, candidate);

      if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) return env;
    }
  }
  return undefined;
}

export function gitEnv(extra?: Record<string, string>, readOnly = false, cwd?: string): NodeJS.ProcessEnv {
  return {
    // A repository's hooks (husky's, say) are the site's code: they get what the site's commands get.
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
    ...accessFor(cwd),
    ...extra,
  };
}

function plainFailure(result: RunResult, args: string[]): Said {
  const stderr = result.stderr;

  // i18n: Version history is the app's name for the site's saved versions (glossary).
  if (result.timedOut) return say({ id: "ofg0y1ia", defaultMessage: "Version history took too long to respond, so the action was stopped. Try again." });
  if (/dubious ownership/i.test(stderr)) {
    return say({ id: "m4jbteg3", defaultMessage: "This folder belongs to a different user on this computer, so its version history can't be used safely." });
  }
  if (/index\.lock/.test(stderr)) {
    return say({ id: "l538ladd", defaultMessage: "Another program is using this site's version history right now. Wait a moment and try again." });
  }
  // i18n: {command} is the git command that failed, such as push or fetch; it stays as written.
  return say({ id: "p2896aem", defaultMessage: "The site's version history couldn't do that ({command}). The technical details say why." }, { command: args[0] ?? "git" });
}

export async function runGit(cwd: string, args: string[], options: GitRunOptions = {}): Promise<GitResult> {
  const fullArgs = [...[...BASE_CONFIG, ...(options.config ?? [])].flatMap((c) => ["-c", c]), ...args];
  const result = await runCommand("git", fullArgs, {
    cwd,
    env: gitEnv(options.env, options.readOnly, cwd),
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
    throw new GalleyError("git", say({ id: "fn1602t6", defaultMessage: "Version history couldn't be started." }), result.spawnError.message);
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
