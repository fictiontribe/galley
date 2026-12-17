import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { PRODUCT } from "../../src/brand";
import { workflowPaths } from "../../src/workflow/paths";
import { createWorkflowStore } from "../../src/workflow/store";
import { parseEntryKey, parseIsoDate, parseIsoTime, parsePersonId, parseReviewLinkId, parseVersionId, type ClientApproval, type EntryKey, type TeamReview, type VersionId, type WorkflowRecord } from "../../src/workflow/types";
import { cleanupAll, tempDir } from "../workspace/helpers";

afterAll(() => cleanupAll());

const SITE = "a1b2c3d4e5f6";

function must<T>(value: T | null): T {
  if (value === null) throw new Error("a fixture the parse functions refuse");
  return value;
}

const entry = (path: string): EntryKey => must(parseEntryKey(path));
const MAYA = must(parsePersonId("mayaEditor01"));
const AT = must(parseIsoTime("2026-12-17T09:30:00.000Z"));
const CLIENT = { kind: "client", link: must(parseReviewLinkId("linkFromMail")), name: "Sam Client" } as const;
const HEX = "0123456789abcdef".repeat(4);

function record(path: string, more: Partial<WorkflowRecord> = {}): WorkflowRecord {
  return { entry: entry(path), clientApprovals: [], pendingAuthors: [], history: [], ...more };
}

function files(...pairs: Array<[string, string]>): Map<EntryKey, Uint8Array> {
  return new Map(pairs.map(([path, text]) => [entry(path), Buffer.from(text)]));
}

function setup() {
  const home = tempDir("workflow-home-");

  return { home, paths: workflowPaths(home, SITE), store: createWorkflowStore({ home }) };
}

function age(file: string, hours: number): void {
  const then = new Date(Date.now() - hours * 3_600_000);

  utimesSync(file, then, then);
}

const versionFile = (paths: ReturnType<typeof workflowPaths>, id: VersionId) => join(paths.versions, `${id}.json`);
const asides = (dir: string) => readdirSync(dir).filter((name) => name.includes(".unreadable-"));

describe("the workflow store's records", () => {
  it("keeps one record an entry, and a change that returns null deletes it", async () => {
    const { home, store } = setup();
    const launch = entry("src/content/blog/launch.md");

    expect(await store.update(SITE, launch, () => ({ ...record("elsewhere.md"), pendingAuthors: [MAYA] }))).toEqual({ ...record("src/content/blog/launch.md"), pendingAuthors: [MAYA] });
    expect(await createWorkflowStore({ home }).get(SITE, launch)).toEqual(record("src/content/blog/launch.md", { pendingAuthors: [MAYA] }));
    expect(await store.update(SITE, launch, () => null)).toBeNull();
    expect(await createWorkflowStore({ home }).list(SITE)).toEqual([]);
  });

  it("keeps each step of the team's review with what that step needs", async () => {
    const { home, store } = setup();
    const version = await store.putVersion(SITE, files(["a.md", "draft"]));
    const steps: TeamReview[] = [
      { kind: "in_review", by: MAYA, to: { kind: "people", people: [MAYA] }, note: "The intro is new.", neededBy: must(parseIsoDate("2026-12-21")), at: AT, version },
      { kind: "sent_back", by: CLIENT, note: "Shorter, please.", neededBy: must(parseIsoDate("2026-12-21")), at: AT, version },
      { kind: "approved", by: MAYA, at: AT, version },
    ];

    for (const review of steps) {
      await store.update(SITE, entry("a.md"), () => record("a.md", { review, clientApprovals: [{ by: CLIENT, at: AT, version }] }));
      expect(await createWorkflowStore({ home }).get(SITE, entry("a.md"))).toEqual(record("a.md", { review, clientApprovals: [{ by: CLIENT, at: AT, version }] }));
    }
  });

  it("lets only a client approve through a review link, and only the team approve for the team", () => {
    const version = must(parseVersionId(HEX));
    // @ts-expect-error A team member's approval is never a client's.
    const team: ClientApproval = { by: { kind: "person", person: MAYA }, at: AT, version };
    // @ts-expect-error A client never approves for the team.
    const client: TeamReview = { kind: "approved", by: CLIENT, at: AT, version };

    expect([team, client]).toHaveLength(2);
  });

  it("lands concurrent updates to two entries", async () => {
    const { home, store } = setup();

    await Promise.all([store.update(SITE, entry("a.md"), () => record("a.md")), store.update(SITE, entry("b.md"), () => record("b.md"))]);
    expect((await createWorkflowStore({ home }).list(SITE)).map((item) => item.entry).sort()).toEqual(["a.md", "b.md"]);
  });

  it("lands the updates 8 stores on one folder make at once", async () => {
    const { home } = setup();
    const keys = Array.from({ length: 8 }, (_, index) => `post-${index}.md`);

    await Promise.all(keys.map((key) => createWorkflowStore({ home }).update(SITE, entry(key), () => record(key))));
    expect((await createWorkflowStore({ home }).list(SITE)).map((item) => item.entry).sort()).toEqual(keys);
  });

  it("refuses to write a record it couldn't read back, and keeps the file as it was", async () => {
    const { paths, store } = setup();

    await store.update(SITE, entry("a.md"), () => record("a.md"));
    const before = readFileSync(paths.entries, "utf8");
    const version = await store.putVersion(SITE, files(["a.md", "draft"]));

    for (const more of [{ review: { kind: "sent_back", by: CLIENT, note: " ", at: AT, version } }, { clientApprovals: [{ by: { kind: "person", person: MAYA }, at: AT, version }] }]) {
      await expect(store.update(SITE, entry("a.md"), () => record("a.md", more as Partial<WorkflowRecord>))).rejects.toThrow();
    }
    expect(readFileSync(paths.entries, "utf8")).toBe(before);
  });

  it("refuses a record that points at a version that was never saved, and keeps the file as it was", async () => {
    const { paths, store } = setup();

    await store.update(SITE, entry("a.md"), () => record("a.md"));
    const before = readFileSync(paths.entries, "utf8");

    await expect(store.update(SITE, entry("a.md"), () => record("a.md", { review: { kind: "approved", by: MAYA, at: AT, version: must(parseVersionId(HEX)) } }))).rejects.toMatchObject({
      code: "conflict",
      message: "A saved version this change needs is gone, so nothing was changed. Try again.",
    });
    expect(readFileSync(paths.entries, "utf8")).toBe(before);
  });

  it("makes a version new again when an update keeps pointing at it", async () => {
    const { paths, store } = setup();
    const version = await store.putVersion(SITE, files(["a.md", "draft"]));

    await store.update(SITE, entry("a.md"), () => record("a.md", { review: { kind: "approved", by: MAYA, at: AT, version } }));
    age(versionFile(paths, version), 2);
    await store.update(SITE, entry("a.md"), (current) => ({ ...must(current), pendingAuthors: [MAYA] }));
    expect(Date.now() - statSync(versionFile(paths, version)).mtimeMs).toBeLessThan(60_000);
  });

  it("still updates a record that already pointed at a version removed by hand", async () => {
    const { paths, store } = setup();
    const version = await store.putVersion(SITE, files(["a.md", "draft"]));

    await store.update(SITE, entry("a.md"), () => record("a.md", { review: { kind: "in_review", by: MAYA, to: { kind: "editors" }, at: AT, version } }));
    rmSync(versionFile(paths, version));
    expect(await store.update(SITE, entry("a.md"), (current) => ({ ...must(current), pendingAuthors: [MAYA] }))).toMatchObject({ pendingAuthors: [MAYA], review: { version } });
  });

  it.skipIf(process.platform === "win32")("writes its files 0600 in 0700 folders under the site's state", async () => {
    const { home, paths, store } = setup();
    const version = await store.putVersion(SITE, files(["a.md", "draft"]));

    await store.update(SITE, entry("a.md"), () => record("a.md"));
    expect(paths.dir).toBe(join(home, "state", SITE, "workflow"));
    for (const folder of [paths.dir, paths.versions]) expect(statSync(folder).mode & 0o777).toBe(0o700);
    for (const file of [paths.entries, versionFile(paths, version)]) expect(statSync(file).mode & 0o777).toBe(0o600);
  });
});

describe("a workflow file the store can't use", () => {
  it.each([
    ["isn't JSON", "{"],
    ["names an entry outside the site", JSON.stringify({ version: 1, records: [{ ...record("a.md"), entry: "/etc/passwd" }] })],
    ["holds a client approval by a team member", JSON.stringify({ version: 1, records: [{ ...record("a.md"), clientApprovals: [{ by: { kind: "person", person: MAYA }, at: AT, version: HEX }] }] })],
    ["holds a team approval by a client", JSON.stringify({ version: 1, records: [{ ...record("a.md"), review: { kind: "approved", by: CLIENT, at: AT, version: HEX } }] })],
    ["holds a review in no step it knows", JSON.stringify({ version: 1, records: [{ ...record("a.md"), review: { by: MAYA, to: { kind: "editors" }, at: AT, version: HEX } }] })],
  ])("is set aside when it %s, the call fails in a sentence, and no version is deleted", async (_what, text) => {
    const { home, paths, store } = setup();
    const version = await store.putVersion(SITE, files(["a.md", "draft"]));

    age(versionFile(paths, version), 2);
    writeFileSync(paths.entries, text);
    const fresh = createWorkflowStore({ home });

    await expect(fresh.get(SITE, entry("a.md"))).rejects.toMatchObject({
      code: "internal",
      message: expect.stringMatching(/^This site's review requests and approvals couldn't be read, so they were set aside as entries\.json\.unreadable-[0-9TZ-]+-[0-9a-f]{8}\.$/),
    });
    expect(existsSync(paths.entries)).toBe(false);
    expect(asides(paths.dir)).toHaveLength(1);
    expect(await fresh.list(SITE)).toEqual([]);
    expect(await fresh.reconcile(SITE)).toEqual({ dropped: [], deleted: [] });
    expect(existsSync(versionFile(paths, version))).toBe(true);
  });

  it("keeps the versions a set-aside file points at after a fresh file is written", async () => {
    const { paths, store } = setup();
    const version = await store.putVersion(SITE, files(["a.md", "draft"]));

    await store.update(SITE, entry("a.md"), () => record("a.md", { review: { kind: "in_review", by: MAYA, to: { kind: "editors" }, at: AT, version } }));
    age(versionFile(paths, version), 2);
    writeFileSync(paths.entries, `{${readFileSync(paths.entries, "utf8")}`);
    await expect(store.list(SITE)).rejects.toMatchObject({ code: "internal" });
    await store.update(SITE, entry("b.md"), () => record("b.md", { pendingAuthors: [MAYA] }));
    expect(await store.reconcile(SITE)).toEqual({ dropped: [], deleted: [] });
    expect(existsSync(versionFile(paths, version))).toBe(true);
  });

  it("is refused and left as it is when a newer version saved it", async () => {
    const { home, paths } = setup();
    const text = JSON.stringify({ version: 2, records: [], more: "from the future" });

    mkdirSync(paths.dir, { recursive: true });
    writeFileSync(paths.entries, text);
    const store = createWorkflowStore({ home });

    for (const call of [() => store.list(SITE), () => store.update(SITE, entry("a.md"), () => record("a.md"))]) {
      await expect(call()).rejects.toMatchObject({
        code: "conflict",
        message: `This site's review requests and approvals were saved by a newer version of ${PRODUCT.name}. Update ${PRODUCT.name} to use them. Nothing was changed.`,
      });
    }
    expect(readFileSync(paths.entries, "utf8")).toBe(text);
    expect(asides(paths.dir)).toEqual([]);
  });
});

describe("the records files that were set aside", () => {
  it("are none for a fresh site and for one with a good file", async () => {
    const { store } = setup();

    expect(await store.setAside(SITE)).toEqual([]);
    await store.update(SITE, entry("a.md"), () => record("a.md"));
    expect(await store.setAside(SITE)).toEqual([]);
  });

  it.each([
    ["moved back", (aside: string, entries: string) => renameSync(aside, entries)],
    ["deleted", (aside: string) => rmSync(aside)],
  ])("are named while the list is empty, and none again once the file is %s by hand", async (_how, tidy) => {
    const { home, paths, store } = setup();

    await store.update(SITE, entry("a.md"), () => record("a.md"));
    writeFileSync(paths.entries, "{");
    const fresh = createWorkflowStore({ home });

    await expect(fresh.list(SITE)).rejects.toMatchObject({ code: "internal" });
    const names = await fresh.setAside(SITE);

    expect(names).toHaveLength(1);
    expect(names).toEqual(asides(paths.dir));
    expect(await fresh.list(SITE)).toEqual([]);
    tidy(join(paths.dir, must(names[0] ?? null)), paths.entries);
    expect(await fresh.setAside(SITE)).toEqual([]);
  });

  it("keep their own names when two are set aside in the same millisecond", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-17T09:30:00.000Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { paths, store } = setup();

    await store.update(SITE, entry("a.md"), () => record("a.md"));
    for (const damaged of ["{", "["]) {
      writeFileSync(paths.entries, damaged);
      await expect(store.list(SITE)).rejects.toMatchObject({ code: "internal" });
    }
    const names = await store.setAside(SITE);

    expect(names.map((name) => readFileSync(join(paths.dir, name), "utf8")).sort()).toEqual(["[", "{"]);
  });
});

describe("dismissing a records file that was set aside", () => {
  it("keeps it under a dismissed name, lets reconcile delete the versions only it pointed at after the hour, and a second run changes nothing", async () => {
    const { home, paths, store } = setup();
    const version = await store.putVersion(SITE, files(["a.md", "draft"]));

    await store.update(SITE, entry("a.md"), () => record("a.md", { review: { kind: "in_review", by: MAYA, to: { kind: "editors" }, at: AT, version } }));
    age(versionFile(paths, version), 2);
    writeFileSync(paths.entries, `{${readFileSync(paths.entries, "utf8")}`);
    const fresh = createWorkflowStore({ home });

    await expect(fresh.list(SITE)).rejects.toMatchObject({ code: "internal" });
    const name = must((await fresh.setAside(SITE))[0] ?? null);
    const text = readFileSync(join(paths.dir, name), "utf8");

    expect(await fresh.reconcile(SITE)).toEqual({ dropped: [], deleted: [] });
    await fresh.dismissSetAside(SITE, name);
    expect(await fresh.setAside(SITE)).toEqual([]);
    expect(await fresh.list(SITE)).toEqual([]);
    expect(await fresh.reconcile(SITE)).toEqual({ dropped: [], deleted: [version] });
    expect(await fresh.reconcile(SITE)).toEqual({ dropped: [], deleted: [] });
    expect(existsSync(versionFile(paths, version))).toBe(false);
    expect(readdirSync(paths.dir).filter((file) => file.includes(".dismissed-"))).toEqual([name.replace(".unreadable-", ".dismissed-")]);
    expect(readFileSync(join(paths.dir, name.replace(".unreadable-", ".dismissed-")), "utf8")).toBe(text);
  });

  it("keeps the records written since it was set aside", async () => {
    const { paths, store } = setup();

    await store.update(SITE, entry("a.md"), () => record("a.md"));
    writeFileSync(paths.entries, "{");
    await expect(store.list(SITE)).rejects.toMatchObject({ code: "internal" });
    await store.update(SITE, entry("b.md"), () => record("b.md", { pendingAuthors: [MAYA] }));
    await store.dismissSetAside(SITE, must((await store.setAside(SITE))[0] ?? null));
    expect(await store.list(SITE)).toEqual([record("b.md", { pendingAuthors: [MAYA] })]);
  });

  it.each([["the records file", "entries.json"], ["a path out of the folder", "../entries.json.unreadable-x"], ["a name never set aside", "entries.json.unreadable-2026-12-17T09-30-00-000Z-0123abcd"]])(
    "refuses %s and changes nothing",
    async (_what, name) => {
      const { paths, store } = setup();

      await store.update(SITE, entry("a.md"), () => record("a.md"));
      const before = readdirSync(paths.dir).sort();

      await expect(store.dismissSetAside(SITE, name)).rejects.toMatchObject({ code: "not-found", message: "That set-aside file of review records isn't there any more, so nothing was changed." });
      expect(readdirSync(paths.dir).sort()).toEqual(before);
    }
  );
});

describe("reconciling a site's workflow", () => {
  it("drops the record of a gone entry with nothing open, keeps one with an open request or a file, and a second run changes nothing", async () => {
    const { home, paths, store } = setup();
    const version = await store.putVersion(SITE, files(["open.md", "draft"]));
    const history = [{ kind: "submitted", by: { kind: "person", person: MAYA }, at: AT, version } as const];

    await store.update(SITE, entry("orphan.md"), () => record("orphan.md", { history }));
    await store.update(SITE, entry("open.md"), () => record("open.md", { review: { kind: "in_review", by: MAYA, to: { kind: "editors" }, at: AT, version } }));
    await store.update(SITE, entry("sent-back.md"), () => record("sent-back.md", { review: { kind: "sent_back", by: { kind: "person", person: MAYA }, note: "Add a date.", at: AT, version } }));
    await store.update(SITE, entry("waiting.md"), () => record("waiting.md", { pendingAuthors: [MAYA] }));
    await store.update(SITE, entry("here.md"), () => record("here.md", { history }));
    const present = new Set(["here.md"]);
    const reconciling = createWorkflowStore({ home, entryExists: async (_site, key) => present.has(key) });

    expect(await reconciling.reconcile(SITE)).toEqual({ dropped: ["orphan.md"], deleted: [] });
    expect((await reconciling.list(SITE)).map((item) => item.entry).sort()).toEqual(["here.md", "open.md", "sent-back.md", "waiting.md"]);
    const after = readFileSync(paths.entries, "utf8");

    expect(await reconciling.reconcile(SITE)).toEqual({ dropped: [], deleted: [] });
    expect(readFileSync(paths.entries, "utf8")).toBe(after);
  });

  it("drops nothing without a way to ask whether an entry is there", async () => {
    const { store } = setup();

    await store.update(SITE, entry("orphan.md"), () => record("orphan.md"));
    expect(await store.reconcile(SITE)).toEqual({ dropped: [], deleted: [] });
    expect(await store.list(SITE)).toHaveLength(1);
  });

  it("runs once a site when the store first reads it, and again after it failed", async () => {
    const { home, store } = setup();
    let asked = 0;

    await store.update(SITE, entry("orphan.md"), () => record("orphan.md"));
    await store.update(SITE, entry("here.md"), () => record("here.md"));
    const reconciling = createWorkflowStore({
      home,
      entryExists: async (_site, key) => {
        asked += 1;
        if (asked === 1) throw new Error("the site's folder couldn't be read");
        return key === "here.md";
      },
    });

    await expect(reconciling.list(SITE)).rejects.toThrow("the site's folder couldn't be read");
    expect((await reconciling.list(SITE)).map((item) => item.entry)).toEqual(["here.md"]);
    await reconciling.get(SITE, entry("here.md"));
    expect(asked).toBe(3);
  });

  it("deletes version files no open record points at once they are an hour old, and a second run is a no-op", async () => {
    const { paths, store } = setup();
    const put = (text: string) => store.putVersion(SITE, files(["a.md", text]));
    const review = await put("review");
    const sentBack = await put("sent back");
    const approved = await put("approved");
    const client = await put("client");
    const historyOnly = await put("history");
    const unused = await put("unused");
    const fresh = await put("fresh");

    await store.update(SITE, entry("a.md"), () =>
      record("a.md", {
        review: { kind: "in_review", by: MAYA, to: { kind: "people", people: [MAYA] }, at: AT, version: review },
        clientApprovals: [{ by: CLIENT, at: AT, version: client }],
        history: [{ kind: "submitted", by: { kind: "person", person: MAYA }, at: AT, version: historyOnly }],
      })
    );
    await store.update(SITE, entry("b.md"), () => record("b.md", { review: { kind: "sent_back", by: CLIENT, note: "Add a date.", at: AT, version: sentBack } }));
    await store.update(SITE, entry("c.md"), () => record("c.md", { review: { kind: "approved", by: MAYA, at: AT, version: approved } }));
    for (const id of [review, sentBack, approved, client, historyOnly, unused]) age(versionFile(paths, id), 2);
    const first = await store.reconcile(SITE);

    expect(first.dropped).toEqual([]);
    expect([...first.deleted].sort()).toEqual([historyOnly, unused].sort());
    expect(readdirSync(paths.versions).sort()).toEqual([review, sentBack, approved, client, fresh].map((id) => `${id}.json`).sort());
    expect(await store.reconcile(SITE)).toEqual({ dropped: [], deleted: [] });

    age(versionFile(paths, fresh), 2);
    expect(await put("fresh")).toBe(fresh);
    expect(await store.reconcile(SITE)).toEqual({ dropped: [], deleted: [] });
  });
});

describe("temp files a write left", () => {
  it("are removed by reconcile from both folders once an hour old, and kept while fresh", async () => {
    const { paths, store } = setup();

    await store.putVersion(SITE, files(["a.md", "draft"]));
    await store.update(SITE, entry("a.md"), () => record("a.md"));
    const old = [join(paths.dir, "entries.json.left-old.tmp"), join(paths.versions, `${HEX}.json.left-old.tmp`)];
    const fresh = [join(paths.dir, "entries.json.left-new.tmp"), join(paths.versions, `${HEX}.json.left-new.tmp`)];

    for (const file of [...old, ...fresh]) writeFileSync(file, "{");
    for (const file of old) age(file, 2);
    expect(await store.reconcile(SITE)).toEqual({ dropped: [], deleted: [] });
    expect(old.filter((file) => existsSync(file))).toEqual([]);
    expect(fresh.filter((file) => existsSync(file))).toEqual(fresh);
  });
});

describe("a site's saved versions", () => {
  it("are stored once under their content's id, whatever order the files came in, and read back", async () => {
    const { paths, store } = setup();
    const image = Buffer.from([0, 255, 10, 13]);
    const one = new Map<EntryKey, Uint8Array>([
      [entry("src/content/blog/launch.md"), Buffer.from("# Launch\n")],
      [entry("public/launch.png"), image],
    ]);
    const other = new Map([...one].reverse());
    const lines = [...one].map(([path, bytes]) => `${path}:${createHash("sha256").update(bytes).digest("hex")}\n`).sort();
    const id = await store.putVersion(SITE, one);

    expect(id).toBe(createHash("sha256").update(lines.join("")).digest("hex"));
    expect(await store.putVersion(SITE, other)).toBe(id);
    expect(readdirSync(paths.versions)).toEqual([`${id}.json`]);
    const back = must(await store.readVersion(SITE, id));

    expect([...back.keys()].sort()).toEqual(["public/launch.png", "src/content/blog/launch.md"]);
    expect(back.get(entry("public/launch.png"))).toEqual(image);
    expect(back.get(entry("src/content/blog/launch.md"))).toEqual(Buffer.from("# Launch\n"));
    expect(await store.readVersion(SITE, must(parseVersionId(createHash("sha256").update("none").digest("hex"))))).toBeNull();
  });

  it("sets aside a version whose bytes don't match its id and refuses it", async () => {
    const { paths, store } = setup();
    const id = await store.putVersion(SITE, files(["a.md", "approved words"]));
    const file = versionFile(paths, id);

    writeFileSync(file, readFileSync(file, "utf8").replace(Buffer.from("approved words").toString("base64"), Buffer.from("changed words!").toString("base64")));
    await expect(store.readVersion(SITE, id)).rejects.toMatchObject({
      code: "internal",
      message: expect.stringMatching(new RegExp(`^A version saved for review couldn't be read, so it was set aside as ${id}\\.json\\.unreadable-[0-9TZ-]+-[0-9a-f]{8}\\.$`)),
    });
    expect(existsSync(file)).toBe(false);
    expect(asides(paths.versions)).toHaveLength(1);
    expect(await store.readVersion(SITE, id)).toBeNull();
  });
});
