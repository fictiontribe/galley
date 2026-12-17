import { describe, expect, it } from "vitest";
import { changedSince, shapesModel } from "../../src/site/model-files";
import type { Collection, SiteModel } from "../../src/types";

function collection(over: Partial<Collection> & Pick<Collection, "id" | "kind" | "path">): Collection {
  return { label: over.id, singular: over.id, format: "markdown", body: true, url: null, fields: [], create: true, count: 0, source: "inferred", ...over };
}

/** A model with one collection of posts, and the folders its detection scanned. */
function model(contentHomes?: string[]): SiteModel {
  return { collections: [collection({ id: "posts", kind: "entries", path: "posts", pattern: "**/*.md" })], ...(contentHomes ? { contentHomes } : {}) } as SiteModel;
}

describe("which new files can begin a collection", () => {
  it("looks in the folders the site's adapter scans, not a fixed list", () => {
    // Eleventy reading from src/, SvelteKit's src/posts, Next's _posts.
    expect(shapesModel(model(["src"]), "src/notes/starter.md", true)).toBe(true);
    expect(shapesModel(model(["src/content", "src/posts", "content", "posts", "src/data", "src/lib/data"]), "src/posts/rye.md", true)).toBe(true);
    expect(shapesModel(model(["content", "posts", "_posts", "src/content", "data/blog", "data", "src/data"]), "_posts/2026-12-18-rye.md", true)).toBe(true);
    // A post in a known collection only changes its count.
    expect(shapesModel(model(["posts"]), "posts/rye.md", true)).toBe(false);
    expect(shapesModel(model(["src"]), "lib/notes/starter.md", true)).toBe(false);
  });

  it("reads the whole site as a home where the scan does, leaving out what the scan never enters", () => {
    const site = model(["content", "src/content", "."]);

    expect(shapesModel(site, "guides/setup.md", true)).toBe(true);
    expect(shapesModel(site, "node_modules/some-package/readme.md", true)).toBe(false);
    expect(shapesModel(site, ".galley/state.json", true)).toBe(false);
    expect(shapesModel(site, "src/pages/about.md", true)).toBe(false);
  });

  it("keeps the usual folders for a model that doesn't say", () => {
    expect(shapesModel(model(), "src/content/notes/a.md", true)).toBe(true);
    expect(shapesModel(model(), "_data/menu.yaml", true)).toBe(true);
    expect(shapesModel(model(), "src/notes/a.md", true)).toBe(false);
  });
});

describe("whether a file changed after detection started", () => {
  it("counts a change stamped in the same second, as a file system with whole-second times stamps it", () => {
    // Detection started at 10.5 s. A file written at 10.7 s on such a file system says 10 s.
    expect(changedSince(10_000, 10_500)).toBe(true);
    expect(changedSince(10_700, 10_500)).toBe(true);
    expect(changedSince(9_999, 10_500)).toBe(false);
  });
});
