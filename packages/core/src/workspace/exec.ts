/**
 * Process runner shared by git, build and install.
 *
 * Always an argument array, never a shell string. On POSIX every child gets
 * its own session (`detached: true` → setsid), which does two jobs: a timeout
 * can kill the whole process group (credential helpers, ssh, npm's script
 * shell), and the child has no controlling terminal, so nothing it spawns —
 * ssh asking for a passphrase, a host-key confirmation — can block on a
 * prompt the user will never see.
 */
import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";

export const IS_WINDOWS = process.platform === "win32";

export interface RunOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  /** Kill the process (group) after this long. */
  timeoutMs: number;
  input?: string | Uint8Array;
  /** Stop collecting stdout beyond this many bytes (the process keeps running, unless `stopOnStdoutOverflow`). */
  maxStdoutBytes?: number;
  /** Past `maxStdoutBytes`, stop the process group at once and say so (`overflow`). */
  stopOnStdoutOverflow?: boolean;
  /** Called for every complete stderr/stdout line, for progress parsing. */
  onLine?: (line: string, stream: "stdout" | "stderr") => void;
  /** Windows .cmd shims only (see command.ts); never a user-supplied string. */
  shell?: boolean;
  /** What the program is told its own name is (`argv[0]`), when it isn't `command`. */
  argv0?: string;
  /** Stops the process group when aborted (a server stopping), like a time-out. */
  signal?: AbortSignal;
  /** Keep only the last this many characters of stderr (default 64 KB). */
  maxStderrChars?: number;
}

export interface RunResult {
  /** Exit code; -1 when killed by a signal or never started. */
  code: number;
  stdout: Buffer;
  stderr: string;
  timedOut: boolean;
  /** Set when the binary could not be started at all (ENOENT, EACCES…). */
  spawnError?: NodeJS.ErrnoException;
  /**
   * The process exited, but something it left behind still held its output
   * open, so the result was settled without waiting for it: what was read may
   * be incomplete.
   */
  cutShort?: boolean;
  /** Settled while some process still held the output open (a child that left the group): it was left running. */
  leftRunning?: boolean;
  /** Standard output passed `maxStdoutBytes` with `stopOnStdoutOverflow`: the process was stopped. */
  overflow?: boolean;
  /** Stopped because `signal` was aborted. */
  aborted?: boolean;
}

/** After the process exits, how long its output may still take to arrive before the result is settled without it. */
export const DRAIN_MS = 1000;
/** After SIGKILL, how long before the result is settled whatever still holds the output. */
const AFTER_KILL_MS = 2000;

/** Kill a child and everything it spawned. Safe to call on an exited child. */
export function killTree(child: ChildProcess, signal: NodeJS.Signals = "SIGTERM"): void {
  const pid = child.pid;

  if (pid === undefined) return;
  if (IS_WINDOWS) {
    // taskkill /T walks the tree; there are no process groups to signal.
    const killer = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });

    killer.on("error", () => child.kill());
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // Already gone.
    }
  }
}

export function spawnOptions(cwd: string, env: NodeJS.ProcessEnv | undefined, shell = false): SpawnOptions {
  return {
    cwd,
    env: env ?? process.env,
    stdio: ["pipe", "pipe", "pipe"],
    detached: !IS_WINDOWS,
    windowsHide: true,
    shell,
  };
}

/**
 * Runs a program and resolves with what it said. It always resolves: on the
 * child's `close`; or, once the child has exited, after `DRAIN_MS` more even
 * if something it left behind (a process that left its group) still holds its
 * output open (`cutShort`); or, at the time limit, after SIGTERM, SIGKILL two
 * seconds later, and two seconds more, whatever still holds the pipes then.
 */
export function runCommand(command: string, args: string[], options: RunOptions): Promise<RunResult> {
  return new Promise((resolve) => {
    const stdoutChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderr = "";
    let timedOut = false;
    let overflow = false;
    let aborted = false;
    let settled = false;
    let exitCode: number | null = null;
    const max = options.maxStdoutBytes ?? 256 * 1024 * 1024;
    const keepStderr = options.maxStderrChars ?? 64 * 1024;
    const lineBuffers = { stdout: "", stderr: "" };
    const timers: NodeJS.Timeout[] = [];

    let child: ChildProcess;

    try {
      child = spawn(command, args, { ...spawnOptions(options.cwd, options.env, options.shell), ...(options.argv0 !== undefined ? { argv0: options.argv0 } : {}) });
    } catch (error) {
      resolve({
        code: -1,
        stdout: Buffer.alloc(0),
        stderr: "",
        timedOut: false,
        spawnError: error as NodeJS.ErrnoException,
      });
      return;
    }

    const later = (ms: number, run: () => void) => {
      const timer = setTimeout(run, ms);

      timer.unref?.();
      timers.push(timer);
    };

    /** Stops the whole group: SIGTERM, SIGKILL two seconds later, and two seconds after that the result is settled whatever holds the pipes. */
    const stop = (first: NodeJS.Signals = "SIGTERM") => {
      killTree(child, first);
      later(AFTER_KILL_MS, () => {
        killTree(child, "SIGKILL");
        later(AFTER_KILL_MS, () => {
          finish({ code: exitCode ?? -1, stdout: Buffer.concat(stdoutChunks), stderr, timedOut, leftRunning: true }, true);
        });
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, options.timeoutMs);

    const onAbort = () => {
      aborted = true;
      stop();
    };

    if (options.signal?.aborted) queueMicrotask(onAbort);
    else options.signal?.addEventListener("abort", onAbort, { once: true });

    const feedLines = (stream: "stdout" | "stderr", text: string) => {
      if (!options.onLine) return;
      const combined = lineBuffers[stream] + text;
      // Progress output rewrites one line with \r, so treat it as a break too.
      const parts = combined.split(/\r\n|\r|\n/);

      lineBuffers[stream] = parts.pop() ?? "";
      for (const part of parts) if (part) options.onLine(part, stream);
    };

    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdoutBytes < max) {
        stdoutChunks.push(chunk);
      }
      stdoutBytes += chunk.length;
      if (stdoutBytes > max && options.stopOnStdoutOverflow && !overflow) {
        overflow = true;
        stop("SIGKILL");
      }
      if (options.onLine) feedLines("stdout", chunk.toString("utf8"));
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8");

      // stderr is for messages; keep the tail so a chatty tool cannot exhaust memory.
      stderr = (stderr + text).slice(-keepStderr);
      feedLines("stderr", text);
    });

    const finish = (result: RunResult, pipesStillOpen = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const pending of timers) clearTimeout(pending);
      options.signal?.removeEventListener("abort", onAbort);
      if (pipesStillOpen) {
        // Whatever still holds them can no longer hold this result.
        child.stdout?.destroy();
        child.stderr?.destroy();
        child.stdin?.destroy();
      }
      for (const stream of ["stdout", "stderr"] as const) {
        if (lineBuffers[stream] && options.onLine) options.onLine(lineBuffers[stream], stream);
      }
      resolve({
        ...result,
        ...(overflow ? { overflow: true } : {}),
        ...(aborted ? { aborted: true } : {}),
        stdout: overflow ? Buffer.concat(stdoutChunks).subarray(0, max) : result.stdout,
      });
    };

    child.on("error", (error: NodeJS.ErrnoException) => {
      finish({ code: -1, stdout: Buffer.alloc(0), stderr, timedOut, spawnError: error });
    });
    child.on("exit", (code) => {
      exitCode = code ?? -1;
      // A process it started that left its group may still hold the output open: the result doesn't wait for it for ever.
      later(DRAIN_MS, () => finish({ code: exitCode ?? -1, stdout: Buffer.concat(stdoutChunks), stderr, timedOut, cutShort: true, leftRunning: true }, true));
    });
    child.on("close", (code) => {
      finish({ code: code ?? exitCode ?? -1, stdout: Buffer.concat(stdoutChunks), stderr, timedOut });
    });

    child.stdin?.on("error", () => {
      // The child may exit before reading its input; that is reported by its exit code.
    });
    if (options.input !== undefined) child.stdin?.end(options.input);
    else child.stdin?.end();
  });
}

/** Last `count` non-empty lines of some output. */
export function tailLines(text: string, count: number): string {
  const lines = text.split(/\r\n|\r|\n/).filter((line) => line.trim() !== "");

  return lines.slice(-count).join("\n");
}

/** Remove ANSI colour/cursor sequences tools print even when asked not to. */
export function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g, "");
}
