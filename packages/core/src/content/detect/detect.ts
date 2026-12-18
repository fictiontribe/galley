/**
 * detectSite: everything Galley can learn about a site by reading it —
 * framework, package manager, commands, media folders, deployed URLs and
 * content collections with inferred fields.
 *
 * Framework knowledge lives in adapters (`src/adapters/`, or the site's own,
 * loaded by loadSiteModel). This file is the engine around them: it lets
 * every adapter's `detect` bid, runs the winner's hooks, and fills in
 * whatever the adapter left out — package manager, commands from
 * package.json, media folders, conventional collection discovery, field
 * inference, notes. Detection never throws because a file looked unusual or
 * an adapter misbehaved; what could not be read becomes a note.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename } from "node:path";

import { PRODUCT } from "../../brand";
import { createAdapterContext, createShared, readPackageJson, setContextConventions } from "../../adapter/context";
import { adapterSkipped, validateAdapter } from "../../adapter/load";
import type { AdapterContext, AdapterConventions, AdapterMatch, CollectionDraft, GalleyAdapter, PackageJsonLike } from "../../adapter/types";
import { BUILTIN_ADAPTERS, GENERIC_ID, genericAdapter } from "../../adapters/index";
import type { Collection, EntryFormat, Field, FrameworkInfo, MediaConfig, PackageManager, SiteModel } from "../../types";
import { formatForPath } from "../document/parse";
import { absolute } from "../entries/files";
import { normalizePath } from "../entries/paths";
import { collectionNames } from "../util/text";
import { GalleyError } from "../../errors";
import { speak } from "../../messages/language";
import { englishOf, isSaid, message, say, type Descriptor, type Said } from "../../messages/said";
import { applySiteKit } from "../../site-kit/detect";
import { builtFromGlobs } from "./built-from";
import { inspectCollection } from "./inspect";

// i18n: A note in Site settings, under how the site was read. {configFile} is the site settings file's name, galley.config.json; {framework} is the name of the adapter it picks, such as Astro.
export const FRAMEWORK_SET = message({ id: "z7rmqino", defaultMessage: "{configFile} sets the framework to {framework}." });

/** No adapter hook may hold detection up longer than this. */
const HOOK_TIMEOUT_MS = 10_000;

// i18n: A note in Site settings, under how the site was read. {adapter} is the name of the adapter that reads the site, such as Astro; “conventions” is the name of one of its steps, kept as written. {reason} says why it failed, often the adapter's own words.
const CONVENTIONS_FAILED = message({ id: "t6ou81p5", defaultMessage: "The {adapter} adapter's conventions step failed ({reason}), so the usual defaults were used." });
// i18n: A note in Site settings, under how the site was read. {adapter} is the name of the adapter that reads the site, such as Astro; “collections” is the name of one of its steps, kept as written. {reason} says why it failed, often the adapter's own words.
const COLLECTIONS_FAILED = message({ id: "fr00p5wl", defaultMessage: "The {adapter} adapter's collections step failed ({reason}), so content folders were scanned instead." });
// i18n: A note in Site settings, under how the site was read. {adapter} is the name of the adapter that reads the site, such as Astro; “routes” is the name of one of its steps, kept as written. {reason} says why it failed, often the adapter's own words.
const ROUTES_FAILED = message({ id: "cd2uegia", defaultMessage: "The {adapter} adapter's routes step failed ({reason}), so page addresses were left as they were." });
// i18n: A note in Site settings, under how the site was read. {adapter} is the name of the adapter that reads the site, such as Astro; “environment” is the name of one of its steps, kept as written. {reason} says why it failed, often the adapter's own words.
const ENVIRONMENT_FAILED = message({ id: "tvqcoce4", defaultMessage: "The {adapter} adapter's environment step failed ({reason}), so the site's commands run with the usual environment." });
// i18n: A note in Site settings, under how the site was read. {adapter} is the name of the adapter that reads the site, such as Astro; “forgetPreviewSaves” is the name of one of its steps, kept as written. {reason} says why it failed, often the adapter's own words.
const FORGET_SAVES_FAILED = message({ id: "naxw25d8", defaultMessage: "The {adapter} adapter's forgetPreviewSaves step failed ({reason}), so the preview keeps what it saved between runs." });

export interface DetectOptions {
  /** Adapters considered before the built-in ones (a site's configured adapters), in order. */
  adapters?: GalleyAdapter[];
  /** Include the built-in adapters after `adapters`. [true] */
  builtins?: boolean;
  /** Use the adapter with this id whatever the others say (galley.config.json `framework`). */
  framework?: string;
  /** Notes to start with (from loading the adapters). */
  notes?: string[];
}

export interface DetectionCandidate {
  id: string;
  name: string;
  match: AdapterMatch | null;
  /** Set when its detect threw or returned something unusable. */
  error?: string;
}

export interface DetectionRun {
  model: SiteModel;
  /** The adapter that described the site. */
  adapter: GalleyAdapter;
  match: AdapterMatch;
  /** What the adapter's `collections` hook returned (null when it has none, returned null, or failed). */
  drafts: CollectionDraft[] | null;
  /** Every adapter that bid, in registration order. */
  candidates: DetectionCandidate[];
  /** Adapter hooks that failed, in plain words (also in the model's notes). */
  problems: string[];
}

function isDir(root: string, path: string): boolean {
  try {
    return statSync(absolute(root, path)).isDirectory();
  } catch {
    return false;
  }
}

function readText(root: string, path: string): string | null {
  try {
    return readFileSync(absolute(root, path), "utf8");
  } catch {
    return null;
  }
}

function detectPackageManager(root: string, pkg: PackageJsonLike | null): PackageManager | null {
  const declared = pkg?.packageManager?.split("@")[0];

  if (declared === "npm" || declared === "pnpm" || declared === "yarn" || declared === "bun") return declared;
  if (existsSync(absolute(root, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(absolute(root, "yarn.lock"))) return "yarn";
  if (existsSync(absolute(root, "bun.lockb")) || existsSync(absolute(root, "bun.lock"))) return "bun";
  if (existsSync(absolute(root, "package-lock.json"))) return "npm";
  return pkg ? "npm" : null;
}

function runScript(pm: PackageManager, script: string): string {
  return pm === "npm" ? `npm run ${script}` : `${pm} run ${script}`;
}

function portFromScript(script: string | undefined): number | null {
  const match = script ? /(?:--port|-p)[ =](\d{2,5})/.exec(script) : null;

  return match ? Number(match[1]) : null;
}

function gitInfo(root: string): { branch: string; remote: string | null } {
  let gitDir = ".git";
  const pointer = readText(root, ".git");

  // Worktrees and submodules keep a ".git" file pointing at the real directory.
  if (pointer && pointer.startsWith("gitdir:")) gitDir = pointer.slice("gitdir:".length).trim();
  const read = (file: string): string | null => {
    try {
      return readFileSync(gitDir.startsWith("/") ? `${gitDir}/${file}` : absolute(root, `${gitDir}/${file}`), "utf8");
    } catch {
      return null;
    }
  };
  const head = read("HEAD");
  const branch = head && /^ref: refs\/heads\/(.+)$/m.exec(head)?.[1]?.trim();
  // A worktree's config lives in the main repository's git directory.
  const config = read("config") ?? (gitDir.includes("/worktrees/") ? read("../../config") : null);
  const remotes = config ? [...config.matchAll(/^\[remote "([^"]+)"\]/gm)].map((match) => match[1]!) : [];

  return { branch: branch || "main", remote: remotes.includes("origin") ? "origin" : (remotes[0] ?? null) };
}

const IMAGE_FILE = /\.(png|jpe?g|gif|webp|avif|svg)$/i;

/** How many image files a folder holds, looking a few levels down and stopping early in a big tree. */
function countImages(root: string, path: string, depth = 3, budget = { left: 2000 }): number {
  let entries;

  try {
    entries = readdirSync(absolute(root, path), { withFileTypes: true });
  } catch {
    return 0;
  }
  let count = 0;

  for (const entry of entries) {
    if (budget.left-- <= 0) break;
    if (entry.name.startsWith(".")) continue;
    if (entry.isFile() && IMAGE_FILE.test(entry.name)) count++;
    else if (entry.isDirectory() && depth > 1) count += countImages(root, `${path}/${entry.name}`, depth - 1, budget);
  }

  return count;
}

/**
 * The public folder's subfolder holding the most images, for a site whose
 * images folder has a name of its own (`public/imagery`); null when none does.
 */
function imagesFolderIn(root: string, publicDir: string): string | null {
  let entries;

  try {
    entries = readdirSync(absolute(root, publicDir), { withFileTypes: true });
  } catch {
    return null;
  }
  let best: { name: string; count: number } | null = null;

  for (const entry of entries.filter((item) => item.isDirectory() && !item.name.startsWith(".")).sort((a, b) => a.name.localeCompare(b.name))) {
    const count = countImages(root, `${publicDir}/${entry.name}`);

    if (count > 0 && (!best || count > best.count)) best = { name: entry.name, count };
  }

  return best?.name ?? null;
}

/** An images folder under the public folder, plus the public folder itself served at "/". */
function detectMedia(root: string, declaredPublicDir: string, override: AdapterConventions["media"]): MediaConfig {
  const publicDir = isDir(root, declaredPublicDir) ? declaredPublicDir : isDir(root, "public") ? "public" : declaredPublicDir;
  const prefix = publicDir === "." ? "" : `${publicDir}/`;
  const candidates = ["images", "img", "assets/images", "assets/img", "assets", "media", "uploads"];
  const found =
    candidates.find((dir) => isDir(root, `${prefix}${dir}`)) ??
    (publicDir === "." ? "assets/images" : (imagesFolderIn(root, publicDir) ?? "images"));
  const dir = `${prefix}${found}`;
  const roots = [{ dir, publicPath: `/${found}` }];

  if (publicDir !== "." && isDir(root, publicDir)) roots.push({ dir: publicDir, publicPath: "/" });
  const detected: MediaConfig = { dir, publicPath: `/${found}`, roots };

  if (!override) return detected;
  const mediaDir = override.dir ? normalizePath(override.dir) : detected.dir;
  const publicPath = override.publicPath ?? (override.dir ? `/${mediaDir.split("/").slice(publicDir === "." ? 0 : 1).join("/")}` : detected.publicPath);
  const mediaRoots = override.roots ?? (override.dir ? [{ dir: mediaDir, publicPath }, ...detected.roots.filter((item) => item.dir !== detected.dir)] : detected.roots);

  return { dir: mediaDir, publicPath, roots: mediaRoots.some((item) => normalizePath(item.dir) === mediaDir) ? mediaRoots : [{ dir: mediaDir, publicPath }, ...mediaRoots] };
}

function httpUrl(value: unknown): string | undefined {
  return typeof value === "string" && /^https?:\/\/[^\s]+$/.test(value) ? value.replace(/\/$/, "") : undefined;
}

function detectProductionUrl(root: string, publicDir: string, pkg: PackageJsonLike | null, declared: string | undefined): string | undefined {
  if (httpUrl(declared)) return httpUrl(declared);
  for (const file of ["CNAME", `${publicDir}/CNAME`, "public/CNAME", "static/CNAME"]) {
    const text = readText(root, file)?.trim();

    if (text && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(text)) return `https://${text}`;
  }
  return httpUrl(pkg?.homepage);
}

function formatFromPattern(pattern: string | undefined): EntryFormat | null {
  if (!pattern) return null;
  if (/\bmdx\b/.test(pattern) && !/\bmd\b|markdown/.test(pattern)) return "mdx";
  if (/\bmd\b|markdown|mdx/.test(pattern)) return "markdown";
  if (/json/.test(pattern)) return "json";
  if (/ya?ml/.test(pattern)) return "yaml";
  if (/toml/.test(pattern)) return "toml";
  return null;
}

interface Draft {
  collection: Collection;
  declared: Field[] | null;
}

const OPTIONAL_KEYS = ["description", "pattern", "titleField", "dateField", "imageField", "draftField", "hidden", "kit"] as const;

/** A full Collection from what an adapter declared; the reason, when the draft is unusable. */
function materialize(root: string, draft: CollectionDraft): Draft | Said {
  // i18n: Why a collection an adapter described can't be used, in brackets inside a note in Site settings.
  if (draft === null || typeof draft !== "object") return say({ id: "h83vn5q5", defaultMessage: "a collection was not an object" });
  // i18n: Why a collection an adapter described can't be used, in brackets inside a note in Site settings.
  if (typeof draft.id !== "string" || draft.id.trim() === "") return say({ id: "mhh32c6l", defaultMessage: "a collection has no id" });
  // i18n: Why a collection an adapter described can't be used, in brackets inside a note in Site settings. {collection} is the collection's id.
  if (typeof draft.path !== "string") return say({ id: "ql4tnvru", defaultMessage: "the “{collection}” collection has no path" }, { collection: draft.id });
  const path = normalizePath(draft.path) || ".";
  const kind = draft.kind ?? (formatForPath(path) !== null && !isDir(root, path) ? "data" : "entries");
  const format = draft.format ?? (kind === "data" ? (formatForPath(path) ?? "json") : (formatFromPattern(draft.pattern) ?? "markdown"));
  const names = collectionNames(draft.id);
  const collection: Collection = {
    id: draft.id,
    label: draft.label ?? names.label,
    singular: draft.singular ?? names.singular,
    kind,
    path,
    format,
    body: draft.body ?? (format === "markdown" || format === "mdx"),
    url: draft.url === undefined ? null : draft.url,
    fields: [],
    create: draft.create ?? kind === "entries",
    count: 0,
    source: draft.source ?? (Array.isArray(draft.fields) ? "schema" : "inferred"),
  };

  for (const key of OPTIONAL_KEYS) {
    if (draft[key] !== undefined) (collection as unknown as Record<string, unknown>)[key] = draft[key];
  }
  return { collection, declared: Array.isArray(draft.fields) ? draft.fields : null };
}

function uniqueIds(drafts: Draft[]): Draft[] {
  const seen = new Map<string, number>();

  return drafts.map((draft) => {
    const count = seen.get(draft.collection.id) ?? 0;

    seen.set(draft.collection.id, count + 1);
    return count === 0 ? draft : { ...draft, collection: { ...draft.collection, id: `${draft.collection.id}-${count + 1}` } };
  });
}

/** Thrown when an adapter's hook runs longer than HOOK_TIMEOUT_MS. */
class TookTooLong extends Error {}

/** Why an adapter's hook failed: what it threw (its first line), or the engine's own words. */
function reason(error: unknown): string | Said {
  // i18n: Why an adapter's step failed, in brackets inside a note in Site settings: it ran too long. {seconds} is a number of seconds.
  if (error instanceof TookTooLong) return say({ id: "yc9pazrf", defaultMessage: "it took longer than {seconds, plural, one {# second} other {# seconds}}" }, { seconds: HOOK_TIMEOUT_MS / 1000 });
  if (error instanceof GalleyError) return error.said;
  const first = (error instanceof Error ? error.message : String(error)).split("\n")[0]!.trim();

  if (first) return first;
  // i18n: Why an adapter's step failed, in brackets inside a note in Site settings, when what failed said nothing.
  return say({ id: "hfvwfe6e", defaultMessage: "no reason given" });
}

/** The note for an adapter that couldn't check the site: its detect step answered with something else than a match, or failed (`why`). */
function couldNotCheck(adapter: string, why?: string | Said): Said {
  // i18n: A note in Site settings, under how the site was read. {adapter} is the name of an adapter the site loads; “detect” is the name of one of its steps, kept as written.
  if (why === undefined) return say({ id: "ehskgzd8", defaultMessage: "The {adapter} adapter could not check this site — its detect step returned something other than a match or null — so it was skipped." }, { adapter });
  // i18n: A note in Site settings, under how the site was read. {adapter} is the name of an adapter the site loads; “detect” is the name of one of its steps, kept as written. {reason} says why it failed, often the adapter's own words.
  return say({ id: "u8sp5d2j", defaultMessage: "The {adapter} adapter could not check this site — its detect step failed ({reason}) — so it was skipped." }, { adapter, reason: why });
}

/** The note for a site with no package.json: what is used instead. */
function noPackageJson(generic: boolean, framework: string): Said {
  // i18n: A note in Site settings, under how the site was read: the site has no package.json (a file name, kept as written).
  if (generic) return say({ id: "pmuk51on", defaultMessage: "No package.json: treating the folder as plain content." });
  // i18n: A note in Site settings, under how the site was read: the site has no package.json (a file name, kept as written). {framework} is the name of the site's framework, such as Hugo.
  return say({ id: "hnsvnqus", defaultMessage: "No package.json: using {framework}'s own commands." }, { framework });
}

/** The note that says which framework was recognised, if any. */
function recognised(generic: boolean, info: FrameworkInfo): Said {
  // i18n: A note in Site settings, under how the site was read: no framework was recognised, so the site's Markdown folders were looked through.
  if (generic) return say({ id: "dtjqdyo1", defaultMessage: "No site framework recognised; markdown folders were scanned." });
  // i18n: A note in Site settings, under how the site was read. {framework} is the name of the site's framework, such as Astro; {version} its version number, such as 5.2.0.
  if (info.version) return say({ id: "qa4cf1ig", defaultMessage: "Recognised {framework} {version}." }, { framework: info.name, version: info.version });
  // i18n: A note in Site settings, under how the site was read. {framework} is the name of the site's framework, such as Astro.
  return say({ id: "fg4ictw0", defaultMessage: "Recognised {framework}." }, { framework: info.name });
}

/** A reason in English, for the adapter kit's report. */
function inEnglish(why: string | Said): string {
  return typeof why === "string" ? why : englishOf(why);
}

async function withTimeout<T>(run: () => T | Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;

  try {
    return await Promise.race([
      Promise.resolve().then(run),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new TookTooLong(`it took longer than ${HOOK_TIMEOUT_MS / 1000} seconds`)), HOOK_TIMEOUT_MS);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** A detect result the engine can use, or null. Anything else is the adapter's mistake. */
function asMatch(value: unknown): AdapterMatch | null | "invalid" {
  if (value === null || value === undefined || value === false) return null;
  if (typeof value !== "object") return "invalid";
  const { confidence, version } = value as { confidence?: unknown; version?: unknown };

  if (typeof confidence !== "number" || !Number.isFinite(confidence)) return "invalid";
  const match: AdapterMatch = { confidence: Math.min(1, Math.max(0, confidence)) };

  if (typeof version === "string" && version.trim() !== "") match.version = version.trim();
  return match;
}

function stringList(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : undefined;
}

// i18n: What was wrong with an adapter's conventions, in brackets inside a note in Site settings. {key} is the name of one of them, kept as written.
const NOT_AN_OBJECT = message({ id: "ry7xjlos", defaultMessage: "“{key}” was not an object" });
// i18n: What was wrong with an adapter's conventions, in brackets inside a note in Site settings. “dev.port” is a setting's name, kept as written.
const PORT_NOT_A_NUMBER = message({ id: "ksm4uzxy", defaultMessage: "“dev.port” was not a port number" });
// i18n: What was wrong with an adapter's conventions, in brackets inside a note in Site settings. “dev.portArgs” is a setting's name and {port} the text it must contain, both kept as written.
const PORT_ARGS_WITHOUT_PORT = message({ id: "apmwnpq2", defaultMessage: "“dev.portArgs” was not a list of arguments with '{port}' in it" });
// i18n: What was wrong with an adapter's conventions, in brackets inside a note in Site settings. “urls.production” is a setting's name, kept as written.
const PRODUCTION_NOT_AN_ADDRESS = message({ id: "evvvkrd6", defaultMessage: "“urls.production” was not a web address" });
// i18n: What was wrong with an adapter's conventions, in brackets inside a note in Site settings. {key} is a setting's name, such as contentDirs, kept as written.
const NOT_A_FOLDER_LIST = message({ id: "g1igfnz2", defaultMessage: "“{key}” was not a list of folders" });
// i18n: What was wrong with an adapter's conventions, in brackets inside a note in Site settings. “builtFrom” is a setting's name and globs are file patterns.
const BUILT_FROM_NOT_GLOBS = message({ id: "frx9fcje", defaultMessage: "“builtFrom” was not a list of globs inside the site" });

/** Keeps the conventions whose values have the right shape; reports the rest. */
function sanitizeConventions(value: unknown, report: (what: Said) => void): AdapterConventions {
  if (value === null || value === undefined) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    // i18n: What was wrong with an adapter's conventions, in brackets inside a note in Site settings.
    report(say({ id: "n1ezl49a", defaultMessage: "its conventions were not an object" }));
    return {};
  }
  const input = value as Record<string, unknown>;
  const out: AdapterConventions = {};
  const object = (key: string): Record<string, unknown> | undefined => {
    const inner = input[key];

    if (inner === undefined) return undefined;
    if (inner === null || typeof inner !== "object" || Array.isArray(inner)) {
      report(say(NOT_AN_OBJECT, { key }));
      return undefined;
    }
    return inner as Record<string, unknown>;
  };
  const dev = object("dev");

  if (dev) {
    out.dev = {};
    if (typeof dev.command === "string" && dev.command.trim() !== "") out.dev.command = dev.command;
    if (dev.port === null) out.dev.port = null;
    else if (typeof dev.port === "number" && Number.isInteger(dev.port) && dev.port > 0 && dev.port < 65536) out.dev.port = dev.port;
    else if (dev.port !== undefined) report(say(PORT_NOT_A_NUMBER));
    const portArgs = stringList(dev.portArgs);

    if (portArgs && portArgs.length > 0 && portArgs.some((arg) => arg.includes("{port}"))) out.dev.portArgs = portArgs;
    else if (dev.portArgs !== undefined) report(say(PORT_ARGS_WITHOUT_PORT));
  }
  const build = object("build");

  if (build) {
    out.build = {};
    if (typeof build.command === "string" && build.command.trim() !== "") out.build.command = build.command;
    if (typeof build.outDir === "string" && build.outDir.trim() !== "") out.build.outDir = build.outDir;
  }
  if (typeof input.publicDir === "string" && input.publicDir.trim() !== "") out.publicDir = normalizePath(input.publicDir) || ".";
  const media = object("media");

  if (media) {
    out.media = {};
    if (typeof media.dir === "string") out.media.dir = media.dir;
    if (typeof media.publicPath === "string") out.media.publicPath = media.publicPath;
    if (Array.isArray(media.roots)) {
      out.media.roots = media.roots.filter((item): item is { dir: string; publicPath: string } => !!item && typeof item === "object" && typeof (item as { dir?: unknown }).dir === "string" && typeof (item as { publicPath?: unknown }).publicPath === "string");
    }
  }
  const urls = object("urls");

  if (urls) {
    out.urls = {};
    if (httpUrl(urls.production)) out.urls.production = httpUrl(urls.production)!;
    else if (urls.production !== undefined) report(say(PRODUCTION_NOT_AN_ADDRESS));
    if (httpUrl(urls.staging)) out.urls.staging = httpUrl(urls.staging)!;
  }
  if (typeof input.trailingSlash === "boolean") out.trailingSlash = input.trailingSlash;
  // A path on the site itself, never another host's address; "/" is what it is without one.
  if (typeof input.homeUrl === "string" && /^\/[^/\\\s?#][^\\\s?#]*$/.test(input.homeUrl)) out.homeUrl = input.homeUrl;
  if (typeof input.routesDir === "string" && input.routesDir.trim() !== "") out.routesDir = normalizePath(input.routesDir) || ".";
  for (const key of ["contentDirs", "pageDirs", "dataDirs"] as const) {
    if (input[key] === undefined) continue;
    const list = stringList(input[key]);

    if (list) out[key] = list;
    else report(say(NOT_A_FOLDER_LIST, { key }));
  }
  if (input.contentUrls === "folders" || input.contentUrls === "none") out.contentUrls = input.contentUrls;
  if (input.builtFrom !== undefined) {
    const list = stringList(input.builtFrom);
    const globs = list ? builtFromGlobs(list) : null;

    if (globs && globs.length > 0) out.builtFrom = globs;
    else report(say(BUILT_FROM_NOT_GLOBS));
  }
  const i18n = object("i18n");

  if (i18n && typeof i18n.defaultLocale === "string" && Array.isArray(i18n.locales)) {
    const locales = i18n.locales.filter(
      (item): item is { code: string; label: string; prefix?: string; direction?: "ltr" | "rtl" } =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as { code?: unknown }).code === "string" &&
        typeof (item as { label?: unknown }).label === "string"
    );

    if (locales.length > 0) {
      out.i18n = {
        defaultLocale: i18n.defaultLocale,
        locales,
        ...(i18n.strategy === "folder" || i18n.strategy === "suffix" ? { strategy: i18n.strategy } : {}),
        ...(typeof i18n.prefixDefaultLocale === "boolean" ? { prefixDefaultLocale: i18n.prefixDefaultLocale } : {}),
        ...(typeof i18n.localizeSlugs === "boolean" ? { localizeSlugs: i18n.localizeSlugs } : {}),
      };
    }
  }
  return out;
}

/**
 * Runs detection with the given adapters and reports which one won and how
 * every hook went — the engine behind detectSite, exported for the adapter
 * conformance kit.
 */

/**
 * Files the site's assistant reads as its own instructions when they exist,
 * by their path from the site root (plus whatever `ai.instructions` names).
 * Below build-mode level they may not be written (site/content-code.ts): they
 * steer an owner's assistant, so they are not content.
 */
export const ASSISTANT_INSTRUCTION_FILES: readonly string[] = ["STYLE.md", "STYLEGUIDE.md", "STYLE_GUIDE.md", "style-guide.md", "docs/style-guide.md", "brand/voice.md", "VOICE.md", "BRAND.md"];
export async function runDetection(root: string, options: DetectOptions = {}): Promise<DetectionRun> {
  const notes: string[] = [...(options.notes ?? [])];
  const problems: string[] = [];
  const pkg = readPackageJson(root, notes);
  const shared = createShared(root, pkg);
  const registry: GalleyAdapter[] = [];

  for (const candidate of options.adapters ?? []) {
    const check = validateAdapter(candidate);

    if (!check.ok) {
      notes.push(speak(adapterSkipped(check.problem)));
      continue;
    }
    if (!registry.some((adapter) => adapter === check.adapter)) registry.push(check.adapter);
  }
  if (options.builtins !== false) registry.push(...BUILTIN_ADAPTERS);

  // ── selection: every adapter bids; the most confident wins, ties go to the earlier one.
  const contexts = new Map<GalleyAdapter, { ctx: AdapterContext; sink: string[] }>();
  const candidates: DetectionCandidate[] = [];
  const contextFor = (adapter: GalleyAdapter) => {
    let entry = contexts.get(adapter);

    if (!entry) {
      const sink: string[] = [];

      entry = { ctx: createAdapterContext(shared, sink), sink };
      contexts.set(adapter, entry);
    }
    return entry;
  };
  let best: { adapter: GalleyAdapter; match: AdapterMatch } | null = null;

  for (const adapter of registry) {
    const { ctx } = contextFor(adapter);
    let match: AdapterMatch | null = null;
    /** For the adapter kit's report, in English. */
    let error: string | undefined;
    let skipped: Said | undefined;

    try {
      const result = asMatch(await withTimeout(() => adapter.detect(ctx)));

      if (result === "invalid") {
        error = "its detect step returned something other than a match or null";
        skipped = couldNotCheck(adapter.name);
      } else match = result;
    } catch (caught) {
      const why = reason(caught);

      error = `its detect step failed (${inEnglish(why)})`;
      skipped = couldNotCheck(adapter.name, why);
    }
    if (skipped && !BUILTIN_ADAPTERS.includes(adapter)) notes.push(speak(skipped));
    candidates.push({ id: adapter.id, name: adapter.name, match, ...(error ? { error } : {}) });
    if (match && match.confidence > 0 && (!best || match.confidence > best.match.confidence)) best = { adapter, match };
  }
  let chosen: { adapter: GalleyAdapter; match: AdapterMatch } = best ?? { adapter: genericAdapter, match: { confidence: 0.05 } };

  if (options.framework) {
    const forced = registry.find((adapter) => adapter.id === options.framework);

    if (forced && forced !== chosen.adapter) {
      const bid = candidates.find((candidate) => candidate.id === forced.id)?.match;

      chosen = { adapter: forced, match: bid ?? { confidence: 0 } };
      notes.push(speak(say(FRAMEWORK_SET, { configFile: PRODUCT.configFile, framework: forced.name })));
    } else if (!forced) {
      notes.push(
        speak(
          // i18n: A note in Site settings, under how the site was read. {configFile} is the site settings file's name, galley.config.json; {framework} the adapter id it names; {adapter} the name of the adapter used instead, such as Astro. “adapters” is a setting's name, kept as written.
          say(
            { id: "l22bw0jo", defaultMessage: "{configFile} sets the framework to “{framework}”, but no adapter with that id is available, so {adapter} was used. Name the adapter in “adapters” to load it." },
            { configFile: PRODUCT.configFile, framework: options.framework, adapter: chosen.adapter.name }
          )
        )
      );
    }
  }
  const { adapter, match } = chosen;
  const { ctx, sink } = contextFor(adapter);
  /** Moves the adapter's notes into the site's notes, keeping them in order with the engine's own. */
  const flush = () => {
    notes.push(...sink);
    sink.length = 0;
  };
  const generic = adapter.id === GENERIC_ID && adapter === genericAdapter;
  const info: FrameworkInfo = { id: adapter.id, name: adapter.name };

  if (match.version) info.version = match.version;
  /** Runs one of the adapter's hooks; when it fails, `failed` (with the adapter's name and the reason) is said in the notes. */
  const hook = async <T>(failed: Descriptor, run: () => T | Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> => {
    try {
      const value = await withTimeout(run);

      flush();
      return { ok: true, value };
    } catch (caught) {
      flush();
      const problem = say(failed, { adapter: adapter.name, reason: reason(caught) });

      problems.push(englishOf(problem));
      notes.push(speak(problem));
      return { ok: false };
    }
  };

  if (!pkg) notes.push(speak(noPackageJson(generic, info.name)));
  notes.push(speak(recognised(generic, info)));
  flush();

  // ── conventions
  let conventions: AdapterConventions = {};

  if (adapter.conventions) {
    const result = await hook(CONVENTIONS_FAILED, () => adapter.conventions!(ctx));

    if (result.ok) {
      conventions = sanitizeConventions(result.value, (problem) =>
        notes.push(
          speak(
            // i18n: A note in Site settings, under how the site was read. {adapter} is the name of the adapter that reads the site, such as Astro; {problem} says what was wrong.
            say({ id: "xhvem1pq", defaultMessage: "The {adapter} adapter's conventions were partly unusable ({problem}); the default was used instead." }, { adapter: adapter.name, problem })
          )
        )
      );
    }
  }
  setContextConventions(ctx, conventions);

  const packageManager = detectPackageManager(root, pkg);
  const scripts = pkg?.scripts ?? {};
  const devScript = ["dev", "start", "serve"].find((name) => scripts[name] !== undefined);
  const scriptPort = portFromScript(devScript ? scripts[devScript] : undefined);
  const devPort = scriptPort ?? conventions.dev?.port ?? null;
  // A script that already names its port would get the flag twice, which some CLIs refuse.
  const portArgs = scriptPort === null ? conventions.dev?.portArgs : undefined;
  const dev: SiteModel["dev"] =
    devScript && packageManager
      ? { command: devScript === "start" ? `${packageManager} start` : runScript(packageManager, devScript), port: devPort }
      : conventions.dev?.command
        ? { command: conventions.dev.command, port: devPort }
        : null;

  if (dev && portArgs) dev.portArgs = portArgs;
  const outDir = normalizePath(conventions.build?.outDir ?? "dist") || ".";
  const build = scripts.build && packageManager ? { command: runScript(packageManager, "build"), outDir } : conventions.build?.command ? { command: conventions.build.command, outDir } : null;
  const publicDir = conventions.publicDir ?? "public";
  const media = detectMedia(root, publicDir, conventions.media);

  // ── collections: the adapter's own, else conventional discovery
  let declared: CollectionDraft[] | null = null;

  if (adapter.collections) {
    const result = await hook(COLLECTIONS_FAILED, () => adapter.collections!(ctx));

    if (result.ok && result.value !== null && result.value !== undefined) {
      if (Array.isArray(result.value)) declared = result.value;
      else {
        // i18n: A note in Site settings, under how the site was read. {adapter} is the name of the adapter that reads the site, such as Astro.
        notes.push(speak(say({ id: "lbgjh3xh", defaultMessage: "The {adapter} adapter's collections were not a list, so content folders were scanned instead." }, { adapter: adapter.name })));
      }
    }
  }
  let drafts: Draft[] = [];

  if (declared) {
    for (const draft of declared) {
      const made = materialize(root, draft);

      if (!isSaid(made)) drafts.push(made);
      else {
        // i18n: A note in Site settings, under how the site was read. {adapter} is the name of the adapter that reads the site, such as Astro; {product} is the editor's name; {problem} says what was wrong with the collection.
        notes.push(speak(say({ id: "bja0y55d", defaultMessage: "The {adapter} adapter described a collection {product} can't use ({problem}); it was left out." }, { adapter: adapter.name, product: PRODUCT.name, problem: made })));
      }
    }
  } else {
    const found = ctx.helpers.markdownCollections();

    flush();
    for (const draft of found) {
      const made = materialize(root, draft);

      if (!isSaid(made)) drafts.push(made);
    }
    if (drafts.length > 0) {
      // i18n: A note in Site settings, under how the site was read: how many folders of content were found by looking through the site.
      notes.push(speak(say({ id: "rd1jb6s6", defaultMessage: "Found {count, plural, one {# content folder} other {# content folders}} by scanning." }, { count: drafts.length })));
    }
  }
  const taken = drafts.filter((draft) => draft.collection.kind === "data").map((draft) => draft.collection.path);
  const dataDirs = (conventions.dataDirs ?? []).filter((dir) => isDir(root, dir));

  for (const draft of ctx.helpers.dataCollections(dataDirs, { claimed: taken })) {
    const made = materialize(root, draft);

    if (!isSaid(made)) drafts.push(made);
  }
  flush();
  drafts = uniqueIds(drafts);

  // ── fill in each collection from its files
  const collections = drafts.map((draft) => draft.collection);
  const model = { collections };
  let inspected: Collection[] = [];

  for (let index = 0; index < collections.length; index += 1) {
    const collection = collections[index]!;

    try {
      inspected.push(await inspectCollection(root, model, collection, drafts[index]!.declared, media));
    } catch (error) {
      // An unreadable folder costs that collection its fields, not the whole detection.
      // i18n: A note in Site settings, under how the site was read. {collection} is a collection's name, such as Blog posts; {reason} says why its files couldn't be read.
      notes.push(speak(say({ id: "srxvbniy", defaultMessage: "The files of “{collection}” could not be read ({reason})." }, { collection: collection.label, reason: reason(error) })));
      inspected.push({ ...collection, fields: drafts[index]!.declared ?? [] });
    }
  }

  // ── URLs: the adapter's routes override what the drafts said
  if (adapter.routes && inspected.length > 0) {
    const result = await hook(ROUTES_FAILED, () => adapter.routes!(ctx, inspected.map((collection) => ({ ...collection }))));

    if (result.ok && result.value && typeof result.value === "object") {
      inspected = inspected.map((collection) => {
        if (!Object.hasOwn(result.value, collection.id)) return collection;
        const url = (result.value as Record<string, unknown>)[collection.id];

        if (url === null) return { ...collection, url: null };
        if (typeof url === "string" && url.startsWith("/")) return { ...collection, url };
        if (url !== undefined) {
          notes.push(
            speak(
              // i18n: A note in Site settings, under how the site was read. {adapter} is the name of the adapter that reads the site, such as Astro; {collection} a collection's name; {address} the page address it gave, as written by the adapter.
              say({ id: "cefi5jo9", defaultMessage: "The {adapter} adapter gave “{collection}” the address {address}, which does not start with \"/\"; it was ignored." }, { adapter: adapter.name, collection: collection.label, address: JSON.stringify(url) })
            )
          );
        }
        return collection;
      });
    }
  }
  if (inspected.length === 0) {
    // i18n: A note in Site settings, under how the site was read. {configFile} is the site settings file's name, galley.config.json.
    notes.push(speak(say({ id: "h3b7vm2w", defaultMessage: "No content collections were found. Add a {configFile} to point at your content." }, { configFile: PRODUCT.configFile })));
  }

  // ── the site kit: forms and the scripts setup are described by the kit's schema, not by inference
  const siteKit = await applySiteKit(root, inspected, { text: (path) => readText(root, path), packageJson: pkg });

  inspected = siteKit.collections;

  // ── environment for the site's own commands
  let environment: Record<string, string> | undefined;

  if (adapter.environment) {
    const result = await hook(ENVIRONMENT_FAILED, () => adapter.environment!(ctx));

    if (result.ok && result.value && typeof result.value === "object") {
      const entries = Object.entries(result.value).filter((entry): entry is [string, string] => /^[A-Za-z_][A-Za-z0-9_]*$/.test(entry[0]) && typeof entry[1] === "string");

      if (entries.length > 0) environment = Object.fromEntries(entries);
    }
  }
  let previewSaves: string[] | undefined;

  if (adapter.forgetPreviewSaves) {
    const result = await hook(FORGET_SAVES_FAILED, () => adapter.forgetPreviewSaves!(ctx));

    if (result.ok && Array.isArray(result.value)) {
      // Site-relative paths only: never a way out of the folder, never the folder itself.
      const paths = result.value.filter((path): path is string => typeof path === "string" && path !== "" && !path.startsWith("/") && !/^[A-Za-z]:/.test(path) && !path.split(/[\\/]/).some((part) => part === ".." || part === ""));

      if (paths.length > 0) previewSaves = [...new Set(paths)];
    }
  }

  const git = gitInfo(root);
  const production = detectProductionUrl(root, publicDir, pkg, conventions.urls?.production);
  const contentGlobs = [
    ...inspected.map((collection) => (collection.kind === "data" ? normalizePath(collection.path) : `${collection.path === "." ? "" : `${normalizePath(collection.path)}/`}**`)),
    "galley/i18n/**",
    `${media.dir}/**`,
    ...media.roots.filter((rootDir) => rootDir.dir !== media.dir).map((rootDir) => `${rootDir.dir}/**/*.{png,jpg,jpeg,gif,webp,avif,svg,ico,mp4,webm,pdf,docx,xlsx,pptx}`),
  ];
  const instructions = ASSISTANT_INSTRUCTION_FILES.filter((file) => existsSync(absolute(root, file)));
  const urls: SiteModel["urls"] = {};

  if (production) urls.production = production;
  if (conventions.urls?.staging) urls.staging = conventions.urls.staging;
  flush();

  const result: SiteModel = {
    name: (pkg?.name && !/^(my-|astro-|example|starter|site$|website$)/.test(pkg.name) ? pkg.name.replace(/^@[^/]+\//, "") : basename(root)) || basename(root),
    framework: info,
    packageManager,
    installed: existsSync(absolute(root, "node_modules")),
    dev,
    build,
    collections: inspected,
    media,
    urls,
    publish: { branch: git.branch, mode: "commit", remote: git.remote, push: git.remote !== null },
    ai: { instructions, allowBuild: true },
    writable: { content: [...new Set(contentGlobs)], build: ["**/*"] },
    notes,
  };

  if (environment) result.environment = environment;
  if (previewSaves) result.previewSaves = previewSaves;
  if (conventions.builtFrom) result.builtFrom = conventions.builtFrom;
  if (conventions.i18n) result.i18n = conventions.i18n;
  if (conventions.homeUrl) result.homeUrl = conventions.homeUrl;
  if (siteKit.kit) result.kit = siteKit.kit;
  if (conventions.routesDir && isDir(root, conventions.routesDir)) result.routesDir = conventions.routesDir;
  // Where the scans look, so a file landing there later is known to be able to begin a collection. Conventional discovery's default is the whole site.
  result.contentHomes = [...new Set([...(conventions.contentDirs ?? ["."]), ...(conventions.pageDirs ?? []), ...(conventions.dataDirs ?? [])].map((dir) => normalizePath(dir) || "."))];
  return { model: result, adapter, match, drafts: declared, candidates, problems };
}

/**
 * Everything Galley can learn about a site by reading it. With no options,
 * only the built-in adapters are used and galley.config.json is not read —
 * loadSiteModel is where a site's own adapters and config come in.
 */
export async function detectSite(root: string, options?: DetectOptions): Promise<SiteModel> {
  return (await runDetection(root, options)).model;
}

/** The display name of an adapter id among the given adapters and the built-ins. */
export function adapterName(id: string, adapters: GalleyAdapter[] = []): string | null {
  return [...adapters, ...BUILTIN_ADAPTERS].find((adapter) => adapter.id === id)?.name ?? null;
}
