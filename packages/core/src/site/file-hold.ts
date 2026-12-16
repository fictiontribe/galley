/**
 * A lock file held across processes, for the stores that a server and the
 * command line both write. It is made with `wx` and held only while a store
 * reads and writes. One whose process is gone from this machine, or that is
 * older than a read and a write could take, was left by a process that
 * stopped half-way, and is taken over (one that can't be read, by its age
 * alone). A call that can't take it in time is refused.
 */
import { randomUUID } from "node:crypto";
import { link, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { setTimeout as pause } from "node:timers/promises";
import { z } from "zod";
import { GalleyError } from "../errors";
import { alive } from "../install/lock";
import type { Said } from "../messages/said";

const HOLD_STALE_MS = 10_000;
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

/** Takes the lock file, waiting while someone else holds it, for at most `waitMs`. Resolves to its release. */
export async function hold(file: string, waitMs: number, busy: () => Said): Promise<() => Promise<void>> {
  const mine = `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: randomUUID() })}\n`;
  const ours = async () => (await readFile(file, "utf8").catch(() => null)) === mine;
  const deadline = Date.now() + waitMs;

  for (;;) {
    try {
      await writeFile(file, mine, { flag: "wx", mode: 0o600 });
      return async () => {
        if (await ours()) await rm(file, { force: true });
      };
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
    }
    await dropIfStale(file);
    if (Date.now() >= deadline) throw new GalleyError("busy", busy());
    await pause(5 + Math.random() * 20);
  }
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
