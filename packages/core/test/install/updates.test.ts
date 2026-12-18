import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IMAGE_REPOSITORY } from "../../src/brand";
import { ROUTE_ACCESS } from "../../src/install/route-access";
import {
  UPDATE_MANUAL_COOLDOWN_MS,
  UPDATE_MAX_BYTES,
  UPDATE_USER_AGENT,
  compareSemver,
  createUpdateChecker,
  isCustomImagePinned,
  isNewerVersion,
  isUpdateCheckDisabled,
  updateCheckMode,
  parseReleaseFeed,
  parseSemver,
  releaseImageRef,
  validateFeedUrl,
  type UpdateChecker,
} from "../../src/install/updates";

const servers: Server[] = [];
const checkers: UpdateChecker[] = [];

function trackChecker(checker: UpdateChecker): UpdateChecker {
  checkers.push(checker);
  return checker;
}

async function startServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<string> {
  const server = createServer(handler);

  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();

  if (!address || typeof address === "string") {
    throw new Error("Expected TCP address");
  }
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  while (checkers.length > 0) {
    checkers.pop()?.dispose();
  }
  while (servers.length > 0) {
    const server = servers.pop();

    if (server) {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

describe("semver helpers", () => {
  it("parses strict major.minor.patch versions and rejects everything else", () => {
    expect(parseSemver("0.5.5")).toEqual({ major: 0, minor: 5, patch: 5, raw: "0.5.5" });
    expect(parseSemver("12.34.56")).toEqual({ major: 12, minor: 34, patch: 56, raw: "12.34.56" });

    expect(parseSemver("0.5.5-rc.1")).toBeNull();
    expect(parseSemver("0.5.5+build.1")).toBeNull();
    expect(parseSemver("v0.5.5")).toBeNull();
    expect(parseSemver("0.5")).toBeNull();
    expect(parseSemver("0.5.5.1")).toBeNull();
    expect(parseSemver(" 0.5.5 ")).toBeNull();
    expect(parseSemver("99999999999999999999.0.0")).toBeNull();
  });

  it("compares semvers across major, minor, and patch", () => {
    const v054 = parseSemver("0.5.4")!;
    const v055 = parseSemver("0.5.5")!;
    const v060 = parseSemver("0.6.0")!;
    const v100 = parseSemver("1.0.0")!;

    expect(compareSemver(v054, v054)).toBe(0);
    expect(compareSemver(v054, v055)).toBe(-1);
    expect(compareSemver(v055, v054)).toBe(1);
    expect(compareSemver(v055, v060)).toBe(-1);
    expect(compareSemver(v060, v100)).toBe(-1);
    expect(compareSemver(v100, v054)).toBe(1);
  });

  it("flags only strictly newer stable versions (never equal, downgrades, or prereleases)", () => {
    expect(isNewerVersion("0.5.5", "0.5.4")).toBe(true);
    expect(isNewerVersion("0.6.0", "0.5.9")).toBe(true);
    expect(isNewerVersion("1.0.0", "0.99.99")).toBe(true);

    expect(isNewerVersion("0.5.4", "0.5.4")).toBe(false);
    expect(isNewerVersion("0.5.3", "0.5.4")).toBe(false);
    expect(isNewerVersion("0.5.5-rc.1", "0.5.4")).toBe(false);
    expect(isNewerVersion("v0.5.5", "0.5.4")).toBe(false);
    expect(isNewerVersion("0.5.5", "0.5.4-beta.1")).toBe(false);
  });
});

describe("releaseImageRef", () => {
  it("constructs the official repository image ref from a validated stable semver", () => {
    expect(releaseImageRef("0.5.5")).toBe(`${IMAGE_REPOSITORY}:0.5.5`);
  });

  it("rejects prereleases, leading v, and injection attempts", () => {
    expect(() => releaseImageRef("0.5.5-rc.1")).toThrow(/Invalid release version/);
    expect(() => releaseImageRef("v0.5.5")).toThrow(/Invalid release version/);
    expect(() => releaseImageRef("0.5.5\nevil: true")).toThrow(/Invalid release version/);
    expect(() => releaseImageRef("evil/repo:0.5.5")).toThrow(/Invalid release version/);
  });
});

describe("env helpers and validateFeedUrl", () => {
  it("recognizes GALLEY_UPDATE_CHECK opt-out values", () => {
    for (const value of ["0", "false", "FALSE", " no ", "off", "Off"]) {
      expect(isUpdateCheckDisabled({ GALLEY_UPDATE_CHECK: value })).toBe(true);
    }
    for (const value of [undefined, "", "1", "true", "yes", "on"]) {
      expect(isUpdateCheckDisabled({ GALLEY_UPDATE_CHECK: value })).toBe(false);
    }
  });

  it("detects pinned custom images via FLY_IMAGE_REF", () => {
    expect(isCustomImagePinned({})).toBe(false);
    expect(isCustomImagePinned({ FLY_IMAGE_REF: "" })).toBe(false);
    expect(isCustomImagePinned({ FLY_IMAGE_REF: `${IMAGE_REPOSITORY}:0.5.4` })).toBe(false);
    expect(isCustomImagePinned({ FLY_IMAGE_REF: "registry.example.com/custom/galley:1.0.0" })).toBe(true);
    expect(isCustomImagePinned({ FLY_IMAGE_REF: `${IMAGE_REPOSITORY}@sha256:${"a".repeat(64)}` })).toBe(true);
  });

  it("validates feed URLs: allows https and loopback http, rejects non-loopback http, credentials, and other schemes", () => {
    expect(validateFeedUrl("https://galley.fictiontribe.com/releases.json").protocol).toBe("https:");
    expect(validateFeedUrl("http://127.0.0.1:4400/releases.json").hostname).toBe("127.0.0.1");
    expect(validateFeedUrl("http://localhost:8080/releases.json").hostname).toBe("localhost");
    expect(validateFeedUrl("http://[::1]:8080/releases.json").hostname).toBe("[::1]");

    expect(() => validateFeedUrl("http://galley.fictiontribe.com/releases.json")).toThrow(/https/);
    expect(() => validateFeedUrl("https://user:pass@galley.fictiontribe.com/releases.json")).toThrow(/credentials/);
    expect(() => validateFeedUrl("https://token@galley.fictiontribe.com/releases.json")).toThrow(/credentials/);
    expect(() => validateFeedUrl("http://user@127.0.0.1/releases.json")).toThrow(/credentials/);
    expect(() => validateFeedUrl("file:///etc/passwd")).toThrow(/https/);
    expect(() => validateFeedUrl("not a url")).toThrow(/Invalid/);
  });
});

describe("parseReleaseFeed", () => {
  it("parses static releases.json with and without schemaVersion", () => {
    expect(
      parseReleaseFeed({
        latest: "0.5.5",
        publishedAt: "2026-05-01T12:00:00Z",
        releaseUrl: "https://github.com/fictiontribe/galley/releases/tag/v0.5.5",
        schemaVersion: 4,
      })
    ).toEqual({
      kind: "release",
      manifest: {
        version: "0.5.5",
        publishedAt: "2026-05-01T12:00:00Z",
        releaseUrl: "https://github.com/fictiontribe/galley/releases/tag/v0.5.5",
        schemaVersion: 4,
      },
    });

    expect(parseReleaseFeed({ latest: "0.5.5" })).toEqual({
      kind: "release",
      manifest: {
        version: "0.5.5",
        publishedAt: null,
        releaseUrl: null,
        schemaVersion: null,
      },
    });
  });

  it("ignores prereleases and drops unsafe releaseUrl or invalid publishedAt in static releases.json", () => {
    expect(parseReleaseFeed({ latest: "0.6.0-rc.1" })).toEqual({ kind: "ignored" });

    expect(
      parseReleaseFeed({
        latest: "0.5.5",
        publishedAt: "not-a-date",
        releaseUrl: "http://insecure.example/releases/v0.5.5",
      })
    ).toEqual({
      kind: "release",
      manifest: {
        version: "0.5.5",
        publishedAt: null,
        releaseUrl: null,
        schemaVersion: null,
      },
    });

    expect(
      parseReleaseFeed({
        latest: "0.5.5",
        releaseUrl: "https://user:secret@example.com/releases/v0.5.5",
      })
    ).toEqual({
      kind: "release",
      manifest: {
        version: "0.5.5",
        publishedAt: null,
        releaseUrl: null,
        schemaVersion: null,
      },
    });

    expect(parseReleaseFeed({ latest: "0.5.5", releaseUrl: "javascript:alert(1)" })).toEqual({
      kind: "release",
      manifest: {
        version: "0.5.5",
        publishedAt: null,
        releaseUrl: null,
        schemaVersion: null,
      },
    });
  });

  it("parses GitHub Releases API shape and ignores drafts and prereleases", () => {
    expect(
      parseReleaseFeed({
        tag_name: "v0.5.5",
        published_at: "2026-05-01T12:00:00Z",
        html_url: "https://github.com/fictiontribe/galley/releases/tag/v0.5.5",
        draft: false,
        prerelease: false,
        id: 42,
        body: "Release notes",
      })
    ).toEqual({
      kind: "release",
      manifest: {
        version: "0.5.5",
        publishedAt: "2026-05-01T12:00:00Z",
        releaseUrl: "https://github.com/fictiontribe/galley/releases/tag/v0.5.5",
        schemaVersion: null,
      },
    });

    expect(parseReleaseFeed({ tag_name: "v0.6.0", draft: true })).toEqual({ kind: "ignored" });
    expect(parseReleaseFeed({ tag_name: "v0.6.0", prerelease: true })).toEqual({ kind: "ignored" });
    expect(parseReleaseFeed({ tag_name: "v0.6.0-rc.1", prerelease: false })).toEqual({ kind: "ignored" });
    expect(parseReleaseFeed({ tag_name: "vv0.6.0" }).kind).toBe("invalid");
  });

  it("rejects malformed feeds", () => {
    expect(parseReleaseFeed(null).kind).toBe("invalid");
    expect(parseReleaseFeed([]).kind).toBe("invalid");
    expect(parseReleaseFeed({}).kind).toBe("invalid");
    expect(parseReleaseFeed({ latest: 123 }).kind).toBe("invalid");
    expect(parseReleaseFeed({ latest: "v0.5.5" }).kind).toBe("invalid");
    expect(parseReleaseFeed({ latest: "0.5.5", schemaVersion: 0 }).kind).toBe("invalid");
    expect(parseReleaseFeed({ latest: "0.5.5", schemaVersion: 1.5 }).kind).toBe("invalid");
  });
});

describe("createUpdateChecker", () => {
  it("disables checks with zero fetches when GALLEY_UPDATE_CHECK opts out", async () => {
    for (const value of ["0", "off", "false", "no"]) {
      const fetchMock = vi.fn<typeof globalThis.fetch>();
      const checker = trackChecker(
        createUpdateChecker({
          env: { GALLEY_UPDATE_CHECK: value },
          currentVersion: "0.5.4",
          fetch: fetchMock,
          initialDelayMs: 5,
        })
      );

      expect(checker.snapshot()).toEqual({ enabled: false, current: "0.5.4", pinned: false });
      expect(await checker.checkNow()).toEqual({ enabled: false, current: "0.5.4", pinned: false });
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it("reports pinned accurately from FLY_IMAGE_REF", () => {
    const pinnedChecker = trackChecker(
      createUpdateChecker({
        env: { GALLEY_UPDATE_CHECK: "0", FLY_IMAGE_REF: "registry.example.com/custom/galley:1.0.0" },
        currentVersion: "0.5.4",
      })
    );
    const officialChecker = trackChecker(
      createUpdateChecker({
        env: { GALLEY_UPDATE_CHECK: "0", FLY_IMAGE_REF: `${IMAGE_REPOSITORY}:0.5.4` },
        currentVersion: "0.5.4",
      })
    );

    expect(pinnedChecker.snapshot().pinned).toBe(true);
    expect(officialChecker.snapshot().pinned).toBe(false);
  });

  it("records invalid feed URL error, logs once, and never fetches", async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>();
    const logs: string[] = [];
    const checker = trackChecker(
      createUpdateChecker({
        env: { GALLEY_UPDATE_FEED_URL: "http://example.com/releases.json" },
        currentVersion: "0.5.4",
        fetch: fetchMock,
        log: (line) => logs.push(line),
      })
    );

    const first = checker.snapshot();
    const second = await checker.checkNow();

    expect(first.enabled).toBe(true);
    if (first.enabled) {
      expect(first.error).toMatch(/https/);
      expect(first.checkedAt).toBeNull();
    }
    expect(second).toEqual(first);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logs).toHaveLength(1);
  });

  it("sends zero telemetry headers, caches manifest with ETag / 304, and updates checkedAt", async () => {
    const observed: Array<{ url: string | undefined; headers: IncomingMessage["headers"] }> = [];
    let nowMs = 1_700_000_000_000;

    const baseUrl = await startServer((req, res) => {
      observed.push({ url: req.url, headers: req.headers });
      if (req.headers["if-none-match"] === '"etag-055"') {
        res.writeHead(304);
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json", etag: '"etag-055"' });
      res.end(
        JSON.stringify({
          latest: "0.5.5",
          publishedAt: "2026-05-01T12:00:00Z",
          releaseUrl: "https://github.com/fictiontribe/galley/releases/tag/v0.5.5",
          schemaVersion: 4,
        })
      );
    });

    const checker = trackChecker(
      createUpdateChecker({
        env: {
          GALLEY_UPDATE_FEED_URL: `${baseUrl}/releases.json`,
          GALLEY_PUBLIC_URL: "https://secret-site.example.com",
        },
        currentVersion: "0.5.4",
        currentSchemaVersion: 3,
        now: () => nowMs,
        initialDelayMs: 60_000,
      })
    );

    const first = await checker.checkNow();

    expect(first).toEqual({
      enabled: true,
      current: "0.5.4",
      latest: "0.5.5",
      available: true,
      publishedAt: "2026-05-01T12:00:00Z",
      releaseUrl: "https://github.com/fictiontribe/galley/releases/tag/v0.5.5",
      schemaVersion: 4,
      schemaUpgrade: true,
      checkedAt: new Date(nowMs).toISOString(),
      pinned: false,
      error: null,
    });

    nowMs += UPDATE_MANUAL_COOLDOWN_MS;
    const second = await checker.checkNow();

    expect(observed).toHaveLength(2);
    expect(observed[0]!.url).toBe("/releases.json");
    expect(observed[0]!.headers["user-agent"]).toBe(UPDATE_USER_AGENT);
    expect(observed[0]!.headers.accept).toBe("application/json");
    expect(observed[0]!.headers["if-none-match"]).toBeUndefined();
    expect(observed[1]!.headers["if-none-match"]).toBe('"etag-055"');

    // Verify no version, site URL, or custom identifying headers leaked.
    for (const req of observed) {
      const joined = Object.entries(req.headers)
        .map(([k, v]) => `${k}:${String(v)}`)
        .join("\n");

      expect(joined).not.toContain("0.5.4");
      expect(joined).not.toContain("secret-site.example.com");
      expect(Object.keys(req.headers).filter((h) => h.startsWith("x-galley"))).toEqual([]);
    }

    expect(second).toEqual({
      ...first,
      checkedAt: new Date(nowMs).toISOString(),
    });
  });

  it("rejects 302 redirects via redirect: error against a real loopback HTTP server", async () => {
    let targetHits = 0;
    const baseUrl = await startServer((req, res) => {
      if (req.url === "/releases.json") {
        res.writeHead(302, { location: `${baseUrl}/redirected.json` });
        res.end();
        return;
      }
      targetHits += 1;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ latest: "9.9.9" }));
    });

    const checker = trackChecker(
      createUpdateChecker({
        env: { GALLEY_UPDATE_FEED_URL: `${baseUrl}/releases.json` },
        currentVersion: "0.5.4",
        initialDelayMs: 60_000,
      })
    );

    const status = await checker.checkNow();

    expect(targetHits).toBe(0);
    expect(status.enabled).toBe(true);
    if (status.enabled) {
      expect(status.latest).toBeNull();
      expect(status.available).toBe(false);
      expect(status.error).toBeTruthy();
      expect(status.checkedAt).not.toBeNull();
    }
  });

  it("rejects responses exceeding 64 KB both with Content-Length and with chunked encoding", async () => {
    const oversizedPayload = JSON.stringify({ latest: "0.5.5", padding: "x".repeat(UPDATE_MAX_BYTES + 1024) });
    const baseUrl = await startServer((req, res) => {
      if (req.url === "/with-length") {
        const buf = Buffer.from(oversizedPayload, "utf8");

        res.writeHead(200, { "content-type": "application/json", "content-length": String(buf.byteLength) });
        res.end(buf);
        return;
      }
      // Chunked response with no Content-Length header.
      res.writeHead(200, { "content-type": "application/json", "transfer-encoding": "chunked" });
      const chunkSize = 8 * 1024;

      for (let i = 0; i < oversizedPayload.length; i += chunkSize) {
        res.write(oversizedPayload.slice(i, i + chunkSize));
      }
      res.end();
    });

    for (const path of ["/with-length", "/chunked"]) {
      const checker = trackChecker(
        createUpdateChecker({
          env: { GALLEY_UPDATE_FEED_URL: `${baseUrl}${path}` },
          currentVersion: "0.5.4",
          initialDelayMs: 60_000,
        })
      );
      const status = await checker.checkNow();

      expect(status.enabled).toBe(true);
      if (status.enabled) {
        expect(status.latest).toBeNull();
        expect(status.error).toMatch(/exceeded/);
      }
    }
  });

  it("rate-limits manual checkNow() to once per cooldown window", async () => {
    let nowMs = 1_700_000_000_000;
    let calls = 0;
    const fetchMock: typeof globalThis.fetch = async () => {
      calls += 1;
      return new Response(JSON.stringify({ latest: calls === 1 ? "0.5.5" : "0.5.6" }), { status: 200 });
    };

    const checker = trackChecker(
      createUpdateChecker({
        env: { GALLEY_UPDATE_FEED_URL: "https://galley.fictiontribe.com/releases.json" },
        currentVersion: "0.5.4",
        fetch: fetchMock,
        now: () => nowMs,
        initialDelayMs: 60_000,
      })
    );

    const first = await checker.checkNow();

    expect(calls).toBe(1);
    expect(first.enabled && first.latest).toBe("0.5.5");

    // Still inside 60s cooldown: returns cached snapshot without fetching.
    nowMs += UPDATE_MANUAL_COOLDOWN_MS - 1;
    const skipped = await checker.checkNow();

    expect(calls).toBe(1);
    expect(skipped.enabled && skipped.latest).toBe("0.5.5");

    // Once cooldown elapses: fetches again.
    nowMs += 1;
    const refreshed = await checker.checkNow();

    expect(calls).toBe(2);
    expect(refreshed.enabled && refreshed.latest).toBe("0.5.6");
  });

  it("logs once per distinct error and logs again when the error changes or after recovery", async () => {
    let nowMs = 1_700_000_000_000;
    const responses: Array<() => Response> = [
      () => new Response("err", { status: 503 }),
      () => new Response("err", { status: 503 }),
      () => new Response("err", { status: 500 }),
      () => new Response(JSON.stringify({ latest: "0.5.5" }), { status: 200 }),
      () => new Response("err", { status: 500 }),
    ];
    let idx = 0;
    const logs: string[] = [];

    const checker = trackChecker(
      createUpdateChecker({
        env: { GALLEY_UPDATE_FEED_URL: "https://galley.fictiontribe.com/releases.json" },
        currentVersion: "0.5.4",
        fetch: async () => responses[idx++]!(),
        log: (line) => logs.push(line),
        now: () => nowMs,
        manualCooldownMs: 0,
        initialDelayMs: 60_000,
      })
    );

    await checker.checkNow(); // 503 -> logged
    await checker.checkNow(); // 503 again -> suppressed
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain("503");

    await checker.checkNow(); // 500 -> distinct error, logged
    expect(logs).toHaveLength(2);
    expect(logs[1]).toContain("500");

    const recovered = await checker.checkNow(); // 200 -> clears error and lastLoggedError

    expect(recovered.enabled && recovered.error).toBeNull();
    expect(logs).toHaveLength(2);

    await checker.checkNow(); // 500 after recovery -> logged again
    expect(logs).toHaveLength(3);
    expect(logs[2]).toContain("500");
  });

  it("sets schemaUpgrade only when an update is available and its schemaVersion exceeds current", async () => {
    const cases = [
      { current: "0.5.4", latest: "0.5.5", schemaVersion: 4, currentSchema: 3, expectedAvailable: true, expectedUpgrade: true },
      { current: "0.5.4", latest: "0.5.5", schemaVersion: 3, currentSchema: 3, expectedAvailable: true, expectedUpgrade: false },
      { current: "0.5.4", latest: "0.5.5", schemaVersion: null, currentSchema: 3, expectedAvailable: true, expectedUpgrade: false },
      { current: "0.5.5", latest: "0.5.5", schemaVersion: 5, currentSchema: 3, expectedAvailable: false, expectedUpgrade: false },
      { current: "0.5.6", latest: "0.5.5", schemaVersion: 5, currentSchema: 3, expectedAvailable: false, expectedUpgrade: false },
    ];

    for (const c of cases) {
      const checker = trackChecker(
        createUpdateChecker({
          env: { GALLEY_UPDATE_FEED_URL: "https://galley.fictiontribe.com/releases.json" },
          currentVersion: c.current,
          currentSchemaVersion: c.currentSchema,
          fetch: async () => new Response(JSON.stringify({ latest: c.latest, schemaVersion: c.schemaVersion }), { status: 200 }),
          initialDelayMs: 60_000,
        })
      );
      const status = await checker.checkNow();

      expect(status.enabled).toBe(true);
      if (status.enabled) {
        expect(status.available).toBe(c.expectedAvailable);
        expect(status.schemaUpgrade).toBe(c.expectedUpgrade);
      }
    }
  });

  it("dispose() cancels scheduled polling and aborts an in-flight fetch cleanly", async () => {
    let aborted = false;
    let startedResolve!: () => void;
    const started = new Promise<void>((resolve) => {
      startedResolve = resolve;
    });
    const logs: string[] = [];

    const fetchMock: typeof globalThis.fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        startedResolve();
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new DOMException("Aborted", "AbortError"));
        });
      });

    const checker = trackChecker(
      createUpdateChecker({
        env: { GALLEY_UPDATE_FEED_URL: "https://galley.fictiontribe.com/releases.json" },
        currentVersion: "0.5.4",
        fetch: fetchMock,
        log: (line) => logs.push(line),
        initialDelayMs: 50,
      })
    );

    const pending = checker.checkNow();

    await started;
    checker.dispose();
    const result = await pending;

    expect(aborted).toBe(true);
    expect(logs).toEqual([]);
    expect(result.enabled && result.error).toBeNull();
  });

  it("deduplicates concurrent checkNow() calls and preserves previous manifest on ignored prerelease feed", async () => {
    let calls = 0;
    const fetchMock: typeof globalThis.fetch = async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (calls === 1) {
        return new Response(JSON.stringify({ latest: "0.5.5" }), { status: 200 });
      }
      return new Response(JSON.stringify({ latest: "0.6.0-rc.1" }), { status: 200 });
    };

    const checker = trackChecker(
      createUpdateChecker({
        env: { GALLEY_UPDATE_FEED_URL: "https://galley.fictiontribe.com/releases.json" },
        currentVersion: "0.5.4",
        fetch: fetchMock,
        manualCooldownMs: 0,
        initialDelayMs: 60_000,
      })
    );

    const [a, b] = await Promise.all([checker.checkNow(), checker.checkNow()]);

    expect(calls).toBe(1);
    expect(a).toEqual(b);
    expect(a.enabled && a.latest).toBe("0.5.5");

    const afterPrerelease = await checker.checkNow();

    expect(calls).toBe(2);
    expect(afterPrerelease.enabled).toBe(true);
    if (afterPrerelease.enabled) {
      expect(afterPrerelease.latest).toBe("0.5.5");
      expect(afterPrerelease.available).toBe(true);
      expect(afterPrerelease.error).toBeNull();
    }
  });

  it("handles fetch timeouts cleanly without throwing", async () => {
    const fetchMock: typeof globalThis.fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });

    const checker = trackChecker(
      createUpdateChecker({
        env: { GALLEY_UPDATE_FEED_URL: "https://galley.fictiontribe.com/releases.json" },
        currentVersion: "0.5.4",
        fetch: fetchMock,
        timeoutMs: 15,
        initialDelayMs: 60_000,
      })
    );

    const status = await checker.checkNow();

    expect(status.enabled).toBe(true);
    if (status.enabled) {
      expect(status.error).toBe("Update check timed out.");
      expect(status.checkedAt).not.toBeNull();
    }
  });

  it("runs background polling after initialDelayMs and reschedules until dispose()", async () => {
    let calls = 0;
    let secondCallResolve!: () => void;
    const secondCall = new Promise<void>((resolve) => {
      secondCallResolve = resolve;
    });

    const checker = trackChecker(
      createUpdateChecker({
        env: { GALLEY_UPDATE_CHECK: "1", GALLEY_UPDATE_FEED_URL: "https://galley.fictiontribe.com/releases.json" },
        currentVersion: "0.5.4",
        fetch: async () => {
          calls += 1;
          if (calls === 2) secondCallResolve();
          return new Response(JSON.stringify({ latest: "0.5.5" }), { status: 200 });
        },
        initialDelayMs: 10,
        intervalMs: 20,
        random: () => 0.5,
      })
    );

    await secondCall;
    checker.dispose();
    const countAtDispose = calls;

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(calls).toBe(countAtDispose);
  });

  it("resets a pending initial poll when checkNow() runs first", async () => {
    let calls = 0;

    const checker = trackChecker(
      createUpdateChecker({
        env: { GALLEY_UPDATE_CHECK: "1", GALLEY_UPDATE_FEED_URL: "https://galley.fictiontribe.com/releases.json" },
        currentVersion: "0.5.4",
        fetch: async () => {
          calls += 1;
          return new Response(JSON.stringify({ latest: "0.5.5" }), { status: 200 });
        },
        initialDelayMs: 25,
        intervalMs: 60_000,
      })
    );

    await checker.checkNow();
    expect(calls).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(calls).toBe(1);
  });

  it("reads GALLEY_UPDATE_CHECK as off, manual (the default) or automatic", () => {
    expect(updateCheckMode({})).toBe("manual");
    expect(updateCheckMode({ GALLEY_UPDATE_CHECK: "" })).toBe("manual");
    expect(updateCheckMode({ GALLEY_UPDATE_CHECK: "maybe" })).toBe("manual");
    for (const value of ["1", "true", "YES", " on "]) expect(updateCheckMode({ GALLEY_UPDATE_CHECK: value }), value).toBe("automatic");
    for (const value of ["0", "false", "No", "off"]) expect(updateCheckMode({ GALLEY_UPDATE_CHECK: value }), value).toBe("off");
  });

  it("by default never reads the feed on its own: only when an owner checks, and that starts no polling", async () => {
    const urls: string[] = [];

    const checker = trackChecker(
      createUpdateChecker({
        env: {},
        currentVersion: "0.5.4",
        fetch: async (input) => {
          urls.push(String(input));
          return new Response(JSON.stringify({ latest: "0.5.5" }), { status: 200 });
        },
        initialDelayMs: 5,
        intervalMs: 10,
        random: () => 0.5,
      })
    );

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(urls).toEqual([]);
    expect(checker.snapshot()).toMatchObject({ enabled: true, latest: null, checkedAt: null });

    const checked = await checker.checkNow();

    expect(checked).toMatchObject({ enabled: true, latest: "0.5.5", available: true });
    expect(urls).toEqual(["https://galleycms.com/releases.json"]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(urls).toHaveLength(1);
  });

  it("protects POST /api/install/updates/check at manage access level", () => {
    expect(ROUTE_ACCESS["POST /api/install/updates/check"]).toBe("manage");
  });
});
