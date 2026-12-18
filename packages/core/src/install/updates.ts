/**
 * Pull-based release update checker for hosted installs.
 *
 * Nothing phones home (GOVERNANCE.md): by default the feed is read only when
 * an owner presses Check now. An operator who sets GALLEY_UPDATE_CHECK=1 has
 * it read every six hours as well, and GALLEY_UPDATE_CHECK=0 turns it off.
 * It fetches a static release feed (or GitHub Releases latest endpoint) with
 * zero telemetry, caches the parsed manifest using ETag / If-None-Match, and
 * rate-limits the manual check. Image references
 * are always constructed from `IMAGE_REPOSITORY` and a validated semver —
 * never read from the feed.
 */
import { z } from "zod";
import { IMAGE_REPOSITORY, VERSION } from "../brand";
import { IMAGE_REFERENCE } from "../hosting/recipe";
import { INSTALL_SCHEMA_VERSION, type InstallUpdateInfo } from "./types";

/** The website's own feed (apps/site/src/pages/releases.json.ts). Not SITE_URL: that still names the old host, which redirects, and the check follows no redirect. */
export const DEFAULT_UPDATE_FEED_URL = "https://galleycms.com/releases.json";
export const UPDATE_POLL_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const UPDATE_POLL_JITTER = 0.15;
export const UPDATE_MANUAL_COOLDOWN_MS = 60_000;
export const UPDATE_FETCH_TIMEOUT_MS = 10_000;
export const UPDATE_MAX_BYTES = 64 * 1024;
export const UPDATE_USER_AGENT = "galley-update-check";

const DEFAULT_INITIAL_DELAY_MS = 5_000;
const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;
const PRERELEASE_PATTERN = /^\d+\.\d+\.\d+-.+$/;
const DISABLED_PATTERN = /^(0|false|no|off)$/i;
const AUTOMATIC_PATTERN = /^(1|true|yes|on)$/i;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

export interface Semver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly raw: string;
}

export interface ReleaseManifest {
  version: string;
  publishedAt: string | null;
  releaseUrl: string | null;
  schemaVersion: number | null;
}

export type ParsedFeed =
  | { kind: "release"; manifest: ReleaseManifest }
  | { kind: "ignored" }
  | { kind: "invalid"; reason: string };

export interface UpdateCheckerOptions {
  env?: NodeJS.ProcessEnv;
  currentVersion?: string;
  currentSchemaVersion?: number;
  fetch?: typeof globalThis.fetch;
  log?: (line: string) => void;
  now?: () => number;
  random?: () => number;
  intervalMs?: number;
  initialDelayMs?: number;
  manualCooldownMs?: number;
  timeoutMs?: number;
  maxBytes?: number;
}

export interface UpdateChecker {
  snapshot(): InstallUpdateInfo;
  checkNow(): Promise<InstallUpdateInfo>;
  dispose(): void;
}

const staticFeedSchema = z.object({
  latest: z.string(),
  publishedAt: z.string().nullish(),
  releaseUrl: z.string().nullish(),
  schemaVersion: z.number().int().positive().nullish(),
});

const githubReleaseSchema = z.object({
  tag_name: z.string(),
  published_at: z.string().nullish(),
  html_url: z.string().nullish(),
  draft: z.boolean().optional(),
  prerelease: z.boolean().optional(),
});

/** Parse a strict stable `major.minor.patch` version. Rejects prereleases, build metadata, leading `v`, and unsafe integers. */
export function parseSemver(raw: string): Semver | null {
  const match = SEMVER_PATTERN.exec(raw);

  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);

  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) return null;
  return { major, minor, patch, raw };
}

export function compareSemver(a: Semver, b: Semver): -1 | 0 | 1 {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  return 0;
}

/** True iff both versions parse as strict stable semvers and `candidate` is strictly newer than `current`. */
export function isNewerVersion(candidate: string, current: string): boolean {
  const parsedCandidate = parseSemver(candidate);
  const parsedCurrent = parseSemver(current);

  if (!parsedCandidate || !parsedCurrent) return false;
  return compareSemver(parsedCandidate, parsedCurrent) > 0;
}

/** Build an official container image reference from a validated stable version; never accepts a feed-supplied image string. */
export function releaseImageRef(version: string): string {
  const parsed = parseSemver(version);

  if (!parsed) throw new Error(`Invalid release version: ${version}`);
  const ref = `${IMAGE_REPOSITORY}:${parsed.raw}`;

  if (!IMAGE_REFERENCE.test(ref)) throw new Error(`Invalid release image reference: ${ref}`);
  return ref;
}

/**
 * GALLEY_UPDATE_CHECK: "manual" (unset, the default) reads the feed only when an owner presses Check now, "automatic" (`1`)
 * every six hours as well, "off" (`0`) never, and hides the update status.
 */
export type UpdateCheckMode = "off" | "manual" | "automatic";

export function updateCheckMode(env: NodeJS.ProcessEnv = process.env): UpdateCheckMode {
  const value = env.GALLEY_UPDATE_CHECK?.trim();

  if (value && DISABLED_PATTERN.test(value)) return "off";
  if (value && AUTOMATIC_PATTERN.test(value)) return "automatic";
  return "manual";
}

export function isUpdateCheckDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return updateCheckMode(env) === "off";
}

export function isCustomImagePinned(env: NodeJS.ProcessEnv = process.env): boolean {
  const ref = env.FLY_IMAGE_REF?.trim();

  if (!ref) return false;
  return !ref.startsWith(`${IMAGE_REPOSITORY}:`);
}

/** Require `https:` (or loopback `http:` for local testing) with no embedded credentials. */
export function validateFeedUrl(raw: string): URL {
  let url: URL;

  try {
    url = new URL(raw);
  } catch {
    throw new Error("Invalid update feed URL.");
  }
  if (url.username || url.password) {
    throw new Error("Update feed URL must not include credentials.");
  }
  if (url.protocol === "https:") return url;
  if (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) return url;
  throw new Error("Update feed URL must use https (or loopback http).");
}

function sanitizeDate(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();

  if (!trimmed || Number.isNaN(Date.parse(trimmed))) return null;
  return trimmed;
}

function sanitizeReleaseUrl(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);

    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parse either the static `releases.json` format or the GitHub Releases latest API response. */
export function parseReleaseFeed(raw: unknown): ParsedFeed {
  if (!isPlainRecord(raw)) {
    return { kind: "invalid", reason: "Release feed response must be a JSON object." };
  }

  if ("latest" in raw) {
    const parsed = staticFeedSchema.safeParse(raw);

    if (!parsed.success) {
      return { kind: "invalid", reason: "Release feed does not match the expected schema." };
    }
    if (PRERELEASE_PATTERN.test(parsed.data.latest)) {
      return { kind: "ignored" };
    }
    const semver = parseSemver(parsed.data.latest);

    if (!semver) {
      return { kind: "invalid", reason: "Release feed contains an invalid version." };
    }
    return {
      kind: "release",
      manifest: {
        version: semver.raw,
        publishedAt: sanitizeDate(parsed.data.publishedAt),
        releaseUrl: sanitizeReleaseUrl(parsed.data.releaseUrl),
        schemaVersion: parsed.data.schemaVersion ?? null,
      },
    };
  }

  if ("tag_name" in raw) {
    const parsed = githubReleaseSchema.safeParse(raw);

    if (!parsed.success) {
      return { kind: "invalid", reason: "GitHub release response does not match the expected schema." };
    }
    if (parsed.data.draft === true || parsed.data.prerelease === true) {
      return { kind: "ignored" };
    }
    const stripped = parsed.data.tag_name.startsWith("v") ? parsed.data.tag_name.slice(1) : parsed.data.tag_name;

    if (PRERELEASE_PATTERN.test(stripped)) {
      return { kind: "ignored" };
    }
    const semver = parseSemver(stripped);

    if (!semver) {
      return { kind: "invalid", reason: "GitHub release tag is not a valid version." };
    }
    return {
      kind: "release",
      manifest: {
        version: semver.raw,
        publishedAt: sanitizeDate(parsed.data.published_at),
        releaseUrl: sanitizeReleaseUrl(parsed.data.html_url),
        schemaVersion: null,
      },
    };
  }

  return { kind: "invalid", reason: "Unrecognized release feed format." };
}

/** Enforce `maxBytes` on both declared Content-Length and streamed chunks so chunked responses cannot bypass the cap. */
async function readResponseTextWithLimit(response: Response, maxBytes: number): Promise<string> {
  const contentLength = response.headers.get("content-length");

  if (contentLength !== null) {
    const declared = Number(contentLength);

    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`Release feed response exceeded ${maxBytes} bytes.`);
    }
  }

  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    try {
      for (;;) {
        const { done, value } = await reader.read();

        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new Error(`Release feed response exceeded ${maxBytes} bytes.`);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    const combined = new Uint8Array(total);
    let offset = 0;

    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(combined);
  }

  const buffer = await response.arrayBuffer();

  if (buffer.byteLength > maxBytes) {
    throw new Error(`Release feed response exceeded ${maxBytes} bytes.`);
  }
  return new TextDecoder().decode(buffer);
}

function formatFetchError(err: unknown, timedOut: boolean): string {
  if (timedOut) return "Update check timed out.";
  if (err instanceof Error) {
    const cause = "cause" in err && err.cause instanceof Error ? err.cause.message : null;

    if (cause && err.message === "fetch failed") {
      return `Update check failed: ${cause}`;
    }
    return err.message || "Update check failed.";
  }
  return "Update check failed.";
}

export function createUpdateChecker(options: UpdateCheckerOptions = {}): UpdateChecker {
  const env = options.env ?? process.env;
  const currentVersion = options.currentVersion ?? VERSION;
  const currentSchemaVersion = options.currentSchemaVersion ?? INSTALL_SCHEMA_VERSION;
  const fetchFn = options.fetch ?? globalThis.fetch;
  const log = options.log;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const intervalMs = options.intervalMs ?? UPDATE_POLL_INTERVAL_MS;
  const initialDelayMs = options.initialDelayMs ?? DEFAULT_INITIAL_DELAY_MS;
  const manualCooldownMs = options.manualCooldownMs ?? UPDATE_MANUAL_COOLDOWN_MS;
  const timeoutMs = options.timeoutMs ?? UPDATE_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? UPDATE_MAX_BYTES;
  const pinned = isCustomImagePinned(env);
  const mode = updateCheckMode(env);

  if (mode === "off") {
    const disabledSnapshot = (): InstallUpdateInfo => ({
      enabled: false,
      current: currentVersion,
      pinned,
    });

    return {
      snapshot: disabledSnapshot,
      checkNow: async () => disabledSnapshot(),
      dispose: () => undefined,
    };
  }

  const rawFeedUrl = env.GALLEY_UPDATE_FEED_URL?.trim() || DEFAULT_UPDATE_FEED_URL;
  let feedUrl: URL;

  try {
    feedUrl = validateFeedUrl(rawFeedUrl);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid update feed URL.";

    log?.(`[updates] ${message}`);
    const invalidSnapshot = (): InstallUpdateInfo => ({
      enabled: true,
      current: currentVersion,
      latest: null,
      available: false,
      publishedAt: null,
      releaseUrl: null,
      schemaVersion: null,
      schemaUpgrade: false,
      checkedAt: null,
      pinned,
      error: message,
    });

    return {
      snapshot: invalidSnapshot,
      checkNow: async () => invalidSnapshot(),
      dispose: () => undefined,
    };
  }

  let manifest: ReleaseManifest | null = null;
  let etag: string | null = null;
  let checkedAt: string | null = null;
  let error: string | null = null;
  let lastLoggedError: string | null = null;
  let lastManualCheckMs: number | null = null;
  let inFlight: Promise<InstallUpdateInfo> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  const disposeController = new AbortController();

  function snapshot(): InstallUpdateInfo {
    const latest = manifest?.version ?? null;
    const available = latest !== null && isNewerVersion(latest, currentVersion);
    const schemaVersion = manifest?.schemaVersion ?? null;
    const schemaUpgrade = available && schemaVersion !== null && schemaVersion > currentSchemaVersion;

    return {
      enabled: true,
      current: currentVersion,
      latest,
      available,
      publishedAt: manifest?.publishedAt ?? null,
      releaseUrl: manifest?.releaseUrl ?? null,
      schemaVersion,
      schemaUpgrade,
      checkedAt,
      pinned,
      error,
    };
  }

  function recordError(message: string): void {
    error = message;
    checkedAt = new Date(now()).toISOString();
    if (lastLoggedError !== message) {
      lastLoggedError = message;
      log?.(`[updates] ${message}`);
    }
  }

  function runFetch(): Promise<InstallUpdateInfo> {
    if (inFlight) return inFlight;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }

    const promise = (async (): Promise<InstallUpdateInfo> => {
      if (disposed) return snapshot();

      const requestController = new AbortController();
      let timedOut = false;
      const onDispose = () => requestController.abort();

      disposeController.signal.addEventListener("abort", onDispose, { once: true });
      const timeoutHandle = setTimeout(() => {
        timedOut = true;
        requestController.abort();
      }, timeoutMs);

      timeoutHandle.unref?.();

      try {
        const headers: Record<string, string> = {
          "user-agent": UPDATE_USER_AGENT,
          accept: "application/json",
          ...(etag !== null ? { "if-none-match": etag } : {}),
        };
        const response = await fetchFn(feedUrl.toString(), {
          method: "GET",
          headers,
          redirect: "error",
          signal: requestController.signal,
        });

        if (disposed) {
          await response.body?.cancel().catch(() => undefined);
          return snapshot();
        }

        if (response.status === 304) {
          await response.body?.cancel().catch(() => undefined);
          etag = response.headers.get("etag") ?? etag;
          checkedAt = new Date(now()).toISOString();
          error = null;
          lastLoggedError = null;
          return snapshot();
        }

        if (response.status !== 200) {
          await response.body?.cancel().catch(() => undefined);
          recordError(`Release feed returned HTTP ${response.status}.`);
          return snapshot();
        }

        const text = await readResponseTextWithLimit(response, maxBytes);

        if (disposed) return snapshot();

        let parsedJson: unknown;

        try {
          parsedJson = JSON.parse(text);
        } catch {
          recordError("Release feed did not return valid JSON.");
          return snapshot();
        }

        const parsed = parseReleaseFeed(parsedJson);

        switch (parsed.kind) {
          case "release": {
            etag = response.headers.get("etag");
            manifest = parsed.manifest;
            checkedAt = new Date(now()).toISOString();
            error = null;
            lastLoggedError = null;
            return snapshot();
          }
          case "ignored": {
            etag = response.headers.get("etag");
            checkedAt = new Date(now()).toISOString();
            error = null;
            lastLoggedError = null;
            return snapshot();
          }
          case "invalid": {
            recordError(parsed.reason);
            return snapshot();
          }
          default: {
            const _exhaustive: never = parsed;

            return _exhaustive;
          }
        }
      } catch (err) {
        if (disposed) return snapshot();
        recordError(formatFetchError(err, timedOut));
        return snapshot();
      } finally {
        clearTimeout(timeoutHandle);
        disposeController.signal.removeEventListener("abort", onDispose);
      }
    })();

    inFlight = promise.finally(() => {
      inFlight = null;
      if (!disposed && mode === "automatic") schedulePoll(nextPollDelayMs());
    });
    return inFlight;
  }

  function nextPollDelayMs(): number {
    const unit = Math.min(1, Math.max(0, random()));
    const factor = 1 - UPDATE_POLL_JITTER + unit * 2 * UPDATE_POLL_JITTER;

    return Math.max(0, Math.round(intervalMs * factor));
  }

  function schedulePoll(delayMs: number): void {
    if (disposed) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (disposed) return;
      void runFetch();
    }, delayMs);
    timer.unref?.();
  }

  // Only an operator who asked for it (GALLEY_UPDATE_CHECK=1) has the server look on its own.
  if (mode === "automatic") schedulePoll(initialDelayMs);

  return {
    snapshot,
    async checkNow() {
      if (disposed) return snapshot();
      if (inFlight) return inFlight;
      const currentMs = now();

      if (lastManualCheckMs !== null && currentMs - lastManualCheckMs < manualCooldownMs) {
        return snapshot();
      }
      lastManualCheckMs = currentMs;
      return runFetch();
    },
    dispose() {
      disposed = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      disposeController.abort();
    },
  };
}
