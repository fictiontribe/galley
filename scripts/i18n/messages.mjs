#!/usr/bin/env node
// A package's message catalogs, kept from its source. A descriptor is a message written where it is
// used: an object literal with a `defaultMessage` (in intl.formatMessage(…), in message({…}), in a
// module constant, passed to any helper) or a JSX element with a defaultMessage attribute. Its
// English stays in the source. Its `id` is written once, by extract, and never changes after that.
// Its note for translators is a comment that starts with `i18n:`, right before the descriptor, a
// call or `new` it is an argument of, the property, attribute, constant, return or throw that takes
// it, or an `if` with no else whose one statement is that return or throw: en.json carries the
// note, and the minifier drops it, so it never ships to the people using the app.
//
//   node scripts/i18n/messages.mjs extract --package <dir>
//       write an id into each descriptor that has none, move a `description` field into its i18n
//       comment, then write src/locales/en.json (the English and its notes) and
//       src/locales/messages.d.ts (each message's values, for react-intl's type checks); names the
//       messages whose English changed since the last en.json, so their translations get redone
//   node scripts/i18n/messages.mjs compile --package <dir>
//       write src/locales/en-XA.json, the pseudo-locale, from en.json
//   node scripts/i18n/messages.mjs check --package <dir> [--strict]
//       fail when the extraction is out of date, an English plural's `one` branch says no number
//       (it means exactly one: write `=1`), or a translation is malformed, doesn't parse, takes
//       other values than its English, or is stale without being a draft; with --strict also on
//       missing, extra, stale or draft ones (a missing translation falls back to English at runtime)
//   node scripts/i18n/messages.mjs restamp --package <dir> <tag> (<id>… | --all) [--reviewed]
//       a reviewer checked these translations in src/locales/<tag>.json against today's English:
//       set their `source` to its hash, and with --reviewed drop their draft mark
//
// A translation (src/locales/<tag>.json) keeps `source`, a hash of the English it was made from, so
// a change to the English shows as stale; `draft: true` marks one still to be reviewed. A stale
// translation that isn't a draft would show people the old meaning as if it were checked.
//
// extract, check and restamp read `"i18n": { "sources": […], "registry": { "valueModule": "…" } }`
// from the package's package.json, both optional. `sources` are other package directories, relative
// to it, whose src is scanned into its catalog too (ids written there, paths named from the
// package); with `valueModule`, messages.d.ts is a plain module, `export interface MessageValues`,
// typed with that module's MessageValue.
import { createHash, randomInt } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TYPE, parse } from "@formatjs/icu-messageformat-parser";
import { printAST } from "@formatjs/icu-messageformat-parser/printer.js";

const ts = createRequire(import.meta.url)("typescript");

/** @typedef {{ start: number, end: number, text: string }} Edit Replace the text from `start` to `end` with `text`. */
/** @typedef {{ id: string | undefined, message: string, description: string | undefined, line: number, at: number, jsx: boolean, move: Edit[] | undefined }} Descriptor `at` is where extract writes the id; `move`, for a description still in a field, the edits that turn it into an i18n comment. */
/** @typedef {Record<string, { message: string, description?: string, files: string[] }>} English en.json */
/** @typedef {Record<string, { message: string, source: string, draft?: boolean }>} Translations <tag>.json */
/** @typedef {{ messages: number, missing: string[], extra: string[], stale: string[], draft: string[], syntax: string[], mismatch: string[], malformed: string[] }} Comparison */
/** @typedef {{ sources: string[], valueModule: string | undefined }} Config A package's `i18n` in its package.json: the other packages scanned into its catalog, and the module a plain-module registry takes MessageValue from. */

const ENGLISH = "src/locales/en.json";
const REGISTRY = "src/locales/messages.d.ts";
const PSEUDO = "src/locales/en-XA.json";
const EXTRACT = "pnpm i18n:extract";
const COMPILE = "pnpm i18n:compile";

const literalText = (node) => (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined);
const propertyName = (name) => (name && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? name.text : undefined);

/** Where an i18n comment starts, anywhere in a file (a JSDoc block included): each must belong to a descriptor. */
const NOTE_START = /\/\/[ \t]*i18n:|\/\*[\s*]*i18n:/g;
/** Anything that looks like a note's marker, in any case and spacing: each must be written exactly `i18n:`. */
const MARKER_LIKE = /\/\/[ \t]*i18n[ \t]*:|\/\*[\s*]*i18n[ \t]*:/gi;
const MARKER = /^(?:\/\/[ \t]*|\/\*[\s*]*)i18n:$/;
const NOTE_WIDTH = 100;

/**
 * The comments right before `node`: on its own line before it, then on the lines above it. Not a
 * comment that ends the line before (`{ … }, // i18n: …`): that one is about what precedes it. At
 * the start of a file TypeScript reports the first comments both ways.
 */
function commentsBefore(text, node) {
  const start = node.getStart();
  const sameLine = (ts.getTrailingCommentRanges(text, node.pos) ?? []).filter((comment) => !text.slice(comment.end, start).includes("\n"));
  return [...sameLine, ...(ts.getLeadingCommentRanges(text, node.pos) ?? []).filter((comment) => !sameLine.some((seen) => seen.pos === comment.pos))];
}

/** A comment's text without its markers: `//`, or `/*` (or `/**`), `*\/` and the `*` that starts each inner line. */
function commentText(text, { pos, end, kind }) {
  const inner = kind === ts.SyntaxKind.SingleLineCommentTrivia ? text.slice(pos + 2, end) : text.slice(pos + 2, end - 2).replace(/^[ \t]*\*(?!\/)/gm, "");
  return inner.replace(/\s+/g, " ").trim();
}

/** Whether `parent` hands `child` on as its value: a call or `new` taking it as an argument, parentheses, `as`, `satisfies`, an arrow function returning it. */
const handsOn = (parent, child) =>
  ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && (parent.arguments?.includes(child) ?? false)) ||
  ts.isParenthesizedExpression(parent) ||
  ts.isAsExpression(parent) ||
  ts.isSatisfiesExpression(parent) ||
  (ts.isArrowFunction(parent) && parent.body === child);

/**
 * The nodes an i18n comment may come right before, innermost first: the descriptor; what hands it
 * on (a call or `new` it is an argument of, and so on); then the property, attribute, lone
 * constant, return, throw or default export that takes the outermost of those, and the `if` with
 * no else whose then-branch is that return or throw alone. For a JSX element, its attributes.
 */
function noteAnchors(node, jsx) {
  if (jsx) return [node.attributes];
  const anchors = [node];
  let outer = node;
  while (handsOn(outer.parent, outer)) anchors.push((outer = outer.parent));
  const parent = outer.parent;
  if (ts.isPropertyAssignment(parent) && parent.initializer === outer) anchors.push(parent);
  else if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent)) anchors.push(parent.parent);
  else if (ts.isReturnStatement(parent) || ts.isThrowStatement(parent)) {
    anchors.push(parent);
    const branch = ts.isBlock(parent.parent) && parent.parent.statements.length === 1 ? parent.parent : parent;
    if (ts.isIfStatement(branch.parent) && branch.parent.thenStatement === branch && !branch.parent.elseStatement) anchors.push(branch.parent);
  } else if (ts.isExportAssignment(parent)) anchors.push(parent);
  else if (ts.isVariableDeclaration(parent) && parent.initializer === outer && parent.parent.declarations.length === 1 && ts.isVariableStatement(parent.parent.parent)) anchors.push(parent.parent.parent);
  return anchors;
}

/** The i18n comment right before the innermost anchor that has one. A note is that one comment: a comment on the next line is not part of it. */
function findNote(text, anchors) {
  for (const anchor of anchors) {
    const note = commentsBefore(text, anchor).find((comment) => commentText(text, comment).startsWith("i18n:"));
    if (note) return { at: note.pos, text: commentText(text, note).replace(/^i18n:\s*/, "") };
  }
  return undefined;
}

/** A note written on its own lines at `indent`, ending in a line break and `indent`: `// i18n: …` when it fits in NOTE_WIDTH, else a `/* i18n: … *\/` block wrapped at it. */
export function noteComment(note, indent) {
  const single = `// i18n: ${note}`;
  if (indent.length + single.length <= NOTE_WIDTH) return `${single}\n${indent}`;
  const lines = [];
  let line = "/* i18n:";
  let words = 0;
  for (const word of note.split(" ")) {
    if (words > 0 && indent.length + line.length + 1 + word.length > NOTE_WIDTH) {
      lines.push(line);
      line = "  ";
      words = 0;
    }
    line += ` ${word}`;
    words++;
  }
  return `${[...lines, `${line} */`].join(`\n${indent}`)}\n${indent}`;
}

/** @returns {Edit[]} The edits that take a description out of its field and write it as an i18n comment: on its own line above the innermost anchor that starts a line, else inline before the call (or the descriptor). */
function moveEdits(file, text, anchors, field, siblings, note) {
  const index = siblings.indexOf(field);
  const removal = index > 0 ? { start: siblings[index - 1].end, end: field.end, text: "" } : { start: field.getStart(file), end: siblings[index + 1].getStart(file), text: "" };
  if (!note) return [removal];
  for (const anchor of anchors) {
    const start = anchor.getStart(file);
    const indent = text.slice(text.lastIndexOf("\n", start - 1) + 1, start);
    if (/^[ \t]*$/.test(indent)) return [removal, { start, end: start, text: noteComment(note, indent) }];
  }
  const start = anchors[Math.min(1, anchors.length - 1)].getStart(file);
  return [removal, { start, end: start, text: `/* i18n: ${note} */ ` }];
}

/** @returns {{ descriptors: Descriptor[], errors: string[] }} The descriptors in one file; `fileName` (relative to the package) is used in errors and picks TSX parsing. */
export function findDescriptors(sourceText, fileName) {
  const options = { languageVersion: ts.ScriptTarget.Latest, jsDocParsingMode: ts.JSDocParsingMode.ParseNone };
  const file = ts.createSourceFile(fileName, sourceText, options, true, fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lineAt = (pos) => file.getLineAndCharacterOfPosition(pos).line + 1;
  const lineOf = (node) => lineAt(node.getStart(file));
  /** @type {Descriptor[]} */
  const descriptors = [];
  const errors = [];
  /** A note's position → the line of the descriptor it belongs to. */
  const claimed = new Map();

  /** `fields`: a field's name → the node to point at and its value (undefined when it has none, like `{ id }`). `siblings`: the properties or attributes the fields are among. */
  const take = (node, fields, siblings, at, jsx) => {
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
    const field = text("description");
    const id = text("id");
    if (message !== undefined) {
      try {
        parse(message);
      } catch (error) {
        problems.push(`${fileName}:${lineOf(fields.get("defaultMessage").at)} defaultMessage is not a valid ICU message (${error.message}): ${JSON.stringify(message)}`);
      }
    }
    const anchors = noteAnchors(node, jsx);
    const note = findNote(sourceText, anchors);
    const first = note ? claimed.get(note.at) : undefined;
    if (note && first === undefined) claimed.set(note.at, lineOf(node));
    if (first !== undefined) {
      const lines = first === lineOf(node) ? `both on line ${first}` : `on lines ${first} and ${lineOf(node)}`;
      problems.push(`${fileName}:${lineAt(note.at)} this i18n comment is the note of two messages, ${lines}: give each its own note, right before it`);
    }
    if (note && !note.text) problems.push(`${fileName}:${lineAt(note.at)} the i18n comment is empty`);
    if (note && field !== undefined) problems.push(`${fileName}:${lineOf(node)} has both an i18n comment and a description field; keep the comment`);
    const move = field !== undefined ? moveEdits(file, sourceText, anchors, fields.get("description").at, siblings, field.replace(/\s+/g, " ").trim()) : undefined;
    if (field?.includes("*/")) problems.push(`${fileName}:${lineOf(fields.get("description").at)} description has "*/", which can't be in a comment`);
    if (problems.length > 0) errors.push(...problems);
    else descriptors.push({ id, message, description: note?.text ?? field, line: lineOf(node), at, jsx, move });
  };

  const visit = (node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const fields = new Map(
        node.properties.flatMap((property) => {
          const name = propertyName(property.name);
          return name ? [[name, { at: property, value: ts.isPropertyAssignment(property) ? property.initializer : undefined }]] : [];
        }),
      );
      if (fields.has("defaultMessage")) take(node, fields, [...node.properties], node.properties[0].getStart(file), false);
    } else if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const fields = new Map(
        node.attributes.properties.filter(ts.isJsxAttribute).map((attribute) => {
          const value = attribute.initializer && ts.isJsxExpression(attribute.initializer) ? attribute.initializer.expression : attribute.initializer;
          return [attribute.name.getText(file), { at: attribute, value }];
        }),
      );
      if (fields.has("defaultMessage")) take(node, fields, [...node.attributes.properties], node.attributes.properties[0].getStart(file), true);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  for (const { index, 0: marker } of sourceText.matchAll(MARKER_LIKE)) {
    if (!MARKER.test(marker)) errors.push(`${fileName}:${lineAt(index)} write the note's marker as "i18n:", in lower case with the colon right after it, not ${JSON.stringify(marker)}`);
  }
  for (const { index } of sourceText.matchAll(NOTE_START)) {
    if (!claimed.has(index)) errors.push(`${fileName}:${lineAt(index)} this i18n comment belongs to no message: put it right before the descriptor, the call that takes it, or the property, attribute, constant, return or throw it is given to`);
  }
  return { descriptors, errors };
}

/** `sourceText` with each description field moved into an i18n comment (see moveEdits). */
export function moveDescriptions(sourceText, descriptors) {
  const edits = descriptors.flatMap((descriptor) => descriptor.move ?? []).sort((a, b) => b.start - a.start || b.end - a.end);
  return edits.reduce((text, { start, end, text: replacement }) => `${text.slice(0, start)}${replacement}${text.slice(end)}`, sourceText);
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
/** A plain-module registry's messages are formatted to text, which has no tags. */
const MODULE_VALUE_TYPES = { ...VALUE_TYPES, tag: "never" };
/** Widest first: a value used two ways gets the later (narrower) type, so `{n}` and `{n, plural, …}` make `n` a number. */
const NARROWING = ["MessageValue", "Date | number", "string", "number", "MessageTag", "never"];
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/**
 * messages.d.ts for an English catalog: each id's values, for react-intl's
 * `FormatjsIntl.MessageArguments`, or with `valueModule` a plain module's `MessageValues`.
 */
export function registryText(english, valueModule) {
  const types = valueModule === undefined ? VALUE_TYPES : MODULE_VALUE_TYPES;
  const indent = valueModule === undefined ? "    " : "";
  const entries = Object.keys(english)
    .sort()
    .map((id) => {
      const values = [...placeholders(parse(english[id].message))].map(([name, kinds]) => {
        const type = [...kinds].map((kind) => types[kind]).sort((a, b) => NARROWING.indexOf(b) - NARROWING.indexOf(a))[0];
        return `${IDENTIFIER.test(name) ? name : JSON.stringify(name)}: ${type}`;
      });
      return `${indent}  ${JSON.stringify(id)}: {${values.length > 0 ? ` ${values.join("; ")} ` : ""}};`;
    });
  const body = entries.length > 0 ? `{\n${entries.join("\n")}\n${indent}}` : "{}";
  const header = `// Generated by \`${EXTRACT}\` from the messages in src. Do not edit.\n`;
  if (valueModule !== undefined) return `${header}import type { MessageValue } from ${JSON.stringify(valueModule)};\n\nexport interface MessageValues ${body}\n`;
  return `${header}import type { MessageTag, MessageValue } from "react-intl";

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

/** Whether `elements` say their plural's number: a `#`, in a tag too. (In a select inside the plural, `#` is plain text.) */
const saysNumber = (elements) => elements.some((element) => element.type === TYPE.pound || (element.type === TYPE.tag && saysNumber(element.children)));

/** The cardinal plurals in `elements`, nested ones included. */
function plurals(elements, found = []) {
  for (const element of elements) {
    if (element.type === TYPE.plural && element.pluralType !== "ordinal") found.push(element);
    for (const option of Object.values(element.options ?? {})) plurals(option.value, found);
    if (element.children) plurals(element.children, found);
  }
  return found;
}

/**
 * English plurals whose `one` branch says no number ("{count, plural, one {Delete it?} other {Delete
 * # files?}}"): the branch means exactly one, but `one` in Russian and Ukrainian also covers 21, 31
 * and 101, so it has to be `=1 {…}`. A `one` branch with `#` names its number and is right as it is.
 * A word that agrees with a number shown outside the message takes `=1` too, and its note asks for
 * the language's own plural forms: nothing in a message tells that word from "Read it".
 */
export function exactlyOneProblems(english) {
  return Object.entries(english).flatMap(([id, { message }]) =>
    plurals(parse(message))
      .filter((plural) => plural.options.one && !saysNumber(plural.options.one.value))
      .map((plural) => `${id}: the \`one\` branch of {${plural.value}, plural} says no number, so it means exactly one. Write it \`=1 {…}\`: in Russian and Ukrainian \`one\` also covers 21, 31 and 101.`),
  );
}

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

/** Every source file of the package and of its `sources`, relative to the package: each one's src/**\/*.{ts,tsx}, without .d.ts files and its src/locales. */
function sourceFiles(dir, sources) {
  const walk = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(folder, entry.name)) : [join(folder, entry.name)]));
  const slashed = (path) => path.replace(/\\/g, "/");
  return [dir, ...sources.map((source) => resolve(dir, source))]
    .flatMap((root) => walk(join(root, "src")).filter((path) => !slashed(relative(root, path)).startsWith("src/locales/")))
    .map((path) => slashed(relative(dir, path)))
    .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts"))
    .sort();
}

/** @returns {{ config: Config, errors: string[] }} The package's `i18n` from its package.json; without one, only its own src, and react-intl's registry. */
function readConfig(dir) {
  const i18n = JSON.parse(readText(dir, "package.json") ?? "{}").i18n;
  const config = { sources: i18n?.sources ?? [], valueModule: i18n?.registry?.valueModule };
  const errors = [];
  if (!Array.isArray(config.sources) || !config.sources.every((source) => typeof source === "string" && existsSync(join(resolve(dir, source), "src")))) {
    errors.push(`i18n.sources in package.json must list package directories, relative to it, that have a src folder: ${JSON.stringify(config.sources)}`);
  }
  if (config.valueModule !== undefined && typeof config.valueModule !== "string") errors.push(`i18n.registry.valueModule in package.json must be a module's path: ${JSON.stringify(config.valueModule)}`);
  return { config, errors };
}

/** @returns {{ path: string, text: string, descriptors: Descriptor[], errors: string[] }[]} */
const scan = (dir, sources) =>
  sourceFiles(dir, sources).map((path) => {
    const text = readFileSync(join(dir, path), "utf8");
    return { path, text, ...(text.includes("defaultMessage") || /i18n[ \t]*:/i.test(text) ? findDescriptors(text, path) : { descriptors: [], errors: [] }) };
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

const unnamed = (files) => files.reduce((sum, file) => sum + file.descriptors.filter((descriptor) => descriptor.id === undefined).length, 0);
const inFields = (files) => files.reduce((sum, file) => sum + file.descriptors.filter((descriptor) => descriptor.move).length, 0);

/** The ids in both the last en.json and `english` whose English differs. */
function changedEnglish(previousText, english) {
  let previous;
  try {
    previous = JSON.parse(previousText ?? "{}");
  } catch {
    return [];
  }
  if (previous === null || typeof previous !== "object") return [];
  return Object.keys(english).filter((id) => typeof previous[id]?.message === "string" && previous[id].message !== english[id].message);
}

function extract(dir, { sources, valueModule }) {
  const scanned = scan(dir, sources);
  const errors = [...scanned.flatMap((file) => file.errors), ...collect(scanned).errors];
  if (errors.length > 0) return failure(errors);
  const newId = idMaker(new Set(scanned.flatMap((file) => file.descriptors.map((descriptor) => descriptor.id)).filter(Boolean)));
  const files = scanned.map((file) => {
    if (file.descriptors.every((descriptor) => descriptor.id !== undefined && !descriptor.move)) return file;
    const moved = moveDescriptions(file.text, file.descriptors);
    const text = insertIds(moved, findDescriptors(moved, file.path).descriptors, newId);
    return { ...file, text, ...findDescriptors(text, file.path) };
  });
  const broken = files.flatMap((file) => file.errors);
  if (broken.length > 0) return failure(broken);
  const { english } = collect(files);
  const changed = changedEnglish(readText(dir, ENGLISH), english);
  const written = [];
  for (const [index, file] of files.entries()) if (file.text !== scanned[index].text && writeText(dir, file.path, file.text)) written.push(file.path);
  for (const [path, text] of [[ENGLISH, json(english)], [REGISTRY, registryText(english, valueModule)]]) if (writeText(dir, path, text)) written.push(path);
  const moved = inFields(scanned);
  const lines = [`${Object.keys(english).length} messages in ${files.filter((file) => file.descriptors.length > 0).length} files; ${unnamed(scanned)} new ids.`];
  if (moved > 0) lines.push(`Moved ${moved} ${moved === 1 ? "description" : "descriptions"} from a field into an i18n comment.`);
  if (changed.length > 0) lines.push(`The English of ${changed.length} ${changed.length === 1 ? "message" : "messages"} changed, so ${changed.length === 1 ? "its translations are" : "their translations are"} stale until translated again: ${changed.join(", ")}.`);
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

function check(dir, { sources, valueModule }, strict) {
  const scanned = scan(dir, sources);
  const { english, errors } = collect(scanned);
  const problems = [...scanned.flatMap((file) => file.errors), ...errors];
  if (problems.length > 0) return failure(problems);

  const lines = [];
  const failed = [...exactlyOneProblems(english).map((problem) => `en: ${problem}`)];
  const withoutId = unnamed(scanned);
  const described = inFields(scanned);
  const expected = { [ENGLISH]: json(english), [REGISTRY]: registryText(english, valueModule), [PSEUDO]: json(pseudoCatalog(english)) };
  const outdated = Object.keys(expected).filter((path) => readText(dir, path) !== expected[path]);
  const reasons = outdated.map((path) => `${path} ${readText(dir, path) === undefined ? "is missing" : "differs"}`);
  if (described > 0) reasons.unshift(`${described} ${described === 1 ? "message keeps its" : "messages keep their"} description in a field, which ships to everyone`);
  if (withoutId > 0) reasons.unshift(`${withoutId} ${withoutId === 1 ? "message has" : "messages have"} no id`);
  if (reasons.length > 0) {
    const command = withoutId > 0 || described > 0 || outdated.some((path) => path !== PSEUDO) ? `${EXTRACT} && ${COMPILE}` : COMPILE;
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
  const pseudoTag = PSEUDO.slice(PSEUDO.lastIndexOf("/") + 1, -".json".length);
  let staleChecked = 0;
  for (const [tag, result] of rows) {
    for (const column of ERRORS) failed.push(...result[column].map((problem) => `${tag}.json ${column}: ${problem}`));
    if (strict) for (const column of STRICT) if (result[column].length > 0) failed.push(`${tag}.json ${column} (${result[column].length}): ${result[column].join(", ")}`);
    // The pseudo-locale is made from the English, so the out-of-date extraction above covers it.
    const checked = strict || tag === pseudoTag ? [] : result.stale.filter((id) => !result.draft.includes(id));
    if (checked.length > 0) failed.push(`${tag}.json stale, not draft (${checked.length}): ${checked.join(", ")}`);
    staleChecked += checked.length;
  }
  if (staleChecked > 0) lines.push("A stale translation was made from English that has changed since. Translate it again and update its source, mark it draft: true (shown, but counted as unreviewed), or delete it (the English shows).");
  if (!strict && rows.some(([, result]) => STRICT.some((column) => result[column].length > 0))) {
    lines.push("Missing translations fall back to English. --strict fails on missing, extra, stale and draft ones.");
  }
  return { output: [...lines, ...failed.map((problem) => `error: ${problem}`)].join("\n"), code: failed.length > 0 ? 1 : 0 };
}

const USAGE = "usage: node scripts/i18n/messages.mjs <extract|compile|check> --package <dir> [--strict]\n       node scripts/i18n/messages.mjs restamp --package <dir> <tag> (<id>… | --all) [--reviewed]";

/**
 * Marks translations as checked against today's English: each gets the hash of that English as its
 * `source`, so it is no longer stale, and with `reviewed` loses its draft mark. Refuses ids the
 * catalog or the English doesn't have, and translations that don't parse or take other values.
 */
function restamp(dir, { sources }, tag, ids, { all, reviewed }) {
  if (!tag || (ids.length === 0) === !all) return { output: USAGE, code: 2 };
  const path = `src/locales/${tag}.json`;
  if (tag === "en" || path === PSEUDO) return failure([`${path} is made from the source; only translations are restamped.`]);
  const text = readText(dir, path);
  if (text === undefined) return failure([`${path} doesn't exist.`]);
  const scanned = scan(dir, sources);
  const { english, errors } = collect(scanned);
  if (errors.length > 0 || scanned.some((file) => file.errors.length > 0)) return failure([...scanned.flatMap((file) => file.errors), ...errors]);
  let catalog;
  try {
    catalog = JSON.parse(text);
  } catch (error) {
    return failure([`${path} is not JSON (${error.message}).`]);
  }
  const chosen = all ? Object.keys(catalog ?? {}) : ids;
  const result = compareCatalog(english, Object.fromEntries(chosen.filter((id) => Object.hasOwn(catalog ?? {}, id)).map((id) => [id, catalog[id]])));
  const problems = [
    ...chosen.filter((id) => !Object.hasOwn(catalog ?? {}, id)).map((id) => `${path} has no ${id}`),
    ...result.extra.map((id) => `the English has no ${id} (run ${EXTRACT}?)`),
    ...[...result.malformed, ...result.syntax, ...result.mismatch].map((problem) => `${path} ${problem}`),
  ];
  if (problems.length > 0) return failure(problems);
  let undrafted = 0;
  for (const id of chosen) {
    const { message, draft } = catalog[id];
    if (draft && reviewed) undrafted++;
    catalog[id] = { message, source: sourceHash(english[id].message), ...(draft && !reviewed ? { draft } : {}) };
  }
  const written = writeText(dir, path, json(catalog));
  const what = `${chosen.length} ${tag} ${chosen.length === 1 ? "translation" : "translations"}${undrafted > 0 ? `, ${undrafted} no longer ${undrafted === 1 ? "a draft" : "drafts"}` : ""}`;
  return { output: written ? `Restamped ${what}. Wrote ${path}.` : `${path} already had ${what} stamped.`, code: 0 };
}

/** Runs one command; returns what the CLI prints and its exit code. */
export function run(args) {
  const [command, ...rest] = args;
  const at = rest.indexOf("--package");
  const dir = at >= 0 ? rest[at + 1] : undefined;
  if (!dir || dir.startsWith("--")) return { output: USAGE, code: 2 };
  const root = resolve(dir);
  if (command === "compile") return compile(root);
  if (!["extract", "check", "restamp"].includes(command)) return { output: USAGE, code: 2 };
  const { config, errors } = readConfig(root);
  if (errors.length > 0) return failure(errors);
  if (command === "extract") return extract(root, config);
  if (command === "check") return check(root, config, rest.includes("--strict"));
  const [tag, ...ids] = rest.filter((arg, index) => !arg.startsWith("--") && rest[index - 1] !== "--package");
  return restamp(root, config, tag, ids, { all: rest.includes("--all"), reviewed: rest.includes("--reviewed") });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { output, code } = run(process.argv.slice(2));
  if (output) console.log(output);
  process.exitCode = code;
}
