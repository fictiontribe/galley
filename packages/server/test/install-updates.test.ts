/**
 * Pull-based release update checks over real HTTP against a hosted server and
 * a local loopback release feed: owner-only manual check, cached snapshot on
 * GET /api/install, zero telemetry headers, role and auth enforcement, local
 * mode 404, GALLEY_UPDATE_CHECK=0 opt-out, and zero leakage on unauthenticated
 * endpoints (/healthz, /readyz, GET /api/meta).
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import { VERSION } from "@galley/core/brand";
import { INSTALL_SCHEMA_VERSION, UPDATE_USER_AGENT, type InstallInfo, type InstallUpdateInfo } from "@galley/core/install";
import { testApp } from "./helpers";
import { call, EDITOR, EDITOR_HOST, PASSWORD, sandbox, signIn, startHosted } from "./hosted-helpers";

interface RecordedRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
}

interface FeedServer {
  url: string;
  requests: RecordedRequest[];
  close(): Promise<void>;
}

const box = sandbox("install-updates");
const feeds: FeedServer[] = [];

afterAll(async () => {
  await Promise.all(feeds.splice(0).map((feed) => feed.close()));
  await box.cleanup();
}, 120_000);

async function startFeed(payload: Record<string, unknown>): Promise<FeedServer> {
  const requests: RecordedRequest[] = [];
  const body = JSON.stringify(payload);
  const server = http.createServer((req, res) => {
    requests.push({
      method: req.method ?? "",
      url: req.url ?? "",
      headers: { ...req.headers },
    });
    res.writeHead(200, {
      "content-type": "application/json",
      etag: '"v9.9.9"',
    });
    res.end(body);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const feed: FeedServer = {
    url: `http://127.0.0.1:${port}/releases.json`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };

  feeds.push(feed);
  return feed;
}

function codeIn(url: string): string {
  return url.split("#")[1]!;
}

async function inviteAndSignIn(
  port: number,
  ownerCookie: string,
  email: string,
  role: "editor" | "contributor",
  name: string,
): Promise<string> {
  const invited = await call<{ link: { url: string } }>(port, "POST", "/api/people/invitations", {
    cookie: ownerCookie,
    body: { email, role },
  });

  expect(invited.status, invited.text).toBe(200);
  const accepted = await call(port, "POST", "/api/auth/link", {
    body: { code: codeIn(invited.body.link.url), password: PASSWORD, name },
  });

  expect(accepted.status, accepted.text).toBe(200);
  const login = await call(port, "POST", "/api/auth/login", {
    body: { email, password: PASSWORD },
  });

  expect(login.status, login.text).toBe(200);
  return login.cookies[0]!;
}

describe("hosted release update checks", () => {
  it("exposes update info to owners, fetches with zero telemetry, enforces access control, and never leaks to public routes", async () => {
    const releaseUrl = "https://github.com/galley-cms/galley/releases/tag/v9.9.9";
    const publishedAt = "2026-04-01T12:00:00Z";
    const nextSchema = INSTALL_SCHEMA_VERSION + 1;
    const feed = await startFeed({
      latest: "9.9.9",
      publishedAt,
      releaseUrl,
      schemaVersion: nextSchema,
    });
    const home = box.folder("home-enabled");
    const started = await startHosted(box, home, {
      GALLEY_PUBLIC_URL: EDITOR,
      GALLEY_PASSWORD: PASSWORD,
      GALLEY_OWNER_NAME: "Sam Owner",
      GALLEY_OWNER_EMAIL: "sam@example.com",
      GALLEY_UPDATE_CHECK: "1",
      GALLEY_UPDATE_FEED_URL: feed.url,
    });
    const ownerLogin = await call(started.port, "POST", "/api/auth/login", {
      body: { email: "sam@example.com", password: PASSWORD },
    });

    expect(ownerLogin.status, ownerLogin.text).toBe(200);
    const ownerCookie = ownerLogin.cookies[0]!;

    // Owner GET /api/install includes update snapshot with enabled: true and current: VERSION.
    const initial = await call<InstallInfo>(started.port, "GET", "/api/install", { cookie: ownerCookie });

    expect(initial.status, initial.text).toBe(200);
    expect(initial.body.update).toMatchObject({
      enabled: true,
      current: VERSION,
      pinned: false,
    });

    // Owner POST /api/install/updates/check fetches the loopback feed and caches the result.
    const checked = await call<InstallUpdateInfo>(started.port, "POST", "/api/install/updates/check", {
      cookie: ownerCookie,
    });

    expect(checked.status, checked.text).toBe(200);
    expect(checked.body).toEqual({
      enabled: true,
      current: VERSION,
      latest: "9.9.9",
      available: true,
      publishedAt,
      releaseUrl,
      schemaVersion: nextSchema,
      schemaUpgrade: true,
      checkedAt: expect.any(String),
      pinned: false,
      error: null,
    });

    // Zero telemetry headers or query params sent to the feed.
    expect(feed.requests.length).toBeGreaterThanOrEqual(1);
    for (const req of feed.requests) {
      expect(req.method).toBe("GET");
      expect(req.url).toBe("/releases.json");
      expect(req.headers["user-agent"]).toBe(UPDATE_USER_AGENT);
      expect(req.headers["accept"]).toBe("application/json");
      for (const [headerName, headerValue] of Object.entries(req.headers)) {
        expect(headerName).not.toMatch(/galley|install|site|version|cookie|authorization|referer|origin/i);
        const flat = Array.isArray(headerValue) ? headerValue.join(",") : String(headerValue ?? "");

        expect(flat).not.toContain(VERSION);
        expect(flat).not.toContain(EDITOR_HOST);
        expect(flat).not.toContain(home);
      }
    }

    // Subsequent GET /api/install reflects the same cached update info.
    const afterCheck = await call<InstallInfo>(started.port, "GET", "/api/install", { cookie: ownerCookie });

    expect(afterCheck.status, afterCheck.text).toBe(200);
    expect(afterCheck.body.update).toEqual(checked.body);

    const requestsAfterOwnerCheck = feed.requests.length;

    // Non-owners (editor and contributor) receive 403.
    const editorCookie = await inviteAndSignIn(started.port, ownerCookie, "ed@example.com", "editor", "Ed Editor");
    const contributorCookie = await inviteAndSignIn(started.port, ownerCookie, "con@example.com", "contributor", "Con Contributor");

    const editorAnswer = await call(started.port, "POST", "/api/install/updates/check", { cookie: editorCookie });
    const contributorAnswer = await call(started.port, "POST", "/api/install/updates/check", { cookie: contributorCookie });

    expect(editorAnswer.status, editorAnswer.text).toBe(403);
    expect(contributorAnswer.status, contributorAnswer.text).toBe(403);

    // Unauthenticated caller receives 401.
    const unauthAnswer = await call(started.port, "POST", "/api/install/updates/check");

    expect(unauthAnswer.status, unauthAnswer.text).toBe(401);
    expect(feed.requests.length).toBe(requestsAfterOwnerCheck);

    // /healthz, /readyz, and unauthenticated GET /api/meta never leak update fields or feed version.
    const healthz = await call(started.port, "GET", "/healthz");
    const readyz = await call(started.port, "GET", "/readyz");
    const meta = await call<Record<string, unknown>>(started.port, "GET", "/api/meta");

    expect(healthz.status).toBe(200);
    expect(readyz.status).toBe(200);
    expect(meta.status).toBe(200);

    for (const response of [healthz, readyz, meta]) {
      const serialized = `${response.text} ${JSON.stringify(response.headers)}`;

      for (const forbidden of ["9.9.9", "update", "latest", "schemaUpgrade"]) {
        expect(serialized).not.toContain(forbidden);
      }
    }
  }, 120_000);

  it("stays disabled and makes zero feed requests when GALLEY_UPDATE_CHECK=0", async () => {
    const feed = await startFeed({
      latest: "9.9.9",
      publishedAt: "2026-04-01T12:00:00Z",
      releaseUrl: "https://github.com/galley-cms/galley/releases/tag/v9.9.9",
      schemaVersion: INSTALL_SCHEMA_VERSION + 1,
    });
    const home = box.folder("home-disabled");
    const started = await startHosted(box, home, {
      GALLEY_PUBLIC_URL: EDITOR,
      GALLEY_PASSWORD: PASSWORD,
      GALLEY_UPDATE_CHECK: "0",
      GALLEY_UPDATE_FEED_URL: feed.url,
    });
    const ownerCookie = await signIn(started.port);
    const expectedDisabled: InstallUpdateInfo = {
      enabled: false,
      current: VERSION,
      pinned: false,
    };

    const info = await call<InstallInfo>(started.port, "GET", "/api/install", { cookie: ownerCookie });

    expect(info.status, info.text).toBe(200);
    expect(info.body.update).toEqual(expectedDisabled);

    const checked = await call<InstallUpdateInfo>(started.port, "POST", "/api/install/updates/check", {
      cookie: ownerCookie,
    });

    expect(checked.status, checked.text).toBe(200);
    expect(checked.body).toEqual(expectedDisabled);
    expect(feed.requests).toHaveLength(0);
  }, 120_000);

  it("returns 404 in local mode", async () => {
    const local = testApp();
    const answer = await local.call("POST", "/api/install/updates/check");

    expect(answer.status).toBe(404);
  });
});
