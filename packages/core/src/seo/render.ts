/**
 * Where rendered pages come from, without side effects: the running preview
 * (through its proxy, which reflects the working tree) or, failing that, the
 * last build's output folder. The audit never starts a preview or runs a
 * build to get them; when neither exists the rendered checks are skipped and
 * the report says so.
 */
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { glob } from "tinyglobby";
import { OVERLAY_SCRIPT_PATH } from "../api";
import { say, type Said } from "../messages/said";
import { stripBase } from "./html";
import type { SiteModel, SiteService } from "../types";
import { normalizeRepoPath, shownWhereTheyAre } from "../workspace/paths";
import { mayBeShown } from "../workspace/policy";

export interface Fetched {
  status: number;
  body: string;
  type: string;
  /** The address it ended at, after redirects. */
  finalPath: string;
}

export interface RenderSource {
  kind: "preview" | "build";
  /** The site's base path ("" or "/docs"). Every address the source takes and gives is without it. */
  base: string;
  /** What was read, as a phrase for a sentence: "the running preview (your unpublished changes included)". */
  detail: Said;
  stale: boolean;
  /** Every page address the source knows of (the build's HTML files); null when it can't list them (the preview). */
  pages(): Promise<string[] | null>;
  /**
   * A page as the site serves it; null when it didn't answer. `patient`
   * waits longer and asks again rather than reusing an earlier failure: a
   * preview compiles each page the first time it is asked for.
   */
  get(urlPath: string, options?: { patient?: boolean }): Promise<Fetched | null>;
  /** Bytes of a file the site serves (images), when it can be read. */
  size(urlPath: string): Promise<number | null>;
}

const FETCH_TIMEOUT_MS = 6_000;
/** A dev server's first request can wait on its dependency pass and first compile; well past the usual timeout. */
const PATIENT_TIMEOUT_MS = 30_000;

function ago(ms: number): Said {
  const minutes = Math.round(ms / 60_000);
  const hours = Math.round(minutes / 60);
  const [unit, count] = minutes < 2 ? (["now", 0] as const) : minutes < 90 ? (["minutes", minutes] as const) : hours < 36 ? (["hours", hours] as const) : (["days", Math.round(hours / 24)] as const);

  // i18n: Search & AI, how old the site's last build is, inside “the last build ({age})”. {count} is a number of minutes, hours or days.
  return say({ id: "zf0bwfzp", defaultMessage: "{unit, select, now {just now} minutes {{count, plural, other {# minutes old}}} hours {{count, plural, other {# hours old}}} other {{count, plural, other {# days old}}}}" }, { unit, count });
}

/** The overlay script the preview proxy injects isn't part of the site. */
function stripOverlay(html: string): string {
  return html.replace(new RegExp(`<script[^>]*${OVERLAY_SCRIPT_PATH.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}[^>]*>\\s*</script>`, "g"), "");
}

const MAX_PREVIEW_REDIRECTS = 5;

function previewSource(origin: string, base: string): RenderSource {
  const expectedOrigin = new URL(origin).origin;
  const cache = new Map<string, Promise<Fetched | null>>();

  async function fetchSameOrigin(
    urlPath: string,
    init: { method?: "GET" | "HEAD"; timeout: number; headers?: Record<string, string> }
  ): Promise<{ response: Response; finalUrl: URL } | null> {
    let current: URL;

    try {
      current = new URL(`${base}${urlPath}`, origin);
    } catch {
      return null;
    }
    if (current.origin !== expectedOrigin) return null;
    for (let hop = 0; hop <= MAX_PREVIEW_REDIRECTS; hop += 1) {
      const response = await fetch(current, {
        method: init.method ?? "GET",
        signal: AbortSignal.timeout(init.timeout),
        redirect: "manual",
        ...(init.headers ? { headers: init.headers } : {}),
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");

        if (!location) return { response, finalUrl: current };
        if (hop >= MAX_PREVIEW_REDIRECTS) return null;
        let next: URL;

        try {
          next = new URL(location, current);
        } catch {
          return null;
        }
        if (next.origin !== expectedOrigin) return null;
        current = next;
        continue;
      }
      return { response, finalUrl: current };
    }
    return null;
  }

  async function get(input: string, options: { patient?: boolean } = {}): Promise<Fetched | null> {
    const urlPath = stripBase(input, base);
    let hit = cache.get(urlPath);

    if (hit && options.patient) {
      const earlier = await hit;

      // A page that didn't answer (or failed while compiling) is asked again; one that answered is kept.
      if (!earlier || earlier.status >= 500) hit = undefined;
    }
    if (!hit) {
      const timeout = options.patient ? PATIENT_TIMEOUT_MS : FETCH_TIMEOUT_MS;

      hit = (async () => {
        try {
          const fetched = await fetchSameOrigin(urlPath, { timeout, headers: { accept: "text/html,text/plain,*/*" } });

          if (!fetched) return null;
          const { response, finalUrl } = fetched;
          const type = response.headers.get("content-type") ?? "";
          const body = /text|xml|json|markdown/.test(type) ? await response.text() : "";

          return { status: response.status, body: /html/.test(type) ? stripOverlay(body) : body, type, finalPath: stripBase(finalUrl.pathname, base) };
        } catch {
          return null;
        }
      })();
      cache.set(urlPath, hit);
    }
    return hit;
  }
  return {
    kind: "preview",
    base,
    // i18n: Search & AI, what the checks of the rendered pages read, inside a sentence such as “Rendered checks used {source}.”
    detail: say({ id: "w35le9xt", defaultMessage: "the running preview (your unpublished changes included)" }),
    stale: false,
    pages: async () => null,
    get,
    async size(urlPath) {
      try {
        const fetched = await fetchSameOrigin(stripBase(urlPath, base), { method: "HEAD", timeout: FETCH_TIMEOUT_MS });

        if (!fetched) return null;
        const { response } = fetched;
        const length = Number(response.headers.get("content-length"));

        return response.ok && Number.isFinite(length) && length > 0 ? length : null;
      } catch {
        return null;
      }
    },
  };
}

const TYPES: Record<string, string> = { html: "text/html", xml: "application/xml", txt: "text/plain", md: "text/markdown", json: "application/json" };

/**
 * A build's output folder holds the site without its base path: a page
 * served at /docs/about/ is dist/about/index.html. Addresses read from the
 * pages (links, twins, canonicals) carry the base, so it is taken off first.
 */
function buildSource(dir: string, builtAt: number, newestContent: number, base: string): RenderSource {
  // What is read out of the folder is shown, and which file is read is a page's to say (the address asked for, the
  // markdown version a page names): never a secrets file or one of the version history's own that sits in it.
  const fileFor = (urlPath: string): string[] => candidatesFor(urlPath).filter((candidate) => mayBeShown(candidate));
  const candidatesFor = (urlPath: string): string[] => {
    let path = stripBase(urlPath.split(/[?#]/)[0] ?? "/", base);

    try {
      path = decodeURI(path);
    } catch {
      // Keep it as written.
    }
    if (path.split("/").includes("..")) return [];
    const rel = path.replace(/^\/+/, "");

    if (rel === "") return ["index.html"];
    if (path.endsWith("/")) return [`${rel}index.html`];
    if (/\.[a-z0-9]+$/i.test(rel)) return [rel];
    return [`${rel}/index.html`, `${rel}.html`];
  };
  const stale = newestContent > builtAt + 1000;
  // Resolve every page before it is read, like every other exit: a page that is a link, or lies under one, is this
  // build's only where its real place is inside the output folder and may be shown — never a link out of it, a
  // secrets file, or the version history's own. The string check the read used before followed such a link.
  const shown = shownWhereTheyAre(dir);

  return {
    kind: "build",
    base,
    // i18n: Search & AI, what the checks of the rendered pages read, inside a sentence such as “Rendered checks used {source}.” {age} is how old the build is, such as “2 hours old” or “just now”; {stale} is yes when the content changed after it.
    detail: say({ id: "zpoen8eh", defaultMessage: "{stale, select, yes {the last build ({age}; content has changed since)} other {the last build ({age})}}" }, { age: ago(Date.now() - builtAt), stale: stale ? "yes" : "no" }),
    stale,
    async pages() {
      const files = await glob("**/*.html", { cwd: dir, onlyFiles: true });

      return files
        .filter((file) => shown(file))
        .map((file) => (file === "index.html" ? "/" : file.endsWith("/index.html") ? `/${file.slice(0, -"index.html".length)}` : `/${file.replace(/\.html$/, "")}`));
    },
    async get(urlPath) {
      for (const candidate of fileFor(urlPath)) {
        if (!shown(candidate)) continue;
        try {
          const body = await readFile(join(dir, ...candidate.split("/")), "utf8");
          const ext = candidate.split(".").pop()?.toLowerCase() ?? "";

          return { status: 200, body, type: (Object.hasOwn(TYPES, ext) ? TYPES[ext] : undefined) ?? "application/octet-stream", finalPath: stripBase(urlPath, base) };
        } catch {
          // Try the next shape.
        }
      }
      return { status: 404, body: "", type: "", finalPath: stripBase(urlPath, base) };
    },
    async size(urlPath) {
      const [candidate] = fileFor(urlPath);

      if (!candidate || !shown(candidate)) return null;
      const info = await stat(join(dir, ...candidate.split("/"))).catch(() => null);

      return info?.isFile() ? info.size : null;
    },
  };
}

const CONFIGS = ["astro.config.ts", "astro.config.mjs", "astro.config.js", "astro.config.mts"];

/** A base path the site's own config states (`base: "/docs"`), or "". */
async function configBase(site: SiteService): Promise<string> {
  for (const name of CONFIGS) {
    const text = (await site.readFile(name).catch(() => null))?.content;
    const base = text ? /\bbase\s*:\s*["'](\/[^"']*)["']/.exec(text)?.[1] : undefined;

    if (base) return base.replace(/\/+$/, "");
    if (text) return "";
  }
  return "";
}

/**
 * The base path a build was made with, from its home page: a base given on
 * the command line (`astro build --base /repo`) is in no config file, but the
 * page's own addresses carry it — its markdown version (/repo/index.md),
 * its preferred address, or its bundled files (/repo/_astro/…).
 */
export function baseFromHome(html: string): string {
  const twin = /<link[^>]*type=["']text\/markdown["'][^>]*href=["'](\/[^"']*?)\/index\.md["']|<link[^>]*href=["'](\/[^"']*?)\/index\.md["'][^>]*type=["']text\/markdown["']/i.exec(html);

  if (twin) return twin[1] ?? twin[2] ?? "";
  const asset = /(?:src|href)=["'](\/[^"'\s]+?)\/_astro\//i.exec(html);

  if (asset) return asset[1]!;
  const canonical = /<link[^>]*rel=["']canonical["'][^>]*href=["']https?:\/\/[^/"']+(\/[^"']*)["']/i.exec(html)?.[1];

  return canonical && canonical !== "/" ? canonical.replace(/\/+$/, "") : "";
}

/** The preview when it is running, else the build output when there is one, else null. Never starts anything. */
export async function findRenderSource(site: SiteService, model: SiteModel, newestContent: number): Promise<RenderSource | null> {
  const status = site.preview().status();

  if (status.state === "ready" && status.url) return previewSource(status.url, await configBase(site));
  // What is read from here is shown. The folder is one inside the site that a build writes: never the site itself
  // (every file of the site would be a page of it), the version history's own, or one that holds secrets.
  if (!model.build?.outDir) return null;
  let dir: string;

  try {
    const inside = normalizeRepoPath(model.build.outDir);

    if (inside === "" || !mayBeShown(inside)) return null;
    dir = site.resolvePath(inside);
  } catch {
    return null;
  }
  if (!existsSync(join(dir, "index.html"))) return null;
  const info = await stat(join(dir, "index.html")).catch(() => null);

  if (!info) return null;
  const stated = await configBase(site);
  const home = stated ? "" : await readFile(join(dir, "index.html"), "utf8").catch(() => "");

  return buildSource(dir, info.mtimeMs, newestContent, stated || baseFromHome(home));
}
