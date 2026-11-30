/**
 * Regression tests for Batch 4 HTTP security fixes:
 *  - visibility/agent-view rejects scheme-relative URLs (//host and /\host)
 *  - multi-site jobId scoping for visibility/write/:jobId and i18n/translate/:jobId
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SiteDetail } from "@galley/core/types";
import { createServices } from "../src/compose";
import { startServer } from "../src/server";
import type { RunningServer } from "../src/types";

const starter = fileURLToPath(new URL("../../../starters/astro-starter", import.meta.url));

function makeRepoSite(root: string): void {
  cpSync(starter, root, { recursive: true, filter: (src) => !["node_modules", ".astro", "dist"].includes(basename(src)) });
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });

  git("init", "-q");
  git("symbolic-ref", "HEAD", "refs/heads/main");
  git("config", "user.name", "Sec Test");
  git("config", "user.email", "sec@example.invalid");
  git("add", "-A");
  git("commit", "-q", "-m", "Initial");
}

describe("Batch 4 server security regressions", () => {
  let tmp = "";
  let server: RunningServer;
  let siteA = "";
  let siteB = "";
  let cancelVisibilityCalled = 0;
  let cancelI18nCalled = 0;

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
    tmp = realpathSync(mkdtempSync(join(tmpdir(), "galley-sec-b4-")));
    const rootA = join(tmp, "site-a");
    const rootB = join(tmp, "site-b");

    makeRepoSite(rootA);
    makeRepoSite(rootB);

    const home = join(tmp, "home");
    const env = { PATH: process.env.PATH, HOME: tmp, GALLEY_DISABLE_USER_PLUGINS: "1" };
    const services = await createServices({
      home,
      sitesDir: join(tmp, "sites"),
      startersDir: join(tmp, "starters"),
      env,
    });

    // Wrap writeStatus/cancelWrite and translationStatus/cancelTranslation to expose deterministic jobs belonging to siteA.
    const realVis = services.visibility!;
    const realI18n = services.i18n!;

    services.visibility = {
      ...realVis,
      writeStatus: (jobId) =>
        jobId === "vis-job-a"
          ? {
              job: { id: "vis-job-a", kind: "visibility", label: "SEO write", state: "running", siteId: siteA, startedAt: Date.now() },
              kind: "description",
              items: [],
              requests: 1,
            }
          : realVis.writeStatus(jobId),
      cancelWrite: (jobId) => {
        if (jobId === "vis-job-a") cancelVisibilityCalled += 1;
        else realVis.cancelWrite(jobId);
      },
    };
    services.i18n = {
      ...realI18n,
      translationStatus: (jobId) =>
        jobId === "i18n-job-a"
          ? {
              job: { id: "i18n-job-a", kind: "i18n", label: "Translate", state: "running", siteId: siteA, startedAt: Date.now() },
              model: "test",
              creditMillicents: 250,
              completed: 0,
              total: 1,
              requests: 1,
              actualInputTokens: 0,
              actualOutputTokens: 0,
              actualUsd: 0,
              actualCredits: 0,
              tmReusedSegments: 0,
              items: [],
            }
          : realI18n.translationStatus(jobId),
      cancelTranslation: (jobId) => {
        if (jobId === "i18n-job-a") cancelI18nCalled += 1;
        else realI18n.cancelTranslation(jobId);
      },
    };

    server = await startServer({ port: 0, home, webDir: join(tmp, "no-ui"), env, services, notice: () => {} });
    siteA = (await api<SiteDetail>("POST", "/api/sites/open", { path: rootA })).body.id;
    siteB = (await api<SiteDetail>("POST", "/api/sites/open", { path: rootB })).body.id;
  }, 60_000);

  afterAll(async () => {
    await server?.close();
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  it("rejects scheme-relative URLs in GET /api/sites/:siteId/visibility/agent-view", async () => {
    for (const bad of ["//169.254.169.254/latest/meta-data", "/\\169.254.169.254/latest/meta-data", "http://169.254.169.254/"]) {
      const res = await api("GET", `/api/sites/${siteA}/visibility/agent-view?url=${encodeURIComponent(bad)}`);

      expect(res.status, bad).toBe(400);
    }
    const ok = await api("GET", `/api/sites/${siteA}/visibility/agent-view?url=${encodeURIComponent("/about/")}`);

    expect(ok.status).toBe(200);
  });

  it("scopes visibility write jobs and i18n translation jobs strictly to their owning siteId", async () => {
    // Owning site can read its jobs.
    expect((await api("GET", `/api/sites/${siteA}/visibility/write/vis-job-a`)).status).toBe(200);
    expect((await api("GET", `/api/sites/${siteA}/i18n/translate/i18n-job-a`)).status).toBe(200);

    // Another site gets 404 on both status and cancel, and cancel is NOT invoked.
    expect((await api("GET", `/api/sites/${siteB}/visibility/write/vis-job-a`)).status).toBe(404);
    expect((await api("POST", `/api/sites/${siteB}/visibility/write/vis-job-a/cancel`)).status).toBe(404);
    expect((await api("GET", `/api/sites/${siteB}/i18n/translate/i18n-job-a`)).status).toBe(404);
    expect((await api("POST", `/api/sites/${siteB}/i18n/translate/i18n-job-a/cancel`)).status).toBe(404);
    expect(cancelVisibilityCalled).toBe(0);
    expect(cancelI18nCalled).toBe(0);

    // Owning site can cancel its own jobs.
    expect((await api("POST", `/api/sites/${siteA}/visibility/write/vis-job-a/cancel`)).status).toBe(200);
    expect((await api("POST", `/api/sites/${siteA}/i18n/translate/i18n-job-a/cancel`)).status).toBe(200);
    expect(cancelVisibilityCalled).toBe(1);
    expect(cancelI18nCalled).toBe(1);
  });
});
