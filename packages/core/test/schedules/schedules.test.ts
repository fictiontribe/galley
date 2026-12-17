import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PRODUCT } from "../../src/brand";
import { GalleyError } from "../../src/errors";
import { asEngine, SITE_SETTINGS_REFUSAL, withCaller } from "../../src/install/caller";
import { pidSpace } from "../../src/install/lock";
import { ROLE_REFUSAL } from "../../src/install/route-access";
import { createEventBus, readSiteFacts, type SiteHooks } from "../../src/site";
import type { SiteService } from "../../src/types";
import { openSiteService } from "../../src/site/service";
import { createScheduleService, createScheduleStore, EARLIER_PUBLISHING, heldIn, isEntryLiveAt, normalizeFutureSchedule, parsePublishAt, releaseTime, renderScheduleWorkflow, type ScheduledRelease, type ScheduleStore } from "../../src/schedules";
import { releasesOf, RELEASES, type ReleaseFiles } from "../../src/site/releases";
import { adoptReleases } from "../../src/schedules/upgrade";
import { withAccountAuthor } from "../../src/workspace/author";
import { english, englishOf } from "../../src/messages/said";

const starter = fileURLToPath(new URL("../../../../starters/astro-starter", import.meta.url));
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * `sendsForReview`: the site sends its changes for review, to a code host that is a bare repository here, under a GitLab address.
 * `publishedAt`: when its first version was made (default: now).
 */
async function makeSite(options: { sendsForReview?: boolean; hooks?: SiteHooks; publishedAt?: string } = {}) {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "galley-sched-core-")));
  dirs.push(tmp);
  const root = join(tmp, "site");
  const home = join(tmp, "home");
  const bare = join(tmp, "bare.git");

  cpSync(starter, root, { recursive: true, filter: (src) => !["node_modules", ".astro", "dist"].includes(basename(src)) });
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });

  if (options.sendsForReview) {
    const config = JSON.parse(readFileSync(join(root, "galley.config.json"), "utf8")) as Record<string, unknown>;

    writeFileSync(join(root, "galley.config.json"), `${JSON.stringify({ ...config, publish: { mode: "pull-request" } }, null, 2)}\n`);
  }
  git("init", "-q");
  git("symbolic-ref", "HEAD", "refs/heads/main");
  git("config", "user.name", "Schedule Test");
  git("config", "user.email", "sched@example.invalid");
  git("add", "-A");
  execFileSync("git", ["commit", "-q", "-m", "Initial"], { cwd: root, env: options.publishedAt ? { ...process.env, GIT_AUTHOR_DATE: options.publishedAt, GIT_COMMITTER_DATE: options.publishedAt } : process.env });
  if (options.sendsForReview) {
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
    git("remote", "add", "origin", "https://gitlab.com/lowfield/site.git");
    git("remote", "set-url", "--push", "origin", bare);
    git("push", "-q", "origin", "main");
  }

  const events = createEventBus();
  const site = await openSiteService(root, { id: "site-sched", events, overlayScript: () => "", author: async () => null, watch: false, held: heldIn(createScheduleStore(home), "site-sched"), ...(options.hooks ? { hooks: options.hooks } : {}) });

  return { tmp, root, home, bare, site, events, git };
}

/** Marks a release in `home`'s store as going live, claimed as `claimedBy` says, with `extra` over it. */
function markPublishing(home: string, id: string, claimedBy: Record<string, unknown>, extra: Record<string, unknown> = {}): void {
  const file = listIn(home);
  const stored = JSON.parse(readFileSync(file, "utf8")) as { schedules: Array<Record<string, unknown>> };

  Object.assign(stored.schedules.find((item) => item.id === id)!, { state: "publishing", claimedBy, ...extra });
  writeFileSync(file, JSON.stringify(stored), "utf8");
}

/** Where the store keeps site-sched's releases. */
const listIn = (home: string) => join(home, "state", "site-sched", "releases.json");
/** Where earlier versions kept them, and where this version leaves a folder with a note in their place. */
const oldIn = (home: string) => join(home, "schedules", "site-sched.json");

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

describe("schedule date helpers", () => {
  it("parses ISO dates and date-times and evaluates isEntryLiveAt", () => {
    const now = new Date("2026-12-01T12:00:00.000Z");

    expect(parsePublishAt("2026-12-01")).toBe(Date.parse("2026-12-01T00:00:00.000Z"));
    expect(parsePublishAt("not-a-date")).toBeNull();
    expect(isEntryLiveAt({ publishAt: "2026-12-01T10:00:00Z" }, now)).toBe(true);
    expect(isEntryLiveAt({ publishAt: "2026-12-01T14:00:00Z" }, now)).toBe(false);
    expect(isEntryLiveAt({ scheduledAt: "2026-12-02" }, now)).toBe(false);
    expect(isEntryLiveAt({ draft: true, publishAt: "2026-11-01T00:00:00Z" }, now)).toBe(false);
    expect(isEntryLiveAt({ title: "No date" }, now)).toBe(true);
  });

  it("rejects past or immediate schedule times and normalizes future times", () => {
    const now = new Date("2026-12-01T12:00:00.000Z");

    expect(normalizeFutureSchedule("2026-12-01T11:59:00Z", now).ok).toBe(false);
    expect(normalizeFutureSchedule("2026-12-01T12:00:10Z", now).ok).toBe(false);
    const ok = normalizeFutureSchedule("2026-12-02T09:00:00-08:00", now);

    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.iso).toBe("2026-12-02T17:00:00.000Z");
  });
});

describe("ScheduleService", () => {
  it("seals chosen Proof files, keeps them in place and held, reschedules, and lets them go on cancel", async () => {
    const { root, home, site, events } = await makeSite();

    try {
      const target = "src/content/pages/about.md";
      const original = readFileSync(join(root, target), "utf8");
      const edited = `${original}\nScheduled paragraph.\n`;

      writeFileSync(join(root, target), edited, "utf8");
      expect((await site.changes()).files.map((f) => f.path)).toContain(target);

      let clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, now: () => clock });
      const created = await schedules.create(site, {
        message: "Launch spring story",
        paths: [target],
        scheduledAt: "2026-12-02T17:00:00.000Z",
        timezone: "America/Los_Angeles",
      });

      expect(created.state).toBe("scheduled");
      expect(created.files).toHaveLength(1);
      expect(readFileSync(join(root, target), "utf8")).toBe(edited);
      expect((await site.changes()).files).toHaveLength(0);

      // Reschedule forward
      const updated = await schedules.update(site, created.id, {
        scheduledAt: "2026-12-03T17:00:00.000Z",
        message: "Launch spring story (revised)",
      });

      expect(updated.scheduledAt).toBe("2026-12-03T17:00:00.000Z");
      expect(updated.message).toBe("Launch spring story (revised)");

      const cancelled = await schedules.cancel(site, created.id);

      expect(cancelled.state).toBe("cancelled");
      expect(readFileSync(join(root, target), "utf8")).toBe(edited);
      expect((await site.changes()).files.map((f) => f.path)).toContain(target);
    } finally {
      await site.dispose();
    }
  });

  it("publishes due releases cleanly even when unrelated dirty files are waiting in Proof", async () => {
    const { root, home, site, events } = await makeSite();

    try {
      const scheduledPath = "src/content/pages/about.md";
      const unrelatedPath = "src/content/pages/contact.md";
      const scheduledContent = `${readFileSync(join(root, scheduledPath), "utf8")}\nRelease copy.\n`;
      const unrelatedContent = `${readFileSync(join(root, unrelatedPath), "utf8")}\nWIP draft copy.\n`;

      writeFileSync(join(root, scheduledPath), scheduledContent, "utf8");

      let clock = new Date("2026-12-01T12:00:00.000Z");
      let deployCalls = 0;
      const schedules = createScheduleService({
        home,
        events,
        now: () => clock,
        deploySite: async () => {
          deployCalls += 1;
          return { url: "https://example.pages.dev" };
        },
      });
      const created = await schedules.create(site, {
        message: "Scheduled about refresh",
        paths: [scheduledPath],
        scheduledAt: "2026-12-01T13:00:00.000Z",
        deployAfterPublish: true,
      });

      // Editor now makes an unrelated draft edit in Proof.
      writeFileSync(join(root, unrelatedPath), unrelatedContent, "utf8");

      // Advance clock past scheduledAt and run due releases.
      clock = new Date("2026-12-01T13:05:00.000Z");
      const ran = await schedules.runDueForSite(site);

      expect(ran).toHaveLength(1);
      expect(ran[0]!.id).toBe(created.id);
      expect(ran[0]!.state).toBe("published");
      expect(ran[0]!.commit).toBeTruthy();
      expect(ran[0]!.deployUrl).toBe("https://example.pages.dev");
      expect(deployCalls).toBe(1);

      // Scheduled file is committed; unrelated draft remains untouched in Proof.
      expect(readFileSync(join(root, scheduledPath), "utf8")).toBe(scheduledContent);
      expect(readFileSync(join(root, unrelatedPath), "utf8")).toBe(unrelatedContent);
      const remaining = (await site.changes()).files.map((f) => f.path);

      expect(remaining).toEqual([unrelatedPath]);
    } finally {
      await site.dispose();
    }
  });

  it("keeps an edit made after scheduling pending when the release goes live", async () => {
    const { root, home, site, events, git } = await makeSite();

    try {
      const target = "src/content/pages/about.md";
      const original = readFileSync(join(root, target), "utf8");
      const scheduled = `${original}\nScheduled copy.\n`;
      const later = `${original}\nA later edit.\n`;

      writeFileSync(join(root, target), scheduled, "utf8");
      let clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, now: () => clock });
      const created = await schedules.create(site, { message: "Launch", paths: [target], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: false });

      writeFileSync(join(root, target), later, "utf8");
      clock = new Date("2026-12-01T13:05:00.000Z");
      expect(await schedules.runDueForSite(site)).toMatchObject([{ id: created.id, state: "published" }]);
      expect(git("show", `HEAD:${target}`)).toBe(scheduled);
      expect(readFileSync(join(root, target), "utf8")).toBe(later);
      expect((await site.changes()).files.map((file) => file.path)).toEqual([target]);
    } finally {
      await site.dispose();
    }
  });

  it("records each file's published id and sealed id when scheduled", async () => {
    const { root, home, site, git } = await makeSite();

    try {
      const modified = "src/content/pages/about.md";
      const added = "src/content/pages/launch.md";
      const deleted = "src/content/pages/contact.md";

      writeFileSync(join(root, modified), `${readFileSync(join(root, modified), "utf8")}\nScheduled copy.\n`, "utf8");
      writeFileSync(join(root, added), "---\ntitle: Launch\n---\nNew page.\n", "utf8");
      rmSync(join(root, deleted));
      const expected = [
        { path: modified, status: "modified", base: git("rev-parse", `HEAD:${modified}`).trim(), sealed: git("hash-object", modified).trim() },
        { path: added, status: "added", base: null, sealed: git("hash-object", added).trim() },
        { path: deleted, status: "deleted", base: git("rev-parse", `HEAD:${deleted}`).trim(), sealed: null },
      ];
      const created = await createScheduleService({ home, now: () => new Date("2026-12-01T12:00:00.000Z") }).create(site, { paths: [modified, added, deleted], scheduledAt: "2026-12-02T12:00:00.000Z" });
      const stored = JSON.parse(readFileSync(listIn(home), "utf8")) as { schedules: Array<{ files: unknown[] }> };

      for (const files of [created.files, stored.schedules[0]!.files]) {
        expect([...files].sort((a, b) => ((a as { path: string }).path < (b as { path: string }).path ? -1 : 1))).toMatchObject([...expected].sort((a, b) => (a.path < b.path ? -1 : 1)));
      }
    } finally {
      await site.dispose();
    }
  });

  it("keeps a new page deleted after scheduling deleted when the release goes live, so the deletion waits in Proof", async () => {
    const { root, home, site, events, git } = await makeSite();

    try {
      const page = "src/content/pages/launch.md";
      const scheduled = "---\ntitle: Launch\n---\nNew page.\n";

      writeFileSync(join(root, page), scheduled, "utf8");
      let clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, now: () => clock });

      await schedules.create(site, { paths: [page], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: false });
      rmSync(join(root, page));
      clock = new Date("2026-12-01T13:05:00.000Z");
      expect(await schedules.runDueForSite(site)).toMatchObject([{ state: "published" }]);
      expect(git("show", `HEAD:${page}`)).toBe(scheduled);
      expect(existsSync(join(root, page))).toBe(false);
      expect((await site.changes()).files).toMatchObject([{ path: page, status: "deleted" }]);
    } finally {
      await site.dispose();
    }
  });

  it("fails a release whose file was published again after it was scheduled, committing nothing", async () => {
    const { root, home, site, events, git } = await makeSite();

    try {
      const target = "src/content/pages/about.md";
      const original = readFileSync(join(root, target), "utf8");
      const again = `${original}\nPublished again.\n`;

      writeFileSync(join(root, target), `${original}\nScheduled copy.\n`, "utf8");
      let clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, now: () => clock });

      await schedules.create(site, { paths: [target], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: false });
      writeFileSync(join(root, target), again, "utf8");
      git("commit", "-qam", "Published again");
      const head = git("rev-parse", "HEAD").trim();

      clock = new Date("2026-12-01T13:05:00.000Z");
      const [ran] = await schedules.runDueForSite(site);

      expect(ran).toMatchObject({ state: "failed", failedStep: "publish", error: expect.stringContaining("about.md isn't the one this release was scheduled on") });
      expect(ran!.commit).toBeUndefined();
      expect(git("rev-parse", "HEAD").trim()).toBe(head);
      expect(readFileSync(join(root, target), "utf8")).toBe(again);
    } finally {
      await site.dispose();
    }
  });

  it("keeps detail when the code host refuses, and Try again sends it", async () => {
    const { tmp, root, home, site, events, git } = await makeSite();

    try {
      const bare = join(tmp, "remote.git");
      const hook = join(bare, "hooks", "pre-receive");

      execFileSync("git", ["init", "-q", "--bare", bare]);
      git("remote", "add", "origin", bare);
      git("push", "-q", "origin", "main");
      writeFileSync(hook, "#!/bin/sh\necho 'Refused by the code host policy' >&2\nexit 1\n", { mode: 0o755 });
      const target = "src/content/pages/about.md";
      const head = git("rev-parse", "HEAD").trim();

      writeFileSync(join(root, target), `${readFileSync(join(root, target), "utf8")}\nScheduled copy.\n`, "utf8");
      let clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, now: () => clock });
      const created = await schedules.create(site, { paths: [target], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: false });

      clock = new Date("2026-12-01T13:05:00.000Z");
      const [refused] = await schedules.runDueForSite(site);

      expect(refused).toMatchObject({
        state: "failed",
        failedStep: "publish",
        error: "This version didn't reach the code host, so nothing was published. The technical details say why.",
        detail: expect.stringContaining("Refused by the code host policy"),
      });
      expect(git("rev-parse", "HEAD").trim()).toBe(head);
      rmSync(hook);
      const again = await schedules.runNow(site, created.id);

      expect(again).toMatchObject({ state: "published", commit: git("rev-parse", "HEAD").trim() });
      expect(again.detail).toBeUndefined();
      expect(execFileSync("git", ["rev-parse", "main"], { cwd: bare, encoding: "utf8" }).trim()).toBe(again.commit);
    } finally {
      await site.dispose();
    }
  });

  it("a release on a site that sends for review opens a pull request and keeps a later edit", async () => {
    const { root, home, bare, site, events, git } = await makeSite({ sendsForReview: true });

    try {
      const edited = "src/content/pages/about.md";
      const kept = "src/content/pages/contact.md";
      const originals = new Map([edited, kept].map((path) => [path, readFileSync(join(root, path), "utf8")]));
      const head = git("rev-parse", "HEAD").trim();

      for (const path of [edited, kept]) writeFileSync(join(root, path), `${originals.get(path)}\nSpring copy.\n`, "utf8");
      let clock = new Date("2026-12-01T12:00:00.000Z");
      let deploys = 0;
      const schedules = createScheduleService({ home, events, now: () => clock, deploySite: async () => void (deploys += 1) });
      const created = await schedules.create(site, { message: "Spring copy", paths: [edited, kept], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: true });

      writeFileSync(join(root, edited), `${originals.get(edited)}\nA later edit.\n`, "utf8");
      clock = new Date("2026-12-01T13:00:30.000Z");
      const [ran] = await schedules.runDueForSite(site);
      const branch = execFileSync("git", ["--git-dir", bare, "for-each-ref", "--format=%(refname:short)", "refs/heads/galley/"], { encoding: "utf8" }).trim();

      expect(branch).toMatch(/^galley\/spring-copy-[0-9a-f]{7}$/);
      expect(ran).toMatchObject({
        id: created.id,
        state: "published",
        commit: execFileSync("git", ["--git-dir", bare, "rev-parse", branch], { encoding: "utf8" }).trim(),
        pullRequestUrl: `https://gitlab.com/lowfield/site/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encodeURIComponent(branch)}&merge_request%5Btarget_branch%5D=main`,
      });
      expect(deploys).toBe(0);
      expect(execFileSync("git", ["--git-dir", bare, "show", `${branch}:${edited}`], { encoding: "utf8" })).toBe(`${originals.get(edited)}\nSpring copy.\n`);
      expect(git("rev-parse", "HEAD").trim()).toBe(head);
      expect(readFileSync(join(root, edited), "utf8")).toBe(`${originals.get(edited)}\nA later edit.\n`);
      expect(readFileSync(join(root, kept), "utf8")).toBe(originals.get(kept));
      expect((await site.changes()).files.map((file) => file.path)).toEqual([edited]);
    } finally {
      await site.dispose();
    }
  });

  it("Try again after a stop that followed sending for review reuses the branch sent, with no second pull request", async () => {
    const { root, home, bare, site, events } = await makeSite({ sendsForReview: true });

    try {
      const target = "src/content/pages/about.md";
      const reviewBranches = () => execFileSync("git", ["--git-dir", bare, "for-each-ref", "--format=%(refname:short)", "refs/heads/galley/"], { encoding: "utf8" }).trim().split("\n").filter(Boolean);

      writeFileSync(join(root, target), `${readFileSync(join(root, target), "utf8")}\nSpring copy.\n`, "utf8");
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });
      const { id } = await schedules.create(site, { message: "Spring copy", paths: [target], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: false });
      const stopping = {
        ...site,
        [RELEASES]: releasesOf(site),
        publishVersion: async (...args: Parameters<typeof site.publishVersion>) => {
          await site.publishVersion(...args);
          throw new Error("The server stopped.");
        },
      };

      expect(await schedules.runNow(stopping, id)).toMatchObject({ state: "failed" });
      const sent = reviewBranches();

      expect(sent).toHaveLength(1);
      // Made again a minute later, the version has another id.
      vi.stubEnv("GIT_AUTHOR_DATE", "2026-12-01T13:01:00Z");
      vi.stubEnv("GIT_COMMITTER_DATE", "2026-12-01T13:01:00Z");
      const again = await schedules.runNow(site, id);

      expect(reviewBranches()).toEqual(sent);
      expect(again).toMatchObject({
        state: "published",
        commit: execFileSync("git", ["--git-dir", bare, "rev-parse", sent[0]!], { encoding: "utf8" }).trim(),
        pullRequestUrl: `https://gitlab.com/lowfield/site/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encodeURIComponent(sent[0]!)}&merge_request%5Btarget_branch%5D=main`,
      });
    } finally {
      vi.unstubAllEnvs();
      await site.dispose();
    }
  });

  it("never takes an earlier review branch of the same files for a release's own, and sends the release for review", async () => {
    const { root, bare, home, site, events } = await makeSite({ sendsForReview: true });

    try {
      const target = "src/content/pages/about.md";
      const spring = `${readFileSync(join(root, target), "utf8")}\nSpring copy.\n`;
      const reviewBranches = () => execFileSync("git", ["--git-dir", bare, "for-each-ref", "--format=%(refname:short)", "refs/heads/galley/"], { encoding: "utf8" }).trim().split("\n").filter(Boolean);

      writeFileSync(join(root, target), spring, "utf8");
      expect(await site.publish({ message: "Spring copy", paths: [target] })).toMatchObject({ ok: true });
      const earlier = reviewBranches();

      expect(earlier).toHaveLength(1);
      writeFileSync(join(root, target), spring, "utf8");
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });
      const { id } = await schedules.create(site, { message: "Spring copy", paths: [target], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: false });
      const sent = await schedules.runNow(site, id);
      const made = reviewBranches().filter((branch) => !earlier.includes(branch));

      expect(made).toHaveLength(1);
      expect(sent).toMatchObject({
        state: "published",
        commit: execFileSync("git", ["--git-dir", bare, "rev-parse", made[0]!], { encoding: "utf8" }).trim(),
        pullRequestUrl: `https://gitlab.com/lowfield/site/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encodeURIComponent(made[0]!)}&merge_request%5Btarget_branch%5D=main`,
      });
    } finally {
      await site.dispose();
    }
  });

  it("lists every held path under held with changed by file id", async () => {
    const { root, home, site, git } = await makeSite();

    try {
      const kept = "src/content/pages/about.md";
      const edited = "src/content/pages/contact.md";
      const removed = "src/content/pages/index.md";
      const lineEndings = "src/content/pages/pricing.md";
      const unrelated = "src/content/pages/elsewhere.md";
      const sealed = new Map<string, string>();

      // Line endings become LF in a file's id: the same file with CRLF has other bytes, but the same id.
      git("config", "core.autocrlf", "true");
      for (const path of [kept, edited, removed, lineEndings]) {
        sealed.set(path, `${readFileSync(join(root, path), "utf8")}\nScheduled copy.\n`);
        writeFileSync(join(root, path), sealed.get(path)!, "utf8");
      }
      const created = await createScheduleService({ home, now: () => new Date("2026-12-01T12:00:00.000Z") }).create(site, {
        paths: [kept, edited, removed, lineEndings],
        scheduledAt: "2026-12-02T12:00:00.000Z",
        timezone: "Europe/Lisbon",
      });

      writeFileSync(join(root, kept), sealed.get(kept)!, "utf8");
      writeFileSync(join(root, edited), `${sealed.get(edited)!}A later edit.\n`, "utf8");
      rmSync(join(root, removed), { force: true });
      writeFileSync(join(root, lineEndings), sealed.get(lineEndings)!.replace(/\n/g, "\r\n"), "utf8");
      writeFileSync(join(root, unrelated), "---\ntitle: Elsewhere\n---\nNot scheduled.\n", "utf8");
      const changes = await site.changes();
      const holder = { releaseId: created.id, scheduledAt: "2026-12-02T12:00:00.000Z", timezone: "Europe/Lisbon" };

      expect(readFileSync(join(root, lineEndings))).not.toEqual(Buffer.from(sealed.get(lineEndings)!));
      expect(changes.held).toEqual([
        { path: kept, ...holder, changed: false },
        { path: edited, ...holder, changed: true },
        { path: removed, ...holder, changed: true },
        { path: lineEndings, ...holder, changed: false },
      ]);
      expect(changes.files.map((file) => file.path)).toEqual([unrelated]);
      expect(changes.totals.files).toBe(1);
      expect(changes.heldProblem).toBeUndefined();
    } finally {
      await site.dispose();
    }
  });

  it("shows a problem instead of failing when the store can't be read", async () => {
    const { root, home, site } = await makeSite();

    try {
      const target = "src/content/pages/about.md";

      writeFileSync(join(root, target), `${readFileSync(join(root, target), "utf8")}\nPending copy.\n`, "utf8");
      mkdirSync(dirname(listIn(home)), { recursive: true });
      writeFileSync(listIn(home), JSON.stringify({ version: 99, schedules: [] }), "utf8");
      const changes = await site.changes();

      expect(changes.heldProblem).toBe(`This site's scheduled releases were saved by a newer version of ${PRODUCT.name}. Update ${PRODUCT.name} to use them. Nothing was published or changed.`);
      expect(changes.held).toBeUndefined();
      expect(changes.files.map((file) => file.path)).toEqual([target]);
    } finally {
      await site.dispose();
    }
  });

  it("leaves scheduled files out of the site's count of waiting changes, and counts them all when holds can't be read", async () => {
    const { root, home, site, events } = await makeSite();

    try {
      const held = "src/content/pages/about.md";
      const other = "src/content/pages/contact.md";
      const record = { id: site.id, root, name: "Lowfield", framework: { id: "astro", name: "Astro" }, lastOpenedAt: 0 };
      const facts = async () => (await readSiteFacts(record, home, Date.now(), heldIn(createScheduleStore(home), site.id)))?.facts.pendingChanges;

      for (const path of [held, other]) writeFileSync(join(root, path), `${readFileSync(join(root, path), "utf8")}\nPending copy.\n`, "utf8");
      await createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") }).create(site, { paths: [held], scheduledAt: "2026-12-01T13:00:00.000Z" });
      expect((await site.summary()).pendingChanges).toBe(1);
      expect((await site.detail()).pendingChanges).toBe(1);
      expect(site.snapshot().pendingChanges).toBe(1);
      expect(await facts()).toBe(1);
      writeFileSync(listIn(home), JSON.stringify({ version: 99, schedules: [] }), "utf8");
      expect((await site.summary()).pendingChanges).toBe(2);
      expect(site.snapshot().pendingChanges).toBe(2);
      expect(await facts()).toBe(2);
    } finally {
      await site.dispose();
    }
  });

  it("scheduling leaves the files in place and held", async () => {
    const { root, home, site, git } = await makeSite();

    try {
      const target = "src/content/pages/about.md";
      const scheduled = `${readFileSync(join(root, target), "utf8")}\nScheduled copy.\n`;

      writeFileSync(join(root, target), scheduled, "utf8");
      const created = await createScheduleService({ home, now: () => new Date("2026-12-01T12:00:00.000Z") }).create(site, { paths: [target], scheduledAt: "2026-12-02T12:00:00.000Z" });
      const changes = await site.changes();

      expect(readFileSync(join(root, target), "utf8")).toBe(scheduled);
      expect(git("status", "--porcelain", "--", target).trim()).toBe(`M ${target}`);
      expect(changes.files).toEqual([]);
      expect(changes.held).toEqual([{ path: target, releaseId: created.id, scheduledAt: created.scheduledAt, changed: false }]);
    } finally {
      await site.dispose();
    }
  });

  it("Unschedule keeps a later edit and writes nothing", async () => {
    const { root, home, site, events, git } = await makeSite();

    try {
      const target = "src/content/pages/about.md";
      const original = readFileSync(join(root, target), "utf8");
      const later = `${original}\nA later edit.\n`;
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      writeFileSync(join(root, target), `${original}\nScheduled copy.\n`, "utf8");
      const created = await schedules.create(site, { paths: [target], scheduledAt: "2026-12-02T12:00:00.000Z" });

      writeFileSync(join(root, target), later, "utf8");
      const head = git("rev-parse", "HEAD").trim();
      const written = statSync(join(root, target)).mtimeMs;
      const updates: string[] = [];

      events.subscribe((event) => {
        if (event.type === "changes.updated") updates.push(...event.paths);
      });
      expect(await schedules.cancel(site, created.id)).toMatchObject({ state: "cancelled" });
      expect(readFileSync(join(root, target), "utf8")).toBe(later);
      expect(statSync(join(root, target)).mtimeMs).toBe(written);
      expect(updates).toEqual([]);
      expect((await site.changes()).files.map((file) => file.path)).toEqual([target]);
      expect(git("rev-parse", "HEAD").trim()).toBe(head);
    } finally {
      await site.dispose();
    }
  });

  it("Unschedule of a failed release leaves a change discarded since out of Proof", async () => {
    const { root, home, site, events } = await makeSite();

    try {
      const target = "src/content/pages/about.md";
      const original = readFileSync(join(root, target), "utf8");
      let clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, now: () => clock, canPublishSchedule: () => "The account that scheduled this release is no longer active." });

      writeFileSync(join(root, target), `${original}\nScheduled copy.\n`, "utf8");
      const created = await schedules.create(site, { paths: [target], scheduledAt: "2026-12-01T13:00:00.000Z" });

      clock = new Date("2026-12-01T13:05:00.000Z");
      expect(await schedules.runDueForSite(site)).toMatchObject([{ id: created.id, state: "failed", failedStep: "publish" }]);
      await site.discard([target]);
      expect(await schedules.cancel(site, created.id)).toMatchObject({ state: "cancelled" });
      expect(readFileSync(join(root, target), "utf8")).toBe(original);
      expect((await site.changes()).files).toEqual([]);
    } finally {
      await site.dispose();
    }
  });

  it("publish all leaves a held path out", async () => {
    const { root, home, site, git } = await makeSite();

    try {
      const held = "src/content/pages/about.md";
      const other = "src/content/pages/contact.md";
      const original = readFileSync(join(root, held), "utf8");

      writeFileSync(join(root, held), `${original}\nScheduled copy.\n`, "utf8");
      await createScheduleService({ home, now: () => new Date("2026-12-01T12:00:00.000Z") }).create(site, { paths: [held], scheduledAt: "2026-12-02T12:00:00.000Z" });
      writeFileSync(join(root, held), `${original}\nA later edit.\n`, "utf8");
      writeFileSync(join(root, other), `${readFileSync(join(root, other), "utf8")}\nPublished now.\n`, "utf8");
      const published = await site.publish({ message: "Everything else" });

      expect(published).toMatchObject({ ok: true, files: [other] });
      expect(git("show", `HEAD:${held}`)).toBe(original);
      expect(readFileSync(join(root, held), "utf8")).toBe(`${original}\nA later edit.\n`);
      expect(await site.publish({ message: "Again" })).toMatchObject({ ok: false, reason: "nothing", error: "Every change is scheduled, so there's nothing else to publish." });
    } finally {
      await site.dispose();
    }
  });

  it("publish or discard naming a held path is refused", async () => {
    const { root, home, site, git } = await makeSite();

    try {
      const held = "src/content/pages/about.md";
      const other = "src/content/pages/contact.md";
      const later = `${readFileSync(join(root, held), "utf8")}\nA later edit.\n`;

      writeFileSync(join(root, held), `${readFileSync(join(root, held), "utf8")}\nScheduled copy.\n`, "utf8");
      const created = await createScheduleService({ home, now: () => new Date("2026-12-01T12:00:00.000Z") }).create(site, { paths: [held], scheduledAt: "2026-12-02T12:00:00.000Z", timezone: "America/Los_Angeles" });
      const time = releaseTime(created);
      const head = git("rev-parse", "HEAD").trim();

      writeFileSync(join(root, held), later, "utf8");
      writeFileSync(join(root, other), `${readFileSync(join(root, other), "utf8")}\nPending.\n`, "utf8");
      expect(await site.publish({ message: "Both", paths: [held, other] })).toMatchObject({
        ok: false,
        error: `about.md is scheduled to go live ${time}, so nothing was published. Use Publish now on the scheduled release, or unschedule it first.`,
      });
      expect(git("rev-parse", "HEAD").trim()).toBe(head);
      await expect(site.discard([held, other])).rejects.toMatchObject({ code: "conflict", message: `about.md is scheduled to go live ${time}, so nothing was discarded. Unschedule first, then discard.` });
      expect(readFileSync(join(root, held), "utf8")).toBe(later);
      expect((await site.changes()).files.map((file) => file.path)).toEqual([other]);
    } finally {
      await site.dispose();
    }
  });

  it("discard all keeps held paths", async () => {
    const { root, home, site } = await makeSite();

    try {
      const held = "src/content/pages/about.md";
      const other = "src/content/pages/contact.md";
      const otherOriginal = readFileSync(join(root, other), "utf8");
      const later = `${readFileSync(join(root, held), "utf8")}\nA later edit.\n`;

      writeFileSync(join(root, held), `${readFileSync(join(root, held), "utf8")}\nScheduled copy.\n`, "utf8");
      await createScheduleService({ home, now: () => new Date("2026-12-01T12:00:00.000Z") }).create(site, { paths: [held], scheduledAt: "2026-12-02T12:00:00.000Z" });
      writeFileSync(join(root, held), later, "utf8");
      writeFileSync(join(root, other), `${otherOriginal}\nPending.\n`, "utf8");
      const after = await site.discard();

      expect(readFileSync(join(root, other), "utf8")).toBe(otherOriginal);
      expect(readFileSync(join(root, held), "utf8")).toBe(later);
      expect(after.held).toMatchObject([{ path: held, changed: true }]);
    } finally {
      await site.dispose();
    }
  });

  it("discard all never shows a held path to discard guards or as discarded", async () => {
    const held = "src/content/pages/about.md";
    const other = "src/content/pages/contact.md";
    const guarded: string[][] = [];
    const noticed: string[][] = [];
    const { root, home, site } = await makeSite({
      hooks: {
        beforeDiscard: ({ paths }) => {
          guarded.push(paths);
          return paths.includes(held) ? "A scheduled file can't be discarded." : null;
        },
        onActivity: (notice) => {
          if (notice.kind === "discard") noticed.push(notice.paths ?? []);
        },
      },
    });

    try {
      const otherOriginal = readFileSync(join(root, other), "utf8");
      const later = `${readFileSync(join(root, held), "utf8")}\nA later edit.\n`;

      writeFileSync(join(root, held), `${readFileSync(join(root, held), "utf8")}\nScheduled copy.\n`, "utf8");
      await createScheduleService({ home, now: () => new Date("2026-12-01T12:00:00.000Z") }).create(site, { paths: [held], scheduledAt: "2026-12-02T12:00:00.000Z" });
      writeFileSync(join(root, held), later, "utf8");
      writeFileSync(join(root, other), `${otherOriginal}\nPending.\n`, "utf8");
      // As Proof has them when the person presses Discard all.
      expect((await site.changes()).files.map((file) => file.path)).toEqual([other]);
      await site.discard();

      expect(readFileSync(join(root, other), "utf8")).toBe(otherOriginal);
      expect(readFileSync(join(root, held), "utf8")).toBe(later);
      expect(guarded).toEqual([[other]]);
      expect(noticed).toEqual([[other], [other]]);
    } finally {
      await site.dispose();
    }
  });

  it("discard naming a held path is refused before a discard guard or an observer is told of it", async () => {
    const held = "src/content/pages/about.md";
    const other = "src/content/pages/contact.md";
    const guarded: string[][] = [];
    const noticed: string[][] = [];
    const { root, home, site } = await makeSite({
      hooks: {
        beforeDiscard: ({ paths }) => {
          guarded.push(paths);
          return null;
        },
        onActivity: (notice) => {
          if (notice.kind === "discard") noticed.push(notice.paths ?? []);
        },
      },
    });

    try {
      writeFileSync(join(root, held), `${readFileSync(join(root, held), "utf8")}\nScheduled copy.\n`, "utf8");
      await createScheduleService({ home, now: () => new Date("2026-12-01T12:00:00.000Z") }).create(site, { paths: [held], scheduledAt: "2026-12-02T12:00:00.000Z" });
      writeFileSync(join(root, other), `${readFileSync(join(root, other), "utf8")}\nPending.\n`, "utf8");
      await expect(site.discard([held, other])).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("about.md is scheduled to go live") });
      expect(guarded).toEqual([]);
      expect(noticed).toEqual([]);
      expect((await site.changes()).files.map((file) => file.path)).toEqual([other]);
    } finally {
      await site.dispose();
    }
  });

  it("names a release by the files it keeps when one was published meanwhile", async () => {
    const { root, home, site } = await makeSite();

    try {
      const kept = "src/content/pages/about.md";
      const published = "src/content/pages/contact.md";

      for (const path of [kept, published]) writeFileSync(join(root, path), `${readFileSync(join(root, path), "utf8")}\nScheduled copy.\n`, "utf8");
      // Read before the other file was published, as a second person's screen might have.
      const stale = await site.changes();

      expect(await site.publish({ message: "Contact", paths: [published] })).toMatchObject({ ok: true });
      const behind = { ...site, [RELEASES]: releasesOf(site), changes: async () => stale };
      const created = await createScheduleService({ home, now: () => new Date("2026-12-01T12:00:00.000Z") }).create(behind, { paths: [kept, published], scheduledAt: "2026-12-02T12:00:00.000Z" });

      expect(created.files.map((file) => file.path)).toEqual([kept]);
      expect(created.message).toBe(stale.files.find((file) => file.path === kept)?.summary || `Update ${kept}`);
    } finally {
      await site.dispose();
    }
  });

  it("a second release on a held path is refused with the first one's time", async () => {
    const { root, home, site } = await makeSite();

    try {
      const held = "src/content/pages/about.md";
      const clock = () => new Date("2026-12-01T12:00:00.000Z");

      writeFileSync(join(root, held), `${readFileSync(join(root, held), "utf8")}\nScheduled copy.\n`, "utf8");
      // Read before the first release holds the path, as a second person's screen might have.
      const stale = await site.changes();
      const first = await createScheduleService({ home, now: clock }).create(site, { paths: [held], scheduledAt: "2026-12-02T12:00:00.000Z", timezone: "Europe/Lisbon" });
      const refusal = { code: "conflict", message: `about.md is already in a release scheduled for ${releaseTime(first)}. Unschedule that release first, or publish it now.` };

      await expect(createScheduleService({ home, now: clock }).create(site, { paths: [held], scheduledAt: "2026-12-03T12:00:00.000Z" })).rejects.toMatchObject(refusal);
      const behind = { ...site, [RELEASES]: releasesOf(site), changes: async () => stale };

      await expect(createScheduleService({ home, now: clock }).create(behind, { paths: [held], scheduledAt: "2026-12-03T12:00:00.000Z" })).rejects.toMatchObject(refusal);
      expect((await createScheduleService({ home }).list(site)).map((item) => item.id)).toEqual([first.id]);
    } finally {
      await site.dispose();
    }
  });

  it("a failed release can't be retried or rescheduled while another holds its path", async () => {
    const { root, home, site } = await makeSite();

    try {
      const held = "src/content/pages/about.md";
      let clock = new Date("2026-12-01T12:00:00.000Z");
      let verdict: boolean | string = "The account that scheduled this release is no longer active.";
      const schedules = createScheduleService({ home, now: () => clock, canPublishSchedule: () => verdict });

      writeFileSync(join(root, held), `${readFileSync(join(root, held), "utf8")}\nFirst copy.\n`, "utf8");
      const failing = await schedules.create(site, { paths: [held], scheduledAt: "2026-12-01T13:00:00.000Z" });

      clock = new Date("2026-12-01T13:05:00.000Z");
      expect(await schedules.runDueForSite(site)).toMatchObject([{ id: failing.id, state: "failed" }]);
      verdict = true;
      writeFileSync(join(root, held), `${readFileSync(join(root, held), "utf8")}\nSecond copy.\n`, "utf8");
      const holding = await schedules.create(site, { paths: [held], scheduledAt: "2026-12-02T12:00:00.000Z", timezone: "Asia/Tokyo" });
      const refusal = { code: "conflict", message: `about.md is already in a release scheduled for ${releaseTime(holding)}. Unschedule that release first, or publish it now.` };

      await expect(schedules.runNow(site, failing.id)).rejects.toMatchObject(refusal);
      await expect(schedules.update(site, failing.id, { scheduledAt: "2026-12-03T12:00:00.000Z" })).rejects.toMatchObject(refusal);
      expect((await schedules.list(site)).find((item) => item.id === failing.id)).toMatchObject({ state: "failed", scheduledAt: "2026-12-01T13:00:00.000Z" });
    } finally {
      await site.dispose();
    }
  });

  it("a publish that starts while a release is being sealed leaves its path out", async () => {
    const { root, home, site, git } = await makeSite();

    try {
      const held = "src/content/pages/about.md";
      const other = "src/content/pages/contact.md";
      const store = createScheduleStore(home);
      let sealing = () => {};
      // Called inside the seal's hold of the save lock, before the release is saved.
      const recording: ScheduleStore = {
        ...store,
        update(siteId, scheduleId, change) {
          sealing();
          return store.update(siteId, scheduleId, change);
        },
      };
      const schedules = createScheduleService({ home, store: recording, now: () => new Date("2026-12-01T12:00:00.000Z") });

      for (const round of [1, 2, 3]) {
        writeFileSync(join(root, held), `${readFileSync(join(root, held), "utf8")}\nRound ${round}.\n`, "utf8");
        writeFileSync(join(root, other), `${readFileSync(join(root, other), "utf8")}\nRound ${round}.\n`, "utf8");
        const before = git("rev-parse", "HEAD").trim();
        const sealed = new Promise<void>((resolve) => {
          sealing = resolve;
        });
        const [created, published] = await Promise.all([schedules.create(site, { paths: [held], scheduledAt: "2026-12-02T12:00:00.000Z" }), sealed.then(() => site.publish({ message: `Round ${round}` }))]);

        expect(created.files.map((file) => file.path), `round ${round}`).toEqual([held]);
        expect(published, `round ${round}`).toMatchObject({ ok: true, files: [other] });
        expect(git("diff", "--name-only", before, "HEAD", "--", held).trim(), `round ${round}`).toBe("");
        await schedules.cancel(site, created.id);
      }
    } finally {
      await site.dispose();
    }
  });

  it("Undo publish and Get the latest name the release when a held path is in the way", async () => {
    const { tmp, root, home, site, git } = await makeSite();

    try {
      const held = "src/content/pages/about.md";
      const bare = join(tmp, "remote.git");
      const theirs = join(tmp, "theirs");

      execFileSync("git", ["init", "-q", "--bare", bare]);
      git("remote", "add", "origin", bare);
      git("push", "-q", "-u", "origin", "main");
      writeFileSync(join(root, held), `${readFileSync(join(root, held), "utf8")}\nPublished copy.\n`, "utf8");
      const published = await site.publish({ message: "Publish about", paths: [held] });

      expect(published.ok).toBe(true);
      writeFileSync(join(root, held), `${readFileSync(join(root, held), "utf8")}\nScheduled copy.\n`, "utf8");
      const created = await createScheduleService({ home, now: () => new Date("2026-12-01T12:00:00.000Z") }).create(site, { paths: [held], scheduledAt: "2026-12-02T12:00:00.000Z", timezone: "Europe/Lisbon" });
      const time = releaseTime(created);

      expect(await site.revert(published.commit!)).toMatchObject({ ok: false, error: `Some files this would undo are scheduled to go live ${time} (about.md). Unschedule first, then try again.` });
      execFileSync("git", ["clone", "-q", bare, theirs]);
      writeFileSync(join(theirs, held), "---\ntitle: Theirs\n---\nNewer.\n", "utf8");
      execFileSync("git", ["-c", "user.name=Them", "-c", "user.email=them@example.invalid", "commit", "-qam", "Theirs"], { cwd: theirs });
      execFileSync("git", ["push", "-q", "origin", "main"], { cwd: theirs });
      const latest = `about.md is scheduled to go live ${time}, and the newer versions change it too. Unschedule first, then get the latest versions.`;

      await expect(site.pull()).rejects.toMatchObject({ code: "conflict", message: latest });
      expect((await site.gitStatus()).inTheWay).toMatchObject({ kind: "changes", message: latest, paths: [held] });
    } finally {
      await site.dispose();
    }
  });

  it("writes the GitHub Actions scheduled rebuild workflow into Proof", async () => {
    const { root, home, site } = await makeSite();

    try {
      const schedules = createScheduleService({ home });
      const res = await schedules.setupWorkflow(site, "0 */6 * * *");

      expect(res.path).toBe(".github/workflows/galley-schedule.yml");
      expect(res.cron).toBe("0 */6 * * *");
      expect(res.created).toBe(true);
      expect(existsSync(join(root, res.path))).toBe(true);
      expect(readFileSync(join(root, res.path), "utf8")).toContain('cron: "0 */6 * * *"');
    } finally {
      await site.dispose();
    }
  });

  it("blocks .env secrets, enforces owner-only site settings and build-mode RBAC, refuses symlinks, preserves git author, and checks revoked accounts", async () => {
    const { root, home, site, events, git } = await makeSite();

    try {
      let clock = new Date("2026-12-01T12:00:00.000Z");
      let allowPublish: boolean | string = true;
      const schedules = createScheduleService({
        home,
        events,
        now: () => clock,
        canPublishSchedule: () => allowPublish,
      });

      // 1. Secret files (.env) can never be scheduled.
      writeFileSync(join(root, ".env"), "SECRET=super-secret\n", "utf8");
      const fakeChangesSite = {
        ...site,
        changes: async () => ({
          ...(await site.changes()),
          files: [{ path: ".env", status: "added" as const, kind: "other" as const, binary: false, additions: 1, deletions: 0, summary: "Add .env" }],
        }),
      };

      await expect(
        schedules.create(fakeChangesSite, {
          paths: [".env"],
          scheduledAt: "2026-12-02T12:00:00.000Z",
        })
      ).rejects.toMatchObject({ code: "forbidden" });
      rmSync(join(root, ".env"), { force: true });

      // 2. Editor cannot schedule galley.config.json even with holdOutOfWorkingTree: false.
      const cfgPath = join(root, "galley.config.json");
      const origCfg = readFileSync(cfgPath, "utf8");

      writeFileSync(cfgPath, origCfg.replace('"Lowfield Studio"', '"Hijacked Studio"'), "utf8");
      await expect(
        withCaller({ accountId: "ed-1", role: "editor" }, () =>
          schedules.create(site, {
            paths: ["galley.config.json"],
            scheduledAt: "2026-12-02T12:00:00.000Z",
            holdOutOfWorkingTree: false,
          })
        )
      ).rejects.toMatchObject({ code: "forbidden", message: englishOf(SITE_SETTINGS_REFUSAL) });
      expect(await schedules.list(site)).toHaveLength(0);
      writeFileSync(cfgPath, origCfg, "utf8");

      // 3. Contributor cannot schedule, build-mode files (e.g. src/components/*) included: scheduling needs publish.
      const buildFile = "src/components/ScheduleTest.astro";

      writeFileSync(join(root, buildFile), "<p>hi</p>\n", "utf8");
      await expect(
        withCaller({ accountId: "contrib-1", role: "contributor" }, () =>
          schedules.create(site, {
            paths: [buildFile],
            scheduledAt: "2026-12-02T12:00:00.000Z",
            holdOutOfWorkingTree: false,
          })
        )
      ).rejects.toMatchObject({ code: "forbidden", message: englishOf(ROLE_REFUSAL) });
      rmSync(join(root, buildFile), { force: true });

      // 4. Symlinks are refused during create and execution.
      const outside = join(root, "..", "outside-secret.txt");

      writeFileSync(outside, "OUTSIDE-DATA\n", "utf8");
      symlinkSync(outside, join(root, "src/content/pages/linked.md"));
      await expect(
        schedules.create(site, {
          paths: ["src/content/pages/linked.md"],
          scheduledAt: "2026-12-02T12:00:00.000Z",
        })
      ).rejects.toMatchObject({ code: "forbidden" });
      rmSync(join(root, "src/content/pages/linked.md"), { force: true });

      // 5. Account author & createdByAccountId are recorded; revoked account is refused on due run; active account preserves Git author under asEngine().
      const target = "src/content/pages/about.md";
      const edited = `${readFileSync(join(root, target), "utf8")}\nAttributed copy.\n`;

      writeFileSync(join(root, target), edited, "utf8");
      const created = await withCaller({ accountId: "ed-42", role: "editor" }, () =>
        withAccountAuthor({ name: "Maya Editor", email: "maya@example.org" }, () =>
          schedules.create(site, {
            message: "Attributed release",
            paths: [target],
            scheduledAt: "2026-12-01T13:00:00.000Z",
          })
        )
      );

      expect(created.createdByAccountId).toBe("ed-42");
      expect(created.author).toEqual({ name: "Maya Editor", email: "maya@example.org" });

      // Revoke the scheduling account before due time → fails without publishing.
      clock = new Date("2026-12-01T13:05:00.000Z");
      allowPublish = "The account that scheduled this release is no longer active.";
      const denied = await asEngine(() => schedules.runDueForSite(site));

      expect(denied).toHaveLength(1);
      expect(denied[0]!.state).toBe("failed");
      expect(denied[0]!.error).toMatch(/no longer active/);
      expect(git("log", "-1", "--format=%s").trim()).toBe("Initial");

      // Re-enable and reschedule → publishes under asEngine() with Maya's exact Git author.
      allowPublish = true;
      await schedules.update(site, created.id, { scheduledAt: "2026-12-01T14:00:00.000Z" });
      clock = new Date("2026-12-01T14:05:00.000Z");
      const published = await asEngine(() => schedules.runDueForSite(site));

      expect(published).toHaveLength(1);
      expect(published[0]!.state).toBe("published");
      expect(git("log", "-1", "--format=%an <%ae>").trim()).toBe("Maya Editor <maya@example.org>");
    } finally {
      await site.dispose();
    }
  });

  it("turns a release left publishing by a stopped server into a failed one, and a second look changes nothing", async () => {
    const { root, home, site, events } = await makeSite();

    try {
      const target = "src/content/pages/about.md";

      writeFileSync(join(root, target), `${readFileSync(join(root, target), "utf8")}\nInterrupted copy.\n`, "utf8");
      const clock = new Date("2026-12-01T12:00:00.000Z");
      const created = await createScheduleService({ home, events, now: () => clock }).create(site, { paths: [target], scheduledAt: "2026-12-01T13:00:00.000Z" });
      const file = listIn(home);
      const stored = JSON.parse(readFileSync(file, "utf8")) as { schedules: Array<{ state: string }> };

      stored.schedules[0]!.state = "publishing";
      writeFileSync(file, JSON.stringify(stored), "utf8");

      const restarted = createScheduleService({ home, events, now: () => clock });

      await restarted.reconcile();
      expect(await restarted.list(site)).toMatchObject([
        { id: created.id, state: "failed", failedStep: "publish", error: `${PRODUCT.name} stopped while this was going live. Try again.` },
      ]);
      const settled = readFileSync(file, "utf8");

      await restarted.reconcile();
      expect(readFileSync(file, "utf8")).toBe(settled);
    } finally {
      await site.dispose();
    }
  });

  it("a publishing release whose process is gone holds nothing and the next tick settles it", async () => {
    const { root, home, site, events } = await makeSite();

    try {
      const paths = ["src/content/pages/about.md", "src/content/pages/contact.md"];

      for (const path of paths) writeFileSync(join(root, path), `${readFileSync(join(root, path), "utf8")}\nInterrupted copy.\n`, "utf8");
      let clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, now: () => clock });
      const killed = await schedules.create(site, { paths: [paths[0]!], scheduledAt: "2026-12-01T13:00:00.000Z" });
      const restarted = await schedules.create(site, { paths: [paths[1]!], scheduledAt: "2026-12-01T13:00:00.000Z" });
      const file = listIn(home);
      const stored = JSON.parse(readFileSync(file, "utf8")) as { schedules: Array<{ id: string; state: string; claimedBy?: unknown }> };

      for (const item of stored.schedules) {
        item.state = "publishing";
        // A process that has ended, and one that had this process's id before it started.
        item.claimedBy = { pid: item.id === killed.id ? spawnSync(process.execPath, ["-e", ""]).pid : process.pid, hostname: hostname(), space: pidSpace(), id: item.id === killed.id ? "a claim of a process that ended" : "a claim of an earlier start", claimedAt: new Date().toISOString() };
      }
      writeFileSync(file, JSON.stringify(stored), "utf8");
      const changes = await site.changes();

      expect(changes.held ?? []).toEqual([]);
      expect(changes.files.map((f) => f.path)).toEqual(paths);
      clock = new Date("2026-12-01T12:00:15.000Z");
      await schedules.runDueForSite(site);
      const stopped = `${PRODUCT.name} stopped while this was going live. Try again.`;

      expect(await schedules.list(site)).toMatchObject([
        { id: killed.id, state: "failed", failedStep: "publish", error: stopped },
        { id: restarted.id, state: "failed", failedStep: "publish", error: stopped },
      ]);
      expect((await schedules.list(site)).map((item) => item.claimedBy)).toEqual([undefined, undefined]);
    } finally {
      await site.dispose();
    }
  });

  it("a claim holds until it is older than any publish takes, wherever it was made, and then the next tick settles it", async () => {
    const { root, home, site, events } = await makeSite();

    try {
      const [old, recent, running] = ["src/content/pages/about.md", "src/content/pages/contact.md", "src/content/pages/index.md"];
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });
      const ids = new Map<string, string>();

      for (const path of [old, recent, running]) {
        writeFileSync(join(root, path), `${readFileSync(join(root, path), "utf8")}\nInterrupted copy.\n`, "utf8");
        ids.set(path, (await schedules.create(site, { paths: [path], scheduledAt: "2026-12-01T13:00:00.000Z" })).id);
      }
      const elsewhere = { id: "a claim made elsewhere", pid: 4242, hostname: "another-machine.invalid", space: null };

      markPublishing(home, ids.get(old)!, { ...elsewhere, claimedAt: minutesAgo(16) });
      markPublishing(home, ids.get(recent)!, { ...elsewhere, claimedAt: minutesAgo(1) });
      // A process on this machine that still runs, but has had longer than any publish takes.
      markPublishing(home, ids.get(running)!, { id: "a claim of another process", pid: process.ppid, hostname: hostname(), space: pidSpace(), claimedAt: minutesAgo(16) });
      expect((await site.changes()).held?.map((held) => held.path)).toEqual([recent]);
      await schedules.runDueForSite(site);
      const byId = new Map((await schedules.list(site)).map((item) => [item.id, item]));
      const stopped = `${PRODUCT.name} stopped while this was going live. Try again.`;

      expect(byId.get(ids.get(old)!)).toMatchObject({ state: "failed", failedStep: "publish", error: stopped });
      expect(byId.get(ids.get(running)!)).toMatchObject({ state: "failed", failedStep: "publish", error: stopped });
      expect(byId.get(ids.get(recent)!)).toMatchObject({ state: "publishing" });
      expect((await site.changes()).held?.map((held) => held.path)).toEqual([recent]);
    } finally {
      await site.dispose();
    }
  });

  it("a run whose release was settled elsewhere, then unscheduled or rescheduled, writes nothing over it when it finishes", async () => {
    const { root, home, site, events } = await makeSite();

    try {
      const clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, now: () => clock });
      const elsewhere = createScheduleService({ home, events, now: () => clock });
      const cases = [
        { path: "src/content/pages/about.md", then: (id: string) => elsewhere.cancel(site, id), state: "cancelled" },
        { path: "src/content/pages/contact.md", then: (id: string) => elsewhere.update(site, id, { scheduledAt: "2026-12-02T12:00:00.000Z" }), state: "scheduled" },
      ];

      for (const item of cases) {
        writeFileSync(join(root, item.path), `${readFileSync(join(root, item.path), "utf8")}\nLaunch copy.\n`, "utf8");
        const { id } = await schedules.create(site, { paths: [item.path], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: false });
        const slow = {
          ...site,
          [RELEASES]: releasesOf(site),
          publishVersion: async (...args: Parameters<typeof site.publishVersion>) => {
            // Taken elsewhere for a run a stop left, then acted on, while this run is still going.
            await createScheduleStore(home).update(site.id, id, (current) => current && { ...current, state: "failed", failedStep: "publish", error: "Stopped.", claimedBy: undefined });
            await item.then(id);
            return site.publishVersion(...args);
          },
        };

        expect(await schedules.runNow(slow, id), item.path).toMatchObject({ id, state: item.state });
        expect((await schedules.list(site)).find((release) => release.id === id), item.path).toMatchObject({ state: item.state });
      }
    } finally {
      await site.dispose();
    }
  });

  it("a slow run keeps its claim fresh, so another process never settles it as one a stop left", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { root, home, site, events } = await makeSite();

    try {
      const target = "src/content/pages/about.md";
      const file = listIn(home);
      const claimOf = () => (JSON.parse(readFileSync(file, "utf8")) as { schedules: ScheduledRelease[] }).schedules[0]!.claimedBy;
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      writeFileSync(join(root, target), `${readFileSync(join(root, target), "utf8")}\nLaunch copy.\n`, "utf8");
      const { id } = await schedules.create(site, { paths: [target], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: false });
      let publishing!: () => void;
      let resume!: () => void;
      const started = new Promise<void>((resolve) => (publishing = resolve));
      const waiting = new Promise<void>((resolve) => (resume = resolve));
      const slow = {
        ...site,
        [RELEASES]: releasesOf(site),
        publishVersion: async (...args: Parameters<typeof site.publishVersion>) => {
          publishing();
          await waiting;
          return site.publishVersion(...args);
        },
      };
      const run = schedules.runNow(slow, id);

      await started;
      // As another machine sees it once the run has taken longer than any publish takes.
      markPublishing(home, id, { ...claimOf()!, hostname: "another-machine.invalid", claimedAt: minutesAgo(16) });
      vi.advanceTimersByTime(60_000);
      await vi.waitFor(() => expect(Date.parse(claimOf()!.claimedAt)).toBeGreaterThan(Date.now() - 60_000));
      vi.resetModules();
      const another = await import("../../src/schedules");

      expect(await another.createScheduleService({ home, events }).reconcile()).toEqual([]);
      expect(claimOf()).toBeDefined();
      resume();
      expect(await run).toMatchObject({ id, state: "published" });
    } finally {
      vi.useRealTimers();
      await site.dispose();
    }
  });

  it("a run that throws once its version is live leaves nothing held, and the release is settled", async () => {
    const { root, home, site, events, git } = await makeSite();

    try {
      const store = createScheduleStore(home);
      let refusals = 0;
      let refusedOnceLive = 0;
      // Writes refused from the moment the version is live, as a full disk or a long-held lock would.
      const refusing: ScheduleStore = {
        ...store,
        async update(siteId, scheduleId, change) {
          if (refusals > 0) {
            refusals -= 1;
            throw new GalleyError("busy", english("The disk is full."));
          }
          return store.update(siteId, scheduleId, change);
        },
      };
      const going = {
        ...site,
        [RELEASES]: releasesOf(site),
        publishVersion: async (...args: Parameters<typeof site.publishVersion>) => {
          const result = await site.publishVersion(...args);

          refusals = refusedOnceLive;
          return result;
        },
      };
      let clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, store: refusing, now: () => clock, deploySite: async () => ({ url: "https://example.pages.dev" }) });
      const cases = [
        { path: "src/content/pages/about.md", deployAfterPublish: false, refused: Infinity, settled: { state: "published" } },
        { path: "src/content/pages/contact.md", deployAfterPublish: true, refused: Infinity, settled: { state: "failed", failedStep: "deploy" } },
        // Only the first write refused: the run records the failure itself.
        { path: "src/content/pages/index.md", deployAfterPublish: true, refused: 1, settled: { state: "failed", failedStep: "publish", error: "The disk is full." } },
      ];
      const ids: string[] = [];

      for (const [at, item] of cases.entries()) {
        writeFileSync(join(root, item.path), `${readFileSync(join(root, item.path), "utf8")}\nLaunch copy.\n`, "utf8");
        ids.push((await schedules.create(site, { paths: [item.path], scheduledAt: `2026-12-01T1${3 + at}:00:00.000Z`, deployAfterPublish: item.deployAfterPublish })).id);
      }
      for (const [at, item] of cases.entries()) {
        clock = new Date(`2026-12-01T1${3 + at}:05:00.000Z`);
        refusedOnceLive = item.refused;
        await expect(schedules.runDueForSite(going), item.path).rejects.toMatchObject({ message: "The disk is full." });
        refusedOnceLive = 0;
        refusals = 0;
        expect((await site.changes()).held?.map((held) => held.path) ?? [], item.path).not.toContain(item.path);
        clock = new Date(`2026-12-01T1${3 + at}:06:00.000Z`);
        await schedules.runDueForSite(going);
        const settled = (await schedules.list(site)).find((release) => release.id === ids[at]);

        expect(settled, item.path).toMatchObject(item.settled);
        expect(settled?.commit, item.path).toBe(item.refused === 1 ? undefined : git("rev-parse", "HEAD").trim());
      }
      const versions = git("rev-list", "--count", "HEAD").trim();

      expect(await schedules.runNow(going, ids[2]!)).toMatchObject({ state: "published", commit: git("rev-parse", "HEAD").trim(), deployUrl: "https://example.pages.dev" });
      expect(git("rev-list", "--count", "HEAD").trim()).toBe(versions);
    } finally {
      await site.dispose();
    }
  });

  it("a release whose version is live holds no path while it deploys", async () => {
    const { root, home, site, events, git } = await makeSite();

    try {
      const target = "src/content/pages/about.md";
      const original = readFileSync(join(root, target), "utf8");
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      writeFileSync(join(root, target), `${original}\nLaunch copy.\n`, "utf8");
      const created = await schedules.create(site, { paths: [target], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: true });

      git("commit", "-qam", "Launch");
      markPublishing(home, created.id, { id: "a claim made elsewhere", pid: 4242, hostname: "another-machine.invalid", space: null, claimedAt: minutesAgo(1) }, { commit: git("rev-parse", "HEAD").trim() });
      writeFileSync(join(root, target), `${original}\nLaunch copy.\nA later edit.\n`, "utf8");
      expect((await site.changes()).held ?? []).toEqual([]);
      expect(await site.publish({ message: "A later edit", paths: [target] })).toMatchObject({ ok: true, files: [target] });
    } finally {
      await site.dispose();
    }
  });

  it("Try again settles a release already live with no second version", async () => {
    const { root, home, site, events, git } = await makeSite();

    try {
      const target = "src/content/pages/about.md";
      const released = `${readFileSync(join(root, target), "utf8")}\nRelease copy.\n`;

      writeFileSync(join(root, target), released, "utf8");
      const clock = new Date("2026-12-01T12:00:00.000Z");
      const retries: boolean[] = [];
      const deploySite = async (_site: unknown, { retry }: { retry: boolean }) => {
        retries.push(retry);
        return { url: "https://example.pages.dev" };
      };
      const created = await createScheduleService({ home, events, now: () => clock }).create(site, { message: "Launch", paths: [target], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: true });

      writeFileSync(join(root, target), released, "utf8");
      git("commit", "-qam", "Launch");
      const head = git("rev-parse", "HEAD").trim();
      const file = listIn(home);
      const stored = JSON.parse(readFileSync(file, "utf8")) as { schedules: Array<{ state: string }> };

      stored.schedules[0]!.state = "publishing";
      writeFileSync(file, JSON.stringify(stored), "utf8");
      const restarted = createScheduleService({ home, events, now: () => clock, deploySite });

      await restarted.reconcile();
      expect(await restarted.list(site)).toMatchObject([{ id: created.id, state: "failed", failedStep: "publish" }]);
      const again = await restarted.runNow(site, created.id);

      expect(again).toMatchObject({ state: "published", commit: head, deployUrl: "https://example.pages.dev" });
      expect(again.error).toBeUndefined();
      // Nothing was published by this run, so the site's own deploy after a publish didn't run for it.
      expect(retries).toEqual([true]);
      expect(git("rev-list", "--count", "HEAD").trim()).toBe("2");
    } finally {
      await site.dispose();
    }
  });

  it("sets the index for a release whose branch moved just before a stop, and writes no working file", async () => {
    const { root, home, site, events, git } = await makeSite();

    try {
      const target = "src/content/pages/about.md";
      const scheduled = `${readFileSync(join(root, target), "utf8")}\nRelease copy.\n`;
      const later = `${scheduled}A later edit.\n`;
      const clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, now: () => clock });

      writeFileSync(join(root, target), scheduled, "utf8");
      const { id } = await schedules.create(site, { paths: [target], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: false });
      const indexed = git("rev-parse", `:${target}`).trim();
      const index = join(home, "version.index");
      const asVersion = { cwd: root, encoding: "utf8" as const, env: { ...process.env, GIT_INDEX_FILE: index } };
      const sealed = git("hash-object", "-w", target).trim();

      execFileSync("git", ["read-tree", "HEAD"], asVersion);
      execFileSync("git", ["update-index", "--cacheinfo", `100644,${sealed},${target}`], asVersion);
      const tree = execFileSync("git", ["write-tree"], asVersion).trim();
      const version = git("commit-tree", tree, "-p", "HEAD", "-m", "Release").trim();

      git("update-ref", "refs/heads/main", version);
      writeFileSync(join(root, target), later, "utf8");
      markPublishing(home, id, { id: "a claim of an earlier start", pid: process.pid, hostname: hostname(), space: pidSpace(), claimedAt: new Date().toISOString() });
      expect(git("rev-parse", `:${target}`).trim()).toBe(indexed);

      await schedules.runDueForSite(site);
      expect((await schedules.list(site)).find((release) => release.id === id)).toMatchObject({ state: "published", commit: version });
      expect(git("rev-parse", `:${target}`).trim()).toBe(git("rev-parse", `HEAD:${target}`).trim());
      expect(git("diff", "--cached", "--name-only").trim()).toBe("");
      expect(readFileSync(join(root, target), "utf8")).toBe(later);
    } finally {
      await site.dispose();
    }
  });

  it("at a server's start, records a release whose changes were published just before a stop as published, or failed at its deploy when it was to deploy", async () => {
    const { root, home, site, events, git } = await makeSite();

    try {
      const quiet = "src/content/pages/about.md";
      const deployed = "src/content/pages/contact.md";
      const cut = "src/content/pages/index.md";
      const contents = new Map<string, string>();

      for (const path of [quiet, deployed, cut]) {
        contents.set(path, `${readFileSync(join(root, path), "utf8")}\nRelease copy.\n`);
        writeFileSync(join(root, path), contents.get(path)!, "utf8");
      }
      const clock = new Date("2026-12-01T12:00:00.000Z");
      let deploys = 0;
      const deploySite = async () => {
        deploys += 1;
        return { url: "https://example.pages.dev" };
      };
      const first = createScheduleService({ home, events, now: () => clock });
      const a = await first.create(site, { paths: [quiet], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: false });
      const b = await first.create(site, { paths: [deployed], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: true });
      const c = await first.create(site, { paths: [cut], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: false });

      for (const path of [quiet, deployed]) writeFileSync(join(root, path), contents.get(path)!, "utf8");
      git("add", quiet, deployed);
      git("commit", "-qm", "Launch");
      const head = git("rev-parse", "HEAD").trim();
      const file = listIn(home);
      const stored = JSON.parse(readFileSync(file, "utf8")) as { schedules: Array<{ state: string }> };

      for (const item of stored.schedules) item.state = "publishing";
      writeFileSync(file, JSON.stringify(stored), "utf8");
      const restarted = createScheduleService({ home, events, now: () => clock, deploySite, registry: { get: async (id) => (id === site.id ? site : null) } });
      const stopped = `${PRODUCT.name} stopped while this was going live. Try again.`;

      await restarted.reconcile();
      const byId = new Map((await restarted.list(site)).map((item) => [item.id, item]));

      expect(byId.get(a.id)).toMatchObject({ state: "published", commit: head, publishedAt: clock.toISOString() });
      expect(byId.get(a.id)!.failedStep).toBeUndefined();
      expect(byId.get(b.id)).toMatchObject({ state: "failed", failedStep: "deploy", commit: head, error: stopped });
      expect(byId.get(c.id)).toMatchObject({ state: "failed", failedStep: "publish", error: stopped });
      expect(deploys).toBe(0);
      expect(await restarted.runNow(site, b.id)).toMatchObject({ state: "published", commit: head, deployUrl: "https://example.pages.dev" });
      expect(deploys).toBe(1);
    } finally {
      await site.dispose();
    }
  });

  it("leaves a release this process is publishing alone when it settles releases a stop left publishing", async () => {
    const { root, home, site, events } = await makeSite();

    try {
      const target = "src/content/pages/about.md";

      writeFileSync(join(root, target), `${readFileSync(join(root, target), "utf8")}\nRelease copy.\n`, "utf8");
      let clock = new Date("2026-12-01T12:00:00.000Z");
      let allow!: (verdict: boolean) => void;
      const verdict = new Promise<boolean>((resolve) => {
        allow = resolve;
      });
      const schedules = createScheduleService({ home, events, now: () => clock, canPublishSchedule: () => verdict });
      const created = await schedules.create(site, { paths: [target], scheduledAt: "2026-12-01T13:00:00.000Z" });

      clock = new Date("2026-12-01T13:05:00.000Z");
      const running = schedules.runDueForSite(site);

      await vi.waitFor(async () => expect(await schedules.list(site)).toMatchObject([{ state: "publishing" }]));
      expect(await schedules.reconcile()).toEqual([]);
      expect(await schedules.list(site)).toMatchObject([{ state: "publishing" }]);
      allow(true);
      expect(await running).toMatchObject([{ id: created.id, state: "published" }]);
    } finally {
      await site.dispose();
    }
  });

  it("shows no earlier failure while a release is publishing again", async () => {
    const { root, home, site, events } = await makeSite();

    try {
      const target = "src/content/pages/about.md";

      writeFileSync(join(root, target), `${readFileSync(join(root, target), "utf8")}\nRelease copy.\n`, "utf8");
      let clock = new Date("2026-12-01T12:00:00.000Z");
      let verdict: Promise<boolean | string> = Promise.resolve("The account that scheduled this release is no longer active.");
      const schedules = createScheduleService({ home, events, now: () => clock, canPublishSchedule: () => verdict });
      const created = await schedules.create(site, { paths: [target], scheduledAt: "2026-12-01T13:00:00.000Z" });

      clock = new Date("2026-12-01T13:05:00.000Z");
      expect(await schedules.runDueForSite(site)).toMatchObject([{ state: "failed", failedStep: "publish", error: "The account that scheduled this release is no longer active." }]);
      let allow!: (verdict: boolean) => void;

      verdict = new Promise<boolean>((resolve) => {
        allow = resolve;
      });
      const again = schedules.runNow(site, created.id);

      await vi.waitFor(async () => expect(await schedules.list(site)).toMatchObject([{ state: "publishing" }]));
      expect((await schedules.list(site))[0]!.error).toBeUndefined();
      allow(true);
      expect(await again).toMatchObject({ state: "published" });
    } finally {
      await site.dispose();
    }
  });

  it("keeps both of two releases created at the same moment by two processes", async () => {
    const { root, home, site } = await makeSite();

    try {
      const first = "src/content/pages/about.md";
      const second = "src/content/pages/contact.md";

      for (const path of [first, second]) writeFileSync(join(root, path), `${readFileSync(join(root, path), "utf8")}\nScheduled copy.\n`, "utf8");
      const clock = new Date("2026-12-01T12:00:00.000Z");
      const author = { name: "Maya Editor", email: "maya@example.org" };
      const pending = await site.changes();
      // The site answers at once, so both creates reach the store together instead of one git read apart.
      const quick = { ...site, [RELEASES]: releasesOf(site), changes: async () => pending };
      const [a, b] = await withAccountAuthor(author, () =>
        Promise.all([
          createScheduleService({ home, now: () => clock }).create(quick, { paths: [first], scheduledAt: "2026-12-02T12:00:00.000Z", holdOutOfWorkingTree: false }),
          createScheduleService({ home, now: () => clock }).create(quick, { paths: [second], scheduledAt: "2026-12-02T12:00:00.000Z", holdOutOfWorkingTree: false }),
        ])
      );
      const stored = JSON.parse(readFileSync(listIn(home), "utf8")) as { schedules: Array<{ id: string }> };

      expect(stored.schedules.map((item) => item.id).sort()).toEqual([a.id, b.id].sort());
    } finally {
      await site.dispose();
    }
  });

  it("sets an unreadable store file aside and refuses, and leaves a newer version's file where it is", async () => {
    const { home, site } = await makeSite();

    try {
      const file = listIn(home);
      const dir = dirname(file);
      const schedules = createScheduleService({ home });

      mkdirSync(dir, { recursive: true });
      for (const damaged of ["{ half a file", JSON.stringify({ version: 1, schedules: "none" })]) {
        writeFileSync(file, damaged, "utf8");
        await expect(schedules.list(site)).rejects.toMatchObject({ message: expect.stringMatching(/set aside as .+\. Nothing in it was published\.$/) });
        expect(existsSync(file)).toBe(false);
        const aside = readdirSync(dir).filter((name) => name.startsWith("releases.json.unreadable-"));

        expect(aside.map((name) => readFileSync(join(dir, name), "utf8"))).toContain(damaged);
        rmSync(join(dir, aside.find((name) => readFileSync(join(dir, name), "utf8") === damaged)!));
        expect(await schedules.list(site)).toEqual([]);
      }

      const newer = JSON.stringify({ version: 4, schedules: [] });

      writeFileSync(file, newer, "utf8");
      await expect(schedules.list(site)).rejects.toMatchObject({ code: "conflict" });
      expect(readFileSync(file, "utf8")).toBe(newer);
    } finally {
      await site.dispose();
    }
  });

  it("marks a release whose deploy failed as failed at the deploy and leaves it live, and Try again only deploys", async () => {
    const { root, home, site, events, git } = await makeSite();

    try {
      const target = "src/content/pages/about.md";
      const released = `${readFileSync(join(root, target), "utf8")}\nRelease copy.\n`;

      writeFileSync(join(root, target), released, "utf8");
      let clock = new Date("2026-12-01T12:00:00.000Z");
      let deployFails = true;
      const retries: boolean[] = [];
      const schedules = createScheduleService({
        home,
        events,
        now: () => clock,
        deploySite: async (_site, { retry }) => {
          retries.push(retry);
          if (deployFails) throw new GalleyError("invalid", english("The site's build failed."));
          return { url: "https://example.pages.dev" };
        },
      });
      const created = await schedules.create(site, { message: "Launch", paths: [target], scheduledAt: "2026-12-01T13:00:00.000Z", deployAfterPublish: true });

      clock = new Date("2026-12-01T13:05:00.000Z");
      const [ran] = await schedules.runDueForSite(site);

      expect(ran).toMatchObject({ id: created.id, state: "failed", failedStep: "deploy", error: "The site's build failed." });
      expect(ran!.commit).toBeTruthy();
      expect(git("log", "-1", "--format=%s").trim()).toBe("Launch");
      expect(readFileSync(join(root, target), "utf8")).toBe(released);
      expect((await site.changes()).files).toHaveLength(0);
      const refusal = { code: "invalid", message: "This release's changes are already published, in Version history. Only the live site wasn't updated, so it can't be rescheduled or unscheduled." };

      await expect(schedules.cancel(site, created.id)).rejects.toMatchObject(refusal);
      await expect(schedules.update(site, created.id, { scheduledAt: "2026-12-02T12:00:00.000Z" })).rejects.toMatchObject(refusal);

      deployFails = false;
      const again = await schedules.runNow(site, created.id);

      expect(again).toMatchObject({ state: "published", commit: ran!.commit, deployUrl: "https://example.pages.dev" });
      expect(again.error).toBeUndefined();
      expect(again.failedStep).toBeUndefined();
      expect(retries).toEqual([false, true]);
      expect(git("rev-list", "--count", "HEAD").trim()).toBe("2");
    } finally {
      await site.dispose();
    }
  });

  it("announces every state change of a release", async () => {
    const { root, home, site, events } = await makeSite();
    const seen: Array<{ siteId: string; releaseId: string; state: string }> = [];
    const stop = events.subscribe((event) => {
      if (event.type === "schedules.updated") seen.push({ siteId: event.siteId, releaseId: event.releaseId, state: event.state });
    });

    try {
      const first = "src/content/pages/about.md";
      const second = "src/content/pages/contact.md";
      let clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, now: () => clock });

      writeFileSync(join(root, first), `${readFileSync(join(root, first), "utf8")}\nFirst.\n`, "utf8");
      const a = await schedules.create(site, { paths: [first], scheduledAt: "2026-12-01T13:00:00.000Z" });

      writeFileSync(join(root, second), `${readFileSync(join(root, second), "utf8")}\nSecond.\n`, "utf8");
      const b = await schedules.create(site, { paths: [second], scheduledAt: "2026-12-02T13:00:00.000Z" });

      await schedules.update(site, a.id, { scheduledAt: "2026-12-01T13:30:00.000Z" });
      clock = new Date("2026-12-01T13:35:00.000Z");
      await schedules.runDueForSite(site);
      await schedules.cancel(site, b.id);

      expect(seen).toEqual([
        { siteId: site.id, releaseId: a.id, state: "scheduled" },
        { siteId: site.id, releaseId: b.id, state: "scheduled" },
        { siteId: site.id, releaseId: a.id, state: "scheduled" },
        { siteId: site.id, releaseId: a.id, state: "publishing" },
        { siteId: site.id, releaseId: a.id, state: "published" },
        { siteId: site.id, releaseId: b.id, state: "cancelled" },
      ]);
    } finally {
      stop();
      await site.dispose();
    }
  });

  it("safely quotes branch and buildCommand in renderScheduleWorkflow and rejects control characters or leading dashes", () => {
    const yaml = renderScheduleWorkflow({
      cron: "0 * * * *",
      branch: "release/v1",
      packageManager: "pnpm",
      buildCommand: "pnpm run build",
    });

    expect(yaml).toContain('ref: "release/v1"');
    expect(yaml).toContain('- run: "pnpm run build"');
    expect(() => renderScheduleWorkflow({ cron: "0 * * * *", branch: "main\n      - run: evil", packageManager: "npm", buildCommand: "npm run build" })).toThrow();
    expect(() => renderScheduleWorkflow({ cron: "0 * * * *", branch: "--upload-pack=evil", packageManager: "npm", buildCommand: "npm run build" })).toThrow();
    expect(() => renderScheduleWorkflow({ cron: "0 * * * *", branch: "main", packageManager: "npm", buildCommand: "npm run build\n      - run: pwn" })).toThrow();
  });
});

/** A release as an earlier version saved it: its files' bytes (null: deleted), and no file ids. */
function earlier(id: string, scheduledAt: string, files: Array<[path: string, text: string | null]>, extra: Partial<ScheduledRelease> = {}): ScheduledRelease {
  return {
    id,
    siteId: "site-sched",
    createdAt: "2026-12-01T11:00:00.000Z",
    scheduledAt,
    message: `Release ${id}`,
    author: { name: "Maya Editor", email: "maya@example.org" },
    deployAfterPublish: false,
    state: "scheduled",
    files: files.map(([path, text]) => (text === null ? { path, status: "deleted" as const } : { path, status: "modified" as const, contentBase64: Buffer.from(text).toString("base64") })),
    ...extra,
  };
}

/** Saves `releases` where and as an earlier version did; returns where this version keeps them once it has taken them up. */
function saveEarlier(home: string, releases: ScheduledRelease[], version = 1): string {
  mkdirSync(join(home, "schedules"), { recursive: true });
  writeFileSync(oldIn(home), `${JSON.stringify({ version, schedules: releases }, null, 2)}\n`);
  return listIn(home);
}

const storedIn = (file: string) => JSON.parse(readFileSync(file, "utf8")) as { version: number; schedules: ScheduledRelease[] };

describe("releases an earlier version saved", () => {
  const about = "src/content/pages/about.md";
  const contact = "src/content/pages/contact.md";
  const changedSince = "This file changed after it was scheduled. Check it, then schedule it again.";
  const publishedSince = "This file was published again after it was scheduled, and this release would undo that. Unschedule it, then make the change again.";
  const couldNotPutBack = "This release was saved by an earlier version, and one of its files couldn't be put back in Proof, so it can't go live as it is. Unschedule it to bring its changes back to Proof, then schedule them again.";
  const notScheduledOn = (files: string) => `The published ${files} isn't the one this release was scheduled on, so publishing it would write over what's live now. Nothing was published.`;

  /** A site first published before the releases below were made (11:00 on 1 December). */
  async function site() {
    const made = await makeSite({ publishedAt: "2026-11-30T12:00:00Z" });
    const id = (path: string, text: string) => execFileSync("git", ["hash-object", "--stdin", `--path=${path}`], { cwd: made.root, input: text, encoding: "utf8" }).trim();
    const original = (path: string) => made.git("show", `HEAD:${path}`);
    /** Publishes `text` at `path` as a version made at `at`. */
    const publishAt = (path: string, text: string, at: string) => {
      writeFileSync(join(made.root, path), text, "utf8");
      execFileSync("git", ["commit", "-qm", `Publish ${path}`, "--", path], { cwd: made.root, env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } });
    };

    return { ...made, id, original, publishAt, head: (path: string) => made.git("rev-parse", `HEAD:${path}`).trim() };
  }

  it("puts back a version-1 release whose files are unchanged", async () => {
    const { root, home, site: open, events, git, id, original, head } = await site();

    try {
      const texts = new Map([about, contact].map((path) => [path, `${original(path)}\nScheduled copy.\n`]));
      const file = saveEarlier(home, [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, texts.get(about)!], [contact, texts.get(contact)!]])]);
      let clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, now: () => clock });

      expect(await schedules.runDueForSite(open)).toEqual([]);
      for (const path of [about, contact]) expect(readFileSync(join(root, path), "utf8")).toBe(texts.get(path));
      expect(storedIn(file)).toMatchObject({
        version: 3,
        schedules: [{ id: "sched-a", state: "scheduled", files: [about, contact].map((path) => ({ path, base: head(path), sealed: id(path, texts.get(path)!) })) }],
      });
      expect((await open.changes()).held).toMatchObject([
        { path: about, releaseId: "sched-a", changed: false },
        { path: contact, releaseId: "sched-a", changed: false },
      ]);
      clock = new Date("2026-12-01T13:00:30.000Z");
      expect(await schedules.runDueForSite(open)).toMatchObject([{ id: "sched-a", state: "published" }]);
      expect(git("show", `HEAD:${about}`)).toBe(texts.get(about));
      expect((await open.changes()).files).toEqual([]);
    } finally {
      await open.dispose();
    }
  });

  it("fails a version-1 release with one changed file, and puts the rest back in Proof", async () => {
    const { root, home, site: open, events, id, original, head } = await site();

    try {
      const later = `${original(about)}\nA later edit.\n`;
      const scheduled = `${original(about)}\nScheduled copy.\n`;
      const scheduledContact = `${original(contact)}\nScheduled copy.\n`;
      const file = saveEarlier(home, [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, scheduled], [contact, scheduledContact]])]);

      writeFileSync(join(root, about), later, "utf8");
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      await schedules.runDueForSite(open);
      expect(readFileSync(join(root, about), "utf8")).toBe(later);
      expect(readFileSync(join(root, contact), "utf8")).toBe(scheduledContact);
      expect(storedIn(file)).toMatchObject({ version: 3, schedules: [{ id: "sched-a", state: "failed", failedStep: "publish", error: changedSince, files: [{ path: about, base: head(about), sealed: id(about, scheduled) }, { path: contact, base: head(contact), sealed: id(contact, scheduledContact) }] }] });
      const changes = await open.changes();

      expect(changes.files.map((change) => change.path)).toEqual([about, contact]);
      expect(changes.held).toBeUndefined();
    } finally {
      await open.dispose();
    }
  });

  it("puts a failed release's other files back, never over a file a release kept before it has", async () => {
    const { root, home, site: open, events, id, original } = await site();

    try {
      const first = `${original(about)}\nFirst copy.\n`;
      const second = `${original(about)}\nSecond copy.\n`;
      const secondContact = `${original(contact)}\nSecond copy.\n`;
      const file = saveEarlier(home, [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, first]]), earlier("sched-b", "2026-12-01T14:00:00.000Z", [[about, second], [contact, secondContact]])]);
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      await schedules.runDueForSite(open);
      expect(readFileSync(join(root, about), "utf8")).toBe(first);
      expect(readFileSync(join(root, contact), "utf8")).toBe(secondContact);
      expect(storedIn(file).schedules).toMatchObject([
        { id: "sched-a", state: "scheduled" },
        { id: "sched-b", state: "failed", files: [{ path: about, base: id(about, first), sealed: id(about, second) }, { path: contact, sealed: id(contact, secondContact) }] },
      ]);
      const changes = await open.changes();

      expect(changes.held?.map((held) => [held.path, held.releaseId])).toEqual([[about, "sched-a"]]);
      expect(changes.files.map((change) => change.path)).toEqual([contact]);
    } finally {
      await open.dispose();
    }
  });

  it("never puts a failed version-1 release's file back over a later publish of it", async () => {
    const { root, home, site: open, events, id, original, head, publishAt } = await site();

    try {
      const scheduled = `${original(about)}\nScheduled copy.\n`;
      const fix = `${original(about)}\nA fix published after it was scheduled.\n`;
      const base = head(about);

      publishAt(about, fix, "2026-12-01T11:30:00Z");
      const file = saveEarlier(home, [earlier("sched-f", "2026-12-01T13:00:00.000Z", [[about, scheduled]], { state: "failed", failedStep: "publish", error: "The code host refused it." })]);
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      await schedules.runDueForSite(open);
      expect(readFileSync(join(root, about), "utf8")).toBe(fix);
      expect(storedIn(file).schedules).toMatchObject([{ id: "sched-f", state: "failed", files: [{ path: about, base, sealed: id(about, scheduled) }] }]);
      expect((await open.changes()).files).toEqual([]);
    } finally {
      await open.dispose();
    }
  });

  it("fails a version-1 release whose file was published again after it was scheduled, and its time publishes nothing", async () => {
    const { root, home, site: open, events, git, id, original, head, publishAt } = await site();

    try {
      const scheduled = `${original(about)}\nScheduled copy.\n`;
      const fix = `${original(about)}\nA fix published after it was scheduled.\n`;
      const base = head(about);

      publishAt(about, fix, "2026-12-01T11:30:00Z");
      const published = git("rev-parse", "HEAD").trim();
      const file = saveEarlier(home, [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, scheduled]])]);
      let clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, now: () => clock });

      await schedules.runDueForSite(open);
      expect(storedIn(file).schedules).toMatchObject([{ id: "sched-a", state: "failed", failedStep: "publish", error: publishedSince, files: [{ path: about, base, sealed: id(about, scheduled) }] }]);
      expect(readFileSync(join(root, about), "utf8")).toBe(fix);
      clock = new Date("2026-12-01T13:00:30.000Z");
      expect(await schedules.runDueForSite(open)).toEqual([]);
      expect(git("rev-parse", "HEAD").trim()).toBe(published);
      expect(readFileSync(join(root, about), "utf8")).toBe(fix);
    } finally {
      await open.dispose();
    }
  });

  it("takes a version-1 release's base from where the branch was when it was made, however a version pulled since is dated", async () => {
    const { root, home, site: open, events, git, id, original, head } = await site();

    try {
      const scheduled = `${original(about)}\nScheduled copy.\n`;
      const fix = `${original(about)}\nA fix made elsewhere before it was scheduled.\n`;
      const base = head(about);

      writeFileSync(join(root, about), fix, "utf8");
      git("add", about);
      const pulled = execFileSync("git", ["commit-tree", "-p", "HEAD", "-m", "A fix", git("write-tree").trim()], { cwd: root, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_DATE: "2026-12-01T10:30:00Z", GIT_COMMITTER_DATE: "2026-12-01T10:30:00Z" } }).trim();

      git("reset", "-q", "--hard");
      execFileSync("git", ["merge", "-q", "--ff-only", pulled], { cwd: root, env: { ...process.env, GIT_COMMITTER_DATE: "2026-12-01T11:30:00Z" } });
      const file = saveEarlier(home, [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, scheduled]])]);
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      await schedules.runDueForSite(open);
      expect(storedIn(file).schedules).toMatchObject([{ id: "sched-a", state: "failed", error: publishedSince, files: [{ path: about, base, sealed: id(about, scheduled) }] }]);
      expect(readFileSync(join(root, about), "utf8")).toBe(fix);
    } finally {
      await open.dispose();
    }
  });

  it("takes a version-1 release's base from version dates when the branch's log doesn't reach back to when it was made", async () => {
    const { root, home, site: open, events, git, id, original, head, publishAt } = await site();

    try {
      const scheduled = `${original(about)}\nScheduled copy.\n`;
      const fix = `${original(about)}\nA fix published after it was scheduled.\n`;
      const base = head(about);

      git("reflog", "expire", "--expire=all", "--all");
      publishAt(about, fix, "2026-12-01T11:30:00Z");
      const file = saveEarlier(home, [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, scheduled]])]);
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      await schedules.runDueForSite(open);
      expect(storedIn(file).schedules).toMatchObject([{ id: "sched-a", state: "failed", error: publishedSince, files: [{ path: about, base, sealed: id(about, scheduled) }] }]);
      expect(readFileSync(join(root, about), "utf8")).toBe(fix);
    } finally {
      await open.dispose();
    }
  });

  it("upgrades as before when later versions left its files alone", async () => {
    const { root, home, site: open, events, git, id, original, head, publishAt } = await site();

    try {
      const scheduled = `${original(about)}\nScheduled copy.\n`;

      publishAt(contact, `${original(contact)}\nPublished after it was scheduled.\n`, "2026-12-01T11:30:00Z");
      const file = saveEarlier(home, [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, scheduled]])]);
      let clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, now: () => clock });

      await schedules.runDueForSite(open);
      expect(storedIn(file).schedules).toMatchObject([{ id: "sched-a", state: "scheduled", files: [{ path: about, base: head(about), sealed: id(about, scheduled) }] }]);
      expect(readFileSync(join(root, about), "utf8")).toBe(scheduled);
      clock = new Date("2026-12-01T13:00:30.000Z");
      expect(await schedules.runDueForSite(open)).toMatchObject([{ id: "sched-a", state: "published" }]);
      expect(git("show", `HEAD:${about}`)).toBe(scheduled);
    } finally {
      await open.dispose();
    }
  });

  it("decides a version-1 release published and still deploying by its deploy, never by its files", async () => {
    const { root, home, site: open, events, git, original, publishAt } = await site();

    try {
      const scheduled = `${original(about)}\nScheduled copy.\n`;
      const later = `${original(about)}\nA later edit.\n`;

      publishAt(about, scheduled, "2026-12-01T13:00:10Z");
      const commit = git("rev-parse", "HEAD").trim();

      writeFileSync(join(root, about), later, "utf8");
      const file = saveEarlier(home, [earlier("sched-p", "2026-12-01T13:00:00.000Z", [[about, scheduled]], { state: "publishing", commit, publishedAt: "2026-12-01T13:00:10.000Z", deployAfterPublish: true })]);
      // Saved by an earlier version that stopped an hour ago, not one still taking it live.
      const stopped = new Date(Date.now() - 60 * 60_000);

      utimesSync(oldIn(home), stopped, stopped);
      const deploys: boolean[] = [];
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T13:30:00.000Z"), deploySite: async (_, run) => void deploys.push(run.retry) });

      await schedules.runDueForSite(open);
      expect(storedIn(file).schedules).toMatchObject([{ id: "sched-p", state: "failed", failedStep: "deploy", commit, error: `${PRODUCT.name} stopped while this was going live. Try again.` }]);
      expect(readFileSync(join(root, about), "utf8")).toBe(later);
      expect(await schedules.runNow(open, "sched-p")).toMatchObject({ state: "published", commit });
      expect(deploys).toEqual([true]);
      expect(git("rev-parse", "HEAD").trim()).toBe(commit);
      expect(readFileSync(join(root, about), "utf8")).toBe(later);
    } finally {
      await open.dispose();
    }
  });

  it("Unschedule puts back a release chained on one unscheduled before it, never over a later publish", async () => {
    const { root, home, site: open, events, git, id, original, publishAt } = await site();

    try {
      const first = `${original(about)}\nFirst copy.\n`;
      const second = `${original(about)}\nSecond copy.\n`;
      const fix = `${original(contact)}\nA fix published after it was scheduled.\n`;

      publishAt(contact, fix, "2026-12-01T11:30:00Z");
      const file = saveEarlier(home, [
        earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, first]]),
        earlier("sched-b", "2026-12-01T14:00:00.000Z", [[about, second]]),
        earlier("sched-c", "2026-12-01T15:00:00.000Z", [[contact, `${original(contact)}\nScheduled copy.\n`]], { state: "failed", failedStep: "publish", error: "The code host refused it." }),
      ]);
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });
      const head = git("rev-parse", "HEAD").trim();

      expect(await schedules.cancel(open, "sched-a")).toMatchObject({ state: "cancelled" });
      expect(readFileSync(join(root, about), "utf8")).toBe(first);
      expect(await schedules.runNow(open, "sched-b")).toMatchObject({ state: "failed", failedStep: "publish", error: notScheduledOn("about.md") });
      expect(git("rev-parse", "HEAD").trim()).toBe(head);
      expect(await schedules.cancel(open, "sched-b")).toMatchObject({ state: "cancelled" });
      expect(readFileSync(join(root, about), "utf8")).toBe(second);
      expect(await schedules.cancel(open, "sched-c")).toMatchObject({ state: "cancelled" });
      expect(readFileSync(join(root, contact), "utf8")).toBe(fix);
      expect((await open.changes()).files.map((change) => change.path)).toEqual([about]);
      expect(storedIn(file).schedules).toMatchObject([{ id: "sched-a" }, { id: "sched-b", files: [{ path: about, base: id(about, first), sealed: id(about, second), outOfProof: true }] }, { id: "sched-c" }]);
      expect(storedIn(file).schedules[2]!.files[0]!.outOfProof).toBeUndefined();
    } finally {
      await open.dispose();
    }
  });

  it("refuses to unschedule a release whose file has another change in Proof, and changes nothing", async () => {
    const { root, home, site: open, events, original } = await site();

    try {
      const edit = `${original(about)}\nAn edit made since.\n`;
      const file = saveEarlier(home, [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, `${original(about)}\nFirst copy.\n`]]), earlier("sched-b", "2026-12-01T14:00:00.000Z", [[about, `${original(about)}\nSecond copy.\n`]])]);
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      await schedules.runDueForSite(open);
      expect(await schedules.cancel(open, "sched-a")).toMatchObject({ state: "cancelled" });
      writeFileSync(join(root, about), edit, "utf8");
      const before = storedIn(file).schedules;

      await expect(schedules.cancel(open, "sched-b")).rejects.toMatchObject({
        code: "conflict",
        message: "about.md has other changes waiting in Proof, so this release's copy of it can't be put back there. Publish or discard those changes, then unschedule again.",
      });
      expect(readFileSync(join(root, about), "utf8")).toBe(edit);
      expect(storedIn(file).schedules).toEqual(before);
    } finally {
      await open.dispose();
    }
  });

  it("refuses to unschedule a chained release while the release before it still holds the file, naming that release", async () => {
    const { root, home, site: open, events, original } = await site();

    try {
      const first = `${original(about)}\nFirst copy.\n`;
      const second = `${original(about)}\nSecond copy.\n`;
      const file = saveEarlier(home, [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, first]]), earlier("sched-b", "2026-12-01T14:00:00.000Z", [[about, second]])]);
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      await schedules.runDueForSite(open);
      expect(readFileSync(join(root, about), "utf8")).toBe(first);
      const before = storedIn(file).schedules;

      await expect(schedules.cancel(open, "sched-b")).rejects.toMatchObject({
        code: "conflict",
        message: expect.stringMatching(/^about\.md is in “Release sched-a”, scheduled for .+, so this release's copy of it can't be put back yet\. Unschedule or publish that release first\.$/),
      });
      expect(readFileSync(join(root, about), "utf8")).toBe(first);
      expect(storedIn(file).schedules).toEqual(before);
      expect(await schedules.cancel(open, "sched-a")).toMatchObject({ state: "cancelled" });
      expect(await schedules.cancel(open, "sched-b")).toMatchObject({ state: "cancelled" });
      expect(readFileSync(join(root, about), "utf8")).toBe(second);
    } finally {
      await open.dispose();
    }
  });

  it("unschedules three releases chained on one file in order, each putting its copy back, and a later one never blocks an earlier", async () => {
    const chain = async () => {
      const made = await site();
      const copy = (n: string) => `${made.original(about)}\n${n} copy.\n`;

      saveEarlier(made.home, [
        earlier("sched-1", "2026-12-01T13:00:00.000Z", [[about, copy("First")]]),
        earlier("sched-2", "2026-12-01T14:00:00.000Z", [[about, copy("Second")]]),
        earlier("sched-3", "2026-12-01T15:00:00.000Z", [[about, copy("Third")]]),
      ]);
      const schedules = createScheduleService({ home: made.home, events: made.events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      await schedules.runDueForSite(made.site);
      expect(readFileSync(join(made.root, about), "utf8")).toBe(copy("First"));
      expect(await schedules.cancel(made.site, "sched-1")).toMatchObject({ state: "cancelled" });
      return { ...made, copy, schedules };
    };
    const inOrder = await chain();

    try {
      expect(await inOrder.schedules.cancel(inOrder.site, "sched-2")).toMatchObject({ state: "cancelled" });
      expect(readFileSync(join(inOrder.root, about), "utf8")).toBe(inOrder.copy("Second"));
      expect(await inOrder.schedules.cancel(inOrder.site, "sched-3")).toMatchObject({ state: "cancelled" });
      expect(readFileSync(join(inOrder.root, about), "utf8")).toBe(inOrder.copy("Third"));
    } finally {
      await inOrder.site.dispose();
    }
    const outOfOrder = await chain();

    try {
      await expect(outOfOrder.schedules.cancel(outOfOrder.site, "sched-3")).rejects.toMatchObject({ code: "conflict", message: expect.stringMatching(/^about\.md is in “Release sched-2”, scheduled for .+, so this release's copy of it can't be put back yet\. Unschedule or publish that release first\.$/) });
      expect(readFileSync(join(outOfOrder.root, about), "utf8")).toBe(outOfOrder.copy("First"));
      expect(await outOfOrder.schedules.cancel(outOfOrder.site, "sched-2")).toMatchObject({ state: "cancelled" });
      expect(await outOfOrder.schedules.cancel(outOfOrder.site, "sched-3")).toMatchObject({ state: "cancelled" });
      expect(readFileSync(join(outOfOrder.root, about), "utf8")).toBe(outOfOrder.copy("Third"));
    } finally {
      await outOfOrder.site.dispose();
    }
  });

  it("fails a waiting release whose file the upgrade couldn't put back, so it never goes live with Proof undoing it", async () => {
    const { root, home, site: open, events, git, original } = await site();
    const folder = join(root, "src/content/pages");

    try {
      const scheduled = `${original(about)}\nScheduled copy.\n`;
      const file = saveEarlier(home, [earlier("sched-k", "2026-12-01T13:00:00.000Z", [[about, scheduled]])]);
      let clock = new Date("2026-12-01T12:00:00.000Z");
      const schedules = createScheduleService({ home, events, now: () => clock, logger: () => undefined });
      const head = git("rev-parse", "HEAD").trim();

      chmodSync(folder, 0o555);
      await schedules.runDueForSite(open);
      chmodSync(folder, 0o755);
      expect(readFileSync(join(root, about), "utf8")).toBe(original(about));
      expect(storedIn(file).schedules).toMatchObject([{ id: "sched-k", state: "failed", failedStep: "publish", error: couldNotPutBack, files: [{ path: about, outOfProof: true }] }]);
      clock = new Date("2026-12-01T13:00:30.000Z");
      expect(await schedules.runDueForSite(open)).toEqual([]);
      expect(git("rev-parse", "HEAD").trim()).toBe(head);
      expect(await schedules.cancel(open, "sched-k")).toMatchObject({ state: "cancelled" });
      expect(readFileSync(join(root, about), "utf8")).toBe(scheduled);
    } finally {
      chmodSync(folder, 0o755);
      await open.dispose();
    }
  });

  it("marks a file the upgrade couldn't put back, and Unschedule puts it back", async () => {
    const { root, home, site: open, events, original } = await site();
    const folder = join(root, "src/content/pages");

    try {
      const scheduled = `${original(about)}\nScheduled copy.\n`;
      const file = saveEarlier(home, [earlier("sched-f", "2026-12-01T13:00:00.000Z", [[about, scheduled]], { state: "failed", failedStep: "publish", error: "The code host refused it." })]);
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z"), logger: () => undefined });

      chmodSync(folder, 0o555);
      await schedules.runDueForSite(open);
      chmodSync(folder, 0o755);
      expect(readFileSync(join(root, about), "utf8")).toBe(original(about));
      expect(storedIn(file).schedules).toMatchObject([{ id: "sched-f", state: "failed", files: [{ path: about, outOfProof: true }] }]);
      expect(await schedules.cancel(open, "sched-f")).toMatchObject({ state: "cancelled" });
      expect(readFileSync(join(root, about), "utf8")).toBe(scheduled);
    } finally {
      chmodSync(folder, 0o755);
      await open.dispose();
    }
  });

  it("refuses someone who can't publish before upgrading or reading anything", async () => {
    const { root, home, site: open, events, original } = await site();

    try {
      const file = saveEarlier(home, [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, `${original(about)}\nScheduled copy.\n`]])]);
      const saved = readFileSync(oldIn(home), "utf8");
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      writeFileSync(join(root, contact), `${original(contact)}\nPending.\n`, "utf8");
      await expect(withCaller({ accountId: "contrib-1", role: "contributor" }, () => schedules.create(open, { paths: [contact], scheduledAt: "2026-12-02T12:00:00.000Z" }))).rejects.toMatchObject({
        code: "forbidden",
        message: englishOf(ROLE_REFUSAL),
      });
      expect(readFileSync(oldIn(home), "utf8")).toBe(saved);
      expect(existsSync(file)).toBe(false);
      expect(readFileSync(join(root, about), "utf8")).toBe(original(about));
    } finally {
      await open.dispose();
    }
  });

  it("chains two version-1 releases on one path", async () => {
    const { root, home, site: open, events, git, id, original } = await site();

    try {
      const first = `${original(about)}\nFirst copy.\n`;
      const second = `${original(about)}\nSecond copy.\n`;
      const file = saveEarlier(home, [earlier("sched-b", "2026-12-01T14:00:00.000Z", [[about, second]]), earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, first]])]);
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      await schedules.runDueForSite(open);
      expect(readFileSync(join(root, about), "utf8")).toBe(first);
      expect(storedIn(file).schedules).toMatchObject([
        { id: "sched-a", state: "scheduled" },
        { id: "sched-b", state: "failed", error: "Another scheduled release changes this file first. Try again after it goes live.", files: [{ path: about, base: id(about, first), sealed: id(about, second) }] },
      ]);
      expect(await schedules.runNow(open, "sched-a")).toMatchObject({ state: "published" });
      expect(await schedules.runNow(open, "sched-b")).toMatchObject({ state: "published" });
      expect(git("show", `HEAD:${about}`)).toBe(second);
      expect(git("show", `HEAD~1:${about}`)).toBe(first);
      // Going live writes no working file: the first release's copy, put back by the upgrade, waits in Proof.
      expect(readFileSync(join(root, about), "utf8")).toBe(first);
      expect((await open.changes()).files.map((file) => file.path)).toEqual([about]);
    } finally {
      await open.dispose();
    }
  });

  it("puts a failed version-1 release's files back in Proof, and Unschedule leaves them there", async () => {
    const { root, home, site: open, events, git, id, original, head } = await site();

    try {
      const scheduled = `${original(about)}\nScheduled copy.\n`;
      // Published, only its deploy failed: what it had is out of date, and isn't put back.
      const deployFailed = earlier("sched-d", "2026-12-01T12:30:00.000Z", [[contact, `${original(contact)}\nPublished before.\n`]], { state: "failed", failedStep: "deploy", commit: git("rev-parse", "HEAD").trim(), error: "The deploy failed." });
      const file = saveEarlier(home, [deployFailed, earlier("sched-f", "2026-12-01T13:00:00.000Z", [[about, scheduled]], { state: "failed", failedStep: "publish", error: "The code host refused it." })]);
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      await schedules.runDueForSite(open);
      expect(readFileSync(join(root, about), "utf8")).toBe(scheduled);
      expect(readFileSync(join(root, contact), "utf8")).toBe(original(contact));
      expect(storedIn(file).schedules).toMatchObject([{ id: "sched-d" }, { id: "sched-f", state: "failed", error: "The code host refused it.", files: [{ path: about, base: head(about), sealed: id(about, scheduled) }] }]);
      expect((await open.changes()).files.map((change) => change.path)).toEqual([about]);
      expect(await schedules.cancel(open, "sched-f")).toMatchObject({ state: "cancelled" });
      expect(readFileSync(join(root, about), "utf8")).toBe(scheduled);
      expect((await open.changes()).files.map((change) => change.path)).toEqual([about]);
      expect(git("show", `HEAD:${about}`)).toBe(original(about));
    } finally {
      await open.dispose();
    }
  });

  it("fails only a release whose file ids can't be read, and upgrades the rest", async () => {
    const { root, home, site: open, events, git, id, original, head } = await site();

    try {
      const scheduled = `${original(about)}\nScheduled copy.\n`;
      const added = "src/content/pages/news/launch.md";
      const file = saveEarlier(home, [
        earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, scheduled]]),
        earlier("sched-b", "2026-12-01T14:00:00.000Z", [[contact, `${original(contact)}\nScheduled copy.\n`]]),
        earlier("sched-c", "2026-12-01T15:00:00.000Z", [[added, "---\ntitle: Launch\n---\nNews.\n"]]),
      ]);
      const logged: string[] = [];

      // The site requires a clean filter that fails for contact.md, so no id can be read for it.
      mkdirSync(join(root, ".git", "info"), { recursive: true });
      writeFileSync(join(root, ".git", "info", "attributes"), `${contact} filter=broken\n`);
      git("config", "filter.broken.clean", "false");
      git("config", "filter.broken.required", "true");
      // A file where the added page's folder would be, so it can't be put back.
      writeFileSync(join(root, "src/content/pages/news"), "Not a folder.\n", "utf8");
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z"), logger: (line) => logged.push(line) });

      await schedules.runDueForSite(open);
      expect(readFileSync(join(root, about), "utf8")).toBe(scheduled);
      expect(storedIn(file)).toMatchObject({
        version: 3,
        schedules: [
          { id: "sched-a", state: "scheduled", files: [{ path: about, base: head(about), sealed: id(about, scheduled) }] },
          { id: "sched-b", state: "failed", failedStep: "publish", error: "The site's version history couldn't do that (hash-object). The technical details say why." },
          { id: "sched-c", state: "failed", failedStep: "publish", error: couldNotPutBack, files: [{ path: added, base: null, outOfProof: true }] },
        ],
      });
      expect(storedIn(file).schedules[1]!.files[0]).not.toHaveProperty("sealed");
      expect(logged).toEqual([expect.stringContaining(added)]);
      expect(await schedules.cancel(open, "sched-b")).toMatchObject({ state: "cancelled" });
    } finally {
      await open.dispose();
    }
  });

  it("compares by file id under autocrlf", async () => {
    const { root, home, site: open, events, git, id, original, head } = await site();

    try {
      const crlf = (text: string) => text.replace(/\r?\n/g, "\r\n");
      const scheduled = crlf(`${original(about)}\nScheduled copy.\n`);

      git("config", "core.autocrlf", "true");
      // As a checkout under autocrlf writes the published file: its bytes differ, its id doesn't.
      writeFileSync(join(root, about), crlf(original(about)), "utf8");
      expect(id(about, crlf(original(about)))).toBe(head(about));
      const file = saveEarlier(home, [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, scheduled]])]);
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      await schedules.runDueForSite(open);
      expect(storedIn(file).schedules).toMatchObject([{ id: "sched-a", state: "scheduled", files: [{ path: about, base: head(about), sealed: id(about, scheduled) }] }]);
      expect(readFileSync(join(root, about), "utf8")).toBe(scheduled);
    } finally {
      await open.dispose();
    }
  });

  it("running it twice changes nothing", async () => {
    const { root, home, site: open, events, original } = await site();

    try {
      const texts = new Map([about, contact].map((path) => [path, `${original(path)}\nScheduled copy.\n`]));
      const releases = [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, texts.get(about)!]]), earlier("sched-c", "2026-12-01T13:00:00.000Z", [[contact, texts.get(contact)!]])];
      const file = saveEarlier(home, releases);

      // As a stop part way through an upgrade leaves it: one file written back, the list not saved yet.
      writeFileSync(join(root, contact), texts.get(contact)!, "utf8");
      const clock = () => new Date("2026-12-01T12:00:00.000Z");

      await createScheduleService({ home, events, now: clock }).runDueForSite(open);
      const upgraded = readFileSync(file, "utf8");

      expect(storedIn(file).schedules.map((release) => release.state)).toEqual(["scheduled", "scheduled"]);
      for (const path of [about, contact]) expect(readFileSync(join(root, path), "utf8")).toBe(texts.get(path));
      // As a stop after the list was saved leaves it: the earlier version's list still beside it, so it is looked at again.
      writeFileSync(`${oldIn(home)}.moving-2026-12-01T12-00-00-000Z`, JSON.stringify({ version: 1, schedules: releases }));
      rmSync(join(oldIn(home), "README.txt"));
      await createScheduleService({ home, events, now: clock }).runDueForSite(open);
      expect(readFileSync(file, "utf8")).toBe(upgraded);
      for (const path of [about, contact]) expect(readFileSync(join(root, path), "utf8")).toBe(texts.get(path));
    } finally {
      await open.dispose();
    }
  });

  it("a release left without file ids can't run, and Unschedule still works", async () => {
    const { home, site: open, events, original } = await site();

    try {
      // A version-2 list in the old place, as a build of this version saved before the list moved, is taken up as it is: this release has no file ids.
      saveEarlier(home, [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, `${original(about)}\nScheduled copy.\n`]])], 2);
      const schedules = createScheduleService({ home, events, now: () => new Date("2026-12-01T12:00:00.000Z") });

      expect(await schedules.runNow(open, "sched-a")).toMatchObject({
        state: "failed",
        failedStep: "publish",
        error: "This release was saved by an earlier version and couldn't be checked, so it can't go live. Unschedule it, then schedule the change again.",
      });
      expect(await schedules.cancel(open, "sched-a")).toMatchObject({ state: "cancelled" });
    } finally {
      await open.dispose();
    }
  });

  describe("where the list is kept", () => {
    const services = "src/content/pages/services.md";
    const clock = () => new Date("2026-12-01T12:00:00.000Z");
    const readme = (home: string) => readFileSync(join(oldIn(home), "README.txt"), "utf8");
    const moving = (home: string) => readdirSync(join(home, "schedules")).filter((name) => name.startsWith("site-sched.json.moving-"));

    /** `open`, with each file put back in the working copy recorded, and what was in the old place of the list as it was put back. `during` runs as the first is put back. */
    function watched(open: SiteService, home: string, during?: () => void) {
      const putBacks: Array<{ path: string; old: "folder" | "file" | "nothing" }> = [];
      const releases = releasesOf(open);
      const old = () => {
        const info = lstatSync(oldIn(home), { throwIfNoEntry: false });

        return info ? (info.isDirectory() ? "folder" : "file") : "nothing";
      };
      const site = {
        ...open,
        [RELEASES]: {
          ...releases,
          files: <T>(work: (files: ReleaseFiles) => Promise<T>) =>
            releases.files((files) =>
              work({
                ...files,
                putBack: (path, bytes) => {
                  if (putBacks.length === 0) during?.();
                  putBacks.push({ path, old: old() });
                  return files.putBack(path, bytes);
                },
              })
            ),
        },
      };

      return { site, putBacks };
    }

    it("keeps a new home's list in the site's state folder, and leaves a folder with a note in the old place", async () => {
      const { root, home, site: open, events, original } = await site();

      try {
        writeFileSync(join(root, about), `${original(about)}\nScheduled copy.\n`, "utf8");
        const created = await createScheduleService({ home, events, now: clock }).create(open, { paths: [about], scheduledAt: "2026-12-02T12:00:00.000Z" });

        expect(storedIn(listIn(home))).toMatchObject({ version: 3, schedules: [{ id: created.id, state: "scheduled" }] });
        expect(statSync(oldIn(home)).isDirectory()).toBe(true);
        expect(readdirSync(oldIn(home))).toEqual(["README.txt"]);
        expect(readme(home)).toContain(`${PRODUCT.name} 0.5.4`);
        expect(readme(home)).not.toContain("—");
      } finally {
        await open.dispose();
      }
    });

    it("moves an earlier version's list out of the old place before putting a file back, and takes it up", async () => {
      const { root, home, site: open, events, original } = await site();

      try {
        const scheduled = `${original(about)}\nScheduled copy.\n`;

        saveEarlier(home, [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, scheduled]])]);
        const { site: watching, putBacks } = watched(open, home);

        expect(await createScheduleService({ home, events, now: clock }).runDueForSite(watching)).toEqual([]);
        expect(putBacks).toEqual([{ path: about, old: "folder" }]);
        expect(readFileSync(join(root, about), "utf8")).toBe(scheduled);
        expect(storedIn(listIn(home))).toMatchObject({ version: 3, schedules: [{ id: "sched-a", state: "scheduled" }] });
        expect((await open.changes()).held).toMatchObject([{ path: about, releaseId: "sched-a", changed: false }]);
        expect(moving(home)).toEqual([]);
        expect(readdirSync(oldIn(home))).toEqual(["README.txt"]);
      } finally {
        await open.dispose();
      }
    });

    it("holds a file it puts back before a publish asked for meanwhile can take it", async () => {
      const { root, home, site: open, events, original, git } = await site();

      try {
        const scheduled = `${original(about)}\nScheduled copy.\n`;
        let publishing: ReturnType<SiteService["publish"]> | undefined;

        saveEarlier(home, [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, scheduled]])]);
        writeFileSync(join(root, contact), `${original(contact)}\nPublished now.\n`, "utf8");
        const lock = join(dirname(listIn(home)), "releases.lock");
        // Another process holds the list while the file is put back, so writing the release waits: as long as the publish takes, or 2 s.
        const { site: watching } = watched(open, home, () => {
          writeFileSync(lock, `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: "another process" })}\n`);
          publishing = open.publish({ message: "Everything else" });
          const free = () => rmSync(lock, { force: true });

          void publishing.finally(free);
          setTimeout(free, 2_000);
        });

        await createScheduleService({ home, events, now: clock }).runDueForSite(watching);
        expect(await publishing).toMatchObject({ ok: true, files: [contact] });
        expect(git("show", `HEAD:${about}`)).toBe(original(about));
        expect(readFileSync(join(root, about), "utf8")).toBe(scheduled);
      } finally {
        await open.dispose();
      }
    });

    it("leaves the site to an earlier version still publishing from the old place: due releases wait, changes are refused, nothing is put back", async () => {
      const { root, home, site: open, events, original } = await site();

      try {
        const logged: string[] = [];
        const schedules = createScheduleService({ home, events, now: clock, logger: (line) => logged.push(line) });
        const going = `${original(about)}\nGoing live with an earlier version.\n`;
        const due = `${original(contact)}\nDue now.\n`;

        // An earlier version has claimed sched-a and is taking it live: its copy is in the working copy, and its last save is to come.
        writeFileSync(join(root, about), going, "utf8");
        saveEarlier(home, [earlier("sched-a", "2026-12-01T11:30:00.000Z", [[about, going]], { state: "publishing" }), earlier("sched-b", "2026-12-01T11:45:00.000Z", [[contact, due]])]);
        const saved = readFileSync(oldIn(home), "utf8");

        expect(await schedules.runDueForSite(open)).toEqual([]);
        expect(logged).toEqual([expect.stringContaining("an earlier version")]);
        writeFileSync(join(root, services), `${original(services)}\nScheduled later.\n`, "utf8");
        const refused = await schedules.create(open, { paths: [services], scheduledAt: "2026-12-03T12:00:00.000Z" }).catch((error: unknown) => error);

        expect(refused).toMatchObject({ code: "busy" });
        expect(refused instanceof GalleyError && refused.says(EARLIER_PUBLISHING)).toBe(true);
        expect(readFileSync(oldIn(home), "utf8")).toBe(saved);
        expect(existsSync(listIn(home))).toBe(false);
        expect(readFileSync(join(root, about), "utf8")).toBe(going);
        expect(readFileSync(join(root, contact), "utf8")).toBe(original(contact));
      } finally {
        await open.dispose();
      }
    });

    it("leaves an earlier version nothing to read and nowhere to save, and a server's start removes what its save left", async () => {
      const { root, home, site: open, events, original } = await site();

      try {
        const schedules = createScheduleService({ home, events, now: clock, registry: { get: async () => open } });
        const tmp = join(home, "schedules", `.site-sched-${randomUUID()}.tmp`);
        /** As 0.5.3 reads its list: anything it can't read is an empty list. */
        const readAsEarlier = (): unknown[] => {
          try {
            const parsed = JSON.parse(readFileSync(oldIn(home), "utf8")) as { schedules?: unknown };

            return Array.isArray(parsed.schedules) ? parsed.schedules : [];
          } catch {
            return [];
          }
        };
        let refused: unknown;

        writeFileSync(join(root, about), `${original(about)}\nScheduled copy.\n`, "utf8");
        await schedules.create(open, { paths: [about], scheduledAt: "2026-12-02T12:00:00.000Z" });
        // As 0.5.3 saves its list: a temp file beside it, then a rename over it.
        writeFileSync(tmp, `${JSON.stringify({ version: 1, schedules: [earlier("sched-x", "2026-12-02T12:00:00.000Z", [[contact, "Stale.\n"]])] }, null, 2)}\n`, { mode: 0o600 });
        try {
          renameSync(tmp, oldIn(home));
        } catch (error) {
          refused = (error as NodeJS.ErrnoException).code;
        }
        expect(refused).toBe("EISDIR");
        expect(readAsEarlier()).toEqual([]);
        expect(existsSync(tmp)).toBe(true);
        await schedules.reconcile();
        expect(existsSync(tmp)).toBe(false);
        expect(readdirSync(oldIn(home))).toEqual(["README.txt"]);
      } finally {
        await open.dispose();
      }
    });

    it("takes up a list an earlier version saved in the old place again, keeps this version's record of a release in both, and every change after goes through", async () => {
      const { root, home, site: open, events, original } = await site();

      try {
        const logged: string[] = [];
        const schedules = createScheduleService({ home, events, now: clock, logger: (line) => logged.push(line) });
        const scheduled = `${original(about)}\nScheduled copy.\n`;
        const again = `${original(contact)}\nScheduled by an earlier version.\n`;

        writeFileSync(join(root, about), scheduled, "utf8");
        const kept = await schedules.create(open, { paths: [about], message: "Kept", scheduledAt: "2026-12-02T12:00:00.000Z" });

        // Someone removed the folder, and an earlier version saved a list there: a release of its own, and a stale copy of this version's.
        rmSync(oldIn(home), { recursive: true });
        saveEarlier(home, [earlier("sched-old", "2026-12-01T13:00:00.000Z", [[contact, again]]), earlier(kept.id, kept.scheduledAt, [[about, "Stale.\n"]], { message: "Stale" })]);
        expect(await schedules.update(open, kept.id, { message: "Kept, renamed" })).toMatchObject({ message: "Kept, renamed" });
        expect(storedIn(listIn(home)).schedules).toMatchObject([
          { id: "sched-old", state: "scheduled" },
          { id: kept.id, state: "scheduled", message: "Kept, renamed", files: [{ path: about, sealed: kept.files[0]!.sealed }] },
        ]);
        expect(readFileSync(join(root, contact), "utf8")).toBe(again);
        expect(readFileSync(join(root, about), "utf8")).toBe(scheduled);
        expect(logged).toEqual([expect.stringContaining(kept.id)]);
        expect(readdirSync(oldIn(home))).toEqual(["README.txt"]);
        expect(moving(home)).toEqual([]);

        writeFileSync(join(root, services), `${original(services)}\nScheduled later.\n`, "utf8");
        expect(await schedules.create(open, { paths: [services], scheduledAt: "2026-12-03T12:00:00.000Z" })).toMatchObject({ state: "scheduled" });
        expect(await schedules.cancel(open, "sched-old")).toMatchObject({ state: "cancelled" });
        expect(await schedules.runNow(open, kept.id)).toMatchObject({ state: "published" });
        expect(storedIn(listIn(home)).schedules.map((release) => release.state)).toEqual(["cancelled", "published", "scheduled"]);
      } finally {
        await open.dispose();
      }
    });

    it("takes an earlier version's record of a release that went live there, over this list's scheduled one", async () => {
      const { root, home, site: open, events, original } = await site();

      try {
        const updated: string[] = [];
        const schedules = createScheduleService({ home, events, now: clock });
        const scheduled = `${original(about)}\nScheduled copy.\n`;

        events.subscribe((event) => {
          if (event.type === "schedules.updated") updated.push(`${event.releaseId} ${event.state}`);
        });
        writeFileSync(join(root, about), scheduled, "utf8");
        const ours = await schedules.create(open, { paths: [about], scheduledAt: "2026-12-02T12:00:00.000Z" });

        // Someone removed the folder, and an earlier version saved a list there in which the same release went live.
        rmSync(oldIn(home), { recursive: true });
        saveEarlier(home, [earlier(ours.id, ours.scheduledAt, [[about, scheduled]], { state: "published", commit: "0123456789abcdef0123456789abcdef01234567", publishedAt: "2026-12-01T11:50:00.000Z" })]);
        updated.length = 0;
        expect(await schedules.runDueForSite(open)).toEqual([]);
        expect(storedIn(listIn(home)).schedules).toMatchObject([{ id: ours.id, state: "published", commit: "0123456789abcdef0123456789abcdef01234567" }]);
        expect(updated).toEqual([`${ours.id} published`]);
        expect((await open.changes()).held ?? []).toEqual([]);
      } finally {
        await open.dispose();
      }
    });

    it("puts back nothing a take-up beside it took up first, even once it was unscheduled and discarded", async () => {
      const { root, home, site: open, events, original } = await site();

      try {
        const store = createScheduleStore(home);
        const schedules = createScheduleService({ home, events, now: clock, store });
        const log = () => undefined;

        saveEarlier(home, [earlier("sched-a", "2026-12-02T12:00:00.000Z", [[about, `${original(about)}\nScheduled copy.\n`]])]);
        // Two take-ups of one list: this one moves it aside, and before it decides, the other takes the release up and someone unschedules it and discards its change.
        const beside: typeof store = {
          ...store,
          adopt: (siteId, decide) =>
            store.adopt(siteId, async (...args) => {
              expect(await adoptReleases(open, store, log)).toMatchObject([]);
              expect(readFileSync(join(root, about), "utf8")).not.toBe(original(about));
              expect(await schedules.cancel(open, "sched-a")).toMatchObject({ state: "cancelled" });
              await open.discard([about]);
              return decide(...args);
            }),
        };

        await adoptReleases(open, beside, log);
        expect(readFileSync(join(root, about), "utf8")).toBe(original(about));
        expect(storedIn(listIn(home)).schedules).toMatchObject([{ id: "sched-a", state: "cancelled" }]);
        expect((await open.changes()).files).toEqual([]);
      } finally {
        await open.dispose();
      }
    });

    it("takes up a list a stop left moving, puts no file back twice, and a second touch changes nothing", async () => {
      const { root, home, site: open, events, original } = await site();

      try {
        const texts = new Map([about, contact].map((path) => [path, `${original(path)}\nScheduled copy.\n`]));
        const releases = [earlier("sched-a", "2026-12-01T13:00:00.000Z", [[about, texts.get(about)!]]), earlier("sched-c", "2026-12-01T13:00:00.000Z", [[contact, texts.get(contact)!]])];
        const left = `${oldIn(home)}.moving-2026-12-01T11-59-00-000Z-0a1b2c3d`;
        const { site: watching, putBacks } = watched(open, home);
        const schedules = createScheduleService({ home, events, now: clock });

        // As a stop part way through a move leaves it: the list moved aside, the folder in its place without its note, one file put back.
        mkdirSync(oldIn(home), { recursive: true });
        writeFileSync(left, JSON.stringify({ version: 1, schedules: releases }));
        writeFileSync(join(root, contact), texts.get(contact)!, "utf8");
        await schedules.runDueForSite(watching);
        expect(putBacks).toEqual([{ path: about, old: "folder" }]);
        expect(storedIn(listIn(home)).schedules.map((release) => [release.id, release.state])).toEqual([
          ["sched-a", "scheduled"],
          ["sched-c", "scheduled"],
        ]);
        expect(existsSync(left)).toBe(false);
        expect(readdirSync(oldIn(home))).toEqual(["README.txt"]);
        const saved = readFileSync(listIn(home), "utf8");

        // As a stop after the list was saved leaves it: the moved list not deleted yet, nor the note written.
        writeFileSync(left, JSON.stringify({ version: 1, schedules: releases }));
        rmSync(join(oldIn(home), "README.txt"));
        await schedules.runDueForSite(watching);
        expect(existsSync(left)).toBe(false);
        expect(readdirSync(oldIn(home))).toEqual(["README.txt"]);
        const note = readme(home);

        await schedules.runDueForSite(watching);
        expect(putBacks).toHaveLength(1);
        expect(readFileSync(listIn(home), "utf8")).toBe(saved);
        expect(readme(home)).toBe(note);
        expect(readdirSync(join(home, "schedules"))).toEqual(["site-sched.json"]);
        for (const path of [about, contact]) expect(readFileSync(join(root, path), "utf8")).toBe(texts.get(path));
      } finally {
        await open.dispose();
      }
    });

    it("removes the temp files an earlier version left for this site, and no other site's", async () => {
      const { home, site: open, events } = await site();

      try {
        const dir = join(home, "schedules");
        const ours = [`.site-sched-${randomUUID()}.tmp`, `.site-sched-${randomUUID()}.tmp`];
        const theirs = [`.site-sched-b-${randomUUID()}.tmp`, `.other-${randomUUID()}.tmp`, "other.json"];

        mkdirSync(dir, { recursive: true });
        for (const name of [...ours, ...theirs]) writeFileSync(join(dir, name), JSON.stringify({ version: 1, schedules: [] }));
        await createScheduleService({ home, events, now: clock }).runDueForSite(open);
        expect(readdirSync(dir).sort()).toEqual([...theirs, "site-sched.json"].sort());
      } finally {
        await open.dispose();
      }
    });
  });
});
