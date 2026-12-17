/**
 * Two processes can judge the same lock stale. The first takes it over and
 * makes its own; the second must not remove that one. The file system calls
 * are wrapped so the first process's takeover lands at the worst moment: just
 * before the second one acts on the lock it judged stale.
 *
 * A write whose lock another process took over meanwhile must not land.
 * writeFile is wrapped so the takeover lands just after the temp file is
 * written. Nor may taking up an earlier version's list move it aside or put
 * the folder in its place: lstat is wrapped so the takeover lands just after
 * the store looks at the old place.
 */
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createScheduleStore, type ScheduledRelease } from "../../src/schedules";

const race = vi.hoisted(() => ({ lock: "", theirs: "" }));
/** `after`: ".tmp" steals the lock once a temp file is written, a path once that path is looked at. */
const steal = vi.hoisted(() => ({ lock: "", theirs: "", after: "" }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  const takenOverMeanwhile = async (path: unknown) => {
    if (!race.lock || path !== race.lock) return;
    race.lock = "";
    await real.rm(path);
    await real.writeFile(path, race.theirs, { flag: "wx" });
  };
  const stolen = async () => {
    const lock = steal.lock;

    steal.lock = "";
    await real.rm(lock);
    await real.writeFile(lock, steal.theirs, { flag: "wx" });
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
      if (steal.lock && steal.after === ".tmp" && String(args[0]).endsWith(".tmp")) await stolen();
    },
    lstat: (async (...args: Parameters<typeof real.lstat>) => {
      try {
        return await real.lstat(...args);
      } finally {
        if (steal.lock && steal.after === String(args[0])) await stolen();
      }
    }) as typeof real.lstat,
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

const takeover = `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: "took-it-over" })}\n`;

function scheduled(id: string): ScheduledRelease {
  return {
    id,
    siteId: "site-a",
    createdAt: "2026-12-01T12:00:00.000Z",
    scheduledAt: "2026-12-02T12:00:00.000Z",
    message: "Launch",
    author: { name: "Maya Editor", email: "maya@example.org" },
    deployAfterPublish: false,
    state: "scheduled",
    files: [{ path: "src/content/pages/about.md", status: "modified", contentBase64: "" }],
  };
}

/** A home with site-a's state folder and the folder earlier versions kept lists in. */
function home(): { root: string; dir: string; lock: string; old: string } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "galley-sched-takeover-")));
  const dir = join(root, "state", "site-a");

  dirs.push(root);
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, "schedules"), { recursive: true });
  return { root, dir, lock: join(dir, "releases.lock"), old: join(root, "schedules", "site-a.json") };
}

describe("a write whose lock was taken over", () => {
  it("writes nothing, says the releases are busy and leaves no temp file", async () => {
    const { root, dir, lock } = home();
    const file = join(dir, "releases.json");
    const store = createScheduleStore(root);

    await store.update("site-a", "sched-1", () => scheduled("sched-1"));
    const before = readFileSync(file, "utf8");

    Object.assign(steal, { lock, theirs: takeover, after: ".tmp" });
    await expect(store.update("site-a", "sched-2", () => scheduled("sched-2"))).rejects.toMatchObject({ code: "busy" });
    expect(steal.lock).toBe("");
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    expect(readFileSync(lock, "utf8")).toBe(takeover);
  });
});

describe("taking up an earlier version's list when the lock was taken over", () => {
  it("leaves the list in the old place, moves nothing aside and makes no folder", async () => {
    const { root, lock, old } = home();
    const saved = JSON.stringify({ version: 1, schedules: [scheduled("sched-1")] });
    const store = createScheduleStore(root);

    writeFileSync(old, saved);
    Object.assign(steal, { lock, theirs: takeover, after: old });
    await expect(store.adopt("site-a", (earlier, save) => save(earlier))).rejects.toMatchObject({ code: "busy" });
    expect(steal.lock).toBe("");
    expect(lstatSync(old).isFile()).toBe(true);
    expect(readFileSync(old, "utf8")).toBe(saved);
    expect(readdirSync(join(root, "schedules")).filter((name) => name.includes(".moving-"))).toEqual([]);
    expect(readFileSync(lock, "utf8")).toBe(takeover);
  });

  it("makes no folder in the old place of a site that had no list there", async () => {
    const { root, lock, old } = home();
    const store = createScheduleStore(root);

    Object.assign(steal, { lock, theirs: takeover, after: old });
    await expect(store.adopt("site-a", (earlier, save) => save(earlier))).rejects.toMatchObject({ code: "busy" });
    expect(steal.lock).toBe("");
    expect(existsSync(old)).toBe(false);
    expect(readFileSync(lock, "utf8")).toBe(takeover);
  });
});
