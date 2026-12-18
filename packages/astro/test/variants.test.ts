// A tiny site built for real: test/fixtures/variants-site with the kit
// vendored in, its node_modules linked to the kit's own. A section's other
// versions render after it in one inert template, built with the section's
// own component; the build lists them in _galley/variants.json; none of
// their text reaches the agent-readable output; forms keep their numbers,
// carry their own CSS, and keep a forms script outside what a host swaps
// when the section's data names a form or the loop passes `forms`.
// The same pages built with every version taken out, and the loop rendering
// each component itself, are the pages above without their templates, and
// load the forms code as one module.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-ignore — a plain .mjs script
import { vendor } from "../scripts/vendor.mjs";
import { find, findAll, parseHtml, textOf } from "../src/visibility/html.js";
import type { Element } from "../src/visibility/html.js";

const KIT = fileURLToPath(new URL("..", import.meta.url));
const FIXTURE = fileURLToPath(new URL("./fixtures/variants-site", import.meta.url));
const CONFIG = `import { defineConfig } from "astro/config";
import galley from "./src/galley/integration.js";

export default defineConfig({
  site: "https://example.test",
  base: "/site",
  cacheDir: "./.cache/astro",
  vite: { cacheDir: "./.cache/vite" },
  integrations: [galley()],
});
`;
/** Only what a plain local run needs: never the caller's agent or CI variables. */
const cleanEnv = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ASTRO_TELEMETRY_DISABLED: "1" };

let root = "";
let log = "";

function build(outDir: string): string {
  const run = spawnSync(join(root, "node_modules/.bin/astro"), ["build", "--outDir", join(root, outDir)], { cwd: root, env: cleanEnv, encoding: "utf8", timeout: 150_000 });
  const output = `${run.stdout ?? ""}${run.stderr ?? ""}`;

  if (run.status !== 0) throw new Error(`astro build failed:\n${output}`);
  return output;
}

const read = (dir: string, file: string) => readFileSync(join(root, dir, file), "utf8");
const elements = (el: Element) => el.children.filter((child): child is Element => child.type === "element");
const formIds = (node: Element) => findAll(node, (el) => el.attrs.class === "galley-form__summary").map((el) => el.attrs.id?.replace(/-summary$/, ""));
/** The heading, text and link of a hero, each on its own: the built page has no space between them. */
const parts = (node: Element) => findAll(node, (el) => ["h2", "p", "a"].includes(el.name)).map(textOf);

/** The raw text of a script or style element. */
const rawText = (el: Element) => el.children.map((child) => (child.type === "text" ? child.value : "")).join("");
/** Whether an element is a form's root. */
const isForm = (el: Element) => el.attrs.class?.split(" ").includes("galley-form") ?? false;
/** Every element under `node`, inside templates too. */
function everyElement(node: Element): Element[] {
  return elements(node).flatMap((child) => [child, ...everyElement(child)]);
}

/** Each JavaScript file a script loads, itself first: what it imports, preloads or loads later, Vite's preload helper included. */
function scriptFiles(dir: string, script: Element): string[] {
  const files: string[] = [];
  const queue: string[] = [];
  const follow = (text: string, from: string) => {
    for (const [, path] of text.matchAll(/["'`]((?:\.\.?\/|\/site\/|_astro\/)[^"'`\s]+?\.js)["'`]/g)) {
      queue.push(path!.startsWith("/site/") ? path!.slice("/site/".length) : path!.startsWith("_astro/") ? path! : posix.join(posix.dirname(from), path!));
    }
  };

  if (script.attrs.src) queue.push(script.attrs.src.replace(/^\/site\//, ""));
  else follow(rawText(script), "_astro/inline.js");
  while (queue.length > 0) {
    const file = queue.shift()!;

    if (files.includes(file)) continue;
    files.push(file);
    follow(read(dir, file), file);
  }
  return files;
}

/** Whether a script loads the forms runtime. */
const loadsForms = (dir: string, script: Element) => scriptFiles(dir, script).some((file) => read(dir, file).includes("data-galley-ready"));
/** The scripts on a page, outside templates, that load the forms runtime. */
const formsScripts = (dir: string, page: Element) => findAll(page, (el) => el.name === "script" && loadsForms(dir, el));
/** Whether `node` is `ancestor` or inside it. */
const within = (node: Element, ancestor: Element) => {
  for (let at: Element | null = node; at; at = at.parent ?? null) if (at === ancestor) return true;
  return false;
};
/** The element right after a section's versions. */
function afterVersions(page: Element, key: string): Element | undefined {
  const set = find(page, (el) => el.attrs["data-galley-variants-of"] === key)!;
  const siblings = elements(set.parent!);

  return siblings[siblings.indexOf(set) + 1];
}
const FORMS_SCRIPT = /^<script type="module" src="[^"]*FormsScript[^"]*"><\/script>/;

/** A page with the content hash taken out of each component script's file name: a site without versions builds <Form>'s script into a file of its own. */
const unhashed = (html: string) => html.replace(/(_astro\/[\w.-]+?_lang)\.[\w-]+\.js/g, "$1.js");

/** The page with each section's versions taken out, nested templates and all, and the forms script a section's versions bring. */
function withoutVersions(html: string): string {
  let out = html;

  for (let start = out.indexOf("<template data-galley-variants-of"); start !== -1; start = out.indexOf("<template data-galley-variants-of")) {
    const tag = /<template\b|<\/template>/g;
    let depth = 0;
    let end = out.length;

    tag.lastIndex = start;
    for (let match = tag.exec(out); match; match = tag.exec(out)) {
      depth += match[0] === "</template>" ? -1 : 1;
      if (depth === 0) {
        end = match.index + match[0].length;
        break;
      }
    }
    end += FORMS_SCRIPT.exec(out.slice(end))?.[0].length ?? 0;
    out = out.slice(0, start) + out.slice(end);
  }
  return out;
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "galley-variants-"));
  cpSync(FIXTURE, root, { recursive: true });
  writeFileSync(join(root, "package.json"), `${JSON.stringify({ name: "variants-site", private: true, type: "module" })}\n`);
  writeFileSync(join(root, "astro.config.mjs"), CONFIG);
  symlinkSync(join(KIT, "node_modules"), join(root, "node_modules"));
  vendor(root);
  log = build("dist");
  build("dist-again");
  // The same pages with every version taken out, and each loop rendering
  // the section's component itself, as a site without <Variants> does: it
  // never imports <Variants> either.
  const withoutKeys = (sections: Array<Record<string, any>>) => {
    for (const section of sections) {
      delete section._variants;
      withoutKeys(section.sections ?? []);
    }
  };

  for (const name of readdirSync(join(root, "src/content/pages"))) {
    const path = join(root, "src/content/pages", name);
    const page = JSON.parse(readFileSync(path, "utf8"));

    withoutKeys(page.sections);
    writeFileSync(path, JSON.stringify(page));
  }
  for (const name of ["Sections.astro", "Group.astro"]) {
    const path = join(root, "src/components", name);
    const loop = readFileSync(path, "utf8");
    const IMPORT = 'import { Variants } from "../galley/components/variants.js";\n';
    const plain = loop.replace(/return <Variants section=\{section\} component=\{Component\} forms=\{[^}]*\} block=\{block\} \/>;/, "return <Component {...section} block={block} />;").replace(IMPORT, "");

    if (/<Variants |\{ Variants \}/.test(plain)) throw new Error(`${name} still has a <Variants> import or loop to take out`);
    writeFileSync(path, plain);
  }
  build("dist-plain");
}, 480_000);

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe("a section's other versions in a real build", () => {
  it("shows the section, and puts its versions in one inert template right after it", () => {
    const page = parseHtml(read("dist", "index.html"));
    const hero = find(page, (el) => el.attrs["data-galley-section"] === "hero")!;
    const siblings = elements(hero.parent!);
    const versions = siblings[siblings.indexOf(hero) + 1]!;

    expect(parts(hero)).toEqual(["Welcome", "The section's own text.", "Start"]);
    expect(versions.name).toBe("template");
    expect(versions.attrs).toEqual({ "data-galley-variants-of": "hero", "data-pagefind-ignore": "all" });
  });

  it("builds each version with the section's own component and the version's fields laid over the section", () => {
    const page = parseHtml(read("dist", "index.html"));
    const hero = find(page, (el) => el.attrs["data-galley-section"] === "hero")!;
    const versions = elements(find(page, (el) => el.attrs["data-galley-variants-of"] === "hero")!);
    const [returning, partners] = versions.map((version) => elements(version)[0]!);

    expect(versions.map((version) => version.attrs["data-galley-variant"])).toEqual(["returning", "partners", "subscribers"]);
    expect(returning!.name).toBe("section");
    expect(returning!.attrs).toEqual(hero.attrs);
    expect(returning!.attrs).toMatchObject({ "data-galley-block": "sections.0", "data-galley-block-type": "hero", "data-galley-section": "hero" });
    expect(parts(returning!)).toEqual(["Welcome back", "The section's own text.", "Pick up where you left off"]);
    expect(find(returning!, (el) => el.name === "a")!.attrs.href).toBe("/start/");
    expect(parts(partners!)).toEqual(["Hello, partners", "The section's own text.", "Start"]);
  });

  it("leaves a hidden version's template empty", () => {
    const page = parseHtml(read("dist", "index.html"));
    const hidden = elements(find(page, (el) => el.attrs["data-galley-variants-of"] === "hero")!)[2]!;

    expect(hidden.attrs).toEqual({ "data-galley-variant": "subscribers", "data-galley-variant-hidden": "" });
    expect(hidden.children).toEqual([]);
  });

  it("renders no versions for a section without a key", () => {
    expect(read("dist", "index.html")).not.toContain("A version without a key");
  });

  it("keeps the versions' text out of the markdown version of the page and llms-full.txt, past a template inside a version too", () => {
    for (const text of [read("dist", "index.md"), read("dist", "llms-full.txt")]) {
      expect(text).toContain("Welcome");
      expect(text).toContain("After the box's template: Box.");
      for (const version of ["Welcome back", "Hello, partners", "Box version", "Twice, first version", "Inside the box's own template", "Outer, for partners", "Inner form again", "Write to us again", "First again", "Sign up again", "Still no form", "Sign up for more news", "Both forms here", "The first of two", "Made text again"]) expect(text).not.toContain(version);
    }
  });

  it("lists each keyed section with its audiences in order, by page address with the base, and leaves out a key two sections share", () => {
    expect(JSON.parse(read("dist", "_galley/variants.json"))).toEqual({
      v: 1,
      pages: {
        "/site/": [
          { section: "hero", audiences: ["returning", "partners", "subscribers"] },
          { section: "box", audiences: ["returning"] },
        ],
        "/site/default-form/": [{ section: "default", audiences: ["returning"] }],
        "/site/drawn-form/": [{ section: "drawn", audiences: ["returning"] }],
        "/site/empty-version/": [{ section: "pick", audiences: ["partners", "subscribers"] }],
        "/site/forms/": [{ section: "first", audiences: ["returning"] }],
        "/site/nested/": [
          { section: "inner", audiences: ["returning"] },
          { section: "outer", audiences: ["partners"] },
        ],
        "/site/slot-race/": [{ section: "a", audiences: ["returning"] }],
        "/site/string/": [{ section: "first", audiences: ["returning"] }],
        "/site/string-default/": [{ section: "made", audiences: ["returning"] }],
        "/site/two-in-version/": [{ section: "pair", audiences: ["returning"] }],
        "/site/unrelated-form/": [{ section: "later", audiences: ["returning"] }],
        "/site/unused-form/": [{ section: "unused", audiences: ["returning"] }],
        "/site/version-form/": [{ section: "later", audiences: ["returning"] }],
      },
    });
    expect(log).toContain("/site/: the versions of section “twice” were left out of _galley/variants.json. More than one section on the page has that key.");
    expect(log).toContain("variants: 15 sections with other versions on 13 pages · _galley/variants.json");
  });

  it("leaves out a version its component renders nothing for, with a note naming page, key and audience, and keeps a hidden one", () => {
    const page = parseHtml(read("dist", "empty-version/index.html"));
    const [returning, partners, subscribers] = elements(find(page, (el) => el.attrs["data-galley-variants-of"] === "pick")!);

    expect(returning!.attrs).toEqual({ "data-galley-variant": "returning" });
    expect(elements(returning!)).toEqual([]);
    expect(elements(partners!).map((el) => el.attrs["data-galley-section"])).toEqual(["pick"]);
    expect(subscribers!.attrs).toEqual({ "data-galley-variant": "subscribers", "data-galley-variant-hidden": "" });
    expect(JSON.parse(read("dist", "_galley/variants.json")).pages["/site/empty-version/"]).toEqual([{ section: "pick", audiences: ["partners", "subscribers"] }]);
    expect(log).toContain("/site/empty-version/: the “returning” version of section “pick” was left out of _galley/variants.json. The section's component rendered nothing for it");
  });

  it("numbers forms in page order, the same on every build, and gives a form in a version the number of the form it replaces", () => {
    for (const dir of ["dist", "dist-again"]) {
      const page = parseHtml(read(dir, "forms/index.html"));
      const version = elements(find(page, (el) => el.attrs["data-galley-variants-of"] === "first")!)[0]!;

      expect(formIds(page)).toEqual(["galley-contact", "galley-contact-2", "galley-contact-3"]);
      expect(formIds(version)).toEqual(["galley-contact"]);
    }
    expect(read("dist-again", "forms/index.html")).toBe(read("dist", "forms/index.html"));
  });

  it("gives a form in a version only the numbers its own section drew, matched in order, and the next free number past them", () => {
    const unrelated = parseHtml(read("dist", "unrelated-form/index.html"));
    const later = elements(find(unrelated, (el) => el.attrs["data-galley-variants-of"] === "later")!)[0]!;
    const pair = parseHtml(read("dist", "two-in-version/index.html"));
    const two = elements(find(pair, (el) => el.attrs["data-galley-variants-of"] === "pair")!)[0]!;

    expect(formIds(unrelated)).toEqual(["galley-contact", "galley-contact-3"]);
    expect(formIds(later)).toEqual(["galley-contact-2"]);
    expect(formIds(pair)).toEqual(["galley-contact", "galley-contact-3"]);
    expect(formIds(two)).toEqual(["galley-contact", "galley-contact-2"]);
  });

  it("gives a version's form the next free number when the section's component renders its form to a string first, as the guide says", () => {
    const guide = readFileSync(join(KIT, "../../apps/site/src/content/docs/astro/personalized-sections.md"), "utf8");

    expect(guide).toMatch(/renders its form to a string first \(.*?\), a form in a version doesn't keep the id it replaces/);
    for (const dir of ["dist", "dist-again"]) {
      const page = parseHtml(read(dir, "string-default/index.html"));
      const version = elements(find(page, (el) => el.attrs["data-galley-variants-of"] === "made")!)[0]!;

      expect(formIds(page), dir).toEqual(["galley-contact"]);
      expect(formIds(version), dir).toEqual(["galley-contact-2"]);
    }
  });

  it("numbers a form made text while the page waits on a version before it as a form on the page, not one in a version", () => {
    for (const dir of ["dist", "dist-again"]) expect(formIds(parseHtml(read(dir, "slot-race/index.html"))), dir).toEqual(["galley-contact", "galley-contact-2", "galley-contact-3"]);
  });

  it("writes no forms JavaScript and no form CSS on a page without a form", () => {
    const html = read("dist", "plain/index.html");
    const page = parseHtml(html);
    const linked = [...html.matchAll(/<link rel="stylesheet" href="\/site\/([^"]+)"/g)].map((match) => read("dist", match[1]!));

    expect(findAll(page, (el) => el.name === "script")).toEqual([]);
    expect(html).not.toContain("modulepreload");
    expect([html, ...linked].join("\n")).not.toContain("galley-form");
  });

  it("writes the form CSS in a <style> right before each styled form, versions included, and none for an unstyled one", () => {
    const page = parseHtml(read("dist", "forms/index.html"));
    const forms = everyElement(page).filter(isForm);
    const before = (form: Element) => elements(form.parent!)[elements(form.parent!).indexOf(form) - 1];

    expect(forms.map((form) => form.attrs["data-galley-unstyled"] !== undefined)).toEqual([false, false, false, true]);
    for (const form of forms.slice(0, 3)) {
      expect(before(form)?.name).toBe("style");
      expect(before(form)?.attrs).toEqual({ "data-galley-form-css": "" });
      expect(rawText(before(form)!)).toContain(".galley-form:where(:not([data-galley-unstyled]))");
      expect(rawText(before(form)!)).not.toContain("/*");
    }
    expect(before(forms[3]!)?.name).not.toBe("style");
  });

  it("writes the forms script after a section's versions when only a version holds a form", () => {
    const page = parseHtml(read("dist", "version-form/index.html"));
    const next = afterVersions(page, "later")!;

    expect(next.name).toBe("script");
    expect(formsScripts("dist", page)).toEqual([next]);
    expect(find(page, isForm)).toBeNull();
  });

  it("writes the forms script after the versions of the first form's section, whose own form script a host would swap with it", () => {
    for (const file of ["forms/index.html", "string/index.html"]) {
      const page = parseHtml(read("dist", file));
      const section = find(page, (el) => el.attrs["data-galley-section"] === "first")!;
      const next = afterVersions(page, "first")!;
      const [own, after] = formsScripts("dist", page);

      expect(within(own!, section), file).toBe(true);
      expect(after, file).toBe(next);
      expect(formsScripts("dist", page), file).toHaveLength(2);
    }
  });

  it("keeps a forms script outside a section whose component renders its form to a string first, after a section that waits", () => {
    const page = parseHtml(read("dist", "string-default/index.html"));
    const section = find(page, (el) => el.attrs["data-galley-section"] === "made")!;
    const outside = formsScripts("dist", page).filter((script) => !within(script, section));

    expect(find(section, isForm)).not.toBeNull();
    expect(outside, "a forms script outside the section a host swaps").toHaveLength(1);
    expect(outside[0]).toBe(afterVersions(page, "made"));
  });

  it("writes one forms script, after the outer section's versions, when only a section nested in it holds a form", () => {
    const page = parseHtml(read("dist", "nested/index.html"));
    const outer = find(page, (el) => el.attrs["data-galley-section"] === "outer")!;
    const outside = formsScripts("dist", page).filter((script) => !within(script, outer));

    expect(afterVersions(page, "inner")).toBeUndefined();
    expect(outside).toEqual([afterVersions(page, "outer")]);
  });

  it("writes the forms script after a section's versions when the loop passes `forms` for a component that draws a form its data doesn't name", () => {
    const page = parseHtml(read("dist", "drawn-form/index.html"));
    const section = find(page, (el) => el.attrs["data-galley-section"] === "drawn")!;
    const [own, after] = formsScripts("dist", page);

    expect(find(section, isForm)).not.toBeNull();
    expect(within(own!, section)).toBe(true);
    expect(after).toBe(afterVersions(page, "drawn"));
    expect(formsScripts("dist", page)).toHaveLength(2);
  });

  it("finds a form an empty field names by default, read with .prefault()", () => {
    const page = parseHtml(read("dist", "default-form/index.html"));
    const section = find(page, (el) => el.attrs["data-galley-section"] === "default")!;

    expect(find(section, isForm)).not.toBeNull();
    expect(formsScripts("dist", page)[1]).toBe(afterVersions(page, "default"));
    expect(formsScripts("dist", page)).toHaveLength(2);
  });

  it("decides from the data: a section that names a form gets the forms script even when its component draws none", () => {
    const page = parseHtml(read("dist", "unused-form/index.html"));

    expect(find(page, isForm)).toBeNull();
    expect(formsScripts("dist", page)).toEqual([afterVersions(page, "unused")]);
  });

  it("builds the same pages without versions as the pages with versions, less their templates, and writes no _galley folder", () => {
    for (const file of ["index.html", "forms/index.html", "plain/index.html", "version-form/index.html", "nested/index.html", "string/index.html", "drawn-form/index.html", "unused-form/index.html", "default-form/index.html"]) expect(unhashed(withoutVersions(read("dist", file))), file).toBe(unhashed(read("dist-plain", file)));
    expect(existsSync(join(root, "dist-plain/_galley"))).toBe(false);
  });

  it("builds the forms code as one module on a site that renders forms and never imports <Variants>", () => {
    const page = parseHtml(read("dist-plain", "forms/index.html"));
    const scripts = findAll(page, (el) => el.name === "script" && el.attrs.src !== undefined);

    expect(scripts).toHaveLength(1);
    // The forms code is in the file the page asks for, not in a chunk that file imports.
    expect(read("dist-plain", scripts[0]!.attrs.src!.replace(/^\/site\//, ""))).toContain("data-galley-ready");
    expect(readdirSync(join(root, "dist-plain/_astro")).filter((file) => file.includes("FormsScript"))).toEqual([]);
  });
});
