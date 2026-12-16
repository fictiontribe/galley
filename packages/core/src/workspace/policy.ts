/**
 * The write surface (Principle 6): which repo paths the app may change in
 * which mode. Pure functions, but for `guardVersionPaths`, which asks the
 * caller's level. Containment on disk is `paths.ts`'s job.
 */
import picomatch from "picomatch";
import { GalleyError } from "../errors";
import { callerMay, isSiteSettingsPath, requireBuildMode, requireSiteSettings } from "../install/caller";
import { BUILD_MODE_LEVEL } from "../install/route-access";
import { say, type Said } from "../messages/said";
import type { AgentMode, WritableConfig } from "../types";

/** Lockfiles: changed by package managers, never by hand or by the assistant. */
const LOCKFILES = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "deno.lock",
  "gemfile.lock",
  "composer.lock",
  "cargo.lock",
  "poetry.lock",
  "pipfile.lock",
  "uv.lock",
  "go.sum",
]);

/** Why a path is on the hard deny-list, for the person who asked (the assistant reads it in English), or null. */
export type DenyReason = Said | null;

/**
 * Whether a path is a secrets file's: any part of it, the file's name or a
 * folder's, starts with ".env", in any letter case. So `.env`, `.env.local`,
 * `.env-production`, `.env_local`, `.envrc` and `.ENV` all are, and so is
 * anything kept in a folder named like one (`.envs/production`); `env.d.ts`
 * and `my.env.md` are not.
 *
 * The app never shows, writes, commits or deploys such a file, and every
 * place that decides one of those asks here, so they can't come to disagree.
 *
 * Every part is looked at, not the last alone, because a path can be written
 * in more ways than one: the engine reads `.env/` and `.env/.` as `.env`, so
 * a test of the last part would wave both through.
 *
 * It errs on the side of refusing. A name can't say what a file holds, so a
 * harmless file that happens to start the same way (`.envoy.yaml`) is taken
 * for one too: hiding a file that held no secret costs a person a moment,
 * and showing one that did can't be taken back.
 */
export function isSecretsFile(path: string): boolean {
  return path
    .replace(/\\/g, "/")
    .toLowerCase()
    .split("/")
    .some((part) => part.startsWith(".env"));
}

/**
 * Whether a file of the site may be shown, by its path: not a secrets file
 * (`isSecretsFile`), and not one of the version history's own (anything
 * under a `.git` folder, in any letter case and at any depth).
 *
 * Asked at every way a file's text, lines or changes leave the engine: the
 * server's file and diff routes, the guard an extension reads through, the
 * assistant's tools and the MCP server's. The engine's own `readFile` and
 * `diff` don't ask it, because the engine reads for itself too; so each way
 * out does, and they all ask here so that they can't come to disagree.
 */
export function mayBeShown(path: string): boolean {
  return !path.replace(/\\/g, "/").toLowerCase().split("/").includes(".git") && !isSecretsFile(path);
}

export const SECRETS_NOT_READ = "That is a secrets file, so it isn't read here. Ask the person for what you need from it.";
export const HISTORY_NOT_READ = "That is one of the version history's own files, so it isn't read here. Ask for the site's history instead.";

/**
 * Why a file isn't read for the assistant or for a client of its tools, in a
 * sentence it can act on; null when the file may be shown.
 */
export function notReadReason(path: string): string | null {
  if (isSecretsFile(path)) return SECRETS_NOT_READ;
  return mayBeShown(path) ? null : HISTORY_NOT_READ;
}

/**
 * The hard deny-list. Compared case-insensitively because macOS and Windows
 * filesystems are: `.GIT/config` is `.git/config` there.
 */
export function deniedReason(path: string, mode: AgentMode): DenyReason {
  const segments = path.toLowerCase().split("/");
  const name = segments[segments.length - 1] ?? "";

  if (path === "") return say({ id: "gxh5zqkw", defaultMessage: "The site folder itself can't be overwritten." });
  if (segments.includes(".git")) return say({ id: "oa6dnxd6", defaultMessage: "Version-history files can't be changed from here." });
  if (segments.includes("node_modules")) return say({ id: "dyzp8hu4", defaultMessage: "Installed packages can't be changed from here." });
  if (isSecretsFile(path)) {
    return say({ id: "fk1mhwx5", defaultMessage: "Environment files can hold passwords and keys, so they can't be changed from here." });
  }
  if (LOCKFILES.has(name)) return say({ id: "l2r3w0ad", defaultMessage: "Lockfiles are managed by the package manager and can't be changed by hand." });
  // Dot-directories hold tool state and settings (.vscode, .astro, .github…).
  // Build mode may touch .github/ (workflows are part of a site's source).
  for (let i = 0; i < segments.length - 1; i += 1) {
    const segment = segments[i] ?? "";

    if (!segment.startsWith(".")) continue;
    if (mode === "build" && i === 0 && segment === ".github") continue;
    return say({ id: "i7g7zcpi", defaultMessage: "Files inside hidden settings folders can't be changed from here." });
  }
  return null;
}

const matcherCache = new Map<string, (path: string) => boolean>();

function matcherFor(globs: string[]): (path: string) => boolean {
  const key = JSON.stringify(globs);
  let matcher = matcherCache.get(key);

  if (!matcher) {
    matcher = globs.length === 0 ? () => false : picomatch(globs, { dot: true });
    if (matcherCache.size > 64) matcherCache.clear();
    matcherCache.set(key, matcher);
  }
  return matcher;
}

export function writableGlobs(config: WritableConfig, mode: AgentMode): string[] {
  return mode === "build" ? [...config.content, ...config.build] : [...config.content];
}

export function matchesWritable(path: string, config: WritableConfig, mode: AgentMode): boolean {
  return matcherFor(writableGlobs(config, mode))(path);
}

/** Why `path` may not be written in `mode`, or null when it may. */
export function writeRefusal(path: string, config: WritableConfig, mode: AgentMode): Said | null {
  const denied = deniedReason(path, mode);

  if (denied) return denied;
  if (!matchesWritable(path, config, mode)) {
    // i18n: Content mode and build mode are the assistant's two modes (glossary).
    if (mode === "content") return say({ id: "yuvb0v7r", defaultMessage: "Only content and media can be changed in content mode. Switch to build mode to change the site's code." });
    return say({ id: "mitjtph6", defaultMessage: "This file isn't one the app is allowed to change. Add it to the writable files in the site settings if it should be." });
  }
  return null;
}

/**
 * Who may put a version's files live, decided as a write and a discard
 * decide it, before anything is built: never a file on the deny-list, the
 * settings file only at the settings level, and below build level only the
 * content-writable paths. Throws "forbidden". `paths` are site-relative, as
 * normalizeRepoPath gives them.
 */
export function guardVersionPaths(paths: string[], writable: WritableConfig): void {
  for (const path of paths) {
    const denied = deniedReason(path, "build");

    if (denied) throw new GalleyError("forbidden", denied, path);
  }
  if (paths.some(isSiteSettingsPath)) requireSiteSettings();
  if (!callerMay(BUILD_MODE_LEVEL) && paths.some((path) => writeRefusal(path, writable, "content") !== null)) requireBuildMode();
}
