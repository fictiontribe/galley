// What a rehearsal needs beside scripts/rehearse/hosted.mjs to run the server
// as a program that embeds Galley (scripts/rehearse/embedded-host.ts, from
// source) and to show the site's preview without installing anything: the
// starter's packages linked in, and a web app at least as new as its sources.
//
//   const server = await embed(harness, home, { program: join(ROOT, "scripts/rehearse/embedded-host.ts"), env, port });
//   linkStarterModules(home, "starters/astro-starter");
import { existsSync, mkdirSync, readdirSync, statSync, symlinkSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { Failed, ROOT, freePort } from "./hosted.mjs";

// tsx's loader by its path: the program runs in the scratch folder, where none is found by name. Not tsx's command
// line, which opens a socket in TMPDIR, and the scratch folder's path is too long for one on macOS.
const TSX = pathToFileURL(join(ROOT, "node_modules/tsx/dist/loader.mjs")).href;

/**
 * `program` (a .ts file) in place of `galley serve`, through the harness: the same environment and wait, stopped
 * and its output kept the same way. It is told to listen on 127.0.0.1 and `port`.
 *
 * @param {{ serve(home: string, options: { command: string[]; env: Record<string, string>; port: number }): Promise<import("./hosted.mjs").Server> }} harness
 * @param {string} home
 * @param {{ program: string; env?: Record<string, string>; port?: number }} options
 * @returns {Promise<import("./hosted.mjs").Server>}
 */
export async function embed(harness, home, { program, env = {}, port: given }) {
  const port = given ?? (await freePort());

  return harness.serve(home, { command: ["--import", TSX, program, "--host", "127.0.0.1", "--port", String(port)], env, port });
}

/**
 * The starter's installed packages, for the site first run put in `home`: a real node_modules folder holding a
 * link to each. A link to the whole folder would be one of the site's changes (git's `node_modules/` rule matches
 * folders only), and the dev server would write its caches into the repository's starter through it.
 *
 * @param {string} home
 * @param {string} starter  Repository-relative, e.g. "starters/astro-starter".
 */
export function linkStarterModules(home, starter) {
  const from = join(ROOT, starter, "node_modules");
  const site = join(home, "site");

  if (!existsSync(from)) throw new Failed(`${starter} has no node_modules, so its preview would have to install. Run pnpm install, then run this again.`);
  if (!existsSync(join(site, "package.json"))) throw new Failed(`The site isn't in ${site}, where first run puts it, so its packages can't be linked there.`);
  mkdirSync(join(site, "node_modules"));
  // Other dot-folders are the dev server's caches (.vite, .astro): the site's own.
  for (const name of readdirSync(from)) {
    if (name === ".bin" || !name.startsWith(".")) symlinkSync(join(from, name), join(site, "node_modules", name));
  }
}

/** Why packages/web/dist isn't the web app as its sources are now, in a sentence that says what to run; null when it is. */
export function staleWebApp() {
  const built = join(ROOT, "packages/web/dist/index.html");
  const build = "Run pnpm --filter @galley/web build, then run this again.";

  if (!existsSync(built)) return `The web app isn't built yet. ${build}`;
  let newest = { path: "", at: 0 };

  for (const folder of ["packages/web/src", "packages/core/src"]) {
    for (const entry of readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      const at = statSync(path).mtimeMs;

      if (at > newest.at) newest = { path, at };
    }
  }
  return newest.at > statSync(built).mtimeMs ? `The web app was built before ${relative(ROOT, newest.path)} changed. ${build}` : null;
}
