#!/usr/bin/env node
// Fails when the server's words reach the browser: the server-side catalogs (packages/core/src/locales, the
// pseudo-language and every translation) are for the server alone, and the web keeps its own. Scans every .js file
// under the built web app for a distinctive piece of any server translation, except a message whose English the web
// has too (its own catalog says that one).
//
//   node scripts/i18n/check-web-bundle.mjs [<dist dir>] [--catalogs <dir>] [--web-catalogs <dir>]
//
// A piece is the longest run of a message without quotes, backslashes or ICU syntax, at least 12 characters long;
// \uXXXX escapes in the bundle are read as the characters they stand for.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MIN = 12;

const englishOf = (folder) => (existsSync(join(folder, "en.json")) ? JSON.parse(readFileSync(join(folder, "en.json"), "utf8")) : {});

/** The distinctive piece of each translated message in `folder`'s catalogs (not en.json, the English), but those whose English `webFolder`'s catalog has too. */
export function serverPieces(folder, webFolder) {
  const english = englishOf(folder);
  const shared = new Set(webFolder ? Object.values(englishOf(webFolder)).map((entry) => entry.message) : []);
  const pieces = new Map();
  for (const name of readdirSync(folder).filter((file) => file.endsWith(".json") && file !== "en.json")) {
    for (const [id, entry] of Object.entries(JSON.parse(readFileSync(join(folder, name), "utf8")))) {
      const message = typeof entry === "string" ? entry : entry?.message;
      if (typeof message !== "string" || shared.has(english[id]?.message)) continue;
      const piece = message.split(/['"\\{}#<>]/).reduce((longest, part) => (part.trim().length > longest.length ? part.trim() : longest), "");
      if (piece.length >= MIN) pieces.set(piece, `${name.slice(0, -".json".length)} ${id}`);
    }
  }
  return pieces;
}

const unescape = (text) => text.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16))).replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)));

/** @returns {string[]} "file: language id" for each server piece found in the bundle. */
export function findServerWords(dist, catalogs, webCatalogs) {
  const walk = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(folder, entry.name)) : [join(folder, entry.name)]));
  const pieces = serverPieces(catalogs, webCatalogs);
  const found = [];
  for (const file of walk(dist).filter((path) => path.endsWith(".js"))) {
    const text = unescape(readFileSync(file, "utf8"));
    for (const [piece, where] of pieces) if (text.includes(piece)) found.push(`${relative(dist, file)}: ${where} (“${piece}”)`);
  }
  return found;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--catalogs");
  const catalogs = at >= 0 ? resolve(args[at + 1]) : join(root, "packages/core/src/locales");
  const webAt = args.indexOf("--web-catalogs");
  const webCatalogs = webAt >= 0 ? resolve(args[webAt + 1]) : join(root, "packages/web/src/locales");
  const dist = resolve(args.find((arg, index) => !arg.startsWith("--") && !["--catalogs", "--web-catalogs"].includes(args[index - 1])) ?? join(root, "packages/web/dist"));
  if (!existsSync(dist)) {
    console.error(`error: ${dist} doesn't exist: build the web app first (pnpm --filter @galley/web build).`);
    process.exit(2);
  }
  const found = findServerWords(dist, catalogs, webCatalogs);
  const checked = serverPieces(catalogs, webCatalogs).size;
  if (found.length > 0) {
    console.error(`error: the server's words reached the browser (${found.length}): its catalogs must never be imported by the web.\n${found.slice(0, 20).join("\n")}`);
    process.exit(1);
  }
  console.log(`No server words in ${relative(root, dist) || dist}: ${checked} translated messages checked.`);
}
