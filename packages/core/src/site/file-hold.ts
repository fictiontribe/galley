/**
 * A lock file held across processes, for the stores that a server and the
 * command line both write. It is made with `wx` and held only while a store
 * reads and writes, and its holder renews it every few seconds while it
 * works. One whose process is gone from this machine, or that hasn't been
 * renewed for longer than that, was left by a process that stopped half-way,
 * and is taken over (one that can't be read, by its age alone). A call that
 * can't take it in time is refused. A store's write checks that it still
 * holds the lock just before it renames, so a holder that stalled for long
 * enough to lose the lock writes nothing.
 */
import { randomUUID } from "node:crypto";
import { link, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { setTimeout as pause } from "node:timers/promises";
import { z } from "zod";
import { GalleyError } from "../errors";
import { alive } from "../install/lock";
import type { Said } from "../messages/said";

const HOLD_STALE_MS = 10_000;
const HOLD_RENEW_MS = HOLD_STALE_MS / 3;
export const HOLD_WAIT_MS = 30_000;

const Holder = z.object({ pid: z.number(), hostname: z.string() });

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

/** A lock file this process holds. */
export interface Hold {
  /** Throws `busy` when the lock file is no longer this hold's, because another caller took it over. */
  check(): Promise<void>;
  /** Stops the renewals, and removes the file if it is still this hold's. */
  release(): Promise<void>;
}

/** Takes the lock file, waiting while someone else holds it, for at most `waitMs`. */
export async function hold(file: string, waitMs: number, busy: () => Said): Promise<Hold> {
  const mine = `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: randomUUID() })}\n`;
  const deadline = Date.now() + waitMs;

  for (;;) {
    try {
      await writeFile(file, mine, { flag: "wx", mode: 0o600 });
      return held(file, mine, busy);
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
    }
    await dropIfStale(file);
    if (Date.now() >= deadline) throw new GalleyError("busy", busy());
    await pause(5 + Math.random() * 20);
  }
}

function held(file: string, mine: string, busy: () => Said): Hold {
  const ours = async () => (await readFile(file, "utf8").catch(() => null)) === mine;
  const renew = async () => {
    if (!(await ours())) return;
    const now = new Date();

    await utimes(file, now, now);
  };
  // A failed renewal is ignored, since `check` is what keeps a write from landing once the lock is lost.
  const renewal = setInterval(() => void renew().catch(() => undefined), HOLD_RENEW_MS).unref();

  return {
    async check() {
      if (!(await ours())) throw new GalleyError("busy", busy());
    },
    async release() {
      clearInterval(renewal);
      if (await ours()) await rm(file, { force: true });
    },
  };
}

async function dropIfStale(file: string): Promise<void> {
  const [text, info] = await Promise.all([readFile(file, "utf8").catch(() => null), stat(file).catch(() => null)]);

  if (info === null) return;
  const holder = text === null ? undefined : Holder.safeParse(jsonOf(text)).data;
  const gone = holder !== undefined && holder.hostname === hostname() && !alive(holder.pid);

  if (!gone && Date.now() - info.mtimeMs < HOLD_STALE_MS) return;
  // Only the hold that was judged stale: another process may have taken it over and made its own since.
  // Moved to a name of this process's own first, so what is looked at again is what goes.
  const aside = `${file}.${randomUUID()}.stale`;

  try {
    await rename(file, aside);
  } catch (error) {
    if (hasCode(error, "ENOENT")) return;
    throw error;
  }
  try {
    const [movedText, moved] = await Promise.all([readFile(aside, "utf8").catch(() => null), stat(aside)]);

    if (movedText === text && moved.ino === info.ino && moved.mtimeMs === info.mtimeMs) return;
    // Another process's own hold: put back, never over one made meanwhile.
    await link(aside, file).catch((error: unknown) => {
      if (!hasCode(error, "EEXIST")) throw error;
    });
  } finally {
    await rm(aside, { force: true });
  }
}
