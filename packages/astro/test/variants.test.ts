// A tiny site built for real: test/fixtures/variants-site with the kit
// vendored in, its node_modules linked to the kit's own. A section's other
// versions render after it in one inert template, built with the section's
// own component; the build lists them in _galley/variants.json; none of
// their text reaches the agent-readable output; forms keep their numbers.
// The same pages built with every version taken out are the pages above
// without their templates.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

/** The page with each section's versions taken out, nested templates and all. */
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
  // The same pages with every version taken out.
  for (const name of readdirSync(join(root, "src/content/pages"))) {
    const path = join(root, "src/content/pages", name);
    const page = JSON.parse(readFileSync(path, "utf8"));

    for (const section of page.sections) delete section._variants;
    writeFileSync(path, JSON.stringify(page));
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
      for (const version of ["Welcome back", "Hello, partners", "Box version", "Twice, first version", "Inside the box's own template"]) expect(text).not.toContain(version);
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
        "/site/forms/": [{ section: "first", audiences: ["returning"] }],
      },
    });
    expect(log).toContain("/site/: the versions of section “twice” were left out of _galley/variants.json. More than one section on the page has that key.");
    expect(log).toContain("variants: 3 sections with other versions on 2 pages · _galley/variants.json");
  });

  it("numbers forms in page order, the same on every build, and gives a form in a version the number of the form it replaces", () => {
    for (const dir of ["dist", "dist-again"]) {
      const page = parseHtml(read(dir, "forms/index.html"));
      const version = elements(find(page, (el) => el.attrs["data-galley-variants-of"] === "first")!)[0]!;

      expect(formIds(page)).toEqual(["galley-contact", "galley-contact-2"]);
      expect(formIds(version)).toEqual(["galley-contact"]);
    }
    expect(read("dist-again", "forms/index.html")).toBe(read("dist", "forms/index.html"));
  });

  it("puts the form CSS in the page's CSS, and the form script on every page", () => {
    for (const file of ["index.html", "forms/index.html", "plain/index.html"]) {
      const html = read("dist", file);
      const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]);
      const linked = [...html.matchAll(/<link rel="stylesheet" href="\/site\/([^"]+)"/g)].map((match) => read("dist", match[1]!));

      expect(html, file).toMatch(/<script type="module" src="\/site\/_astro\/page\.[^"]+\.js"><\/script>/);
      expect([...styles, ...linked].join("\n"), file).toContain("[data-galley-unstyled]");
      expect(html, file).not.toContain("data-galley-form-css");
    }
  });

  it("builds the same pages without versions as the pages with versions, less their templates, and writes no _galley folder", () => {
    for (const file of ["index.html", "forms/index.html", "plain/index.html"]) expect(withoutVersions(read("dist", file)), file).toBe(read("dist-plain", file));
    expect(existsSync(join(root, "dist-plain/_galley"))).toBe(false);
  });
});
