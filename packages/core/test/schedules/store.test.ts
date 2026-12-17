import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { GalleyError } from "../../src/errors";
import { createScheduleStore, EARLIER_PUBLISHING } from "../../src/schedules";
import type { Adopted, ScheduledRelease } from "../../src/schedules";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    chmodSync(dir, 0o700);
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A home with site-a's state folder, where its releases are kept, and the folder earlier versions kept them in. */
function home(): { home: string; dir: string; old: string } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "galley-sched-store-")));

  dirs.push(root);
  mkdirSync(join(root, "state", "site-a"), { recursive: true });
  mkdirSync(join(root, "schedules"), { recursive: true });
  return { home: root, dir: join(root, "state", "site-a"), old: join(root, "schedules") };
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
    const lock = join(dir, "releases.lock");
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

    writeFileSync(join(dir, "releases.lock"), `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: "held" })}\n`);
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
  it("saves a list that 0.5.4 refuses, and reads one 0.5.4 saved", async () => {
    const { home: root, dir } = home();
    const list = join(dir, "releases.json");
    const store = createScheduleStore(root);
    const post: ScheduledRelease = {
      ...release("sched-post"),
      files: [{ path: "src/content/blog/a.md", status: "modified", contentBase64: "" }],
      entry: { path: "src/content/blog/a.md", title: "A", version: "v1", media: [{ path: "public/images/a.png", sha256: "0".repeat(64) }] },
    };

    writeFileSync(list, JSON.stringify({ version: 2, schedules: [release("sched-1")] }));
    expect((await store.list("site-a")).map((item) => item.id)).toEqual(["sched-1"]);
    expect((await store.holds("site-a")).map((item) => item.id)).toEqual(["sched-1"]);
    await store.update("site-a", "sched-post", () => post);

    const saved = JSON.parse(readFileSync(list, "utf8")) as { version: number; schedules: ScheduledRelease[] };

    // 0.5.4 reads a list only when its version is 2 or less. It would drop `entry` and put the post live as a plain release.
    expect(saved.version).toBeGreaterThan(2);
    expect(saved).toEqual({ version: 3, schedules: expect.arrayContaining([release("sched-1"), post]) });
    expect(await store.get("site-a", "sched-post")).toEqual(post);
  });

  it("refuses a file it can't open and leaves it where it is", async () => {
    const { home: root, dir } = home();

    mkdirSync(join(dir, "releases.json"));
    const store = createScheduleStore(root);

    await expect(store.list("site-a")).rejects.toMatchObject({
      code: "internal",
      message: "This site's list of scheduled releases couldn't be opened, so nothing in it was published or changed.",
    });
    expect(statSync(join(dir, "releases.json")).isDirectory()).toBe(true);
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
      writeFileSync(join(dir, "releases.json"), damaged);
      await expect(store.list("site-a")).rejects.toMatchObject({ code: "internal" });
    }
    const asides = readdirSync(dir).filter((name) => name.startsWith("releases.json.unreadable-"));

    expect(asides.map((name) => readFileSync(join(dir, name), "utf8")).sort()).toEqual(["[ another half", "{ half a file"]);
  });
});

describe("a list an earlier version left in the old place", () => {
  it("is shown by list and get, held by nothing, and left as it was", async () => {
    const { home: root, dir, old } = home();
    const file = join(old, "site-a.json");
    const text = `${JSON.stringify({ version: 1, schedules: [release("sched-1")] }, null, 2)}\n`;

    writeFileSync(file, text);
    const store = createScheduleStore(root);

    expect(await store.list("site-a")).toMatchObject([{ id: "sched-1", state: "scheduled" }]);
    expect(await store.get("site-a", "sched-1")).toMatchObject({ id: "sched-1" });
    // Version 1 took a scheduled file out of the working copy, so there is nothing in Proof for it to hold.
    expect(await store.holds("site-a")).toEqual([]);
    expect(readFileSync(file, "utf8")).toBe(text);
    expect(readdirSync(old)).toEqual(["site-a.json"]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("is shown beside this version's list, which wins for a release in both", async () => {
    const { home: root, old } = home();
    const store = createScheduleStore(root);

    await store.update("site-a", "sched-1", () => ({ ...release("sched-1"), message: "Kept" }));
    writeFileSync(join(old, "site-a.json"), JSON.stringify({ version: 1, schedules: [{ ...release("sched-1"), message: "Stale" }, release("sched-2")] }));
    expect((await store.list("site-a")).map((item) => [item.id, item.message])).toEqual([
      ["sched-1", "Kept"],
      ["sched-2", "Launch"],
    ]);
    expect(await store.get("site-a", "sched-1")).toMatchObject({ message: "Kept" });
  });
});

describe("taking up what an earlier version left", () => {
  /** Hands back what it is given, marked, as upgrade.ts would decide it. */
  const decide = (earlier: ScheduledRelease[], save: (decided: ScheduledRelease[]) => Promise<Adopted>) => save(earlier.map((item) => ({ ...item, message: "Decided" })));

  it("picks up a list moved aside before the folder was made, and closes the old place", async () => {
    const { home: root, dir, old } = home();
    const moved = join(old, "site-a.json.moving-2026-12-01T12-00-00-000Z-1-0a1b2c3d");

    writeFileSync(moved, JSON.stringify({ version: 1, schedules: [release("sched-1")] }));
    const store = createScheduleStore(root);

    expect(await store.listAllSiteIds()).toEqual(["site-a"]);
    expect(await store.adopted("site-a")).toBe(false);
    expect(await store.adopt("site-a", decide)).toMatchObject({ added: [{ id: "sched-1", message: "Decided" }], kept: [] });
    expect(JSON.parse(readFileSync(join(dir, "releases.json"), "utf8"))).toMatchObject({ version: 3, schedules: [{ id: "sched-1", message: "Decided" }] });
    expect(readdirSync(old)).toEqual(["site-a.json"]);
    expect(readdirSync(join(old, "site-a.json"))).toEqual(["README.txt"]);
    expect(await store.adopted("site-a")).toBe(true);
  });

  it("leaves a list in the old place while an earlier version may still be publishing from it, and takes it up 15 minutes after its last save", async () => {
    const { home: root, dir, old } = home();
    const file = join(old, "site-a.json");
    const text = JSON.stringify({ version: 1, schedules: [{ ...release("sched-1"), state: "publishing" }] });

    writeFileSync(file, text);
    const store = createScheduleStore(root);
    const refused = await store.adopt("site-a", decide).catch((error: unknown) => error);

    expect(refused).toMatchObject({ code: "busy" });
    expect(refused instanceof GalleyError && refused.says(EARLIER_PUBLISHING)).toBe(true);
    expect(readFileSync(file, "utf8")).toBe(text);
    expect(readdirSync(old)).toEqual(["site-a.json"]);
    expect(existsSync(join(dir, "releases.json"))).toBe(false);

    const then = new Date(Date.now() - 15 * 60_000 - 1_000);

    utimesSync(file, then, then);
    expect(await store.adopt("site-a", decide)).toMatchObject({ added: [{ id: "sched-1", state: "publishing" }] });
    expect(readdirSync(join(old, "site-a.json"))).toEqual(["README.txt"]);
  });

  it("takes an earlier record of a release that went further than this list's scheduled one, and keeps this list's in every other case", async () => {
    const { home: root, old } = home();
    const file = join(old, "site-a.json");
    const store = createScheduleStore(root);
    const ours: Array<[string, ScheduledRelease["state"]]> = [
      ["sched-published", "scheduled"],
      ["sched-deploy", "scheduled"],
      ["sched-going", "scheduled"],
      ["sched-failed", "scheduled"],
      ["sched-cancelled", "cancelled"],
    ];

    for (const [id, state] of ours) await store.update("site-a", id, () => ({ ...release(id), state, message: "Ours" }));
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        schedules: [
          { ...release("sched-published"), state: "published", commit: "0123456", message: "Theirs" },
          { ...release("sched-deploy"), state: "failed", failedStep: "deploy", commit: "89abcde", message: "Theirs" },
          { ...release("sched-going"), state: "publishing", message: "Theirs" },
          { ...release("sched-failed"), state: "failed", error: "Not this time.", message: "Theirs" },
          { ...release("sched-cancelled"), state: "publishing", message: "Theirs" },
        ],
      })
    );
    // Saved long enough ago that no earlier version is still taking a release live from it.
    const then = new Date(Date.now() - 60 * 60_000);

    utimesSync(file, then, then);
    const states = (releases: readonly ScheduledRelease[]) => releases.map((item) => [item.id, item.state, item.message]);

    expect(states(await store.list("site-a"))).toEqual([
      ["sched-published", "published", "Theirs"],
      ["sched-deploy", "failed", "Theirs"],
      ["sched-going", "publishing", "Theirs"],
      ["sched-failed", "scheduled", "Ours"],
      ["sched-cancelled", "cancelled", "Ours"],
    ]);
    expect(await store.adopt("site-a", decide)).toMatchObject({ kept: ["sched-failed", "sched-cancelled"], replaced: ["sched-published", "sched-deploy", "sched-going"] });
    expect(states(await store.list("site-a"))).toEqual([
      ["sched-failed", "scheduled", "Ours"],
      ["sched-cancelled", "cancelled", "Ours"],
      ["sched-published", "published", "Decided"],
      ["sched-deploy", "failed", "Decided"],
      ["sched-going", "publishing", "Decided"],
    ]);
  });

  it("sets a list moved aside that isn't one aside for good, refuses once, then goes on", async () => {
    const { home: root, dir, old } = home();
    const damaged = "{ half a list";

    writeFileSync(join(old, "site-a.json"), damaged);
    const store = createScheduleStore(root);

    await expect(store.adopt("site-a", decide)).rejects.toMatchObject({ message: expect.stringMatching(/^This site's list of scheduled releases couldn't be read, so it was set aside as site-a\.json\.unreadable-.+\. Nothing in it was published\.$/) });
    const unreadable = readdirSync(old).filter((name) => name.startsWith("site-a.json.unreadable-"));

    expect(unreadable.map((name) => readFileSync(join(old, name), "utf8"))).toEqual([damaged]);
    expect(await store.adopt("site-a", decide)).toEqual({ added: [], kept: [], replaced: [] });
    expect(readdirSync(old).sort()).toEqual(["site-a.json", ...unreadable]);
    expect(readdirSync(join(old, "site-a.json"))).toEqual(["README.txt"]);
    expect(existsSync(join(dir, "releases.json"))).toBe(false);
  });
});

describe("the sites with releases", () => {
  it("are found in either place, and a folder where an earlier version's list was is passed over", async () => {
    const { home: root, dir, old } = home();

    writeFileSync(join(dir, "releases.json"), JSON.stringify({ version: 2, schedules: [release("sched-1")] }));
    writeFileSync(join(old, "site-b.json"), JSON.stringify({ version: 1, schedules: [{ ...release("sched-2"), siteId: "site-b" }] }));
    mkdirSync(join(old, "site-c.json"));
    writeFileSync(join(old, "site-c.json", "README.txt"), "Moved.\n");
    mkdirSync(join(root, "state", "site-d"));
    writeFileSync(join(old, `.site-e-${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}.tmp`), "{}");

    expect((await createScheduleStore(root).listAllSiteIds()).sort()).toEqual(["site-a", "site-b"]);
    expect(existsSync(join(old, "site-c.json", "README.txt"))).toBe(true);
  });
});

describe("the schedule store's holds", () => {
  it("counts releases in a list moved aside and not taken up yet, as a stop between putting their files back and saving them leaves it", async () => {
    const { home: root, old } = home();
    const store = createScheduleStore(root);
    const own = "src/content/pages/own.md";
    const holding = async () => (await store.holds("site-a")).map((item) => [item.id, item.files.map((file) => file.path)]);

    await store.update("site-a", "sched-own", () => ({ ...release("sched-own"), files: [{ path: own, status: "modified", contentBase64: "" }] }));
    writeFileSync(join(old, "site-a.json"), JSON.stringify({ version: 1, schedules: [release("sched-1"), { ...release("sched-gone"), state: "cancelled" }, { ...release("sched-own"), state: "cancelled" }] }));
    await expect(
      store.adopt("site-a", () => {
        throw new Error("Stopped after putting the files back");
      })
    ).rejects.toThrow("Stopped after putting the files back");
    expect(readdirSync(old).filter((name) => name.includes(".moving-"))).toHaveLength(1);
    expect(await holding()).toEqual([
      ["sched-own", [own]],
      ["sched-1", ["src/content/pages/about.md"]],
    ]);

    await store.adopt("site-a", (earlier, save) => save(earlier));
    expect(readdirSync(old)).toEqual(["site-a.json"]);
    expect(await holding()).toEqual([
      ["sched-own", [own]],
      ["sched-1", ["src/content/pages/about.md"]],
    ]);
  });

  it("reads holds without the lock and again only after the file changes", { timeout: 10_000 }, async () => {
    const { home: root, dir } = home();
    const store = createScheduleStore(root, { waitMs: 200 });
    const lock = join(dir, "releases.lock");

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
    const file = join(dir, "releases.json");
    const when = new Date("2026-12-01T12:00:00.000Z");

    await store.update("site-a", "sched-1", () => release("sched-1"));
    utimesSync(file, when, when);
    expect((await store.holds("site-a")).map((item) => item.id)).toEqual(["sched-1"]);
    writeFileSync(file, readFileSync(file, "utf8").replace('"state": "scheduled"', '"state": "cancelled"'));
    utimesSync(file, when, when);
    expect(await store.holds("site-a")).toEqual([]);
  });
});
