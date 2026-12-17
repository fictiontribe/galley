import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { createPeople, openInstallState, withCaller } from "@galley/core/install";
import { createScheduleService } from "@galley/core/schedules";
import { openSingleSite } from "@galley/server";
import type { Io } from "../src/io";
import { main } from "../src/main";

const starter = fileURLToPath(new URL("../../../starters/astro-starter", import.meta.url));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "galley-cli-sched-")));

afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function testIo(home: string, cwd: string): Io & { stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];

  return {
    stdout,
    stderr,
    out: (line = "") => stdout.push(line),
    err: (line = "") => stderr.push(line),
    cwd,
    env: { PATH: process.env.PATH, HOME: tmp, GALLEY_HOME: home },
    startServer: () => {
      throw new Error("not used");
    },
    openBrowser: async () => true,
    waitForStop: async () => {},
    watchParent: () => ({ gone: new Promise<void>(() => {}), stop: () => {} }),
  };
}

describe("galley schedule", () => {
  it("prints help with --help", async () => {
    const io = testIo(join(tmp, "home-help"), tmp);

    expect(await main(["schedule", "--help"], io)).toBe(0);
    expect(io.stdout.join("\n")).toContain("Usage: galley schedule");
    expect(io.stdout.join("\n")).toContain("--run-due");
  });

  it("lists scheduled releases and runs due ones with --run-due --json", async () => {
    const root = join(tmp, "site");
    const home = join(tmp, "home");

    cpSync(starter, root, { recursive: true, filter: (src) => !["node_modules", ".astro", "dist"].includes(basename(src)) });
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });

    git("init", "-q");
    git("symbolic-ref", "HEAD", "refs/heads/main");
    git("config", "user.name", "CLI Schedule Test");
    git("config", "user.email", "cli-sched@example.invalid");
    git("add", "-A");
    git("commit", "-q", "-m", "Initial");

    // Seed a scheduled release whose time is already in the past relative to real now.
    const target = "src/content/pages/about.md";
    const updatedText = `${readFileSync(join(root, target), "utf8")}\nCLI scheduled release.\n`;

    writeFileSync(join(root, target), updatedText, "utf8");
    const engine = await openSingleSite({ root, home, watch: false });

    try {
      const pastClock = new Date("2020-01-01T00:00:00.000Z");
      const svc = createScheduleService({ home, now: () => pastClock });

      await svc.create(engine.site, {
        message: "CLI release",
        paths: [target],
        scheduledAt: "2020-01-02T00:00:00.000Z",
      });
    } finally {
      await engine.dispose();
    }

    const listIo = testIo(home, tmp);

    expect(await main(["schedule", root, "--list", "--json"], listIo)).toBe(0);
    const listed = JSON.parse(listIo.stdout.join("\n")) as { items: Array<{ state: string; message: string }> };

    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]!.state).toBe("scheduled");

    const runIo = testIo(home, tmp);

    expect(await main(["schedule", root, "--run-due", "--json"], runIo)).toBe(0);
    const ran = JSON.parse(runIo.stdout.join("\n")) as { ran: Array<{ state: string; commit?: string }> };

    expect(ran.ran).toHaveLength(1);
    expect(ran.ran[0]!.state).toBe("published");
    expect(ran.ran[0]!.commit).toBeTruthy();
    expect(readFileSync(join(root, target), "utf8")).toBe(updatedText);
  }, 30_000);

  it("--run-due upgrades, then fires", async () => {
    const root = join(tmp, "site-earlier");
    const home = join(tmp, "home-earlier");

    cpSync(starter, root, { recursive: true, filter: (src) => !["node_modules", ".astro", "dist"].includes(basename(src)) });
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });

    git("init", "-q");
    git("symbolic-ref", "HEAD", "refs/heads/main");
    git("config", "user.name", "CLI Schedule Test");
    git("config", "user.email", "cli-sched@example.invalid");
    git("add", "-A");
    // Published before the release below was made, as an earlier version's release always was.
    execFileSync("git", ["commit", "-q", "-m", "Initial"], { cwd: root, env: { ...process.env, GIT_AUTHOR_DATE: "2019-12-31T00:00:00Z", GIT_COMMITTER_DATE: "2019-12-31T00:00:00Z" } });
    const target = "src/content/pages/about.md";
    const scheduled = `${readFileSync(join(root, target), "utf8")}\nScheduled by an earlier version.\n`;
    const engine = await openSingleSite({ root, home, watch: false });
    const siteId = engine.site.id;

    await engine.dispose();
    // As an earlier version left it: the file taken out of the working copy until its time, its bytes in the list.
    const file = join(home, "schedules", `${siteId}.json`);
    const release = {
      id: "sched-earlier",
      siteId,
      createdAt: "2020-01-01T00:00:00.000Z",
      scheduledAt: "2020-01-02T00:00:00.000Z",
      message: "Earlier release",
      author: { name: "Maya Editor", email: "maya@example.org" },
      deployAfterPublish: false,
      state: "scheduled",
      files: [{ path: target, status: "modified", contentBase64: Buffer.from(scheduled).toString("base64") }],
    };

    mkdirSync(join(home, "schedules"), { recursive: true });
    writeFileSync(file, JSON.stringify({ version: 1, schedules: [release] }));
    const listIo = testIo(home, tmp);

    expect(await main(["schedule", root, "--list", "--json"], listIo)).toBe(0);
    expect(JSON.parse(listIo.stdout.join("\n"))).toMatchObject({ items: [{ id: "sched-earlier", state: "scheduled" }] });
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ version: 1 });
    const runIo = testIo(home, tmp);

    expect(await main(["schedule", root, "--run-due", "--json"], runIo)).toBe(0);
    expect(JSON.parse(runIo.stdout.join("\n"))).toMatchObject({ ran: [{ id: "sched-earlier", state: "published" }] });
    expect(JSON.parse(readFileSync(join(home, "state", siteId, "releases.json"), "utf8"))).toMatchObject({ version: 2 });
    expect(readdirSync(file)).toEqual(["README.txt"]);
    expect(git("show", `HEAD:${target}`)).toBe(scheduled);
    expect(readFileSync(join(root, target), "utf8")).toBe(scheduled);
    expect(git("status", "--porcelain").trim()).toBe("");
  }, 30_000);

  it("refuses with --run-due a release whose account may no longer publish, as the server does", async () => {
    const root = join(tmp, "site-revoked");
    const home = join(tmp, "home-revoked");

    cpSync(starter, root, { recursive: true, filter: (src) => !["node_modules", ".astro", "dist"].includes(basename(src)) });
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });

    git("init", "-q");
    git("symbolic-ref", "HEAD", "refs/heads/main");
    git("config", "user.name", "CLI Schedule Test");
    git("config", "user.email", "cli-sched@example.invalid");
    git("add", "-A");
    git("commit", "-q", "-m", "Initial");

    const people = createPeople(await openInstallState(home));
    const sam = (await people.createOwner({ password: "correct horse battery staple", name: "Sam Owner", email: "sam@example.com" })).id;
    const ed = (await people.useLink((await people.invite(sam, { email: "ed@example.com", role: "editor" })).link.code, { password: "correct horse battery staple", name: "Ed Editor" })).account.id;
    const target = "src/content/pages/about.md";

    writeFileSync(join(root, target), `${readFileSync(join(root, target), "utf8")}\nEd's scheduled release.\n`, "utf8");
    const engine = await openSingleSite({ root, home, watch: false });

    try {
      const pastClock = new Date("2020-01-01T00:00:00.000Z");

      await withCaller({ accountId: ed, role: "editor" }, () =>
        createScheduleService({ home, now: () => pastClock }).create(engine.site, { message: "Ed's release", paths: [target], scheduledAt: "2020-01-02T00:00:00.000Z" })
      );
    } finally {
      await engine.dispose();
    }
    await people.change(sam, ed, { disabled: true });

    const runIo = testIo(home, tmp);

    expect(await main(["schedule", root, "--run-due", "--json"], runIo)).toBe(1);
    const ran = JSON.parse(runIo.stdout.join("\n")) as { ran: Array<{ state: string; error?: string }> };

    expect(ran.ran).toMatchObject([{ state: "failed", error: "The account that scheduled this release is no longer active." }]);
    expect(git("log", "-1", "--format=%s").trim()).toBe("Initial");
  }, 30_000);
});
