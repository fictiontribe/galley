/**
 * Plain-English classifier for preview install, startup, timeout, and runtime failures.
 *
 * Pure: inspects captured dev-server/installer logs and exit metadata and returns a
 * calm, actionable explanation when a known failure pattern matches, or null so the
 * controller falls back to its generic status message while keeping the raw log in
 * technical details.
 */
import { say, type Said } from "../../messages/said";
import { stripAnsi } from "../exec";

export interface PreviewFailureContext {
  exitCode?: number | null;
  signal?: string | null;
  phase?: "install" | "start" | "running" | "timeout";
}

function cleanLog(log: string[]): string {
  return log.map((line) => stripAnsi(line)).join("\n");
}

function isRelativeImport(specifier: string): boolean {
  return specifier.startsWith("./") || specifier.startsWith("../") || specifier.startsWith("/");
}

/**
 * Classifies common preview/dev-server/install failures into plain English.
 * Returns null when no known failure pattern is recognized.
 */
export function diagnosePreviewFailure(log: string[], options: PreviewFailureContext = {}): Said | null {
  const text = cleanLog(log);

  // 1. Vite failed to resolve package entry (e.g. vendored file: dependency missing dist/)
  const viteEntry = /Failed to resolve entry for package ["'`]([^"'`]+)["'`]/i.exec(text);
  const missingEntry = (pkg: string) =>
    // i18n: {pkg} is an npm package's name. "file:" dependency, dist/ and .gitignore stay as written.
    say({ id: "c87aw3vy", defaultMessage: "The preview couldn't load the package “{pkg}” because its entry files are missing. If it's a local file: dependency, its dist/ folder may be excluded by .gitignore or not built yet — commit or build those files, or reinstall dependencies." }, { pkg });

  if (viteEntry) return missingEntry(viteEntry[1]!);
  if (/\bpackageEntryFailure\b/i.test(text)) {
    const nearby = /package ["'`]([^"'`]+)["'`]/i.exec(text)?.[1];
    return nearby
      ? missingEntry(nearby)
      : say({ id: "dh9h8zty", defaultMessage: "The preview couldn't resolve a package's entry files. A local file: dependency's dist/ folder may be excluded by .gitignore, or dependencies may need to be reinstalled." });
  }

  // 2. Package manager install errors (pnpm / npm / yarn / bun)
  if (/ERR_PNPM_OUTDATED_LOCKFILE|Cannot install with ["']?frozen-lockfile["']?|lockfile is out of date|Your lockfile needs to be updated/i.test(text)) {
    return say({ id: "up08462n", defaultMessage: "Dependency install failed because the lockfile is out of date with package.json. Run your package manager's install locally and commit the updated lockfile." });
  }
  if (
    /\b(?:E401|E403|ERR_PNPM_FETCH_401|ERR_PNPM_FETCH_403)\b/i.test(text) ||
    ((options.phase === "install" || /npm (?:ERR!|error)|ERR_PNPM/i.test(text)) && /\b(?:401 Unauthorized|403 Forbidden)\b/i.test(text))
  ) {
    return say({ id: "wm7wkqzx", defaultMessage: "Dependency install was rejected by the package registry (authentication or permission error). Check that any private registry tokens are configured for this environment." });
  }
  if (
    /\b(?:E404|ERR_PNPM_FETCH_404)\b/i.test(text) ||
    ((options.phase === "install" || /npm (?:ERR!|error)|ERR_PNPM/i.test(text)) && /\b404 Not Found\b/i.test(text))
  ) {
    return say({ id: "geeg4zry", defaultMessage: "Dependency install couldn't find a package in the registry (404). Check the package names and versions in package.json, or whether a private package requires registry authentication." });
  }
  const installNet = /\b(ENOTFOUND|EAI_AGAIN)\b/i.exec(text) ?? /\b(ERR_PNPM_META_FETCH_FAIL)\b/i.exec(text);
  if (installNet && (options.phase === "install" || /npm (?:ERR!|error)|ERR_PNPM|registry|yarn|bun/i.test(text))) {
    // i18n: {code} is a network error code, such as ENOTFOUND.
    return say({ id: "mf383pgz", defaultMessage: "Dependency install couldn't reach the package registry ({code}). Check the network connection or registry configuration and try again." }, { code: installNet[1]!.toUpperCase() });
  }

  // 3. Out of memory / SIGKILL
  if (
    /JavaScript heap out of memory|FATAL ERROR:[^\n]*Allocation failed|\bENOMEM\b|Out of memory/i.test(text) ||
    options.signal === "SIGKILL" ||
    options.exitCode === 137 ||
    /exited \(SIGKILL\)/i.test(text)
  ) {
    return say({ id: "nnp6mg9t", defaultMessage: "The preview ran out of memory and was stopped. Close other running previews or increase the memory limit for this server, then restart the preview." });
  }

  // 4. Port conflict (EADDRINUSE)
  const portConflict = /\bEADDRINUSE\b|address already in use|Port (\d{2,5}) is already in use/i.exec(text);
  if (portConflict) {
    const port = portConflict[1] ?? /(?:address already in use|EADDRINUSE)[^\n]*?:(\d{2,5})\b/i.exec(text)?.[1];
    // i18n: {port} is a port number.
    if (port) return say({ id: "be7o0p3l", defaultMessage: "Port {port} is already in use by another program, so the preview couldn't start on it. Stop the other program or choose a different preview port in site settings." }, { port });
    return say({ id: "tkolm0kn", defaultMessage: "The preview's port is already in use by another program. Stop the other program or choose a different preview port in site settings." });
  }

  // 5. Astro content collection schema errors
  if (/\b(?:InvalidContentEntryDataError|ContentCollectionConfigError|ContentEntryDataError)\b/.test(text)) {
    const fileMatch = /\b(src\/content(?:\.config\.(?:ts|mts|js|mjs)|\/[^\s:'",)]+))/.exec(text);
    // i18n: {path} is a file path in the site.
    if (fileMatch) return say({ id: "qouevbuy", defaultMessage: "The site's content doesn't match its content collection schema ({path}). Check the front matter or content schema in src/content.config.ts and fix the invalid field." }, { path: fileMatch[1]! });
    return say({ id: "spp4plot", defaultMessage: "The site's content doesn't match its content collection schema. Check the front matter or content schema in src/content.config.ts and fix the invalid field." });
  }

  // 6. Missing environment variable errors
  const missingEnvMatch =
    /Missing (?:required )?env(?:ironment)? var(?:iable)?s?:?\s*["'`]?([A-Z][A-Z0-9_]{1,})["'`]?/i.exec(text) ??
    /Environment variable\s+["'`]?([A-Z][A-Z0-9_]{1,})["'`]?\s+(?:is not set|is required|is missing|must be set)/i.exec(text) ??
    /(?:import\.meta\.env|process\.env)\.([A-Z][A-Z0-9_]+)\s+(?:is not defined|is undefined|is missing|must be set)/i.exec(text) ??
    /ReferenceError:\s*([A-Z][A-Z0-9]*_[A-Z0-9_]+)\s+is not defined/.exec(text);
  if (missingEnvMatch) {
    // i18n: {name} is an environment variable's name, such as API_KEY.
    return say({ id: "q544z9nv", defaultMessage: "The site requires the environment variable {name}, which isn't set. Add {name} to your .env file or hosting environment, then restart the preview." }, { name: missingEnvMatch[1]! });
  }
  if (/Missing (?:required )?env(?:ironment)? variable/i.test(text)) {
    return say({ id: "ypkbf3fb", defaultMessage: "The site is missing a required environment variable. Add the missing variable to your .env file or hosting environment, then restart the preview." });
  }

  // 7. Missing module / package (ERR_MODULE_NOT_FOUND / Cannot find package / Cannot find module)
  const missingModule =
    /Cannot find package ['"]([^'"]+)['"]/i.exec(text) ??
    /Cannot find module ['"]([^'"]+)['"]/i.exec(text) ??
    /ERR_MODULE_NOT_FOUND[^\n'"]*['"]([^'"]+)['"]/i.exec(text);
  if (missingModule) {
    const spec = missingModule[1]!;
    if (isRelativeImport(spec)) {
      // i18n: {path} is an import path in the site's code.
      return say({ id: "ah1pub2n", defaultMessage: "The preview couldn't find the file “{path}”. Check that the file exists and its import path is spelled correctly, then restart the preview." }, { path: spec });
    }
    // i18n: {pkg} is an npm package's name.
    return say({ id: "f8acc640", defaultMessage: "The preview couldn't find the package “{pkg}”. Install it or check package.json and reinstall dependencies, then restart the preview." }, { pkg: spec });
  }

  // 8. Astro / Vite config syntax or load errors
  const configFileMatch = /\b((?:astro|vite)\.config\.(?:mjs|mts|ts|js|cjs))\b/i.exec(text);
  if (configFileMatch && /(?:SyntaxError|TypeError|ReferenceError|Error|failed to load config|Unexpected token|Could not load)/i.test(text)) {
    // i18n: {file} is a config file's name, such as astro.config.mjs.
    return say({ id: "en6e7eb0", defaultMessage: "There's a syntax or configuration error in {file}. Fix the error shown in the technical details for {file}, then restart the preview." }, { file: configFileMatch[1]! });
  }

  // 9. Network failure outside explicit install markers
  if (installNet) {
    // i18n: {code} is a network error code, such as ENOTFOUND.
    return say({ id: "s5z0jc04", defaultMessage: "The preview hit a network lookup error ({code}). Check the network connection and try restarting the preview." }, { code: installNet[1]!.toUpperCase() });
  }

  return null;
}
