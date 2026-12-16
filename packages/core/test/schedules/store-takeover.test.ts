/**
 * Two processes can judge the same lock stale. The first takes it over and
 * makes its own; the second must not remove that one. The file system calls
 * are wrapped so the first process's takeover lands at the worst moment: just
 * before the second one acts on the lock it judged stale.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createScheduleStore } from "../../src/schedules";

const race = vi.hoisted(() => ({ lock: "", theirs: "" }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  const takenOverMeanwhile = async (path: unknown) => {
    if (!race.lock || path !== race.lock) return;
    race.lock = "";
    await real.rm(path);
    await real.writeFile(path, race.theirs, { flag: "wx" });
  };

  return {
    ...real,
    rm: async (...args: Parameters<typeof real.rm>) => {
      await takenOverMeanwhile(args[0]);
      return real.rm(...args);
    },
    rename: async (...args: Parameters<typeof real.rename>) => {
      await takenOverMeanwhile(args[0]);
      return real.rename(...args);
    },
    unlink: async (...args: Parameters<typeof real.unlink>) => {
      await takenOverMeanwhile(args[0]);
      return real.unlink(...args);
    },
  };
});

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("taking over a stale lock", () => {
  it("leaves the lock another process made after taking the same stale one over", { timeout: 10_000 }, async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "galley-sched-takeover-")));
    const lock = join(root, "state", "site-a", "releases.lock");
    const old = new Date(Date.now() - 60_000);
    const theirs = `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: "took-it-over" })}\n`;

    dirs.push(root);
    mkdirSync(join(root, "state", "site-a"), { recursive: true });
    writeFileSync(lock, `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: "left-behind" })}\n`);
    utimesSync(lock, old, old);
    race.lock = lock;
    race.theirs = theirs;
    const store = createScheduleStore(root, { waitMs: 300 });

    await expect(store.list("site-a")).rejects.toMatchObject({ code: "busy" });
    expect(race.lock).toBe("");
    expect(readFileSync(lock, "utf8")).toBe(theirs);
  });
});
