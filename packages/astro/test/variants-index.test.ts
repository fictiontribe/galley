// The build's list of sections with other versions, over handwritten pages:
// what it lists, what it leaves out (with a note), and that both
// integrations write it even with the agent-readable output turned off.
// test/variants.test.ts covers a real build.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import galley from "../src/index.js";
import { pageVariants, writeVariantsIndex } from "../src/variants-index.js";
// @ts-ignore — a plain .mjs script
import { vendor } from "../scripts/vendor.mjs";

const dirs: string[] = [];

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "galley-variants-index-"));

  dirs.push(dir);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

const section = (key: string, text = key) => `<section data-galley-block="sections.0" data-galley-section="${key}"><h2>${text}</h2></section>`;
const versions = (key: string, ...audiences: string[]) =>
  `<template data-galley-variants-of="${key}" data-pagefind-ignore="all">${audiences.map((audience) => (audience.startsWith("-") ? `<template data-galley-variant="${audience.slice(1)}" data-galley-variant-hidden></template>` : `<template data-galley-variant="${audience}">${section(key, audience)}</template>`)).join("")}</template>`;
const page = (body: string) => `<!doctype html><html><head><title>t</title></head><body><main>${body}</main></body></html>`;

describe("pageVariants", () => {
  it("lists each section with versions in page order, audiences in order, hidden ones included", () => {
    const html = page(section("hero") + versions("hero", "returning", "-subscribers") + section("plain") + section("cta") + versions("cta", "partners"));

    expect(pageVariants(html, "/")).toEqual({ sections: [{ section: "hero", audiences: ["returning", "subscribers"] }, { section: "cta", audiences: ["partners"] }], notes: [] });
  });

  it("reads nothing from a page without versions", () => {
    expect(pageVariants(page(section("hero")), "/")).toEqual({ sections: [], notes: [] });
  });

  it("leaves out versions whose key no section on the page has, with a note naming page and key", () => {
    // The only element with the key is inside another section's version, which a host can't swap.
    const html = page(section("hero") + versions("hero", "returning") + versions("orphan", "returning") + `<template data-galley-variants-of="x"><template data-galley-variant="a">${section("inside")}</template></template>` + versions("inside", "a"));

    expect(pageVariants(html, "/pricing/")).toEqual({
      sections: [{ section: "hero", audiences: ["returning"] }],
      notes: [
        "/pricing/: the versions of section “orphan” were left out of _galley/variants.json. No section on the page has data-galley-section=\"orphan\". A host shows the page as it is there.",
        "/pricing/: the versions of section “x” were left out of _galley/variants.json. No section on the page has data-galley-section=\"x\". A host shows the page as it is there.",
        "/pricing/: the versions of section “inside” were left out of _galley/variants.json. No section on the page has data-galley-section=\"inside\". A host shows the page as it is there.",
      ],
    });
  });

  it("leaves out a version that holds no element, with a note naming page, key and audience, and keeps a hidden one", () => {
    const empty = (audience: string, inside = "") => `<template data-galley-variant="${audience}">${inside}</template>`;
    const html = page(
      section("pick") +
        `<template data-galley-variants-of="pick">${empty("returning")}${empty("lapsed", " <!-- nothing --> ")}${empty("partners", section("pick"))}<template data-galley-variant="subscribers" data-galley-variant-hidden></template></template>` +
        section("gone") +
        `<template data-galley-variants-of="gone">${empty("returning")}</template>`,
    );
    const note = (audience: string, key: string) =>
      `/shop/: the “${audience}” version of section “${key}” was left out of _galley/variants.json. The section's component rendered nothing for it, so a host shows that audience the section as it is. Check that the version's fields name things the site has.`;

    expect(pageVariants(html, "/shop/")).toEqual({
      sections: [{ section: "pick", audiences: ["partners", "subscribers"] }],
      notes: [note("returning", "pick"), note("lapsed", "pick"), note("returning", "gone")],
    });
  });

  it("leaves out a key two sections share, or two sets of versions share, with one note", () => {
    const twoSections = page(section("hero") + versions("hero", "a") + section("hero") + versions("hero", "b"));
    const twoSets = page(section("cta") + versions("cta", "a") + versions("cta", "b"));
    const note = (key: string) => `/: the versions of section “${key}” were left out of _galley/variants.json. More than one section on the page has that key. A host shows the page as it is there.`;

    expect(pageVariants(twoSections, "/")).toEqual({ sections: [], notes: [note("hero")] });
    expect(pageVariants(twoSets, "/")).toEqual({ sections: [], notes: [note("cta")] });
  });

  it("doesn't count a set of versions inside another section's version", () => {
    const nested = `<template data-galley-variants-of="outer"><template data-galley-variant="a"><section data-galley-section="outer">${section("inner")}${versions("inner", "b")}</section></template></template>`;

    expect(pageVariants(page(`<section data-galley-section="outer">${section("inner")}${versions("inner", "b")}</section>${nested}`), "/")).toEqual({
      sections: [
        { section: "inner", audiences: ["b"] },
        { section: "outer", audiences: ["a"] },
      ],
      notes: [],
    });
  });
});

describe("writeVariantsIndex", () => {
  it("writes _galley/variants.json keyed by page address with the base, only for pages with versions", () => {
    const dir = folder({
      "index.html": page(section("hero") + versions("hero", "returning")),
      "about/index.html": page(section("plain")),
      "pricing/index.html": page(section("cta") + versions("cta", "a", "b")),
      "404.html": page(section("hero") + versions("missing", "a")),
    });
    const result = writeVariantsIndex({ dir, base: "/docs" });

    expect(JSON.parse(readFileSync(join(dir, "_galley/variants.json"), "utf8"))).toEqual({
      v: 1,
      pages: { "/docs/": [{ section: "hero", audiences: ["returning"] }], "/docs/pricing/": [{ section: "cta", audiences: ["a", "b"] }] },
    });
    expect(result.summary).toBe("variants: 2 sections with other versions on 2 pages · _galley/variants.json");
    expect(result.notes).toEqual([expect.stringMatching(/^\/docs\/404: the versions of section “missing” were left out/)]);
  });

  it("writes nothing when no page has versions", () => {
    const dir = folder({ "index.html": page(section("hero")), "broken/index.html": page(versions("orphan", "a")) });
    const result = writeVariantsIndex({ dir, base: "" });

    expect(existsSync(join(dir, "_galley"))).toBe(false);
    expect(result.summary).toBe("");
    expect(result.notes).toHaveLength(1);
  });
});

describe("the integrations", () => {
  type Hooks = Record<string, (options: any) => unknown>;
  const built = () => folder({ "index.html": page(section("hero") + versions("hero", "returning")) });
  const run = async (hooks: Hooks, dir: string) => {
    const logger = { info: vi.fn(), warn: vi.fn() };

    await hooks["astro:config:done"]!({ config: { root: pathToFileURL(`${dir}/`), base: "/", integrations: [] } });
    await hooks["astro:build:done"]!({ dir: pathToFileURL(`${dir}/`), logger });
    return logger;
  };

  it("the package's writes the list with the agent-readable output turned off", async () => {
    const dir = built();
    const logger = await run(galley({ visibility: false }).hooks as Hooks, dir);

    expect(JSON.parse(readFileSync(join(dir, "_galley/variants.json"), "utf8")).pages).toEqual({ "/": [{ section: "hero", audiences: ["returning"] }] });
    expect(logger.info).toHaveBeenCalledWith("variants: 1 section with other versions on 1 page · _galley/variants.json");
  });

  it("the vendored one writes it too", async () => {
    const site = folder({ "package.json": "{}" });
    const dir = built();

    vendor(site);
    const { default: vendored } = await import(pathToFileURL(join(site, "src/galley/integration.js")).href);

    await run(vendored({ visibility: false }).hooks as Hooks, dir);
    expect(JSON.parse(readFileSync(join(dir, "_galley/variants.json"), "utf8")).pages).toEqual({ "/": [{ section: "hero", audiences: ["returning"] }] });
  });
});
