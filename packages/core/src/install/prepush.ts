/**
 * The site's pre-push hook, run by the editor before a push from its own copy
 * of the repository, with no key in reach: so publishing still runs the
 * site's checks, and the push then carries a lease on exactly what the hook
 * was told.
 *
 * Two routes, chosen once by whether this git's `git hook run -h` lists
 * `--to-stdin` (git 2.54 and later; 2.39 has `git hook run` but refuses the
 * option):
 *
 * - `git hook run --ignore-missing --to-stdin=<file> pre-push -- <remote> <address>`
 *   in the site's repository: the hook folder's pre-push and every
 *   config-defined pre-push hook, as `git push` would run them. `<file>` is a
 *   regular file, because git opens it again for each hook (a pipe would give
 *   the lines to the first hook only). It lives in a folder made for the run
 *   outside the data folder, and holds only object ids and ref names.
 * - Without it: `git rev-parse --git-path hooks/pre-push` (which honours
 *   `core.hooksPath`) from the top of the site's repository, and that hook,
 *   if there is one it may run, with the lines on its standard input, in the
 *   environment git itself gives a hook.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { runCommand } from "../workspace/exec";
import { gitEnv } from "../workspace/git";
import { isRunnableFile } from "./owned-path";
import { writeExclusive } from "./key-folder";

export type HookRoute = "to-stdin" | "direct";

/** A pre-push hook gets five minutes, as the commit hooks do. */
export const PRE_PUSH_TIMEOUT_MS = 5 * 60_000;

let route: Promise<HookRoute> | null = null;

/** Which route this git takes: asked once, in an empty repository of the editor's. */
export function hookRoute(): Promise<HookRoute> {
  route ??= (async () => {
    const dir = await mkdtemp(join(tmpdir(), "galley-hook-probe-"));

    try {
      await runCommand("git", ["init", "-q", "--bare", "--template=", dir], { cwd: "/", env: gitEnv(), timeoutMs: 30_000 });
      const help = await runCommand("git", ["hook", "run", "-h"], { cwd: dir, env: { ...gitEnv(), GIT_DIR: dir }, timeoutMs: 30_000 });

      return `${help.stdout.toString("utf8")}\n${help.stderr}`.includes("--to-stdin") ? "to-stdin" : "direct";
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  })();
  return route;
}

/** Tests: choose the route by hand (null: ask git again). */
export function setHookRoute(forced: HookRoute | null): void {
  route = forced ? Promise.resolve(forced) : null;
}

export interface PrePushLine {
  localRef: string;
  localOid: string;
  remoteRef: string;
  /** The copy's record of the code host's branch; all zeros when the branch doesn't exist there. */
  remoteOid: string;
}

export interface PrePushResult {
  ok: boolean;
  code: number;
  timedOut: boolean;
  /** What the hook printed (stderr, then stdout), for "Technical details". */
  output: string;
  /** Whether a hook ran at all. */
  ran: boolean;
}

/** One line per ref, in the form git writes. */
export function prePushInput(lines: PrePushLine[]): string {
  return lines.map((line) => `${line.localRef} ${line.localOid} ${line.remoteRef} ${line.remoteOid}\n`).join("");
}

/**
 * Runs the site's pre-push hooks for a push of `lines` to `address`. `top` is
 * the top of the site's repository. Every git call here runs as a site-side
 * step: from `/`, the repository named with `-C`, the site's environment (no
 * key, helper, askpass or SSH key in it).
 */
export async function runPrePush(input: {
  top: string;
  remote: string;
  address: string;
  lines: PrePushLine[];
  /** Where the input file's folder is made (in memory, outside the data folder). */
  inputBase: () => Promise<string>;
  timeoutMs?: number;
}): Promise<PrePushResult> {
  const timeoutMs = input.timeoutMs ?? PRE_PUSH_TIMEOUT_MS;
  const text = prePushInput(input.lines);
  const env = gitEnv();

  if ((await hookRoute()) === "to-stdin") {
    const folder = await input.inputBase();

    try {
      const file = join(folder, "pre-push-input");

      await writeExclusive(file, text, 0o644);
      const result = await runCommand(
        "git",
        ["-C", input.top, "hook", "run", "--ignore-missing", `--to-stdin=${file}`, "pre-push", "--", input.remote, input.address],
        { cwd: "/", env, timeoutMs }
      );

      return { ok: result.code === 0 && !result.timedOut, code: result.code, timedOut: result.timedOut, output: output(result.stdout.toString("utf8"), result.stderr), ran: true };
    } finally {
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
  }
  const where = await runCommand("git", ["-C", input.top, "rev-parse", "--git-path", "hooks/pre-push"], { cwd: "/", env, timeoutMs: 30_000 });

  if (where.code !== 0) return { ok: false, code: where.code, timedOut: where.timedOut, output: output("", where.stderr), ran: false };
  const relativePath = where.stdout.toString("utf8").trim();
  const hook = isAbsolute(relativePath) ? relativePath : join(input.top, relativePath);

  // "Not found" is no hook; one that isn't executable is skipped, as git skips it.
  if (!isRunnableFile(hook)) return { ok: true, code: 0, timedOut: false, output: "", ran: false };
  const execPath = (await runCommand("git", ["--exec-path"], { cwd: "/", env, timeoutMs: 30_000 })).stdout.toString("utf8").trim();
  const result = await runCommand(hook, [input.remote, input.address], {
    cwd: input.top,
    env: { ...env, GIT_EXEC_PATH: execPath, GIT_PREFIX: "", PATH: [execPath, env.PATH].filter(Boolean).join(":") },
    timeoutMs,
    input: text,
  });

  return { ok: result.code === 0 && !result.timedOut, code: result.code, timedOut: result.timedOut, output: output(result.stdout.toString("utf8"), result.stderr), ran: true };
}

function output(stdout: string, stderr: string): string {
  return [stderr.trim(), stdout.trim()].filter(Boolean).join("\n").slice(-8000);
}

