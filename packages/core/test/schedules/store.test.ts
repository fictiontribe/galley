import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createScheduleStore } from "../../src/schedules";
import type { ScheduledRelease } from "../../src/schedules";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    chmodSync(dir, 0o700);
    rmSync(dir, { recursive: true, force: true });
  }
});

function home(): { home: string; dir: string } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "galley-sched-store-")));

  dirs.push(root);
  mkdirSync(join(root, "schedules"), { recursive: true });
  return { home: root, dir: join(root, "schedules") };
}

function release(id: string): ScheduledRelease {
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

describe("the schedule store's lock", () => {
  it.skipIf(process.getuid?.() === 0)("takes over an old lock it can't read", { timeout: 10_000 }, async () => {
    const { home: root, dir } = home();
    const lock = join(dir, "site-a.lock");
    const old = new Date(Date.now() - 60_000);

    writeFileSync(lock, `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: "left-behind" })}\n`);
    chmodSync(lock, 0o000);
    utimesSync(lock, old, old);
    const store = createScheduleStore(root);

    expect(await store.update("site-a", "sched-1", () => release("sched-1"))).toMatchObject({ id: "sched-1" });
    expect(await store.list("site-a")).toMatchObject([{ id: "sched-1" }]);
  });

  it("gives up on a lock someone holds after its wait, and says the releases are busy", { timeout: 5_000 }, async () => {
    const { home: root, dir } = home();

    writeFileSync(join(dir, "site-a.lock"), `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: "held" })}\n`);
    const store = createScheduleStore(root, { waitMs: 200 });
    const started = Date.now();

    await expect(store.update("site-a", "sched-1", () => release("sched-1"))).rejects.toMatchObject({
      code: "busy",
      message: "This site's scheduled releases are busy right now. Nothing was changed. Try again in a moment.",
    });
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

describe("the schedule store's file", () => {
  it("refuses a file it can't open and leaves it where it is", async () => {
    const { home: root, dir } = home();

    mkdirSync(join(dir, "site-a.json"));
    const store = createScheduleStore(root);

    await expect(store.list("site-a")).rejects.toMatchObject({
      code: "internal",
      message: "This site's list of scheduled releases couldn't be opened, so nothing in it was published or changed.",
    });
    expect(statSync(join(dir, "site-a.json")).isDirectory()).toBe(true);
    expect(readdirSync(dir).filter((name) => name.includes(".unreadable-"))).toEqual([]);
  });

  it("keeps both damaged files when two are set aside in the same millisecond", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-17T09:30:00.000Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { home: root, dir } = home();
    const store = createScheduleStore(root);

    for (const damaged of ["{ half a file", "[ another half"]) {
      writeFileSync(join(dir, "site-a.json"), damaged);
      await expect(store.list("site-a")).rejects.toMatchObject({ code: "internal" });
    }
    const asides = readdirSync(dir).filter((name) => name.startsWith("site-a.json.unreadable-"));

    expect(asides.map((name) => readFileSync(join(dir, name), "utf8")).sort()).toEqual(["[ another half", "{ half a file"]);
  });
});

describe("an earlier version's file", () => {
  it("reads a version-1 file as it is and refuses to write over it", async () => {
    const { home: root, dir } = home();
    const file = join(dir, "site-a.json");
    const text = `${JSON.stringify({ version: 1, schedules: [release("sched-1")] }, null, 2)}\n`;

    writeFileSync(file, text);
    const store = createScheduleStore(root);

    expect(await store.list("site-a")).toMatchObject([{ id: "sched-1", state: "scheduled" }]);
    expect(await store.get("site-a", "sched-1")).toMatchObject({ id: "sched-1" });
    expect((await store.holds("site-a")).map((item) => item.id)).toEqual(["sched-1"]);
    await expect(store.update("site-a", "sched-2", () => release("sched-2"))).rejects.toMatchObject({ code: "internal" });
    await expect(store.update("site-a", "sched-1", (current) => current && { ...current, state: "cancelled" })).rejects.toMatchObject({ code: "internal" });
    expect(readFileSync(file, "utf8")).toBe(text);
  });

  it("upgrades once", async () => {
    const { home: root, dir } = home();
    const file = join(dir, "site-a.json");

    writeFileSync(file, JSON.stringify({ version: 1, schedules: [release("sched-1")] }));
    const store = createScheduleStore(root);

    expect(await store.stored("site-a")).toMatchObject({ upgraded: false, releases: [{ id: "sched-1" }] });
    expect(await store.upgrade("site-a", (releases) => releases.map((item) => ({ ...item, message: "Upgraded" })))).toBe(true);
    const upgraded = readFileSync(file, "utf8");

    expect(JSON.parse(upgraded)).toMatchObject({ version: 2, schedules: [{ id: "sched-1", message: "Upgraded" }] });
    expect(
      await store.upgrade("site-a", () => {
        throw new Error("an upgraded file is never migrated again");
      })
    ).toBe(false);
    expect(readFileSync(file, "utf8")).toBe(upgraded);
    expect(await store.stored("site-a")).toMatchObject({ upgraded: true });
    expect(await store.update("site-a", "sched-2", () => release("sched-2"))).toMatchObject({ id: "sched-2" });
    expect(await createScheduleStore(join(root, "elsewhere")).stored("site-a")).toEqual({ upgraded: true, releases: [] });
  });
});

describe("the schedule store's holds", () => {
  it("reads holds without the lock and again only after the file changes", { timeout: 10_000 }, async () => {
    const { home: root, dir } = home();
    const store = createScheduleStore(root, { waitMs: 200 });
    const lock = join(dir, "site-a.lock");

    await store.update("site-a", "sched-1", () => ({ ...release("sched-1"), files: [{ path: "src/content/pages/about.md", status: "modified", contentBase64: "c2NoZWR1bGVk", base: null, sealed: "b".repeat(40) }] }));
    await store.update("site-a", "sched-old", () => ({ ...release("sched-old"), state: "published" }));
    writeFileSync(lock, `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: "held" })}\n`);
    const first = await store.holds("site-a");

    expect(first).toEqual([{ id: "sched-1", state: "scheduled", scheduledAt: "2026-12-02T12:00:00.000Z", files: [{ path: "src/content/pages/about.md", sealed: "b".repeat(40) }] }]);
    expect(await store.holds("site-a")).toBe(first);
    rmSync(lock);
    await createScheduleStore(root).update("site-a", "sched-2", () => release("sched-2"));
    expect((await store.holds("site-a")).map((item) => item.id).sort()).toEqual(["sched-1", "sched-2"]);
    expect(await store.holds("site-b")).toEqual([]);
  });

  it("reads holds again after a change that keeps the file's size and modified time", async () => {
    const { home: root, dir } = home();
    const store = createScheduleStore(root);
    const file = join(dir, "site-a.json");
    const when = new Date("2026-12-01T12:00:00.000Z");

    await store.update("site-a", "sched-1", () => release("sched-1"));
    utimesSync(file, when, when);
    expect((await store.holds("site-a")).map((item) => item.id)).toEqual(["sched-1"]);
    writeFileSync(file, readFileSync(file, "utf8").replace('"state": "scheduled"', '"state": "cancelled"'));
    utimesSync(file, when, when);
    expect(await store.holds("site-a")).toEqual([]);
  });
});
