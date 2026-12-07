#!/usr/bin/env node
// A package's message catalogs, kept from its source. A descriptor is a message written where it is
// used: an object literal with a `defaultMessage` (in intl.formatMessage(…), in message({…}), in a
// module constant, passed to any helper) or a JSX element with a defaultMessage attribute. Its
// English stays in the source. Its `id` is written once, by extract, and never changes after that.
//
//   node scripts/i18n/messages.mjs extract --package <dir>
//       write an id into each descriptor that has none, then src/locales/en.json (the English) and
//       src/locales/messages.d.ts (each message's values, for react-intl's type checks)
//   node scripts/i18n/messages.mjs compile --package <dir>
//       write src/locales/en-XA.json, the pseudo-locale, from en.json
//   node scripts/i18n/messages.mjs check --package <dir> [--strict]
//       fail when the extraction is out of date, or a translation is malformed, doesn't parse, or takes
//       other values than its English; with --strict also on missing, extra, stale or draft ones
//       (a missing translation falls back to English at runtime)
//
// A translation (src/locales/<tag>.json) keeps `source`, a hash of the English it was made from, so
// a change to the English shows as stale; `draft: true` marks one still to be reviewed.
import { createHash, randomInt } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TYPE, parse } from "@formatjs/icu-messageformat-parser";
import { printAST } from "@formatjs/icu-messageformat-parser/printer.js";

const ts = createRequire(import.meta.url)("typescript");

/** @typedef {{ id: string | undefined, message: string, description: string | undefined, line: number, at: number, jsx: boolean }} Descriptor `at` is where extract writes the id. */
/** @typedef {Record<string, { message: string, description?: string, files: string[] }>} English en.json */
/** @typedef {Record<string, { message: string, source: string, draft?: boolean }>} Translations <tag>.json */
/** @typedef {{ messages: number, missing: string[], extra: string[], stale: string[], draft: string[], syntax: string[], mismatch: string[], malformed: string[] }} Comparison */

const ENGLISH = "src/locales/en.json";
const REGISTRY = "src/locales/messages.d.ts";
const PSEUDO = "src/locales/en-XA.json";
const EXTRACT = "pnpm i18n:extract";
const COMPILE = "pnpm i18n:compile";

const literalText = (node) => (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined);
const propertyName = (name) => (name && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? name.text : undefined);

/** @returns {{ descriptors: Descriptor[], errors: string[] }} The descriptors in one file; `fileName` (relative to the package) is used in errors and picks TSX parsing. */
export function findDescriptors(sourceText, fileName) {
  const options = { languageVersion: ts.ScriptTarget.Latest, jsDocParsingMode: ts.JSDocParsingMode.ParseNone };
  const file = ts.createSourceFile(fileName, sourceText, options, false, fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lineOf = (node) => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
  /** @type {Descriptor[]} */
  const descriptors = [];
  const errors = [];

  /** `fields`: a field's name → the node to point at and its value (undefined when it has none, like `{ id }`). */
  const take = (node, fields, at, jsx) => {
    const problems = [];
    const text = (name) => {
      const field = fields.get(name);
      if (!field) return undefined;
      const value = literalText(field.value);
      if (value === undefined || (name === "id" && !value)) {
        const expected = name === "id" ? "a non-empty string literal" : "a string literal or a template literal without substitutions";
        problems.push(`${fileName}:${lineOf(field.at)} ${name} must be ${expected}`);
      }
      return value;
    };
    const message = text("defaultMessage");
    const description = text("description");
    const id = text("id");
    if (message !== undefined) {
      try {
        parse(message);
      } catch (error) {
        problems.push(`${fileName}:${lineOf(fields.get("defaultMessage").at)} defaultMessage is not a valid ICU message (${error.message}): ${JSON.stringify(message)}`);
      }
    }
    if (problems.length > 0) errors.push(...problems);
    else descriptors.push({ id, message, description, line: lineOf(node), at, jsx });
  };

  const visit = (node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const fields = new Map(
        node.properties.flatMap((property) => {
          const name = propertyName(property.name);
          return name ? [[name, { at: property, value: ts.isPropertyAssignment(property) ? property.initializer : undefined }]] : [];
        }),
      );
      if (fields.has("defaultMessage")) take(node, fields, node.properties[0].getStart(file), false);
    } else if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const fields = new Map(
        node.attributes.properties.filter(ts.isJsxAttribute).map((attribute) => {
          const value = attribute.initializer && ts.isJsxExpression(attribute.initializer) ? attribute.initializer.expression : attribute.initializer;
          return [attribute.name.getText(file), { at: attribute, value }];
        }),
      );
      if (fields.has("defaultMessage")) take(node, fields, node.attributes.properties[0].getStart(file), true);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { descriptors, errors };
}

/** `sourceText` with an id written into each of its descriptors that has none, as the first property or attribute. An existing id is never touched. */
export function insertIds(sourceText, descriptors, newId) {
  let text = sourceText;
  for (const { at, jsx } of descriptors.filter((descriptor) => descriptor.id === undefined).sort((a, b) => b.at - a.at)) {
    const indent = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
    const id = newId();
    const field = jsx ? `id="${id}"` : `id: "${id}",`;
    text = `${text.slice(0, at)}${field}${/^[ \t]*$/.test(indent) ? `\n${indent}` : " "}${text.slice(at)}`;
  }
  return text;
}

/** Each value a message takes, by name, with how it is used: argument, number, date, time, select, plural, selectordinal or tag. */
function placeholders(elements, found = new Map()) {
  for (const element of elements) {
    if (element.type === TYPE.literal || element.type === TYPE.pound) continue;
    const kind = element.type === TYPE.plural && element.pluralType === "ordinal" ? "selectordinal" : TYPE[element.type];
    found.set(element.value, (found.get(element.value) ?? new Set()).add(kind));
    for (const option of Object.values(element.options ?? {})) placeholders(option.value, found);
    if (element.children) placeholders(element.children, found);
  }
  return found;
}

const VALUE_TYPES = { argument: "MessageValue", date: "Date | number", time: "Date | number", select: "string", number: "number", plural: "number", selectordinal: "number", tag: "MessageTag" };
/** Widest first: a value used two ways gets the later (narrower) type, so `{n}` and `{n, plural, …}` make `n` a number. */
const NARROWING = ["MessageValue", "Date | number", "string", "number", "MessageTag"];
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** messages.d.ts for an English catalog: each id's values, for react-intl's `FormatjsIntl.MessageArguments`. */
export function registryText(english) {
  const entries = Object.keys(english)
    .sort()
    .map((id) => {
      const values = [...placeholders(parse(english[id].message))].map(([name, kinds]) => {
        const type = [...kinds].map((kind) => VALUE_TYPES[kind]).sort((a, b) => NARROWING.indexOf(b) - NARROWING.indexOf(a))[0];
        return `${IDENTIFIER.test(name) ? name : JSON.stringify(name)}: ${type}`;
      });
      return `      ${JSON.stringify(id)}: {${values.length > 0 ? ` ${values.join("; ")} ` : ""}};`;
    });
  const body = entries.length > 0 ? `{\n${entries.join("\n")}\n    }` : "{}";
  return `// Generated by \`${EXTRACT}\` from the messages in src. Do not edit.
import type { MessageTag, MessageValue } from "react-intl";

declare global {
  namespace FormatjsIntl {
    interface MessageArguments ${body}
  }
}
`;
}

const ACCENTED_UPPER = [..."ȦƁƇḒḖƑƓĦĪĴĶĿḾȠǾƤɊŘŞŦŬṼẆẊẎẐ"];
const ACCENTED_LOWER = [..."ȧƀƈḓḗƒɠħīĵķŀḿƞǿƥɋřşŧŭṽẇẋẏẑ"];
const VOWEL = /[aeiouy]/i;
const accent = (char) => (/[A-Z]/.test(char) ? ACCENTED_UPPER[char.charCodeAt(0) - 65] : /[a-z]/.test(char) ? ACCENTED_LOWER[char.charCodeAt(0) - 97] : char);

/** About 40% longer, by repeating its vowels (the extra spread over them in order), with every letter accented. */
function pseudoText(text) {
  const chars = [...text];
  const vowels = chars.filter((char) => VOWEL.test(char)).length;
  const extra = vowels > 0 ? Math.round(chars.length * 0.4) : 0;
  let seen = 0;
  return chars
    .map((char) => {
      if (!VOWEL.test(char)) return accent(char);
      return accent(char).repeat(1 + Math.floor(extra / vowels) + (seen++ < extra % vowels ? 1 : 0));
    })
    .join("");
}

const pseudoElements = (elements) =>
  elements.map((element) => {
    if (element.type === TYPE.literal) return { type: TYPE.literal, value: pseudoText(element.value) };
    if (element.options) return { ...element, options: Object.fromEntries(Object.entries(element.options).map(([key, option]) => [key, { ...option, value: pseudoElements(option.value) }])) };
    if (element.children) return { ...element, children: pseudoElements(element.children) };
    return element;
  });

/** The en-XA form of a message: its text accented, lengthened and bracketed; values, `#`, tags and plural and select keys as they were. */
export const pseudoLocalize = (message) => `[${printAST(pseudoElements(parse(message)))}]`;

/** The hash a translation keeps of the English it was made from. */
export const sourceHash = (message) => createHash("sha256").update(message).digest("hex").slice(0, 8);

/** @returns {Translations} */
const pseudoCatalog = (english) =>
  Object.fromEntries(
    Object.keys(english)
      .sort()
      .map((id) => [id, { message: pseudoLocalize(english[id].message), source: sourceHash(english[id].message) }]),
  );

const describeValues = (found) =>
  [...found]
    .flatMap(([name, kinds]) => [...kinds].map((kind) => (kind === "tag" ? `<${name}>` : kind === "argument" ? `{${name}}` : `{${name}, ${kind}}`)))
    .sort()
    .join(" ") || "no values";

const ENTRY_KEYS = new Set(["message", "source", "draft"]);
const isEntry = (entry) =>
  entry !== null &&
  typeof entry === "object" &&
  typeof entry.message === "string" &&
  typeof entry.source === "string" &&
  /^[0-9a-f]{8}$/.test(entry.source) &&
  (entry.draft === undefined || typeof entry.draft === "boolean") &&
  Object.keys(entry).every((key) => ENTRY_KEYS.has(key));

/** @returns {Comparison} A translation catalog against the English. Plural categories may differ by language, so only value names, kinds and tags are compared. */
export function compareCatalog(english, catalog) {
  /** @type {Comparison} */
  const result = { messages: 0, missing: [], extra: [], stale: [], draft: [], syntax: [], mismatch: [], malformed: [] };
  if (catalog === null || typeof catalog !== "object" || Array.isArray(catalog)) return { ...result, malformed: ["not an object of messages by id"] };
  for (const [id, entry] of Object.entries(catalog)) {
    result.messages++;
    if (!isEntry(entry)) {
      result.malformed.push(`${id}: expected { "message": string, "source": 8 hex digits, "draft"?: boolean }`);
      continue;
    }
    if (!Object.hasOwn(english, id)) {
      result.extra.push(id);
      continue;
    }
    if (entry.source !== sourceHash(english[id].message)) result.stale.push(id);
    if (entry.draft) result.draft.push(id);
    let translated;
    try {
      translated = parse(entry.message);
    } catch (error) {
      result.syntax.push(`${id}: ${error.message}`);
      continue;
    }
    const expected = describeValues(placeholders(parse(english[id].message)));
    const actual = describeValues(placeholders(translated));
    if (expected !== actual) result.mismatch.push(`${id}: the English takes ${expected}, this takes ${actual}`);
  }
  result.missing = Object.keys(english).filter((id) => !Object.hasOwn(catalog, id));
  return result;
}

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const readText = (dir, path) => (existsSync(join(dir, path)) ? readFileSync(join(dir, path), "utf8") : undefined);
const writeText = (dir, path, text) => {
  if (readText(dir, path) === text) return false;
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
  return true;
};

/** Every source file of the package, relative to it: src/**\/*.{ts,tsx}, without .d.ts files and src/locales. */
function sourceFiles(dir) {
  const walk = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(folder, entry.name)) : [join(folder, entry.name)]));
  return walk(join(dir, "src"))
    .map((path) => relative(dir, path).replace(/\\/g, "/"))
    .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts") && !path.startsWith("src/locales/"))
    .sort();
}

/** @returns {{ path: string, text: string, descriptors: Descriptor[], errors: string[] }[]} */
const scan = (dir) =>
  sourceFiles(dir).map((path) => {
    const text = readFileSync(join(dir, path), "utf8");
    return { path, text, ...(text.includes("defaultMessage") ? findDescriptors(text, path) : { descriptors: [], errors: [] }) };
  });

/** @returns {{ english: English, errors: string[] }} The descriptors with an id, merged by id; one id with two messages is an error. */
function collect(files) {
  const byId = new Map();
  const errors = [];
  for (const { path, descriptors } of files) {
    for (const { id, message, description, line } of descriptors) {
      if (id === undefined) continue;
      const place = `${path}:${line}`;
      const seen = byId.get(id);
      if (!seen) {
        byId.set(id, { message, description, files: new Set([path]), place });
      } else if (seen.message !== message || (seen.description !== undefined && description !== undefined && seen.description !== description)) {
        const what = seen.message !== message ? `two messages, ${JSON.stringify(seen.message)} and ${JSON.stringify(message)}` : "two descriptions";
        errors.push(`the id ${JSON.stringify(id)} has ${what}, at ${seen.place} and ${place}. A copied descriptor keeps its id: delete the id from the copy and run ${EXTRACT} again.`);
      } else {
        seen.files.add(path);
        seen.description ??= description;
      }
    }
  }
  const english = Object.fromEntries(
    [...byId.keys()].sort().map((id) => {
      const { message, description, files: used } = byId.get(id);
      return [id, { message, ...(description === undefined ? {} : { description }), files: [...used].sort() }];
    }),
  );
  return { english, errors };
}

const ID_FIRST = "abcdefghijklmnopqrstuvwxyz";
const ID_REST = `${ID_FIRST}0123456789`;
/** A new 8-character id, none of `taken`. It starts with a letter: an object puts number-like keys first, out of sort order. */
function idMaker(taken) {
  return () => {
    let id;
    do id = ID_FIRST[randomInt(26)] + Array.from({ length: 7 }, () => ID_REST[randomInt(36)]).join("");
    while (taken.has(id));
    taken.add(id);
    return id;
  };
}

const failure = (errors) => ({ output: errors.map((error) => `error: ${error}`).join("\n"), code: 1 });

function extract(dir) {
  const scanned = scan(dir);
  const errors = [...scanned.flatMap((file) => file.errors), ...collect(scanned).errors];
  if (errors.length > 0) return failure(errors);
  const newId = idMaker(new Set(scanned.flatMap((file) => file.descriptors.map((descriptor) => descriptor.id)).filter(Boolean)));
  const files = scanned.map((file) => {
    if (file.descriptors.every((descriptor) => descriptor.id !== undefined)) return file;
    const text = insertIds(file.text, file.descriptors, newId);
    return { ...file, text, ...findDescriptors(text, file.path) };
  });
  const { english } = collect(files);
  const written = [];
  for (const [index, file] of files.entries()) if (file.text !== scanned[index].text && writeText(dir, file.path, file.text)) written.push(file.path);
  for (const [path, text] of [[ENGLISH, json(english)], [REGISTRY, registryText(english)]]) if (writeText(dir, path, text)) written.push(path);
  const fresh = scanned.reduce((sum, file) => sum + file.descriptors.filter((descriptor) => descriptor.id === undefined).length, 0);
  const lines = [`${Object.keys(english).length} messages in ${files.filter((file) => file.descriptors.length > 0).length} files; ${fresh} new ids.`];
  if (written.length > 0) lines.push(`Wrote ${written.join(", ")}.${written.includes(ENGLISH) ? ` Next: ${COMPILE}.` : ""}`);
  return { output: lines.join("\n"), code: 0 };
}

function compile(dir) {
  const text = readText(dir, ENGLISH);
  if (text === undefined) return failure([`${ENGLISH} is missing: run ${EXTRACT} first.`]);
  const english = JSON.parse(text);
  return { output: writeText(dir, PSEUDO, json(pseudoCatalog(english))) ? `Wrote ${PSEUDO}.` : `${PSEUDO} is up to date.`, code: 0 };
}

const COLUMNS = ["messages", "missing", "extra", "stale", "draft", "syntax", "mismatch", "malformed"];
/** Fail the check always; the rest fail it with --strict. */
const ERRORS = ["syntax", "mismatch", "malformed"];
const STRICT = ["missing", "extra", "stale", "draft"];

function check(dir, strict) {
  const scanned = scan(dir);
  const { english, errors } = collect(scanned);
  const problems = [...scanned.flatMap((file) => file.errors), ...errors];
  if (problems.length > 0) return failure(problems);

  const lines = [];
  const failed = [];
  const withoutId = scanned.reduce((sum, file) => sum + file.descriptors.filter((descriptor) => descriptor.id === undefined).length, 0);
  const expected = { [ENGLISH]: json(english), [REGISTRY]: registryText(english), [PSEUDO]: json(pseudoCatalog(english)) };
  const outdated = Object.keys(expected).filter((path) => readText(dir, path) !== expected[path]);
  const reasons = outdated.map((path) => `${path} ${readText(dir, path) === undefined ? "is missing" : "differs"}`);
  if (withoutId > 0) reasons.unshift(`${withoutId} ${withoutId === 1 ? "message has" : "messages have"} no id`);
  if (reasons.length > 0) {
    const command = withoutId > 0 || outdated.some((path) => path !== PSEUDO) ? `${EXTRACT} && ${COMPILE}` : COMPILE;
    failed.push(`the extraction is out of date (${reasons.join(", ")}). Run \`${command}\` in ${relative(process.cwd(), dir) || "this package"}.`);
  }

  const folder = join(dir, "src/locales");
  const tags = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith(".json") && name !== "en.json").map((name) => name.slice(0, -".json".length)).sort() : [];
  const rows = tags.map((tag) => {
    try {
      return [tag, compareCatalog(english, JSON.parse(readFileSync(join(folder, `${tag}.json`), "utf8")))];
    } catch (error) {
      return [tag, { ...compareCatalog(english, null), malformed: [`not JSON (${error.message})`] }];
    }
  });
  lines.push(`${Object.keys(english).length} English messages.`);
  if (rows.length > 0) {
    const width = Math.max("language".length, ...tags.map((tag) => tag.length));
    lines.push(
      ...[["language", ...COLUMNS], ...rows.map(([tag, result]) => [tag, result.messages, ...COLUMNS.slice(1).map((column) => result[column].length)])].map(([tag, ...cells]) =>
        [tag.padEnd(width), ...cells.map((cell, index) => String(cell).padStart(COLUMNS[index].length))].join("  "),
      ),
    );
  }
  for (const [tag, result] of rows) {
    for (const column of ERRORS) failed.push(...result[column].map((problem) => `${tag}.json ${column}: ${problem}`));
    if (strict) for (const column of STRICT) if (result[column].length > 0) failed.push(`${tag}.json ${column} (${result[column].length}): ${result[column].join(", ")}`);
  }
  if (!strict && rows.some(([, result]) => STRICT.some((column) => result[column].length > 0))) {
    lines.push("Missing translations fall back to English. --strict fails on missing, extra, stale and draft ones.");
  }
  return { output: [...lines, ...failed.map((problem) => `error: ${problem}`)].join("\n"), code: failed.length > 0 ? 1 : 0 };
}

const USAGE = "usage: node scripts/i18n/messages.mjs <extract|compile|check> --package <dir> [--strict]";

/** Runs one command; returns what the CLI prints and its exit code. */
export function run(args) {
  const [command, ...rest] = args;
  const at = rest.indexOf("--package");
  const dir = at >= 0 ? rest[at + 1] : undefined;
  if (!dir || dir.startsWith("--")) return { output: USAGE, code: 2 };
  if (command === "extract") return extract(resolve(dir));
  if (command === "compile") return compile(resolve(dir));
  if (command === "check") return check(resolve(dir), rest.includes("--strict"));
  return { output: USAGE, code: 2 };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { output, code } = run(process.argv.slice(2));
  if (output) console.log(output);
  process.exitCode = code;
}
