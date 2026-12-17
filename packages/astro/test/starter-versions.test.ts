// The starters whose pages render a section's other versions: each is
// copied to a temp folder with its own node_modules linked in, given one page
// whose sections have versions, and built once for real. The page shows each
// section as it is, with its versions in one inert template right after it;
// every section root the loop renders carries the section's key, or an empty
// one; a form section whose form field is left empty keeps a forms script
// outside what a host swaps; and the build lists the page's keyed sections in
// _galley/variants.json. Where a starter renders the sections of another
// collection's entry on a page of their own (a lookbook, a product story),
// one entry of each gets a keyed section with a version, which its page shows
// the same way and the index lists. The build takes in the section gallery that
// `npm run thumbnails` photographs, which parses the page schema itself. Each
// loop also names every section type whose component draws a form, so
// <Variants> hears of a form the data doesn't name.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { find, findAll, parseHtml, textOf } from "../src/visibility/html.js";
import type { Element } from "../src/visibility/html.js";

const STARTERS = fileURLToPath(new URL("../../../starters", import.meta.url));
/** What installing or building a starter makes: never copied. */
const LEFT_OUT = new Set(["node_modules", "dist", ".astro", ".cache"]);
/** Only what a plain local run needs: never the caller's agent or CI variables. */
const cleanEnv = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ASTRO_TELEMETRY_DISABLED: "1" };
/** The starter's own config, with Astro's and Vite's caches in the copy, not in the starter's linked node_modules. */
const CONFIG = `import config from "./astro.config.ts";

export default { ...config, cacheDir: "./.cache/astro", vite: { ...config.vite, cacheDir: "./.cache/vite" } };
`;

interface Starter {
  name: string;
  /** The section type that opens a page. */
  opening: string;
  /** What else the opening section needs beside its heading. */
  openingFields?: Record<string, unknown>;
  /** A section type whose component draws a form, here left to show its default form. */
  form: string;
  /** Entries of other collections whose sections render on a page of their own. */
  entries?: Entry[];
}

/** An entry added to the copy, its sections one keyed `statement` with a version. */
interface Entry {
  /** What it is, for the test's name. */
  what: string;
  file: string;
  /** Its front matter beside `sections`. */
  data: Record<string, unknown>;
  /** The page that renders its sections. */
  url: string;
  key: string;
}

/** Everything a lookbook needs, with a date older than the starter's own, so the newest stays the newest. */
const lookbook = (cover: string) => ({
  title: "Versions",
  season: "Spring 2000",
  summary: "A lookbook whose section has another version.",
  date: "2000-01-01",
  cover,
  coverAlt: "A cover.",
  looks: [],
});
const HARBOUR = { image: "/images/campaign/aw26-harbour-wall.webp", imageAlt: "A long coat against a harbour wall." };

const CASES: Starter[] = [
  { name: "astro-starter", opening: "hero", form: "contact" },
  { name: "astro-saas", opening: "hero", form: "newsletter" },
  { name: "astro-blog", opening: "intro", form: "newsletter" },
  {
    name: "astro-editorial",
    opening: "campaign-hero",
    openingFields: HARBOUR,
    form: "newsletter",
    entries: [{ what: "a lookbook", file: "src/content/lookbooks/versions.md", data: lookbook("/images/lookbooks/aw26/cover.webp"), url: "/collections/versions/", key: "lookbook-note" }],
  },
  {
    name: "astro-storefront",
    opening: "campaign-hero",
    openingFields: HARBOUR,
    form: "contact",
    entries: [
      { what: "a lookbook", file: "src/content/lookbooks/versions.md", data: lookbook("/images/lookbooks/aw26/cover.webp"), url: "/lookbook/versions/", key: "lookbook-note" },
      // A product the shop has, without a story of its own.
      { what: "a product story", file: "src/content/products/overcoat.md", data: { product: "overcoat" }, url: "/products/overcoat/", key: "story-note" },
    ],
  },
];

const returning = (heading: string) => [{ audience: "returning", fields: { heading }, writtenAgainst: "0000000000000000" }];

/** The page: a keyed section with a version, a section without a key, and a keyed form section whose form field is empty. */
const versionsPage = ({ opening, openingFields, form }: Starter) => ({
  title: "Versions",
  description: "A page whose sections have other versions for audiences.",
  sections: [
    { type: opening, _key: "welcome", heading: "Welcome", ...openingFields, _variants: returning("Welcome back") },
    { type: "cta", heading: "Talk to us", cta: { label: "Contact", href: "/contact/" } },
    { type: form, _key: "signup", heading: "Stay in touch", _variants: returning("Still with us?") },
  ],
});

/** An entry whose one section has a key and a version. */
const entryWith = ({ data, key }: Entry) => ({ ...data, sections: [{ type: "statement", _key: key, heading: "An aside", _variants: returning("Another aside") }] });

/** The starter, copied into `root` with the page and its entries added, and built. */
function build(starter: Starter, root: string): void {
  const source = join(STARTERS, starter.name);

  cpSync(source, root, { recursive: true, filter: (path) => !LEFT_OUT.has(relative(source, path).split(sep)[0] ?? "") });
  symlinkSync(join(source, "node_modules"), join(root, "node_modules"));
  writeFileSync(join(root, "astro.versions.config.mjs"), CONFIG);
  // Front matter is YAML, and JSON is YAML.
  writeFileSync(join(root, "src/content/pages/versions.md"), `---\n${JSON.stringify(versionsPage(starter))}\n---\n`);
  for (const entry of starter.entries ?? []) writeFileSync(join(root, entry.file), `---\n${JSON.stringify(entryWith(entry))}\n---\n`);
  const env = { ...cleanEnv, SECTION_GALLERY: "1" };
  const run = spawnSync(join(root, "node_modules/.bin/astro"), ["build", "--config", "astro.versions.config.mjs"], { cwd: root, env, encoding: "utf8", timeout: 240_000 });

  if (run.status !== 0) throw new Error(`astro build of ${starter.name} failed:\n${run.stdout ?? ""}${run.stderr ?? ""}${run.error ? String(run.error) : ""}`);
}

const elements = (el: Element) => el.children.filter((child): child is Element => child.type === "element");
/** The element right after `el`. */
const next = (el: Element) => {
  const siblings = elements(el.parent!);

  return siblings[siblings.indexOf(el) + 1];
};
/**
 * The first element after `el` that isn't a script or a style. A component's
 * own script follows the first place it renders (the editorial starters'
 * statement has one), which can be between a section and its template: a
 * host leaves it where it is.
 */
const versionsAfter = (el: Element) => {
  const siblings = elements(el.parent!);

  return siblings.slice(siblings.indexOf(el) + 1).find((sibling) => sibling.name !== "script" && sibling.name !== "style");
};
const headingOf = (el: Element) => textOf(find(el, (child) => /^h[1-6]$/.test(child.name))!);
/** The attributes a section's root and each version's root share. */
const marks = (el: Element) => ({ name: el.name, block: el.attrs["data-galley-block"], type: el.attrs["data-galley-block-type"], section: el.attrs["data-galley-section"] });
const isForm = (el: Element) => el.attrs.class?.split(" ").includes("galley-form") ?? false;
/** Whether `node` is `ancestor` or inside it. */
const within = (node: Element, ancestor: Element) => {
  for (let at: Element | null = node; at; at = at.parent) if (at === ancestor) return true;
  return false;
};
const rawText = (el: Element) => el.children.map((child) => (child.type === "text" ? child.value : "")).join("");

/** Each JavaScript file a script loads, itself first: what it imports now or later. */
function scriptFiles(dist: string, script: Element): string[] {
  const files: string[] = [];
  const queue: string[] = [];
  const follow = (text: string, from: string) => {
    for (const [, path] of text.matchAll(/["'`]((?:\.\.?\/|\/?_astro\/)[^"'`\s]+?\.js)["'`]/g)) {
      queue.push(/^\/?_astro\//.test(path!) ? path!.replace(/^\//, "") : posix.join(posix.dirname(from), path!));
    }
  };

  if (script.attrs.src) queue.push(script.attrs.src.replace(/^\//, ""));
  else follow(rawText(script), "_astro/inline.js");
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    if (files.includes(file) || !existsSync(join(dist, file))) continue;
    files.push(file);
    follow(readFileSync(join(dist, file), "utf8"), file);
  }
  return files;
}

/** The scripts on a page, outside templates, that load the forms runtime. */
const formsScripts = (dist: string, page: Element) =>
  findAll(page, (el) => el.name === "script" && scriptFiles(dist, el).some((file) => readFileSync(join(dist, file), "utf8").includes("data-galley-ready")));

describe.each(CASES)("$name: a section's other versions in a real build", (starter) => {
  let root = "";
  let page: Element;
  const dist = () => join(root, "dist");
  const sectionWithKey = (key: string) => find(page, (el) => el.attrs["data-galley-section"] === key);

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), `galley-${starter.name}-`));
    build(starter, root);
    page = parseHtml(readFileSync(join(dist(), "versions/index.html"), "utf8"));
  }, 300_000);

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it("shows the section, and its version in one inert template right after it, built on the same root", () => {
    const section = sectionWithKey("welcome");

    expect(section, "the root with data-galley-section=welcome").not.toBeNull();
    expect(headingOf(section!)).toBe("Welcome");
    const set = next(section!);

    expect(set && { name: set.name, of: set.attrs["data-galley-variants-of"] }).toEqual({ name: "template", of: "welcome" });
    const versions = elements(set!);

    expect(versions.map((version) => [version.name, version.attrs["data-galley-variant"]])).toEqual([["template", "returning"]]);
    const [copy] = elements(versions[0]!);

    expect(marks(copy!)).toEqual(marks(section!));
    expect(headingOf(copy!)).toBe("Welcome back");
  });

  for (const entry of starter.entries ?? []) {
    it(`shows a version of a section in ${entry.what}, on its page`, () => {
      const html = parseHtml(readFileSync(join(dist(), entry.url, "index.html"), "utf8"));
      const section = find(html, (el) => el.attrs["data-galley-section"] === entry.key);

      expect(section, `the root with data-galley-section=${entry.key} on ${entry.url}`).not.toBeNull();
      expect(headingOf(section!)).toBe("An aside");
      const set = versionsAfter(section!);

      expect(set && { name: set.name, of: set.attrs["data-galley-variants-of"] }).toEqual({ name: "template", of: entry.key });
      const [version] = elements(set!);
      const [copy] = elements(version!);

      expect(version?.attrs["data-galley-variant"]).toBe("returning");
      expect(marks(copy!)).toEqual(marks(section!));
      expect(headingOf(copy!)).toBe("Another aside");
    });
  }

  it("marks every section root the loop renders with the section's key, and with an empty one when it has none", () => {
    const roots = findAll(page, (el) => "data-galley-block" in el.attrs);

    expect(roots.map((el) => [el.attrs["data-galley-block"], el.attrs["data-galley-section"]])).toEqual([
      ["sections.0", "welcome"],
      ["sections.1", ""],
      ["sections.2", "signup"],
    ]);
  });

  it("keeps a forms script outside the section and its versions when the form field is left to its default", () => {
    const section = sectionWithKey("signup");

    expect(section, "the root with data-galley-section=signup").not.toBeNull();
    const set = next(section!)!;

    expect(find(section!, isForm), "the section's default form").not.toBeNull();
    const outside = formsScripts(dist(), page).filter((script) => !within(script, section!) && !within(script, set));

    expect(outside, "forms scripts outside the section and its template").not.toEqual([]);
  });

  it("builds the section gallery, every section type with no key", () => {
    const gallery = parseHtml(readFileSync(join(dist(), "__gallery/index.html"), "utf8"));
    const roots = findAll(gallery, (el) => "data-galley-block" in el.attrs);

    expect(roots.length).toBeGreaterThan(0);
    expect(roots.filter((el) => el.attrs["data-galley-section"] !== "").map((el) => el.attrs["data-galley-block"])).toEqual([]);
  });

  it("lists the keyed sections of each page in _galley/variants.json", () => {
    const index = JSON.parse(readFileSync(join(dist(), "_galley/variants.json"), "utf8"));

    expect(index.pages).toEqual({
      "/versions/": [
        { section: "welcome", audiences: ["returning"] },
        { section: "signup", audiences: ["returning"] },
      ],
      ...Object.fromEntries((starter.entries ?? []).map(({ url, key }) => [url, [{ section: key, audiences: ["returning"] }]])),
    });
  });
});

/** The kit's components, vendored (src/galley/components) or from the package. */
const KIT = /(^|\/)galley\/components(\/index\.js)?$|^@galleycms\/astro\/components$/;
/** The kit's Form component itself, as a vendored kit has it: the package doesn't export it alone. */
const KIT_FORM = /(^|\/)galley\/components\/Form\.astro$/;

/** A source's imports: what each binds, and where from. */
function importsOf(source: string): Array<{ bindings: string; from: string }> {
  return [...source.matchAll(/^import\s+([^;"']+?)\s+from\s+["']([^"']+)["']/gm)].map(([, bindings, from]) => ({ bindings: bindings!, from: from! }));
}

/** Whether `bindings` bring the kit's Form: `{ Form }`, or a namespace that `source` uses as <Kit.Form>. */
function bringsForm(bindings: string, source: string): boolean {
  const namespace = /^\*\s+as\s+(\w+)$/.exec(bindings)?.[1];

  return /\{[^}]*\bForm\b[^}]*\}/.test(bindings) || (namespace !== undefined && new RegExp(`<${namespace}\\.Form\\b`).test(source));
}

/** The file a relative specifier in `importer` names: as written, the .ts that a .js names, or with an extension or an index added. */
function moduleFile(from: string, importer: string): string | undefined {
  const path = join(dirname(importer), from);

  return [path, path.replace(/\.js$/, ".ts"), `${path}.ts`, `${path}.js`, join(path, "index.ts"), join(path, "index.js")].find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

/** Whether a module of the site's hands on the kit's Form: `export { Form } from` or `export * from` the kit, or a module that does. */
function exportsForm(file: string, seen = new Set<string>()): boolean {
  if (seen.has(file)) return false;
  seen.add(file);
  return [...readFileSync(file, "utf8").matchAll(/^export\s+(\*|\{[^}]*\})\s+from\s+["']([^"']+)["']/gm)].some(([, names, from]) => {
    const next = from!.startsWith(".") ? moduleFile(from!, file) : undefined;

    return (names === "*" || /\bForm\b/.test(names!)) && (KIT.test(from!) || KIT_FORM.test(from!) || (next !== undefined && exportsForm(next, seen)));
  });
}

/**
 * Whether a component draws a form: it imports the kit's Form (by name, as a
 * namespace it uses as <Kit.Form>, or the vendored Form.astro itself), takes
 * it from a module of the site's that hands it on, or renders a component of
 * the site's that draws one.
 */
function drawsForm(file: string, seen = new Set<string>()): boolean {
  if (seen.has(file)) return false;
  seen.add(file);
  const source = readFileSync(file, "utf8");

  return importsOf(source).some(({ bindings, from }) => {
    if (KIT_FORM.test(from)) return true;
    if (KIT.test(from)) return bringsForm(bindings, source);
    if (!from.startsWith(".")) return false;
    if (from.endsWith(".astro")) return drawsForm(join(dirname(file), from), seen);
    const handedOn = moduleFile(from, file);

    return handedOn !== undefined && bringsForm(bindings, source) && exportsForm(handedOn);
  });
}

/**
 * The loop's components map: each section type, and the component that
 * renders it. A line that is neither an entry, a comment nor blank fails, so
 * no type goes unchecked.
 */
function componentsIn(source: string): Array<[type: string, component: string]> | undefined {
  const map = /^const components\b[^\n]*\{\n([\s\S]*?)\n\};$/m.exec(source)?.[1];

  return map?.split("\n").flatMap((line): Array<[string, string]> => {
    const entry = /^\s*"?([\w-]+)"?:\s*(\w+),?\s*(?:\/\/.*)?$/.exec(line);

    if (entry) return [[entry[1]!, entry[2]!]];
    if (/^\s*(\/\/.*)?$/.test(line)) return [];
    throw new Error(`The components map has a line the check can't read: ${line.trim()}`);
  });
}

/** Writes `files` (path: text) into a new temp folder, and gives its path. */
function folderWith(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "galley-form-guard-"));

  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

describe("the check for section types that draw a form", () => {
  const component = (frontmatter: string, body: string) => `---\n${frontmatter}\n---\n${body}\n`;
  let root = "";

  beforeAll(() => {
    root = folderWith({
      "src/galley/components/Form.astro": "<form></form>\n",
      "src/galley/components/index.js": 'export { default as Form } from "./Form.astro";\nexport { default as Scripts } from "./Scripts.astro";\n',
      "src/lib/forms.ts": 'export { Form } from "../galley/components/index.js";\n',
      "src/lib/kit.ts": 'export * from "../galley/components/index.js";\n',
      "src/components/sections/Named.astro": component('import { Form } from "../../galley/components/index.js";', '<Form form="contact" />'),
      "src/components/sections/Default.astro": component('import Form from "../../galley/components/Form.astro";', '<Form form="contact" />'),
      "src/components/sections/Namespace.astro": component('import * as Kit from "../../galley/components/index.js";', '<Kit.Form form="contact" />'),
      "src/components/sections/HandedOn.astro": component('import { Form } from "../../lib/forms";', '<Form form="contact" />'),
      "src/components/sections/StarHandedOn.astro": component('import { Form } from "../../lib/kit.js";', '<Form form="contact" />'),
      "src/components/sections/NamespaceWithoutForm.astro": component('import * as Kit from "../../galley/components/index.js";', "<Kit.Scripts />"),
      "src/components/sections/OtherKit.astro": component('import { Scripts } from "../../galley/components/index.js";', "<Scripts />"),
    });
  });

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it.each([
    ["Named", "a named import of the kit's Form", true],
    ["Default", "a default import of the kit's Form.astro", true],
    ["Namespace", "a namespace import used as <Kit.Form>", true],
    ["HandedOn", "a Form a .ts module of the site's exports from the kit", true],
    ["StarHandedOn", "a Form a .ts module of the site's exports with export *", true],
    ["NamespaceWithoutForm", "a namespace import that draws no form", false],
    ["OtherKit", "an import of the kit's other components", false],
  ])("reads %s: %s", (file, _what, draws) => {
    expect(drawsForm(join(root, `src/components/sections/${file}.astro`))).toBe(draws);
  });

  it("fails on a components map line it can't read, so no type goes unchecked", () => {
    const loop = 'const components: Record<string, (props: any) => any> = {\n  hero: Hero,\n  ...shared,\n};';

    expect(() => componentsIn(loop)).toThrow("has a line the check can't read");
  });

  it("reads a components map entry with a comment after it", () => {
    const loop = 'const components: Record<string, (props: any) => any> = {\n  hero: Hero,\n  contact: Contact, // draws a form\n  // a note\n  "hero-form": HeroForm,\n};';

    expect(componentsIn(loop)).toEqual([
      ["hero", "Hero"],
      ["contact", "Contact"],
      ["hero-form", "HeroForm"],
    ]);
  });
});

describe.each(CASES)("$name: the section loop names the section types that draw a form", ({ name }) => {
  const loop = join(STARTERS, name, "src/components/Sections.astro");
  const source = readFileSync(loop, "utf8");

  it("has FORM_TYPES hold each type whose component draws a form, and no other", () => {
    const files = new Map(importsOf(source).flatMap(({ bindings, from }) => (from.endsWith(".astro") ? [[bindings, join(dirname(loop), from)] as const] : [])));
    const entries = componentsIn(source);

    expect(entries, "the loop's components map").toBeDefined();
    const drawing = entries!
      .filter(([type, component]) => {
        const file = files.get(component);

        if (!file) throw new Error(`${name}: the component for “${type}” isn't imported from an .astro file`);
        return drawsForm(file);
      })
      .map(([type]) => type);
    const declared = /^const FORM_TYPES\b[^=]*=\s*new Set\(\[([^\]]*)\]\);$/m.exec(source)?.[1];

    expect(declared, "FORM_TYPES in the loop").toBeDefined();
    expect([...declared!.matchAll(/"([^"]+)"/g)].map(([, type]) => type).sort()).toEqual(drawing.sort());
    // The set reaches <Variants>.
    expect(source).toContain("forms={FORM_TYPES.has(section.type)}");
  });
});
