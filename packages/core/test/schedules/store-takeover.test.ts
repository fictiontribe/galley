/**
 * Two processes can judge the same lock stale. The first takes it over and
 * makes its own; the second must not remove that one. The file system calls
 * are wrapped so the first process's takeover lands at the worst moment: just
 * before the second one acts on the lock it judged stale.
 *
 * A write whose lock another process took over meanwhile must not land.
 * writeFile is wrapped so the takeover lands just after the temp file is
 * written.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createScheduleStore, type ScheduledRelease } from "../../src/schedules";

const race = vi.hoisted(() => ({ lock: "", theirs: "" }));
const steal = vi.hoisted(() => ({ lock: "", theirs: "" }));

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
    writeFile: async (...args: Parameters<typeof real.writeFile>) => {
      await real.writeFile(...args);
      if (!steal.lock || !String(args[0]).endsWith(".tmp")) return;
      const lock = steal.lock;

      steal.lock = "";
      await real.rm(lock);
      await real.writeFile(lock, steal.theirs, { flag: "wx" });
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
    const lock = join(root, "schedules", "site-a.lock");
    const old = new Date(Date.now() - 60_000);
    const theirs = `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: "took-it-over" })}\n`;

    dirs.push(root);
    mkdirSync(join(root, "schedules"));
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

describe("a write whose lock was taken over", () => {
  it("writes nothing, says the releases are busy and leaves no temp file", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "galley-sched-takeover-")));
    const dir = join(root, "schedules");
    const file = join(dir, "site-a.json");
    const theirs = `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: "took-it-over" })}\n`;
    const scheduled = (id: string): ScheduledRelease => ({
      id,
      siteId: "site-a",
      createdAt: "2026-12-01T12:00:00.000Z",
      scheduledAt: "2026-12-02T12:00:00.000Z",
      message: "Launch",
      author: { name: "Maya Editor", email: "maya@example.org" },
      deployAfterPublish: false,
      state: "scheduled",
      files: [{ path: "src/content/pages/about.md", status: "modified", contentBase64: "" }],
    });
    const store = createScheduleStore(root);

    dirs.push(root);
    await store.update("site-a", "sched-1", () => scheduled("sched-1"));
    const before = readFileSync(file, "utf8");

    steal.lock = join(dir, "site-a.lock");
    steal.theirs = theirs;
    await expect(store.update("site-a", "sched-2", () => scheduled("sched-2"))).rejects.toMatchObject({ code: "busy" });
    expect(steal.lock).toBe("");
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    expect(readFileSync(join(dir, "site-a.lock"), "utf8")).toBe(theirs);
  });
});
