#!/usr/bin/env node
// Fails when a `var(--x)` in the brand CSS or the web app's source names a custom property nothing
// defines. A browser drops the whole declaration for an undefined var with no fallback, silently (a
// `font` shorthand that loses its family, a gap that falls to zero), and a fallback on a name defined
// nowhere is a token that does not exist: `var(--space-2-5, 10px)` always means 10px.
//
// Defined means one of: `--x:` in brand/*.css or any CSS under packages/web/src; `@property --x`;
// `"--x"` written as a string in the web app's TS/TSX (style objects, setProperty); or a name the
// theme code in packages/core/src/themes writes on <html> (`--theme-${seed}` counts as `--theme-…`).
// A var inside a fallback is checked on its own; a name built at run time (`var(--person-${n})`)
// passes when some defined name starts with its fixed part.
//
//   node packages/web/scripts/check-css-vars.mjs
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const blank = (match) => match.replace(/[^\n]/g, " ");

/** Blanks comments, keeping line numbers. A block comment opens only after a line start, space or punctuation, so `accept="image/*"` is not one. */
export function stripComments(text, path) {
  const withoutBlocks = text.replace(/(^|[^\w"'/])(\/\*[\s\S]*?\*\/)/gm, (match, lead, comment) => lead + blank(comment));
  return path.endsWith(".css") ? withoutBlocks : withoutBlocks.replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (match, lead) => lead + blank(match.slice(lead.length)));
}

/** `file:line  var(--x)` for every use in `checked` that neither `checked` nor `definers` defines. Files are `{ path, text }`, comments already stripped. */
export function undefinedVars(checked, definers = []) {
  const defined = new Set();
  const prefixes = new Set();
  for (const { path, text } of [...checked, ...definers]) {
    if (path.endsWith(".css")) {
      for (const match of text.matchAll(/(?:^|[;{\s])(--[\w-]+)\s*:|@property\s+(--[\w-]+)/g)) defined.add(match[1] ?? match[2]);
      continue;
    }
    for (const match of text.matchAll(/["'`](--[\w-]+)(["'`]|\$\{)/g)) (match[2] === "${" ? prefixes : defined).add(match[1]);
  }
  const isDefined = (name, dynamic) =>
    dynamic ? [...defined, ...prefixes].some((known) => known.startsWith(name)) : defined.has(name) || [...prefixes].some((prefix) => name.startsWith(prefix));

  const missing = [];
  for (const { path, text } of checked) {
    for (const match of text.matchAll(/var\(\s*(--[\w-]+)(\$\{)?/g)) {
      if (isDefined(match[1], Boolean(match[2]))) continue;
      missing.push(`${path}:${text.slice(0, match.index).split("\n").length}  var(${match[1]})`);
    }
  }
  return missing;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");
  const REPO = join(WEB, "../..");
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]));
  const read = (path) => ({ path: relative(REPO, path), text: stripComments(readFileSync(path, "utf8"), path) });
  const notTest = (path) => !/\.test\.tsx?$/.test(path);

  const checked = [
    ...readdirSync(join(REPO, "brand")).filter((name) => name.endsWith(".css")).map((name) => join(REPO, "brand", name)),
    ...walk(join(WEB, "src")).filter((path) => /\.(css|tsx?)$/.test(path) && notTest(path)),
  ].map(read);
  const themeCode = walk(join(REPO, "packages/core/src/themes")).filter((path) => path.endsWith(".ts") && notTest(path)).map(read);

  const missing = undefinedVars(checked, themeCode);
  if (missing.length > 0) {
    console.error(`Undefined CSS custom properties:\n  ${missing.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`CSS custom properties: every var() in ${checked.length} files is defined.`);
}
