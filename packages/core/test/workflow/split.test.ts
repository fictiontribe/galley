import { describe, expect, it, vi } from "vitest";
import type { ChangeSet, Collection, FileChange, HeldChange } from "../../src/types";
import { movedPages } from "../../src/site/model-files";
import { publicUrlsOf } from "../../src/workspace/media";
import { splitPending, type SitePending, type SplitModel } from "../../src/workflow/split";
import { parseEntryKey } from "../../src/workflow/types";

function collection(over: Partial<Collection> & Pick<Collection, "id" | "kind" | "path">): Collection {
  return { label: over.id, singular: over.id, format: "markdown", body: true, url: null, fields: [], create: true, count: 0, source: "config", ...over };
}

const MODEL: SplitModel = {
  collections: [
    collection({ id: "blog", kind: "entries", path: "src/content/blog", pattern: "**/*.{md,mdx}", draftField: "draft" }),
    collection({ id: "cases", kind: "entries", path: "src/content/cases", pattern: "**/*.md" }),
    collection({ id: "nav", kind: "data", path: "src/data/nav.json", format: "json", body: false }),
  ],
  media: { dir: "public/images", publicPath: "/images", roots: [{ dir: "public/images", publicPath: "/images" }, { dir: "public", publicPath: "/" }] },
  urls: {},
};

function kindOf(path: string): FileChange["kind"] {
  if (/\.(png|jpe?g|webp|svg|pdf)$/.test(path)) return "media";
  if (/\.(md|mdx)$/.test(path) || path.endsWith(".json")) return "content";
  return "code";
}

function change(path: string, status: FileChange["status"] = "modified"): FileChange {
  return { path, status, kind: kindOf(path), binary: kindOf(path) === "media", additions: 2, deletions: 1, summary: `Changed ${path}.` };
}

function held(path: string, releaseId = "rel-1", changed = false): HeldChange {
  return { path, releaseId, scheduledAt: "2026-12-18T09:00:00.000Z", changed };
}

function changes(files: FileChange[], heldPaths: HeldChange[] = []): ChangeSet {
  return {
    branch: "main",
    baseCommit: "c0ffee",
    files,
    totals: { files: files.length, additions: files.reduce((sum, file) => sum + file.additions, 0), deletions: files.reduce((sum, file) => sum + file.deletions, 0) },
    ...(heldPaths.length > 0 ? { held: heldPaths } : {}),
  };
}

function texts(entries: Record<string, string>) {
  return vi.fn(async (path: string) => entries[path] ?? null);
}

const paths = (files: readonly FileChange[]) => files.map((file) => file.path);

/** Every file reads the same as it was: a page added where one was deleted is that page, moved. */
const AS_IT_WAS = { bases: async (paths: readonly string[]) => new Map(paths.map((path) => [path, "---\ntitle: Loft\n---\n"])), now: async () => "---\ntitle: Loft\n---\n" };

function postAt(split: SitePending, path: string) {
  const key = parseEntryKey(path);

  if (key === null) throw new Error("a fixture the parse function refuses");
  return split.posts.get(key);
}

describe("the addresses a media file is served at", () => {
  it("are one under each root it sits in, as written", () => {
    expect(publicUrlsOf(MODEL.media, "public/images/my photo.png")).toEqual(["/images/my photo.png"]);
    expect(publicUrlsOf(MODEL.media, "public/logo.svg")).toEqual(["/logo.svg"]);
    expect(publicUrlsOf(MODEL.media, "src/content/blog/trip/map.png")).toEqual([]);
  });
});

describe("splitting pending work", () => {
  it("gives a post its own waiting file and the site everything else, with its totals counted again", async () => {
    const post = change("src/content/blog/loft.md");
    const site = [change("src/data/nav.json"), change("src/components/Header.astro"), change("galley.config.json"), change("src/content/blog/notes.txt")];
    const split = await splitPending(changes([post, ...site]), MODEL, texts({}));

    expect([...split.posts.keys()]).toEqual(["src/content/blog/loft.md"]);
    expect(postAt(split, post.path)).toEqual({ entry: post.path, file: { kind: "waiting", change: post }, media: [], uses: [] });
    expect(paths(split.site.files)).toEqual(paths(site));
    expect(split.site.totals).toEqual({ files: 4, additions: 8, deletions: 4 });
  });

  it("reads a deleted file as what it was when live, so a post stays a post when its collection's folder moves", async () => {
    // Live, the blog is in src/content/blog. Now it reads from src/content/journal, where its pages have moved.
    const moved: SplitModel = { ...MODEL, collections: [collection({ id: "blog", kind: "entries", path: "src/content/journal", pattern: "**/*.{md,mdx}" }), ...MODEL.collections.slice(1)] };
    const files = changes([change("src/content/blog/loft.md", "deleted"), change("src/content/journal/loft.md", "added"), change("src/data/nav.json", "deleted")]);
    const split = await splitPending(files, moved, texts({}), await movedPages(moved, files, AS_IT_WAS));

    expect([...split.posts.keys()]).toEqual(["src/content/blog/loft.md", "src/content/journal/loft.md"]);
    expect(paths(split.site.files)).toEqual(["src/data/nav.json"]);
  });

  it("gives the site a folder's move while a file that can say where collections are waits, so they go live together", async () => {
    const moved: SplitModel = { ...MODEL, collections: [collection({ id: "blog", kind: "entries", path: "src/content/journal", pattern: "**/*.{md,mdx}" }), ...MODEL.collections.slice(1)] };
    const files = changes([change("src/content.config.ts"), change("src/content/blog/loft.md", "deleted"), change("src/content/journal/barn.md", "added"), change("src/content/journal/loft.md", "added")]);
    const split = await splitPending(files, moved, texts({}), await movedPages(moved, files, AS_IT_WAS));

    // A page new to the folder is a post still: the live site doesn't have it anywhere.
    expect([...split.posts.keys()]).toEqual(["src/content/journal/barn.md"]);
    expect(paths(split.site.files)).toEqual(["src/content.config.ts", "src/content/blog/loft.md", "src/content/journal/loft.md"]);
  });

  it("keeps a held post file with its post, marked held, and other held files with the site", async () => {
    const heldPost = held("src/content/cases/mill.md", "rel-2", true);
    const heldImage = held("public/images/mill.png", "rel-2");
    const split = await splitPending(changes([], [heldPost, heldImage]), MODEL, texts({ "src/content/cases/mill.md": "![](/images/mill.png)" }));

    expect(postAt(split, heldPost.path)).toEqual({ entry: heldPost.path, file: { kind: "held", held: heldPost }, media: [], uses: [] });
    expect(split.site.held).toEqual([heldImage]);
    expect(split.site.files).toEqual([]);
  });

  it("gives new media to the post whose text uses it, and media two posts use to the first in path order", async () => {
    const cover = change("public/images/cover.png", "added");
    const shared = change("public/images/shared.png", "added");
    const split = await splitPending(
      changes([change("src/content/blog/b.md"), change("src/content/blog/a.md"), cover, shared]),
      MODEL,
      texts({
        "src/content/blog/a.md": "---\ntitle: A\n---\n![](/images/shared.png)\n",
        "src/content/blog/b.md": "---\nimage: /images/cover.png\n---\n![](/images/shared.png)\n",
      })
    );

    expect([...split.posts.keys()]).toEqual(["src/content/blog/a.md", "src/content/blog/b.md"]);
    expect(postAt(split, "src/content/blog/a.md")?.media).toEqual([shared]);
    expect(postAt(split, "src/content/blog/b.md")?.media).toEqual([cover]);
    expect(split.site.files).toEqual([]);
  });

  it("lists every new media file a post uses in its uses, and counts media a waiting post shares with a scheduled one with the waiting post", async () => {
    const cover = change("public/images/cover.png", "added");
    const shared = change("public/images/shared.png", "added");
    const split = await splitPending(
      changes([change("src/content/blog/b.md"), change("src/content/blog/c.md"), cover, shared], [held("src/content/blog/a.md")]),
      MODEL,
      texts({
        "src/content/blog/a.md": "![](/images/shared.png)",
        "src/content/blog/b.md": "---\nimage: /images/cover.png\n---\n![](/images/shared.png)\n",
        "src/content/blog/c.md": "![](/images/shared.png)",
      })
    );

    expect(postAt(split, "src/content/blog/a.md")).toMatchObject({ media: [], uses: [shared] });
    expect(postAt(split, "src/content/blog/b.md")).toMatchObject({ media: [cover, shared], uses: [cover, shared] });
    expect(postAt(split, "src/content/blog/c.md")).toMatchObject({ media: [], uses: [shared] });
    expect(split.site.files).toEqual([]);
  });

  it("keeps new media a waiting site file uses with the site, still lists it in the post's uses, and reads no deleted or binary file", async () => {
    const shared = change("public/images/shared.png", "added");
    const read = texts({ "src/content/blog/a.md": "![](/images/shared.png)", "src/data/nav.json": '{"logo": "/images/shared.png"}' });
    const split = await splitPending(changes([change("src/content/blog/a.md"), change("src/data/nav.json"), change("src/components/Old.astro", "deleted"), change("public/images/old.png"), shared]), MODEL, read);

    expect(postAt(split, "src/content/blog/a.md")).toMatchObject({ media: [], uses: [shared] });
    expect(paths(split.site.files)).toEqual(["src/data/nav.json", "src/components/Old.astro", "public/images/old.png", shared.path]);
    expect(read.mock.calls.map(([path]) => path).sort()).toEqual(["src/content/blog/a.md", "src/data/nav.json"]);
  });

  it("leaves media changed in place, deleted or used by no post with the site", async () => {
    const files = [change("public/images/old.png"), change("public/images/gone.png", "deleted"), change("public/images/unused.png", "added")];
    const split = await splitPending(changes([change("src/content/blog/a.md"), ...files]), MODEL, texts({ "src/content/blog/a.md": "![](/images/old.png) ![](/images/gone.png)" }));

    expect(postAt(split, "src/content/blog/a.md")?.media).toEqual([]);
    expect(paths(split.site.files)).toEqual(paths(files));
  });

  it("matches whole references only, so an address that merely starts with the file's doesn't count", async () => {
    const cover = change("public/images/cover.png", "added");
    const split = await splitPending(
      changes([change("src/content/blog/a.md"), cover]),
      MODEL,
      texts({ "src/content/blog/a.md": "![](/images/cover.png.bak) ![](/images/cover.pngx) [x](https://example.org/images/cover.png) ![](/old/images/cover.png)" })
    );

    expect(postAt(split, "src/content/blog/a.md")?.media).toEqual([]);
    expect(paths(split.site.files)).toEqual([cover.path]);
  });

  it("matches a relative reference from the post's folder, a bare name in front matter and an encoded address", async () => {
    const map = change("src/content/blog/trip/map.png", "added");
    const hero = change("src/content/blog/trip/hero.jpg", "added");
    const photo = change("public/images/my photo.png", "added");
    const split = await splitPending(
      changes([change("src/content/blog/trip/index.md"), map, hero, photo]),
      MODEL,
      texts({ "src/content/blog/trip/index.md": "---\nimage: hero.jpg\n---\n![Map](./map.png)\n<img src=\"/images/my%20photo.png\">\n" })
    );

    expect(paths(postAt(split, "src/content/blog/trip/index.md")?.media ?? [])).toEqual([map.path, hero.path, photo.path]);
    expect(split.site.files).toEqual([]);
  });

  it("matches a reference with lower-case escapes, one escaped in JSON, one by its path in the repository and an address on the site's own domain", async () => {
    const accent = change("public/images/café.png", "added");
    const json = change("public/images/cover.png", "added");
    const asset = change("src/assets/hero.png", "added");
    const live = change("public/images/sky.png", "added");
    const staged = change("public/images/sea.png", "added");
    const model: SplitModel = { ...MODEL, urls: { production: "https://lowfield.studio/", staging: "https://staging.lowfield.studio" } };
    const split = await splitPending(
      changes([change("src/content/blog/a.md"), accent, json, asset, live, staged]),
      model,
      texts({
        "src/content/blog/a.md": [
          "![](/images/caf%c3%a9.png)",
          '<script type="application/json">{"image": "\\/images\\/cover.png"}</script>',
          "![](/src/assets/hero.png)",
          "[Sky](https://lowfield.studio/images/sky.png)",
          "![](//staging.lowfield.studio/images/sea.png)",
        ].join("\n"),
      })
    );

    expect(paths(postAt(split, "src/content/blog/a.md")?.uses ?? [])).toEqual([accent.path, json.path, asset.path, live.path, staged.path]);
    expect(split.site.files).toEqual([]);
  });

  it("doesn't match an address on another domain, or a broken escape", async () => {
    const cover = change("public/images/cover.png", "added");
    const model: SplitModel = { ...MODEL, urls: { production: "https://lowfield.studio" } };
    const split = await splitPending(
      changes([change("src/content/blog/a.md"), cover]),
      model,
      texts({ "src/content/blog/a.md": "[x](https://lowfield.studio.example.org/images/cover.png) [y](https://evil.example/lowfield.studio/images/cover.png) ![](/images/cover%zz.png) ![](/images/%E0%A4%A.png)" })
    );

    expect(postAt(split, "src/content/blog/a.md")?.uses).toEqual([]);
    expect(paths(split.site.files)).toEqual([cover.path]);
  });

  it("keeps a deleted post's file as its own, and reads no text when no new media is waiting", async () => {
    const gone = change("src/content/blog/gone.md", "deleted");
    const read = texts({});
    const split = await splitPending(changes([gone, change("src/content/blog/a.md")]), MODEL, read);

    expect(postAt(split, gone.path)).toEqual({ entry: gone.path, file: { kind: "waiting", change: gone }, media: [], uses: [] });
    expect(read).not.toHaveBeenCalled();
  });

  it("leaves a new file whose name can't be a path here with the site, and still splits the rest", async () => {
    const odd = change("public/images/a\\b.png", "added");
    const split = await splitPending(changes([change("src/content/blog/a.md"), odd]), MODEL, texts({ "src/content/blog/a.md": "![](/images/a\\b.png)" }));

    expect(postAt(split, "src/content/blog/a.md")?.media).toEqual([]);
    expect(paths(split.site.files)).toEqual([odd.path]);
  });

  it("carries over the branch, the base, the store uploads and both problems", async () => {
    const set: ChangeSet = { ...changes([change("src/data/nav.json")]), storeUploadsProblem: "The bucket didn't answer.", heldProblem: "The releases couldn't be read." };
    const split = await splitPending(set, MODEL, texts({}));

    expect(split.site).toMatchObject({ branch: "main", baseCommit: "c0ffee", storeUploadsProblem: "The bucket didn't answer.", heldProblem: "The releases couldn't be read." });
    expect(split.site.held).toBeUndefined();
  });
});

describe("the site kit's forms", () => {
  const WITH_FORMS: SplitModel = {
    ...MODEL,
    collections: [
      ...MODEL.collections,
      collection({ id: "enquiries", kind: "entries", path: "src/content/enquiries", pattern: "*.json", format: "json", body: false, kit: "forms" }),
      // Named "forms", but not the kit's: an entries collection like any other.
      collection({ id: "forms", kind: "entries", path: "src/content/forms", pattern: "*.json", format: "json", body: false }),
    ],
  };

  it("wait in Proof with the site's files, new or edited, held or not, by the kit's mark and not by the folder's name", async () => {
    const split = await splitPending(
      changes([change("src/content/enquiries/contact.json", "added"), change("src/content/enquiries/newsletter.json"), change("src/content/forms/survey.json", "added")], [held("src/content/enquiries/quote.json")]),
      WITH_FORMS,
      texts({}),
    );

    expect([...split.posts.keys()]).toEqual(["src/content/forms/survey.json"]);
    expect(paths(split.site.files)).toEqual(["src/content/enquiries/contact.json", "src/content/enquiries/newsletter.json"]);
    expect(split.site.held?.map((item) => item.path)).toEqual(["src/content/enquiries/quote.json"]);
    expect(split.site.totals.files).toBe(2);
  });
});

describe("the split of generated change sets", () => {
  it("puts every pending path in exactly one place", async () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    const pool = [
      ...Array.from({ length: 6 }, (_, index) => `src/content/blog/post-${index}.md`),
      "src/content/cases/mill.md",
      "src/content/cases/barn.md",
      "src/data/nav.json",
      "src/components/Header.astro",
      "galley.config.json",
      ...Array.from({ length: 5 }, (_, index) => `public/images/pic-${index}.png`),
      "src/content/blog/trip/map.png",
    ];

    for (let round = 0; round < 200; round += 1) {
      const chosen = pool.filter(() => random() < 0.5);
      const heldPaths = chosen.filter(() => random() < 0.25);
      const files = chosen.filter((path) => !heldPaths.includes(path)).map((path) => change(path, pick(["added", "modified", "deleted"] as const)));
      const text = Object.fromEntries(chosen.filter((path) => path.endsWith(".md")).map((path) => [path, pool.filter(() => random() < 0.3).map((target) => `![](/${target.replace(/^public\//, "")}) ![](./${target.split("/").pop()})`).join("\n")]));
      const split = await splitPending(changes(files, heldPaths.map((path) => held(path))), MODEL, texts(text));
      const placed = [
        ...[...split.posts.values()].flatMap((post) => [post.file.kind === "waiting" ? post.file.change.path : post.file.held.path, ...paths(post.media)]),
        ...paths(split.site.files),
        ...(split.site.held ?? []).map((item) => item.path),
      ];

      expect(placed.sort()).toEqual([...chosen].sort());
      expect(split.site.totals.files).toBe(split.site.files.length);
    }
  });
});
