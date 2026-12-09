/**
 * What reading a site tells a person (its notes, the settings check, an entry's problems) is said in the language
 * of the work in progress, from the catalog: in a language whose catalog says every message as its own id, no
 * English is left.
 */
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, describe, expect, it } from "vitest";

import { defineAdapter, detectWithAdapters } from "../../src/adapter/index";
import { loadSiteModel, parseDocument, readEntry, validateConfig } from "../../src/content/index";
import { setCatalogForTests, withLanguage, type Catalog } from "../../src/messages/language";
import { PLAIN } from "./helpers";

/** Every message, said as its own id: `⟪abcd1234⟫`. */
const MARKED: Catalog = new Proxy({}, { get: (_, id) => (typeof id === "string" ? `⟪${id}⟫` : undefined) });
const SAID = /^⟪[a-z0-9]{8}⟫$/;

function inMarked<T>(run: () => T): T {
  setCatalogForTests("ru", MARKED);
  return withLanguage({ language: "ru", installDefault: null }, run);
}

const scratch = mkdtempSync(join(tmpdir(), "galley-said-"));

afterEach(() => setCatalogForTests("ru", null));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function site(name: string, config?: unknown): string {
  const root = join(scratch, name);

  cpSync(PLAIN, root, { recursive: true });
  if (config !== undefined) writeFileSync(join(root, "galley.config.json"), typeof config === "string" ? config : JSON.stringify(config));
  return root;
}

describe("the site settings file", () => {
  it("says what the settings check finds in the language of the work in progress", () => {
    const bad = { urls: { production: "not a url" }, colections: [], framework: "Astro", dev: { port: "x" }, templates: [{ id: "a", label: "A", collection: "c", file: "a.md" }, { id: "a", label: "B", collection: "c", file: "b.md" }] };
    const english = validateConfig(bad);
    const said = inMarked(() => validateConfig(bad));

    expect(english).toMatchObject({ ok: false, errors: expect.arrayContaining(["urls.production: should be a valid web address (https://…).", "dev.port: should be a number."]) });
    expect(said.ok).toBe(false);
    expect(said.ok === false && said.errors.length).toBe(english.ok === false && english.errors.length);
    for (const error of said.ok === false ? said.errors : []) expect(error).toMatch(SAID);
  });

  it("says its notes in that language", async () => {
    const broken = await inMarked(() => loadSiteModel(site("broken", { dev: { port: "x" } })));
    const read = await inMarked(() => loadSiteModel(site("read", { collections: [{ id: "nowhere" }], templates: [{ id: "landing", label: "Landing", collection: "missing", file: "t/landing.md" }] })));

    expect(broken.notes.at(-1)).toMatch(SAID);
    expect(read.notes.filter((note) => SAID.test(note)).length).toBeGreaterThanOrEqual(3);
    expect(read.notes.join("\n")).not.toMatch(/needs a path|Applied galley\.config\.json|which this site doesn't have/);
  });
});

describe("reading a site", () => {
  it("says the engine's notes in that language, and keeps the adapter kit's report in English", async () => {
    const root = site("flaky");

    writeFileSync(join(root, "marker.txt"), "");
    const flaky = defineAdapter({
      id: "flaky",
      name: "Flaky",
      detect: (ctx) => (ctx.exists("marker.txt") ? { confidence: 0.9 } : null),
      conventions: () => ({ dev: { port: "eighty" as unknown as number } }),
      collections: async () => {
        throw new Error("config unreadable");
      },
    });
    const run = await inMarked(() => detectWithAdapters(root, { adapters: [flaky] }));
    const engine = run.model.notes.filter((note) => !note.startsWith("Flaky:"));

    expect(engine.length).toBeGreaterThanOrEqual(4);
    for (const note of engine) expect(note).toMatch(SAID);
    expect(run.problems).toEqual(["The Flaky adapter's collections step failed (config unreadable), so content folders were scanned instead."]);
  });
});

describe("an entry's problems", () => {
  it("are said in that language, and in English as before", async () => {
    const root = site("entries", { collections: [{ id: "notes", fields: [{ key: "title", type: "string", required: true }, { key: "count", type: "number" }, { key: "hero", type: "image" }] }] });

    writeFileSync(join(root, "notes", "odd.md"), "---\ncount: many\nhero: /images/missing.png\nextra: 1\n---\n\n[A link](/nowhere/) and ![a picture](/images/gone.png)\n");
    const model = await loadSiteModel(root);
    const nothing = { mediaExists: () => false, routeExists: () => false };
    const english = (await readEntry(root, model, "notes/odd.md", undefined, nothing)).issues.map((issue) => issue.message);
    const said = await inMarked(async () => (await readEntry(root, model, "notes/odd.md", undefined, nothing)).issues.map((issue) => issue.message));

    expect(english).toEqual(
      expect.arrayContaining([
        "“Title” is required.",
        "“Count” should be a number.",
        "“Hero” uses /images/missing.png, which isn't in the site's media folders.",
        "The link to /nowhere/ in the main text doesn't match any page on the site.",
        "The main text uses /images/gone.png, which isn't in the site's media folders.",
      ])
    );
    expect(said).toHaveLength(english.length);
    for (const message of said) expect(message).toMatch(SAID);
    // What code acts on (the SEO check's fix for a broken link) is carried beside the words, never read out of them.
    const issues = await inMarked(async () => (await readEntry(root, model, "notes/odd.md", undefined, nothing)).issues);

    expect(issues.find((issue) => issue.code === "broken-link")?.target).toBe("/nowhere/");
    expect(issues.filter((issue) => issue.code === "broken-image").map((issue) => issue.target)).toEqual(expect.arrayContaining(["/images/missing.png", "/images/gone.png"]));
  });
});

describe("a file that can't be read", () => {
  it("says so in that language, with the file reader's own words as a value", () => {
    const top = "---\n- just\n- a list\n---\nBody\n";
    const broken = "{ nope";

    expect(parseDocument(top, "markdown").errors).toEqual(["The top of the file is a single value rather than a set of fields."]);
    expect(parseDocument(broken, "json").errors).toEqual([expect.stringMatching(/^The file could not be read: /)]);
    expect(inMarked(() => [...parseDocument(top, "markdown").errors, ...parseDocument(broken, "json").errors])).toEqual([expect.stringMatching(SAID), expect.stringMatching(SAID)]);
  });
});
