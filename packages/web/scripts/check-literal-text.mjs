#!/usr/bin/env node
// Reports user-facing text written as literals in the web app's source, the text a translation
// has to move into a message catalog. A literal is a string or template literal with a letter in
// it ("·", "—" and "42" are not text). Six kinds:
//
//   jsx-text        text between tags (not inside <Trans>, <Plural>, <Select>, <SelectOrdinal>)
//   attribute       a literal given to a prop people read (TEXT_PROPS), directly or as a branch
//                   of ?:, &&, ||, ??
//   jsx-expression  a literal as a JSX child: {"Saved"}, {`${n} found`}, {dirty ? "Unsaved" : "Saved"}
//   toast           text in notify({ title, body, … }) and the labels in useTopBar({ crumbs, tag })
//   plural          a noun given to the English-only count(), plural() (lib/format) or counted()
//                   (features/sites/logic)
//   object-field    a literal under a text field name (OBJECT_FIELDS) in any other object literal:
//                   menus, options, chips. Not in a message descriptor (it has a defaultMessage).
//
// The whole app's count is the extraction backlog, and it only goes down: each folder's count must
// match its number in src/locales/literal-text-baseline.txt. Above it fails; below it fails too
// until the same change lowers the number with --update-baseline, so no slack is left for new
// English. A path listed in
// src/locales/converted.txt has been moved to the catalogs, so any literal left there fails.
// Text that must never be translated (a command, a URL example, a file name) takes a marker:
// `{/* i18n-ignore */}` before JSX text, `/* i18n-ignore */` before an attribute or literal,
// `// i18n-ignore` on the line above.
//
//   node packages/web/scripts/check-literal-text.mjs                  summary; fails on a folder off its
//                                                                     baseline, or text in a converted path
//   node packages/web/scripts/check-literal-text.mjs --list [path]    every finding (path relative to packages/web)
//   node packages/web/scripts/check-literal-text.mjs --update-baseline
//       write today's counts to the baseline; refuses while any folder is above its number, unless
//       --allow-rise is given too (for a deliberate, reviewed exception)
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ts = createRequire(import.meta.url)("typescript");

/** @typedef {"jsx-text" | "attribute" | "jsx-expression" | "toast" | "plural" | "object-field"} Kind */
/** @typedef {{ line: number, column: number, kind: Kind, text: string }} Finding */
const KINDS = ["jsx-text", "attribute", "jsx-expression", "toast", "plural", "object-field"];
const COLUMNS = ["total", ...KINDS];

/**
 * Attribute names whose value people read or hear. HTML and ARIA first; then the text props of the
 * shared components' types in src/ui (Field, Dialog, ConfirmDialog, EmptyState, ErrorState,
 * PageHeader, Toggle, Tooltip, Button, IconButton, Menu, Tabs, SegmentedControl, Spinner, ChangeCount,
 * MarkdownPreview, CodeEditor, SourceDiff, TagInput, ToolButton); then the text props of feature
 * components that receive literals today (StepHead's lede, FieldShell's note, PreviewStage's caption,
 * places' fallback, AskBox, SiteStep's Choice, DetailsStep's Part, ItemCards, ConditionEditor,
 * RedirectTable).
 */
const TEXT_PROPS = new Set([
  "aria-label", "aria-description", "aria-roledescription", "aria-valuetext", "title", "placeholder", "alt",
  "label", "description", "body", "hint", "error", "message", "detail", "eyebrow", "content", "empty", "unit", "aside",
  "busyLabel", "confirmLabel", "cancelLabel", "errorTitle", "retryLabel",
  "lede", "note", "caption", "fallback", "lead", "subject", "text", "badge", "why", "noun", "addLabel", "saveLabel",
]);

/**
 * Object fields whose value people read: the text props, plus the names this app gives text in its
 * data (a plugin's tagline, a host's blurb, what a token is and where it shows up, what a secret
 * does, why a choice is unavailable, the one and many forms of a noun) and any name ending in Label.
 * Not `name`, `group`, `source` or `action`: those hold ids as often as text.
 */
const OBJECT_FIELDS = new Set([...TEXT_PROPS, "summary", "tagline", "blurb", "what", "where", "does", "reason", "one", "many"]);
const isObjectField = (name) => OBJECT_FIELDS.has(name) || name.endsWith("Label");

/** A translation library's message components: their text is the message, not a leftover. */
const MESSAGE_TAGS = new Set(["Trans", "Plural", "Select", "SelectOrdinal"]);

/** Calls whose literal arguments are text, by module (relative to src) and export name. */
const TRACKED_CALLS = {
  "lib/format": { count: "plural", plural: "plural" },
  "features/sites/logic": { counted: "plural" },
  "lib/stores/toasts": { notify: "toast" },
  "app/chrome": { useTopBar: "toast" },
};
/** Text fields of a toast (title, body, detail, an action's label) and of the top bar (a crumb's or the tag's label). */
const TOAST_FIELDS = new Set(["title", "body", "detail", "label"]);

const BRANCHES = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]);
const LETTER = /\p{L}/u;
const ENTITY = /&(?:#\d+|#x[\da-f]+|[a-z]+);/gi;
const IGNORE_BEFORE = /\/\*\s*i18n-ignore[^*]*\*\/\s*\}?\s*$/;
const IGNORE_LINE = /\/\/\s*i18n-ignore\b/;

const fromSrc = (fileName) => fileName.replace(/\\/g, "/").replace(/^(?:.*?\/)?src\//, "");
const bare = (path) => path.replace(/\.[cm]?[jt]sx?$/, "").replace(/\/index$/, "");

/** The import target of `specifier` in `fileName`, relative to src without extension: `@/lib/format` and `../../lib/format` are both `lib/format`. */
function moduleKey(specifier, fileName) {
  if (specifier.startsWith("@/")) return bare(specifier.slice(2));
  if (specifier.startsWith(".")) return bare(posix.join(posix.dirname(fromSrc(fileName)), specifier));
  return undefined;
}

/** The string and template literals with a letter that `node` evaluates to, through parentheses and branches. */
function literals(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return LETTER.test(node.text) ? [node] : [];
  if (ts.isTemplateExpression(node)) return LETTER.test(node.head.text + node.templateSpans.map((span) => span.literal.text).join("")) ? [node] : [];
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return literals(node.expression);
  if (ts.isConditionalExpression(node)) return [...literals(node.whenTrue), ...literals(node.whenFalse)];
  if (ts.isBinaryExpression(node) && BRANCHES.has(node.operatorToken.kind)) return [...literals(node.left), ...literals(node.right)];
  return [];
}

/** Literals under TOAST_FIELDS keys anywhere in nested object and array literals; adds each object literal it walks to `objects`. */
function fieldLiterals(node, objects) {
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap((element) => fieldLiterals(element, objects));
  if (!ts.isObjectLiteralExpression(node)) return [];
  objects.add(node);
  return node.properties.flatMap((property) => {
    if (!ts.isPropertyAssignment(property)) return [];
    if (ts.isIdentifier(property.name) && TOAST_FIELDS.has(property.name.text)) return literals(property.initializer).map((literal) => [literal, property]);
    return fieldLiterals(property.initializer, objects);
  });
}

const propertyName = (property) => (property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) ? property.name.text : undefined);

/** @returns {Finding[]} Literal user-facing text in one file. `fileName` (relative to packages/web) picks TSX parsing and resolves relative imports. */
export function findLiteralText(sourceText, fileName) {
  const tsx = fileName.endsWith(".tsx");
  const options = { languageVersion: ts.ScriptTarget.Latest, jsDocParsingMode: ts.JSDocParsingMode.ParseNone };
  const file = ts.createSourceFile(fileName, sourceText, options, false, tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = sourceText.split("\n");

  const calls = new Map(Object.entries(TRACKED_CALLS[bare(fromSrc(fileName))] ?? {}));
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const tracked = TRACKED_CALLS[moduleKey(statement.moduleSpecifier.text, fileName)];
    const named = statement.importClause?.namedBindings;
    if (!tracked || !named || !ts.isNamedImports(named)) continue;
    for (const element of named.elements) {
      const kind = tracked[(element.propertyName ?? element.name).text];
      if (kind) calls.set(element.name.text, kind);
    }
  }

  /** @type {Finding[]} */
  const findings = [];
  const add = (kind, start, text, anchors) => {
    const { line, character } = file.getLineAndCharacterOfPosition(start);
    const marked = anchors.some((anchor) => IGNORE_BEFORE.test(sourceText.slice(Math.max(0, anchor - 300), anchor))) || IGNORE_LINE.test(lines[line - 1] ?? "");
    if (!marked) findings.push({ line: line + 1, column: character + 1, kind, text });
  };
  const addLiteral = (kind, literal, owner) => {
    const start = literal.getStart(file);
    const text = ts.isTemplateExpression(literal) ? literal.getText(file).slice(1, -1) : literal.text;
    add(kind, start, text, owner ? [start, owner.getStart(file)] : [start]);
  };

  /** The object literals in a notify(…) or useTopBar(…) argument: their text is counted as toast. */
  const counted = new Set();
  const visit = (node, inMessage) => {
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const message = inMessage || (ts.isJsxElement(node) && MESSAGE_TAGS.has(node.openingElement.tagName.getText(file)));
      if (ts.isJsxElement(node)) visit(node.openingElement, inMessage);
      for (const child of node.children) {
        if (!message && ts.isJsxText(child) && LETTER.test(child.text.replace(ENTITY, ""))) {
          const start = child.pos + child.text.search(/\S/);
          add("jsx-text", start, child.text.replace(/\s+/g, " ").trim(), [start]);
        } else if (!message && ts.isJsxExpression(child) && child.expression) {
          for (const literal of literals(child.expression)) addLiteral("jsx-expression", literal, child);
        }
        visit(child, message);
      }
      return;
    }
    if (ts.isJsxAttribute(node) && node.initializer && TEXT_PROPS.has(node.name.getText(file))) {
      const value = ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
      for (const literal of value ? literals(value) : []) addLiteral("attribute", literal, node);
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && calls.has(node.expression.text)) {
      if (calls.get(node.expression.text) === "plural") for (const literal of node.arguments.flatMap(literals)) addLiteral("plural", literal);
      else if (node.arguments[0]) for (const [literal, property] of fieldLiterals(node.arguments[0], counted)) addLiteral("toast", literal, property);
    }
    if (ts.isObjectLiteralExpression(node) && !counted.has(node) && !node.properties.some((property) => propertyName(property) === "defaultMessage")) {
      for (const property of node.properties) {
        const name = ts.isPropertyAssignment(property) ? propertyName(property) : undefined;
        if (name && isObjectField(name)) for (const literal of literals(property.initializer)) addLiteral("object-field", literal, property);
      }
    }
    ts.forEachChild(node, (child) => visit(child, inMessage));
  };
  visit(file, false);
  return findings.sort((a, b) => a.line - b.line || a.column - b.column);
}

const covers = (entry, path) => path === entry || path.startsWith(entry + "/");
const show = (path, finding) => `${path}:${finding.line}:${finding.column} ${finding.kind} ${JSON.stringify(finding.text)}`;

/** src/features/proof/X.tsx → src/features/proof; src/app/X.tsx → src/app; src/main.tsx → src. */
function folderOf(path) {
  const parts = path.split("/");
  const depth = parts[1] === "features" || parts[1] === "screens" ? 3 : 2;
  return parts.slice(0, Math.min(depth, parts.length - 1)).join("/");
}

const BASELINE = "src/locales/literal-text-baseline.txt";
const BASELINE_HEADER = `# The literal user-facing text left in each folder: the extraction backlog, as
# scripts/check-literal-text.mjs counts it. The check fails when a folder's count is off its number
# here. Don't raise a number by hand: move the text into messages, or mark text that must never be
# translated with i18n-ignore. When a folder has less, lower its number in the same change by
# running \`node scripts/check-literal-text.mjs --update-baseline\` in packages/web.
`;

const readLines = (path) =>
  (existsSync(path) ? readFileSync(path, "utf8") : "")
    .split("\n")
    .map((line) => line.replace(/#.*/, "").trim())
    .filter(Boolean);

/** @returns {{ counts: Map<string, number>, errors: string[] }} The baseline: each folder's highest allowed count (a folder not listed may have none). */
function readBaseline(webDir) {
  const counts = new Map();
  const errors = [];
  for (const line of readLines(join(webDir, BASELINE))) {
    const match = /^(\S+)\s+(\d+)$/.exec(line);
    if (!match) errors.push(`${BASELINE} has a line that isn't "<folder> <count>": ${line}`);
    else if (counts.has(match[1])) errors.push(`${BASELINE} lists ${match[1]} twice`);
    else counts.set(match[1], Number(match[2]));
  }
  return { counts, errors };
}

const baselineText = (totals) =>
  BASELINE_HEADER +
  [...totals]
    .filter(([, total]) => total > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([folder, total]) => `${folder} ${total}\n`)
    .join("");

/** Scans `webDir`/src and returns what the CLI prints and its exit code. */
export function run(webDir, args = []) {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]));
  const files = walk(join(webDir, "src"))
    .map((path) => relative(webDir, path).replace(/\\/g, "/"))
    .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts") && !path.startsWith("src/locales/"))
    .sort();
  const scanned = files.map((path) => ({ path, findings: findLiteralText(readFileSync(join(webDir, path), "utf8"), path) }));

  if (args[0] === "--list") {
    const prefix = (args[1] ?? "").replace(/\/+$/, "");
    const lines = scanned.filter(({ path }) => !prefix || covers(prefix, path)).flatMap(({ path, findings }) => findings.map((finding) => show(path, finding)));
    return { output: lines.join("\n"), code: 0 };
  }

  const total = scanned.reduce((sum, { findings }) => sum + findings.length, 0);
  const folders = new Map();
  for (const { path, findings } of scanned) {
    const row = folders.get(folderOf(path)) ?? Object.fromEntries(COLUMNS.map((column) => [column, 0]));
    for (const finding of findings) {
      row.total++;
      row[finding.kind]++;
    }
    folders.set(folderOf(path), row);
  }
  const totals = new Map([...folders].map(([folder, row]) => [folder, row.total]));
  const baseline = readBaseline(webDir);
  const rises = [...totals].filter(([folder, count]) => count > (baseline.counts.get(folder) ?? 0)).map(([folder, count]) => ({ folder, count, allowed: baseline.counts.get(folder) ?? 0 }));
  const falls = [...baseline.counts].filter(([folder, allowed]) => (totals.get(folder) ?? 0) < allowed).map(([folder, allowed]) => ({ folder, count: totals.get(folder) ?? 0, allowed }));

  if (args[0] === "--update-baseline") {
    if (baseline.errors.length > 0) return { output: baseline.errors.map((error) => `error: ${error}`).join("\n"), code: 1 };
    if (rises.length > 0 && !args.includes("--allow-rise")) {
      const listed = rises.map(({ folder, count, allowed }) => `${folder} (${allowed} → ${count})`).join(", ");
      return { output: `error: not raising the baseline for ${listed}. Move the new text into messages, or mark text that must never be translated with i18n-ignore.`, code: 1 };
    }
    const written = writeIfChanged(join(webDir, BASELINE), baselineText(totals));
    return { output: written ? `Wrote ${BASELINE}: ${total} findings in ${[...totals.values()].filter(Boolean).length} folders.` : `${BASELINE} is up to date.`, code: 0 };
  }

  const rows = [...folders].filter(([, row]) => row.total > 0).sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]));
  const width = Math.max(6, ...rows.map(([folder]) => folder.length));
  const table = [["folder", ...COLUMNS], ...rows.map(([folder, row]) => [folder, ...COLUMNS.map((column) => row[column])])].map(([folder, ...cells]) =>
    [folder.padEnd(width), ...cells.map((cell, index) => String(cell).padStart(COLUMNS[index].length))].join("  "),
  );
  const withText = scanned.filter(({ findings }) => findings.length > 0).length;
  const output = [`warning: ${total} literal text findings in ${withText} of ${files.length} files, the extraction backlog (--list [path] prints them).`, ...table];
  const errors = [...baseline.errors];
  for (const { folder, count, allowed } of rises) {
    errors.push(`${folder} has ${count} literal text findings, more than its ${allowed} in ${BASELINE}. Move the new text into messages, or mark text that must never be translated with i18n-ignore (--list ${folder} prints them).`);
  }
  if (falls.length > 0) {
    const listed = falls.map(({ folder, count, allowed }) => `${folder} (${allowed} → ${count})`).join(", ");
    errors.push(`less literal text than the baseline in ${listed}. Lower the baseline in this change, so no new English can take the freed room: node scripts/check-literal-text.mjs --update-baseline (in packages/web).`);
  }

  const entries = readLines(join(webDir, "src/locales/converted.txt")).map((line) => line.replace(/^\.\//, "").replace(/\/+$/, ""));
  const unmatched = entries.filter((entry) => !files.some((path) => covers(entry, path)));
  const leftovers = scanned.filter(({ path }) => entries.some((entry) => covers(entry, path))).flatMap(({ path, findings }) => findings.map((finding) => show(path, finding)));
  if (unmatched.length > 0) errors.push(`src/locales/converted.txt lists paths with no source file: ${unmatched.join(", ")}`);
  if (leftovers.length > 0) errors.push(`${leftovers.length} literal text findings in converted paths (src/locales/converted.txt). Move the text into the message catalog, or mark text that must never be translated with i18n-ignore:\n${leftovers.map((line) => `  ${line}`).join("\n")}`);
  else if (entries.length > 0) output.push(`Converted paths (${entries.length}) have no literal text.`);
  return { output: [...output, ...errors.map((error) => `error: ${error}`)].join("\n"), code: errors.length > 0 ? 1 : 0 };
}

function writeIfChanged(path, text) {
  if (existsSync(path) && readFileSync(path, "utf8") === text) return false;
  writeFileSync(path, text);
  return true;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { output, code } = run(join(dirname(fileURLToPath(import.meta.url)), ".."), process.argv.slice(2));
  console.log(output);
  process.exitCode = code;
}
