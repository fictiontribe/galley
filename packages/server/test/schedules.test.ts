/**
 * Scheduled publishing HTTP route integration & role-based access tests.
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROUTE_ACCESS, roleMayCall } from "@galley/core/install/route-access";
import type { ScheduledRelease, ScheduleWorkflowResult } from "@galley/core/schedules/types";
import type { SiteDetail } from "@galley/core/types";
import { createServices } from "../src/compose";
import { startServer } from "../src/server";
import type { RunningServer } from "../src/types";

const starter = fileURLToPath(new URL("../../../starters/astro-starter", import.meta.url));

describe("scheduled publishing HTTP routes", () => {
  let tmp = "";
  let siteRoot = "";
  let server: RunningServer;
  let siteId = "";

  // Proof publishes and schedules what isn't a page or post, such as a data file. Pages and posts have their own routes.
  const NAVIGATION = "src/data/navigation.json";
  const SITE = "src/data/site.json";

  /** Where in each data file an edit adds its words. */
  const EDITED: Record<string, string> = { [NAVIGATION]: '"label": "Book a visit', [SITE]: '"tagline": "Architecture for the homes people already love' };

  /** The data file's text with `words` added to one of its values, as an edit leaves it. */
  function withWords(target: string, words: string): string {
    const at = EDITED[target]!;

    return readFileSync(join(siteRoot, target), "utf8").replace(at, `${at}. ${words}`);
  }

  async function api<T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
    const response = await fetch(`${server.url}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${server.token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();

    return { status: response.status, body: (text ? JSON.parse(text) : null) as T };
  }

  beforeAll(async () => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), "galley-srv-sched-")));
    siteRoot = join(tmp, "site");

    cpSync(starter, siteRoot, { recursive: true, filter: (src) => !["node_modules", ".astro", "dist"].includes(basename(src)) });
    const git = (...args: string[]) => execFileSync("git", args, { cwd: siteRoot, encoding: "utf8" });

    git("init", "-q");
    git("symbolic-ref", "HEAD", "refs/heads/main");
    git("config", "user.name", "Schedule Server Test");
    git("config", "user.email", "sched@example.invalid");
    git("add", "-A");
    git("commit", "-q", "-m", "Initial");

    server = await startServer({
      port: 0,
      home: join(tmp, "home"),
      webDir: join(tmp, "no-ui"),
      env: { PATH: process.env.PATH, HOME: tmp },
      notice: () => {},
    });
    siteId = (await api<SiteDetail>("POST", "/api/sites/open", { path: siteRoot })).body.id;
  }, 60_000);

  afterAll(async () => {
    await server?.close();
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  it("enforces role access levels across all 6 schedule routes", () => {
    expect(ROUTE_ACCESS["GET /api/sites/:siteId/schedules"]).toBe("edit");
    expect(roleMayCall("contributor", "GET /api/sites/:siteId/schedules")).toBe(true);

    const publishRoutes = [
      "POST /api/sites/:siteId/schedules",
      "PATCH /api/sites/:siteId/schedules/:scheduleId",
      "POST /api/sites/:siteId/schedules/:scheduleId/run",
      "POST /api/sites/:siteId/schedules/:scheduleId/cancel",
    ] as const;

    for (const route of publishRoutes) {
      expect(ROUTE_ACCESS[route]).toBe("publish");
      expect(roleMayCall("contributor", route)).toBe(false);
      expect(roleMayCall("editor", route)).toBe(true);
      expect(roleMayCall("owner", route)).toBe(true);
    }

    expect(ROUTE_ACCESS["POST /api/sites/:siteId/schedules/workflow"]).toBe("manage");
    expect(roleMayCall("contributor", "POST /api/sites/:siteId/schedules/workflow")).toBe(false);
    expect(roleMayCall("editor", "POST /api/sites/:siteId/schedules/workflow")).toBe(false);
    expect(roleMayCall("owner", "POST /api/sites/:siteId/schedules/workflow")).toBe(true);
  });

  it("supports create, list, reschedule, unschedule, publish-now, and workflow setup", async () => {
    const empty = await api<{ items: ScheduledRelease[] }>("GET", `/api/sites/${siteId}/schedules`);

    expect(empty.status).toBe(200);
    expect(empty.body.items).toEqual([]);

    const target = NAVIGATION;

    writeFileSync(join(siteRoot, target), withWords(target, "HTTP scheduled update."), "utf8");

    const future1 = new Date(Date.now() + 86_400_000).toISOString();
    const created = await api<ScheduledRelease>("POST", `/api/sites/${siteId}/schedules`, {
      message: "Spring update",
      paths: [target],
      scheduledAt: future1,
      timezone: "America/Los_Angeles",
    });

    expect(created.status).toBe(200);
    expect(created.body.state).toBe("scheduled");
    // Raw file snapshot bytes must never be exposed over HTTP.
    expect(created.body.files.every((f) => f.contentBase64 === undefined)).toBe(true);

    const listed = await api<{ items: ScheduledRelease[] }>("GET", `/api/sites/${siteId}/schedules`);

    expect(listed.body.items.map((item) => item.id)).toContain(created.body.id);
    expect(listed.body.items.every((item) => item.files.every((f) => f.contentBase64 === undefined))).toBe(true);

    const future2 = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const patched = await api<ScheduledRelease>("PATCH", `/api/sites/${siteId}/schedules/${created.body.id}`, {
      scheduledAt: future2,
      message: "Spring update v2",
    });

    expect(patched.status).toBe(200);
    expect(patched.body.message).toBe("Spring update v2");
    expect(patched.body.files.every((f) => f.contentBase64 === undefined)).toBe(true);

    const cancelled = await api<ScheduledRelease>("POST", `/api/sites/${siteId}/schedules/${created.body.id}/cancel`, {});

    expect(cancelled.status).toBe(200);
    expect(cancelled.body.state).toBe("cancelled");
    expect(cancelled.body.files.every((f) => f.contentBase64 === undefined)).toBe(true);
    expect(readFileSync(join(siteRoot, target), "utf8")).toContain("HTTP scheduled update.");

    // Schedule again and publish now
    const second = await api<ScheduledRelease>("POST", `/api/sites/${siteId}/schedules`, {
      message: "Immediate scheduled release",
      paths: [target],
      scheduledAt: future1,
    });
    const ran = await api<ScheduledRelease>("POST", `/api/sites/${siteId}/schedules/${second.body.id}/run`);

    expect(ran.status).toBe(200);
    expect(ran.body.state).toBe("published");
    expect(ran.body.commit).toBeTruthy();
    expect(ran.body.files.every((f) => f.contentBase64 === undefined)).toBe(true);

    // Workflow generation
    const workflow = await api<ScheduleWorkflowResult>("POST", `/api/sites/${siteId}/schedules/workflow`, {
      cron: "0 * * * *",
    });

    expect(workflow.status).toBe(200);
    expect(workflow.body.path).toBe(".github/workflows/galley-schedule.yml");
    expect(workflow.body.created).toBe(true);
  });

  it("says why Try again can't deploy a release whose deploy failed, instead of calling it published", async () => {
    const target = SITE;

    writeFileSync(join(siteRoot, target), withWords(target, "Deployed later."), "utf8");
    const created = await api<ScheduledRelease>("POST", `/api/sites/${siteId}/schedules`, { paths: [target], scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
    const file = join(tmp, "home", "state", siteId, "releases.json");
    const stored = JSON.parse(readFileSync(file, "utf8")) as { schedules: Array<Record<string, unknown>> };

    Object.assign(stored.schedules.find((item) => item.id === created.body.id)!, { state: "failed", failedStep: "deploy", commit: "0123456789abcdef0123456789abcdef01234567", deployAfterPublish: true, error: "The site's build failed." });
    writeFileSync(file, JSON.stringify(stored), "utf8");
    const again = await api<ScheduledRelease>("POST", `/api/sites/${siteId}/schedules/${created.body.id}/run`);

    expect(again.body).toMatchObject({ state: "failed", failedStep: "deploy", error: "This site isn't set up to go online yet. Choose a host first." });
  });

  it("never shows which process is taking a release live", async () => {
    // Published by the first test, so nothing holds it.
    const target = NAVIGATION;

    writeFileSync(join(siteRoot, target), withWords(target, "Going live elsewhere."), "utf8");
    const created = await api<ScheduledRelease>("POST", `/api/sites/${siteId}/schedules`, { paths: [target], scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
    const file = join(tmp, "home", "state", siteId, "releases.json");
    const stored = JSON.parse(readFileSync(file, "utf8")) as { schedules: Array<Record<string, unknown>> };

    // On another machine, so this server takes it for running and leaves it publishing.
    Object.assign(stored.schedules.find((item) => item.id === created.body.id)!, { state: "publishing", claimedBy: { id: "a claim made elsewhere", pid: 4242, hostname: "another-machine.invalid", space: null, claimedAt: new Date().toISOString() } });
    writeFileSync(file, JSON.stringify(stored), "utf8");
    const listed = await api<{ items: ScheduledRelease[] }>("GET", `/api/sites/${siteId}/schedules`);
    const going = listed.body.items.find((item) => item.id === created.body.id);

    expect(going?.state).toBe("publishing");
    expect(going).not.toHaveProperty("claimedBy");
  });

  it("accepts the old fields as no-ops", async () => {
    // Its release above failed, so nothing holds it.
    const target = SITE;
    const edited = withWords(target, "Old client copy.");

    for (const value of [true, false]) {
      writeFileSync(join(siteRoot, target), edited, "utf8");
      const created = await api<ScheduledRelease>("POST", `/api/sites/${siteId}/schedules`, { paths: [target], scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), holdOutOfWorkingTree: value });

      expect(created.status).toBe(200);
      expect(readFileSync(join(siteRoot, target), "utf8")).toBe(edited);
      const later = edited.replace("Old client copy.", `Old client copy. Later, with ${value}.`);

      writeFileSync(join(siteRoot, target), later, "utf8");
      const cancelled = await api<ScheduledRelease>("POST", `/api/sites/${siteId}/schedules/${created.body.id}/cancel`, { restoreToProof: value });

      expect(cancelled.body.state).toBe("cancelled");
      expect(readFileSync(join(siteRoot, target), "utf8")).toBe(later);
    }
  });
});

describe("a server's start", () => {
  it("doesn't wait for the look at releases a stop left publishing before it serves", async () => {
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), "galley-srv-sched-start-")));
    const home = join(tmp, "home");
    const env = { PATH: process.env.PATH, HOME: tmp, GALLEY_DISABLE_USER_PLUGINS: "1" };
    const services = await createServices({ home, sitesDir: join(tmp, "sites"), startersDir: join(tmp, "starters"), env });
    let server: RunningServer | undefined;

    services.schedules = { ...services.schedules!, reconcile: () => new Promise(() => undefined) };
    try {
      server = await Promise.race([
        startServer({ port: 0, home, webDir: join(tmp, "no-ui"), env, services, notice: () => {} }),
        new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error("The server waited for the look at stopped releases.")), 10_000)),
      ]);
      expect((await fetch(`${server.url}/api/meta`)).ok).toBe(true);
    } finally {
      await server?.close();
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 30_000);
});
