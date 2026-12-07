/** The literal-text check (scripts/check-literal-text.mjs) on small probes and a scratch app folder. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

interface Finding {
  line: number;
  column: number;
  kind: "jsx-text" | "attribute" | "jsx-expression" | "toast" | "plural" | "object-field";
  text: string;
}
interface CheckLiteralText {
  findLiteralText: (sourceText: string, fileName: string) => Finding[];
  run: (webDir: string, args?: string[]) => { output: string; code: number };
}
const script = new URL("../../scripts/check-literal-text.mjs", import.meta.url).href;
const { findLiteralText, run } = (await import(script)) as CheckLiteralText;
const scan = (source: string, fileName = "src/app/Probe.tsx") => findLiteralText(source, fileName).map(({ kind, text }) => `${kind} ${text}`);

describe("findLiteralText", () => {
  it("reports JSX text with its whitespace collapsed, at its first letter", () => {
    const source = `const A = () => (\n  <p>\n    Nothing   waiting\n    yet <b>here</b>\n  </p>\n);`;
    expect(findLiteralText(source, "src/app/A.tsx")).toEqual([
      { line: 3, column: 5, kind: "jsx-text", text: "Nothing waiting yet" },
      { line: 4, column: 12, kind: "jsx-text", text: "here" },
    ]);
  });

  it("reports text props given directly, in braces, as a template, or as a branch, and not their conditions", () => {
    const source = `<>
      <IconButton label="Close" className="primary-button" variant="quiet" />
      <nav aria-label={"Changes"} />
      <Count label={\`\${n} to proof\`} />
      <Input placeholder={mode === "draft" ? "Draft" : "Live"} />
      <Field hint={tried && "Needed"} error={problem || "Broken"} />
      <Dialog title={name ?? "Untitled"} description={(\`About \${name}\`)} />
      <ConfirmDialog confirmLabel="Discard" busyLabel="Discarding…" errorTitle="Couldn’t discard" body="Gone." />
      <a title={url}>x</a>
    </>`;
    expect(scan(source).filter((line) => line.startsWith("attribute"))).toEqual([
      "attribute Close",
      "attribute Changes",
      "attribute ${n} to proof",
      "attribute Draft",
      "attribute Live",
      "attribute Needed",
      "attribute Broken",
      "attribute Untitled",
      "attribute About ${name}",
      "attribute Discard",
      "attribute Discarding…",
      "attribute Couldn’t discard",
      "attribute Gone.",
    ]);
  });

  it("reports literal JSX children: strings, templates and branches", () => {
    const source = `<p>{"Saved"}{\`\${n} found\`}{dirty ? "Unsaved" : saved}{label}</p>`;
    expect(scan(source)).toEqual(["jsx-expression Saved", "jsx-expression ${n} found", "jsx-expression Unsaved"]);
  });

  it("reports a toast's text and the top bar's labels, only from the app's own notify and useTopBar", () => {
    const source = `import { notify } from "@/lib/stores/toasts";
import { useTopBar } from "../../app/chrome";
notify({ tone: "success", title: "Saved", body: \`\${n} changed.\`, action: { label: "Undo", onClick: undo }, detail: error.detail });
useTopBar({ crumbs: [{ label: "Sites", to: "/sites" }, { label: name }], tag: { label: "Edited", tone: "change" } });`;
    expect(scan(source, "src/features/proof/Probe.ts")).toEqual(["toast Saved", "toast ${n} changed.", "toast Undo", "toast Sites", "toast Edited"]);
    expect(scan(`import { notify } from "./bus";\nnotify({ title: "Not a toast" });`, "src/lib/Probe.ts")).toEqual(["object-field Not a toast"]);
  });

  it("reports nouns given to the English plural helpers, wherever they are imported from in the app", () => {
    const source = `import { count, plural } from "@/lib/format";
import { counted } from "./logic";
const a = count(n, "page");
const b = count(n, "entry", "entries");
const c = plural(kind === "a" ? "story" : "person");
const d = counted(n, "site");
const e = count(n, noun);`;
    expect(scan(source, "src/features/sites/Probe.ts")).toEqual(["plural page", "plural entry", "plural entries", "plural story", "plural person", "plural site"]);
    expect(scan(`const counted = (n: number, one: string) => one;\nexport const x = counted(n, "version");`, "src/features/sites/logic.ts")).toEqual(["plural version"]);
  });

  it("leaves a translation library's count and plural alone", () => {
    const source = `import { plural } from "@lingui/core/macro";
import { count } from "i18n-lib";
const a = plural(n, { one: "# page", other: "# pages" });
const b = count(n, "page");`;
    expect(scan(source, "src/app/Probe.ts").filter((line) => line.startsWith("plural"))).toEqual([]);
  });

  it("leaves text inside <Trans>, <Plural>, <Select> and <SelectOrdinal> alone, but not text props in them", () => {
    const source = `<>
      <Trans>Read <b>the guide</b> {"first"}</Trans>
      <Plural value={n} one="# file" other="# files" />
      <Select value={g}>Them</Select>
      <SelectOrdinal value={n}>place</SelectOrdinal>
      <Trans>See <a title="The docs">docs</a></Trans>
    </>`;
    expect(scan(source)).toEqual(["attribute The docs"]);
  });

  it("reports text fields in any other object literal: menus, options, chips", () => {
    const source = `const MENU = [
  { id: "home", label: "Site home", hint: "Go to the start", icon: "home", tone: "danger" },
  { id: "x", label: dirty ? "Discard" : "Close", description: \`From \${name}\`, "aria-label": "Close the menu" },
];
const plugin = { name: "seo", group: "tools", tagline: "Checks every page.", nested: { summary: "Three pages", submitLabel: "Send" } };
const problem = { one: "Leads nowhere", many: "Lead nowhere", reason: "It's built in.", where: "App settings", what: "The ground", does: "Signs you in", blurb: "A file" };
const empty = { label: "—", title: name };`;
    expect(scan(source, "src/features/sites/menu.ts")).toEqual([
      "object-field Site home",
      "object-field Go to the start",
      "object-field Discard",
      "object-field Close",
      "object-field From \${name}",
      "object-field Close the menu",
      "object-field Checks every page.",
      "object-field Three pages",
      "object-field Send",
      "object-field Leads nowhere",
      "object-field Lead nowhere",
      "object-field It's built in.",
      "object-field App settings",
      "object-field The ground",
      "object-field Signs you in",
      "object-field A file",
    ]);
  });

  it("leaves message descriptors and the objects already counted as toast to their own kinds", () => {
    const source = `import { notify } from "@/lib/stores/toasts";
const SAVED = { id: "abc12345", defaultMessage: "Saved", description: "After a save" };
const intro = intl.formatMessage({ defaultMessage: "Hello", description: "A greeting" });
notify({ title: "Published", hint: "Counted once", action: { label: "Undo", description: "Counted once" } });`;
    expect(scan(source, "src/features/proof/Probe.ts")).toEqual(["toast Published", "toast Undo"]);
  });

  it("leaves strings with no letter alone", () => {
    expect(scan(`<p title="42" aria-label={"—"}>·{"—"}{\`\${n} · \${m}\`}&nbsp;&gt;42</p>`)).toEqual([]);
  });

  it("skips text marked i18n-ignore, and only that text", () => {
    const source = `import { count } from "@/lib/format";
const A = () => (
  <div>
    <code>{/* i18n-ignore */}npm run dev</code>
    <p>
      {/* i18n-ignore */}
      pnpm build
    </p>
    <Input /* i18n-ignore */ placeholder="https://www.example.com" aria-label="Address" />
    <Input
      // i18n-ignore
      placeholder="CONTENT-GUIDE.md"
      title="Instructions file"
    />
    <p title={/* i18n-ignore */ "galley.config.json"}>Settings file</p>
  </div>
);
// i18n-ignore
const size = count(n, "MB");
const OPTIONS = [
  { /* i18n-ignore */ label: "UTF-8", hint: "Most sites" },
  { label: /* i18n-ignore */ "ISO-8859-1" },
  {
    // i18n-ignore
    label: "Shift_JIS",
  },
];`;
    expect(scan(source)).toEqual(["attribute Address", "attribute Instructions file", "jsx-text Settings file", "object-field Most sites"]);
  });
});

describe("the literal-text CLI", () => {
  let web = "";
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(web, path)), { recursive: true });
    writeFileSync(join(web, path), text);
  };
  const setUp = (converted: string) => {
    web = mkdtempSync(join(tmpdir(), "literal-text-"));
    write("src/app/Done.tsx", `export const Done = () => <p>{t("done")}</p>;\n`);
    write("src/features/proof/Left.tsx", `export const Left = () => (\n  <p title="Proof">Waiting</p>\n);\n`);
    write("src/features/proof/types.d.ts", `declare const x: "Ignored";\n`);
    write("src/locales/en.tsx", `export const en = <p>Catalog</p>;\n`);
    write("src/locales/converted.txt", `# Converted areas\n${converted}`);
  };
  afterEach(() => rmSync(web, { recursive: true, force: true }));

  it("warns with per-folder counts and passes while no converted path has literal text", () => {
    setUp("src/app/Done.tsx # converted first\n");
    const { output, code } = run(web);
    expect(code).toBe(0);
    expect(output.split("\n")[0]).toBe("warning: 2 literal text findings in 1 of 2 files, the extraction backlog (--list [path] prints them).");
    expect(output).toMatch(/^src\/features\/proof\s+2\s+1\s+1\s+0\s+0\s+0\s+0$/m);
    expect(output).not.toMatch(/^src\/app\s/m);
  });

  it("fails on literal text in a converted folder, naming each finding", () => {
    setUp("src/features/proof/\n");
    const { output, code } = run(web);
    expect(code).toBe(1);
    expect(output).toContain('  src/features/proof/Left.tsx:2:12 attribute "Proof"\n  src/features/proof/Left.tsx:2:20 jsx-text "Waiting"');
  });

  it("fails on a converted path that names no source file, so a typo can't switch the check off", () => {
    setUp("src/feature/proof\n");
    const { output, code } = run(web);
    expect(code).toBe(1);
    expect(output).toContain("src/feature/proof");
  });

  it("lists every finding, or those under a path", () => {
    setUp("");
    expect(run(web, ["--list"]).output).toBe('src/features/proof/Left.tsx:2:12 attribute "Proof"\nsrc/features/proof/Left.tsx:2:20 jsx-text "Waiting"');
    expect(run(web, ["--list", "src/app"]).output).toBe("");
  });
});
