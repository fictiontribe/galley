import { mkdtempSync, rmSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { configJsonSchema, detectSite, inferFields, loadSiteModel, mergeConfig, readConfig, serializeConfig, validateConfig } from "../../src/content/index";
import { mergeFields } from "../../src/content/schema/merge";
import { GalleyError } from "../../src/errors";
import { setCatalogForTests, withLanguage } from "../../src/messages/language";
import type { Field, JsonValue } from "../../src/types";
import { PLAIN } from "./helpers";

const items = (count: number, make: (index: number) => { [key: string]: JsonValue }) => Array.from({ length: count }, (_, index) => make(index));

describe("inference", () => {
  it("types values only when every value agrees", () => {
    const fields = inferFields([
      { when: "2026-01-02", at: "2026-01-02T10:00:00Z", hero: "/images/a.webp", link: "https://example.org", colour: "#1a2b3c", n: 3, on: true, mixed: "/about/" },
      { when: "2026-02-03", at: "2026-02-03", hero: "/images/b.png", link: "/contact/", colour: "#fff", n: 4.5, on: false, mixed: "not a link" },
    ]);
    const type = (key: string) => fields.find((field) => field.key === key)?.type;

    expect(type("when")).toBe("date");
    expect(type("at")).toBe("datetime");
    expect(type("hero")).toBe("image");
    expect(type("link")).toBe("url");
    expect(type("colour")).toBe("color");
    expect(type("n")).toBe("number");
    expect(type("on")).toBe("boolean");
    expect(type("mixed")).toBe("string");
  });

  it("recognises images by the media path even without an extension", () => {
    expect(inferFields([{ pic: "/media/abc123" }], { mediaPublicPaths: ["/media"] })[0]?.type).toBe("image");
  });

  it("takes a document in a media folder for a link, not an image", () => {
    const type = (value: string) => inferFields([{ file: value }], { mediaPublicPaths: ["/media"] })[0]?.type;

    for (const name of ["plan.pdf", "letter.docx", "Prices.XLSX", "deck.pptx"]) expect(type(`/media/${name}`), name).toBe("url");
  });

  it("makes an image field of a key that names one before any file fills it", () => {
    const declared: Field[] = [
      { key: "image", label: "Image", type: "string", required: false, source: "schema" },
      { key: "subtitle", label: "Subtitle", type: "string", required: false, source: "schema" },
    ];
    const type = (fields: Field[], key: string) => fields.find((field) => field.key === key)?.type;

    expect(type(inferFields([{ image: "", subtitle: "" }, { image: null }]), "image")).toBe("image");
    expect(type(inferFields([{ image: "", subtitle: "" }]), "subtitle")).toBe("string");
    expect(type(mergeFields(declared, inferFields([{ title: "Home" }])), "image")).toBe("image");
    expect(type(mergeFields(declared, inferFields([{ title: "Home" }])), "subtitle")).toBe("string");
    expect(type(inferFields([{ image: "hero" }]), "image")).toBe("string");
  });

  it("tells long text and markdown apart from one-line strings", () => {
    const fields = inferFields([{ body: "Two\nlines", md: "Some **bold** words", one: "short" }]);

    expect(fields.map((field) => field.type)).toEqual(["text", "markdown", "string"]);
  });

  it("marks a field required only at 95% presence", () => {
    const required = inferFields(items(20, (i): { [key: string]: JsonValue } => (i === 0 ? {} : { title: `T${i}` })));
    const notRequired = inferFields(items(20, (i): { [key: string]: JsonValue } => (i < 2 ? {} : { title: `T${i}` })));

    expect(required[0]?.required).toBe(true);
    expect(notRequired[0]?.required).toBe(false);
  });

  it("only offers a select on strong evidence: ≤ 8 values across ≥ 12 files", () => {
    const strong = inferFields(items(12, (i) => ({ theme: ["light", "dark"][i % 2]! })));
    const tooFewFiles = inferFields(items(11, (i) => ({ theme: ["light", "dark"][i % 2]! })));
    const tooManyValues = inferFields(items(20, (i) => ({ theme: `t${i % 9}` })));

    expect(strong[0]).toMatchObject({ type: "select", options: ["dark", "light"] });
    expect(tooFewFiles[0]?.type).toBe("string");
    expect(tooManyValues[0]?.type).toBe("string");
  });

  it("turns lists of short strings into tags with corpus suggestions", () => {
    const [tags] = inferFields([{ tags: ["a", "b"] }, { tags: ["a"] }]);

    expect(tags).toMatchObject({ type: "tags", options: ["a", "b"] });
  });

  it("detects blocks by their discriminator and keeps the most complete example", () => {
    const [sections] = inferFields([
      { sections: [{ _component: "sections/hero-banner", heading: "Hi" }, { _component: "sections/quote", text: "Q", by: "A" }] },
      { sections: [{ _component: "sections/hero-banner", heading: "Hello", image: "/a.png", cta: { label: "Go" } }] },
    ]);

    expect(sections).toMatchObject({ type: "blocks", discriminator: "_component" });
    expect(sections!.blocks?.map((block) => [block.type, block.label, block.count])).toEqual([
      ["sections/hero-banner", "Hero banner", 2],
      ["sections/quote", "Quote", 1],
    ]);
    expect(sections!.blocks?.[0]?.example).toEqual({ _component: "sections/hero-banner", heading: "Hello", image: "/a.png", cta: { label: "Go" } });
    expect(sections!.blocks?.[0]?.fields.map((field) => [field.key, field.type, field.required])).toEqual([
      ["heading", "string", true],
      ["image", "image", false],
      ["cta", "object", false],
    ]);
  });

  it("keeps a list of objects without a discriminator as a list of objects", () => {
    const [links] = inferFields([{ links: [{ label: "A", href: "/a/" }] }]);

    expect(links).toMatchObject({ type: "list", of: { type: "object" } });
  });

  it("gives up to three real examples", () => {
    const [title] = inferFields(items(5, (i) => ({ title: `Post ${i}` })));

    expect(title?.examples).toEqual(["Post 0", "Post 1", "Post 2"]);
  });
});

describe("galley.config.json", () => {
  const scratch = mkdtempSync(join(tmpdir(), "content-config-"));

  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  it("validates with readable messages", () => {
    expect(validateConfig({ collections: [{ id: "blog", format: "docx" }] })).toEqual({ ok: false, errors: [expect.stringMatching(/^collections\[0\]\.format: must be one of "markdown"/)] });
    expect(validateConfig({ colections: [] })).toEqual({ ok: false, errors: [expect.stringMatching(/“colections” is not a setting/)] });
    expect(validateConfig({ urls: { production: "not a url" } })).toEqual({ ok: false, errors: ["urls.production: should be a valid web address (https://…)."] });
    expect(validateConfig({ collections: [{ id: "pages", fields: [{ key: "hero", fields: [{ key: "title", type: "string" }] }] }] }).ok).toBe(true);
  });

  it("takes a list's item without a key, and names it item", async () => {
    const collections = [{ id: "notes", fields: [{ key: "links", type: "list" as const, of: { type: "object" as const, fields: [{ key: "href", type: "url" as const }] } }] }];

    expect(validateConfig({ collections })).toEqual({ ok: true, config: { collections } });
    // A field anywhere else still needs its key, a list item's own fields included.
    expect(validateConfig({ collections: [{ id: "notes", fields: [{ type: "list" }] }] })).toEqual({ ok: false, errors: ["collections[0].fields[0].key: is required."] });
    expect(validateConfig({ collections: [{ id: "notes", fields: [{ key: "links", type: "list", of: { fields: [{ type: "url" }] } }] }] })).toEqual({ ok: false, errors: ["collections[0].fields[0].of.fields[0].key: is required."] });
    expect(validateConfig({ collections: [{ id: "notes", fields: [{ key: "links", type: "list", of: { key: "" } }] }] })).toEqual({ ok: false, errors: ["collections[0].fields[0].of.key: must not be empty."] });
    const links = mergeConfig(await detectSite(PLAIN), { collections }).collections.find((collection) => collection.id === "notes")!.fields.find((field) => field.key === "links")!;

    expect(links.of).toMatchObject({ key: "item", type: "object", fields: [{ key: "href", type: "url" }] });
  });

  it("names unknown settings in the language's quotation marks, as the language lists them", () => {
    expect(validateConfig({ colections: [], tempaltes: [], urlz: {} })).toEqual({ ok: false, errors: ["The config: “colections”, “tempaltes”, “urlz” are not settings Galley knows."] });
    setCatalogForTests("es", {
      u5yz2i00: "«{text}»",
      b9x8rnpf: "La configuración",
      b0kdg9oa: "{setting}: {count, plural, =1 {{product} no conoce el ajuste {key}.} other {{product} no conoce los ajustes {keys}.}}",
    });
    try {
      const inSpanish = (value: unknown) => withLanguage({ language: "es", installDefault: null }, () => validateConfig(value));

      expect(inSpanish({ colections: [] })).toEqual({ ok: false, errors: ["La configuración: Galley no conoce el ajuste «colections»."] });
      expect(inSpanish({ colections: [], tempaltes: [], urlz: {} })).toEqual({ ok: false, errors: ["La configuración: Galley no conoce los ajustes «colections», «tempaltes» y «urlz»."] });
    } finally {
      setCatalogForTests("es", null);
    }
  });

  it("serialises with $schema first and a trailing newline", () => {
    const text = serializeConfig({ name: "Site", $schema: undefined });

    expect(text.startsWith('{\n  "$schema": "')).toBe(true);
    expect(text.endsWith("}\n")).toBe(true);
    expect(JSON.parse(text).name).toBe("Site");
  });

  it("emits a JSON Schema for editors", () => {
    const schema = configJsonSchema() as { properties: Record<string, unknown>; $id: string };

    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(["collections", "media", "publish", "writable", "templates"]));
    expect(schema.$id).toBe("https://galley.fictiontribe.com/schema/galley.config.json");
    // Section pictures and templates are part of what editors autocomplete.
    expect(JSON.stringify(schema)).toContain('"thumbnail"');
    expect(validateConfig({ templates: [{ id: "landing", label: "Landing", collection: "pages", file: "t/landing.md", thumbnail: "t/landing.webp" }] }).ok).toBe(true);
    expect(validateConfig({ templates: [{ id: "landing", label: "Landing", collection: "pages" }] })).toMatchObject({ ok: false });
    expect(validateConfig({ collections: [{ id: "pages", fields: [{ key: "sections", blocks: [{ type: "hero", thumbnail: "galley/sections/hero.webp" }] }] }] }).ok).toBe(true);
  });

  it("reads, and throws a plain-words GalleyError for a bad file", async () => {
    const root = join(scratch, "bad");

    cpSync(PLAIN, root, { recursive: true });
    expect(await readConfig(root)).toBeNull();
    writeFileSync(join(root, "galley.config.json"), "{ nope");
    await expect(readConfig(root)).rejects.toThrow(GalleyError);
    await expect(readConfig(root)).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/not valid JSON/) });
    writeFileSync(join(root, "galley.config.json"), JSON.stringify({ dev: { port: "x" } }));
    await expect(readConfig(root)).rejects.toMatchObject({ message: expect.stringMatching(/dev\.port: should be a number/) });
    const model = await loadSiteModel(root);

    expect(model.notes.at(-1)).toMatch(/ignored until it is fixed/);
  });

  it("merges over detection: config beats schema beats inference", async () => {
    const detected = await detectSite(PLAIN);
    const merged = mergeConfig(detected, {
      name: "Notebook",
      urls: { production: "https://notes.example" },
      collections: [
        { id: "notes", label: "Journal", url: "/notes/{slug}/", fields: [{ key: "mood", type: "select", options: ["calm", "busy"] }, { key: "rating", type: "number" }] },
        { id: "nopath" },
      ],
    });
    const notes = merged.collections.find((collection) => collection.id === "notes")!;

    expect(merged.name).toBe("Notebook");
    expect(merged.urls.production).toBe("https://notes.example");
    expect(notes).toMatchObject({ label: "Journal", url: "/notes/{slug}/", source: "config", count: 4 });
    expect(notes.fields.map((field) => [field.key, field.type, field.source])).toEqual([
      ["title", "string", "inferred"],
      ["mood", "select", "config"],
      ["rating", "number", "config"],
    ]);
    expect(merged.notes.some((note) => note.includes("“nopath”"))).toBe(true);
    expect(mergeConfig(detected, null)).toBe(detected);
  });

  it("marks examples and section examples as the site's own when the config declares them", async () => {
    const detected = await detectSite(PLAIN);
    const merged = mergeConfig(detected, {
      collections: [
        {
          id: "notes",
          fields: [
            { key: "cover", type: "image", examples: ["/images/cover.webp"] },
            { key: "sections", type: "blocks", blocks: [{ type: "film", example: { type: "film", video: "sample" } }] },
          ],
        },
      ],
    });
    const fields = merged.collections.find((collection) => collection.id === "notes")!.fields;

    expect(fields.find((field) => field.key === "cover")).toMatchObject({ examples: ["/images/cover.webp"], examplesDeclared: true });
    expect(fields.find((field) => field.key === "title")?.examplesDeclared).toBeUndefined();
    expect(fields.find((field) => field.key === "sections")?.blocks?.[0]).toMatchObject({ example: { video: "sample" }, exampleDeclared: true });
  });

  it("adds a collection the config points at and reads its files", async () => {
    const root = join(scratch, "added");

    cpSync(PLAIN, root, { recursive: true });
    writeFileSync(join(root, "galley.config.json"), serializeConfig({ collections: [{ id: "archive", path: "notes/archive", label: "Archive" }] }));
    const model = await loadSiteModel(root);
    const archive = model.collections.find((collection) => collection.id === "archive")!;

    expect(archive).toMatchObject({ path: "notes/archive", count: 1, kind: "entries", source: "config", titleField: "title" });
    // The more specific folder now owns its file, so the parent collection has one fewer.
    expect(model.collections.find((collection) => collection.id === "notes")!.count).toBe(3);
    expect(model.writable.content).toContain("notes/archive/**");
  });

  it("validates collections[].group and propagates it onto detected and config-only data collections", async () => {
    expect(validateConfig({ collections: [{ id: "notes", group: "  Pages  " }] })).toEqual({
      ok: true,
      config: { collections: [{ id: "notes", group: "Pages" }] },
    });
    expect(validateConfig({ collections: [{ id: "notes", group: "" }] })).toEqual({
      ok: false,
      errors: ["collections[0].group: must not be empty."],
    });
    expect(validateConfig({ collections: [{ id: "notes", group: "   " }] })).toEqual({
      ok: false,
      errors: ["collections[0].group: must not be empty."],
    });
    expect(validateConfig({ collections: [{ id: "notes", group: "x".repeat(81) }] })).toMatchObject({ ok: false });
    expect(validateConfig({ collections: [{ id: "notes", group: 42 }] })).toEqual({
      ok: false,
      errors: ["collections[0].group: should be a string."],
    });

    const detected = await detectSite(PLAIN);
    const merged = mergeConfig(detected, {
      collections: [
        { id: "notes", group: "  Writing  " },
        { id: "home-copy", kind: "data", path: "data/home.json", label: "Home copy", group: " Pages " },
        { id: "blank-group", kind: "data", path: "data/blank.json", group: "   " },
      ],
    });

    expect(merged.collections.find((collection) => collection.id === "notes")?.group).toBe("Writing");
    expect(merged.collections.find((collection) => collection.id === "home-copy")?.group).toBe("Pages");
    expect(merged.collections.find((collection) => collection.id === "blank-group")?.group).toBeUndefined();
  });
});
