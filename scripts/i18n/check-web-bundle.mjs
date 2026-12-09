#!/usr/bin/env node
// Fails when the server's words reach the browser: the server-side catalogs (packages/core/src/locales, the
// pseudo-language and every translation) are for the server alone, and the web keeps its own. Scans every .js file
// under the built web app for a distinctive piece of any server translation, except a message whose English the web
// has too (its own catalog says that one).
//
//   node scripts/i18n/check-web-bundle.mjs [<dist dir>] [--catalogs <dir>] [--web-catalogs <dir>]
//
// A piece is the longest run of a message's own text (ICU syntax aside) without quotes or backslashes, at least 12
// characters long; \uXXXX escapes in the bundle are read as the characters they stand for.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { TYPE, parse } from "@formatjs/icu-messageformat-parser";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MIN = 12;

/** A message's longest run of literal text, plural and select branches included (`all`: every run, a line each); nothing for one that doesn't parse. */
function textOf(message, all = false) {
  const runs = [];
  const walk = (elements) => {
    for (const element of elements) {
      if (element.type === TYPE.literal) runs.push(element.value);
      else if (element.type === TYPE.plural || element.type === TYPE.select) for (const option of Object.values(element.options)) walk(option.value);
      else if (element.type === TYPE.tag) walk(element.children);
      else runs.push("\n");
    }
  };
  try {
    walk(parse(message));
  } catch {
    return "";
  }
  const lines = runs.join("").split("\n");
  return all ? lines.join("\n") : lines.reduce((longest, run) => (run.length > longest.length ? run : longest), "");
}

const englishOf = (folder) => (existsSync(join(folder, "en.json")) ? JSON.parse(readFileSync(join(folder, "en.json"), "utf8")) : {});

/** Every message text in `folder`'s catalogs, the web's own: a piece found there is the web's words too, so no evidence. */
function catalogText(folder) {
  if (!folder || !existsSync(folder)) return "";
  return readdirSync(folder)
    .filter((file) => file.endsWith(".json"))
    .flatMap((file) => Object.values(JSON.parse(readFileSync(join(folder, file), "utf8"))).map((entry) => textOf(typeof entry === "string" ? entry : (entry?.message ?? ""), true)))
    .join("\n");
}

/** The distinctive piece of each translated message in `folder`'s catalogs (not en.json, the English, nor a translation that is the English unchanged), but those whose English `webFolder`'s catalog has too, or whose piece the web's own catalogs say. */
export function serverPieces(folder, webFolder) {
  const english = englishOf(folder);
  const shared = new Set(webFolder ? Object.values(englishOf(webFolder)).map((entry) => entry.message) : []);
  const webWords = catalogText(webFolder);
  const pieces = new Map();
  for (const name of readdirSync(folder).filter((file) => file.endsWith(".json") && file !== "en.json")) {
    for (const [id, entry] of Object.entries(JSON.parse(readFileSync(join(folder, name), "utf8")))) {
      const message = typeof entry === "string" ? entry : entry?.message;
      // A translation that keeps the English as it is (a third party's own field name, such as “Access Key ID”) says
      // nothing about which catalog reached the browser: the English is left out above, so this is too.
      if (typeof message !== "string" || message === english[id]?.message || shared.has(english[id]?.message)) continue;
      const piece = textOf(message)
        .split(/['"\\#<>]/)
        .reduce((longest, part) => (part.trim().length > longest.length ? part.trim() : longest), "");
      if (piece.length >= MIN && !webWords.includes(piece)) pieces.set(piece, `${name.slice(0, -".json".length)} ${id}`);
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
