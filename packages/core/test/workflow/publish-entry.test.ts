import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { PRODUCT } from "../../src/brand";
import { withCaller } from "../../src/install/caller";
import { groupOf, publishEntry, readEntryVersion } from "../../src/workflow/publish-entry";
import { proofPaths, splitOf } from "../../src/workflow/proof";
import type { WorkflowStore } from "../../src/workflow/store";
import { parseEntryKey, type EntryKey } from "../../src/workflow/types";
import { cleanupAll, disposeAll, makeSite, openSite, pngHeader, POST, sh, tempDir, writeTree } from "../site/helpers";

afterEach(() => disposeAll());
afterAll(() => cleanupAll());

function key(path: string): EntryKey {
  const parsed = parseEntryKey(path);

  if (parsed === null) throw new Error("a fixture the parse function refuses");
  return parsed;
}

function write(root: string, path: string, content: string | Uint8Array): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

const ROOF = "src/content/blog/new-roof.md";

function post(more: { author?: string; image?: string; draft?: boolean; body?: string } = {}): string {
  return [
    "---",
    "title: A new roof for an old barn",
    "description: What we learned taking the slates off.",
    "date: 2026-12-10",
    `author: ${more.author ?? "tomas-reyes"}`,
    `image: ${more.image ?? "/images/blog/planning.webp"}`,
    ...(more.draft === undefined ? [] : [`draft: ${more.draft}`]),
    "---",
    "",
    more.body ?? "The slates came off in a day.",
    "",
  ].join("\n");
}

const ANA = "src/content/authors/ana-ruiz.md";

/**
 * The starter with a `hidden` field on every author, which Galley guesses is
 * the authors' draft field, and a live author, Ana, marked hidden. `config`
 * is added to the authors' settings in galley.config.json.
 */
function withHiddenAuthors(root: string, config: Record<string, string> = {}): string {
  for (const name of ["ines-ferreira", "nell-okafor", "tomas-reyes"]) {
    const path = join(root, `src/content/authors/${name}.md`);

    writeFileSync(path, readFileSync(path, "utf8").replace(/^---\n/, "---\nhidden: false\n"));
  }
  write(root, ANA, "---\nname: Ana Ruiz\nrole: Site lead\nbio: Ana runs the site visits.\nhidden: true\n---\n");
  const settings = JSON.parse(readFileSync(join(root, "galley.config.json"), "utf8")) as { collections: Array<Record<string, unknown>> };

  settings.collections = settings.collections.map((collection) => (collection.id === "authors" ? { ...collection, ...config } : collection));
  writeFileSync(join(root, "galley.config.json"), `${JSON.stringify(settings, null, 2)}\n`);
  sh(root, "add", "-A");
  sh(root, "commit", "-q", "-m", "Authors");
  return root;
}

const committed = (root: string) => sh(root, "show", "--name-only", "--format=", "HEAD").split("\n").filter(Boolean).sort();
const pending = (root: string) => sh(root, "status", "--porcelain", "--untracked-files=all").split("\n").map((line) => line.trim()).filter(Boolean).sort();

describe("publishing a page that uses one of the site kit's forms", () => {
  const PRICING = "src/content/pages/pricing.md";
  const CONTACT = "src/content/forms/contact.json";

  it("refuses while the form is new, says to publish it from Proof, and doesn't offer it as a post that goes with it", async () => {
    const root = makeSite();
    const { site } = await openSite(root);
    const head = sh(root, "rev-parse", "HEAD");
    const quote = JSON.parse(readFileSync(join(root, CONTACT), "utf8")) as Record<string, unknown>;

    write(root, "src/content/forms/quote.json", `${JSON.stringify({ ...quote, name: "Get a quote" }, null, 2)}\n`);
    write(root, PRICING, readFileSync(join(root, PRICING), "utf8").replace("form: contact", "form: quote"));
    const version = await readEntryVersion(site, key(PRICING));

    // Said when the version is read, so the dialog shows it before Publish is pressed.
    expect(await groupOf(site, version)).toEqual({ together: [], refused: "This post uses the form “Get a quote”, which isn't published yet. Publish it from Proof first." });
    await expect(publishEntry(site, { entry: key(PRICING), expect: version.id })).rejects.toMatchObject({
      message: "This post uses the form “Get a quote”, which isn't published yet. Publish it from Proof first.",
    });
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
  });

  it("refuses Proof's publish and schedule of a form's deletion while a live page uses it, with the sentence a post's deletion gets", async () => {
    const root = makeSite();
    const unused = "src/content/forms/quote.json";

    write(root, unused, readFileSync(join(root, CONTACT), "utf8"));
    sh(root, "add", "-A");
    sh(root, "commit", "-q", "-m", "A form no page uses");
    const { site } = await openSite(root);

    rmSync(join(root, CONTACT));
    rmSync(join(root, unused));
    const refused = "It can't be deleted yet: “Contact”, “Pricing” still link to it on the live site. Publish them without the link first.";

    await expect(proofPaths(site)).rejects.toMatchObject({ message: refused });
    await expect(proofPaths(site, [CONTACT], "schedule")).rejects.toMatchObject({ message: refused });
    // A form no live page uses goes.
    expect(await proofPaths(site, [unused])).toEqual([unused]);
  });

  it("counts a section that leaves its form to the schema's default as using that form", async () => {
    // The contact page's section names no form, and the home page's newsletter section names none: each uses its default.
    const root = makeSite({ starter: "astro-editorial" });
    const { site } = await openSite(root);
    const newsletter = "src/content/forms/newsletter.json";

    expect(readFileSync(join(root, "src/content/pages/contact.md"), "utf8")).not.toMatch(/^\s*form:/m);
    rmSync(join(root, CONTACT));
    rmSync(join(root, newsletter));
    await expect(proofPaths(site, [CONTACT])).rejects.toMatchObject({ message: "It can't be deleted yet: “Contact” still links to it on the live site. Publish it without the link first." });
    await expect(proofPaths(site, [newsletter], "schedule")).rejects.toMatchObject({ code: "invalid" });
  });

  it("leaves an edit to a live form waiting in Proof when the page that uses it goes live", async () => {
    const root = makeSite();
    const { site } = await openSite(root);

    write(root, CONTACT, readFileSync(join(root, CONTACT), "utf8").replace("Send message", "Send it"));
    write(root, PRICING, readFileSync(join(root, PRICING), "utf8").replace(/^title: .*$/m, "title: Prices for 2027"));
    const version = await readEntryVersion(site, key(PRICING));

    expect(version.files.map((file) => file.path)).toEqual([PRICING]);
    await publishEntry(site, { entry: key(PRICING), expect: version.id });
    expect(committed(root)).toEqual([PRICING]);
    expect(pending(root)).toEqual([`M ${CONTACT}`]);
    // It waits with the site's files, where Proof's Publish takes it.
    const after = await splitOf(site);
    expect([...after.posts.keys()]).toEqual([]);
    expect(after.site.files.map((file) => file.path)).toEqual([CONTACT]);
  });
});

describe("publishing one post", () => {
  it("commits the post and the new image it uses, and leaves the other post, an unused upload and the working copy as they were", async () => {
    const root = makeSite();
    const { site } = await openSite(root);

    write(root, ROOF, post({ image: "/images/blog/new-roof.png" }));
    write(root, "public/images/blog/new-roof.png", pngHeader(4, 3));
    write(root, "public/images/blog/unused.png", pngHeader(2, 2));
    write(root, POST, `${readFileSync(join(root, POST), "utf8")}\nOne more line.\n`);
    const before = readFileSync(join(root, ROOF));
    const version = await readEntryVersion(site, key(ROOF));
    const result = await publishEntry(site, { entry: key(ROOF), expect: version.id });

    expect(result).toMatchObject({ ok: true, unchanged: false });
    expect(committed(root)).toEqual(["public/images/blog/new-roof.png", ROOF]);
    expect(sh(root, "log", "-1", "--format=%s")).toBe("Publish “A new roof for an old barn”");
    expect(sh(root, "log", "-1", "--format=%b")).toContain(`${PRODUCT.entryTrailer}: ${ROOF}`);
    expect(pending(root)).toEqual(["?? public/images/blog/unused.png", `M ${POST}`]);
    expect(readFileSync(join(root, ROOF))).toEqual(before);
  });

  it("ships a new file next to the post that its text names by its bare name", async () => {
    const root = makeSite();
    const { site } = await openSite(root);

    write(root, ROOF, post({ body: "The plan is in new-roof-plan.png, drawn before we started." }));
    write(root, "src/content/blog/new-roof-plan.png", pngHeader(4, 3));
    const version = await readEntryVersion(site, key(ROOF));

    await publishEntry(site, { entry: key(ROOF), expect: version.id });
    expect(committed(root)).toEqual([ROOF, "src/content/blog/new-roof-plan.png"].sort());
  });

  it("turns the draft field off in what goes live, and in the working copy, so the post waits for nothing", async () => {
    const root = makeSite();
    const { site } = await openSite(root);

    write(root, ROOF, post({ draft: true }));
    const version = await readEntryVersion(site, key(ROOF));

    await publishEntry(site, { entry: key(ROOF), expect: version.id });
    expect(sh(root, "show", `HEAD:${ROOF}`)).toContain("draft: false");
    expect(readFileSync(join(root, ROOF), "utf8")).toBe(`${sh(root, "show", `HEAD:${ROOF}`)}\n`);
    expect(pending(root)).toEqual([]);
  });

  it("refuses a post that links to an author who isn't published yet, and commits nothing", async () => {
    const root = makeSite();
    const { site } = await openSite(root);
    const head = sh(root, "rev-parse", "HEAD");

    write(root, "src/content/authors/ana-ruiz.md", "---\nname: Ana Ruiz\nbio: Ana runs the site visits.\n---\n");
    write(root, ROOF, post({ author: "ana-ruiz" }));
    const version = await readEntryVersion(site, key(ROOF));

    await expect(publishEntry(site, { entry: key(ROOF), expect: version.id })).rejects.toMatchObject({
      code: "invalid",
      message: "It links to “Ana Ruiz” in Authors, which isn't published yet. Publish that first.",
    });
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
  });

  it("finds a linked author whatever the case of the link, and by the slug in its front matter", async () => {
    const root = makeSite();

    write(root, "src/content/authors/ana.md", "---\nname: Ana Ruiz\nrole: Site lead\nbio: Ana runs the site visits.\nslug: ana-ruiz\n---\n");
    sh(root, "add", "-A");
    sh(root, "commit", "-q", "-m", "Ana");
    const { site } = await openSite(root);

    for (const author of ["Tomas-Reyes", "ana-ruiz"]) {
      write(root, ROOF, post({ author, body: `By ${author}.` }));
      const version = await readEntryVersion(site, key(ROOF));

      expect(await publishEntry(site, { entry: key(ROOF), expect: version.id }), author).toMatchObject({ ok: true });
    }
  });

  it("refuses a post whose link to an unpublished author is written as an object", async () => {
    const root = makeSite();
    const { site } = await openSite(root);

    write(root, "src/content/authors/ana-ruiz.md", "---\nname: Ana Ruiz\nbio: Ana runs the site visits.\n---\n");
    write(root, ROOF, post({ author: "{ id: ana-ruiz }" }));
    const version = await readEntryVersion(site, key(ROOF));

    await expect(publishEntry(site, { entry: key(ROOF), expect: version.id })).rejects.toMatchObject({
      message: "It links to “Ana Ruiz” in Authors, which isn't published yet. Publish that first.",
    });
  });

  it("refuses a post that uses an image deleted here", async () => {
    const root = makeSite();
    const { site } = await openSite(root);

    rmSync(join(root, "public/images/blog/planning.webp"));
    write(root, ROOF, post());
    const version = await readEntryVersion(site, key(ROOF));

    await expect(publishEntry(site, { entry: key(ROOF), expect: version.id })).rejects.toMatchObject({
      code: "invalid",
      message: "It uses public/images/blog/planning.webp, which was deleted. Put the file back or take it out of the post, then publish.",
    });
  });

  it("refuses a post that changed since the version the person looked at, and commits nothing", async () => {
    const root = makeSite();
    const { site } = await openSite(root);
    const head = sh(root, "rev-parse", "HEAD");

    write(root, ROOF, post());
    const version = await readEntryVersion(site, key(ROOF));

    write(root, ROOF, post({ body: "Changed while you read it." }));
    await expect(publishEntry(site, { entry: key(ROOF), expect: version.id })).rejects.toMatchObject({
      code: "conflict",
      status: 409,
      message: "This post changed while you were looking at it. Look at it again, then publish.",
    });
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
  });

  it("names the image when only an image the post uses changed since the person looked", async () => {
    const root = makeSite();
    const { site } = await openSite(root);

    write(root, ROOF, post({ image: "/images/blog/new-roof.png" }));
    write(root, "public/images/blog/new-roof.png", pngHeader(4, 3));
    const version = await readEntryVersion(site, key(ROOF));

    write(root, "public/images/blog/new-roof.png", pngHeader(8, 6));
    await expect(publishEntry(site, { entry: key(ROOF), expect: version.id })).rejects.toMatchObject({
      code: "conflict",
      message: "new-roof.png, which this post uses, changed while you were looking at it. Look at the post again, then publish.",
    });
  });

  it("says the image went live, not that it changed, when the site's Publish put it live while the person looked", async () => {
    const root = makeSite();
    const { site } = await openSite(root);

    write(root, ROOF, post({ image: "/images/blog/new-roof.png" }));
    write(root, "public/images/blog/new-roof.png", pngHeader(4, 3));
    const version = await readEntryVersion(site, key(ROOF));

    expect(await site.publish({ paths: ["public/images/blog/new-roof.png"], message: "Add the roof photo" })).toMatchObject({ ok: true });
    await expect(publishEntry(site, { entry: key(ROOF), expect: version.id })).rejects.toMatchObject({
      code: "conflict",
      message: "new-roof.png, which this post uses, went live while you were looking at it. Look at the post again, then publish.",
    });
  });

  it("doesn't count an author marked hidden as unpublished, since hidden may not mean draft", async () => {
    const root = withHiddenAuthors(makeSite());
    const { site } = await openSite(root);

    expect((await site.model()).collections.find((collection) => collection.id === "authors")?.draftField).toBe("hidden");
    write(root, ROOF, post({ author: "ana-ruiz" }));
    const version = await readEntryVersion(site, key(ROOF));

    expect(await publishEntry(site, { entry: key(ROOF), expect: version.id })).toMatchObject({ ok: true });
    expect(committed(root)).toEqual([ROOF]);
  });

  it("refuses an entry marked hidden, naming the field, unless the site's settings make it the draft field", async () => {
    const root = withHiddenAuthors(makeSite());
    const { site } = await openSite(root);
    const head = sh(root, "rev-parse", "HEAD");

    write(root, ANA, `${readFileSync(join(root, ANA), "utf8")}\nAna joined in 2024.\n`);
    const version = await readEntryVersion(site, key(ANA));

    await expect(publishEntry(site, { entry: key(ANA), expect: version.id })).rejects.toMatchObject({
      code: "invalid",
      message: "This post is marked hidden. Turn that off first, then publish.",
    });
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);

    const configured = withHiddenAuthors(makeSite(), { draftField: "hidden" });
    const other = (await openSite(configured)).site;

    write(configured, ANA, `${readFileSync(join(configured, ANA), "utf8")}\nAna joined in 2024.\n`);
    await publishEntry(other, { entry: key(ANA), expect: (await readEntryVersion(other, key(ANA))).id });
    expect(sh(configured, "show", `HEAD:${ANA}`)).toContain("hidden: false");
  });

  it("refuses to delete an author live posts link to, naming them, and records no publish for a deletion", async () => {
    const root = makeSite();
    const { site } = await openSite(root);
    const head = sh(root, "rev-parse", "HEAD");
    const tomas = "src/content/authors/tomas-reyes.md";
    const nell = "src/content/authors/nell-okafor.md";
    const updates: unknown[] = [];
    const workflow = { update: async (...args: unknown[]) => (updates.push(args), null) } as unknown as WorkflowStore;
    const editor = { accountId: "ed-1", role: "editor" } as const;

    rmSync(join(root, tomas));
    await expect(withCaller(editor, async () => publishEntry(site, { entry: key(tomas), expect: (await readEntryVersion(site, key(tomas))).id }, { workflow }))).rejects.toMatchObject({
      code: "invalid",
      message: expect.stringMatching(/^It can't be deleted yet: “.+”, “.+” still link to it on the live site\. Publish them without the link first\.$/),
    });
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);

    // Its one post no longer names Nell, so her deletion goes live.
    write(root, "src/content/blog/kitchen-extension-questions.md", readFileSync(join(root, "src/content/blog/kitchen-extension-questions.md"), "utf8").replace("author: nell-okafor", "author: tomas-reyes"));
    sh(root, "commit", "-q", "-am", "Tomas writes it");
    rmSync(join(root, nell));
    const result = await withCaller(editor, async () => publishEntry(site, { entry: key(nell), expect: (await readEntryVersion(site, key(nell))).id }, { workflow }));

    expect(result).toMatchObject({ ok: true });
    expect(committed(root)).toEqual([nell]);
    expect(updates).toEqual([]);
  });

  it("reads a linked entry's slug from its file name as Astro does, each folder and name slugged, spaces and accents too", async () => {
    const root = makeSite();
    const ana = "src/content/authors/Ana Ruiz.md";
    const jose = "src/content/authors/José Núñez.md";

    write(root, ana, "---\nname: Ana Ruiz\nrole: Site lead\nbio: Ana runs the site visits.\n---\n");
    write(root, jose, "---\nname: José Núñez\nrole: Joiner\nbio: José makes the windows.\n---\n");
    write(root, "src/content/blog/site-visits.md", post({ author: "ana-ruiz" }).replace("A new roof for an old barn", "How a site visit goes"));
    sh(root, "add", "-A");
    sh(root, "commit", "-q", "-m", "Ana and José");
    const { site } = await openSite(root);

    write(root, ROOF, post({ author: "josé-núñez" }));
    expect(await publishEntry(site, { entry: key(ROOF), expect: (await readEntryVersion(site, key(ROOF))).id })).toMatchObject({ ok: true });

    rmSync(join(root, ana));
    await expect(publishEntry(site, { entry: key(ana), expect: (await readEntryVersion(site, key(ana))).id })).rejects.toMatchObject({
      code: "invalid",
      message: "It can't be deleted yet: “How a site visit goes” still links to it on the live site. Publish it without the link first.",
    });
  });

  it("refuses a draft field that says neither true nor false, quoting it, and takes True as true", async () => {
    const root = makeSite();
    const { site } = await openSite(root);
    const head = sh(root, "rev-parse", "HEAD");
    const publish = async () => publishEntry(site, { entry: key(ROOF), expect: (await readEntryVersion(site, key(ROOF))).id });

    for (const [written, says] of [['"true"', "true"], ["yes", "yes"]] as const) {
      write(root, ROOF, post().replace("---\n\n", `draft: ${written}\n---\n\n`));
      await expect(publish()).rejects.toMatchObject({ code: "invalid", message: `This post's draft field says “${says}”. Set it to true or false, then publish.` });
    }
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
    write(root, ROOF, post().replace("---\n\n", "draft: True\n---\n\n"));
    expect(await publish()).toMatchObject({ ok: true });
    expect(sh(root, "show", `HEAD:${ROOF}`)).toContain("draft: false");
  });

  it("reads an entry whose draft or hidden field says neither true nor false as not live, and refuses publishing it", async () => {
    const root = withHiddenAuthors(makeSite(), { draftField: "hidden" });

    write(root, ANA, readFileSync(join(root, ANA), "utf8").replace("hidden: true", "hidden: yes"));
    sh(root, "commit", "-q", "-am", "Ana says yes");
    const { site } = await openSite(root);

    write(root, ROOF, post({ author: "ana-ruiz" }));
    await expect(publishEntry(site, { entry: key(ROOF), expect: (await readEntryVersion(site, key(ROOF))).id })).rejects.toMatchObject({
      message: "It links to “Ana Ruiz” in Authors, which isn't published yet. Publish that first.",
    });

    const guessed = withHiddenAuthors(makeSite());
    const other = (await openSite(guessed)).site;

    write(guessed, ANA, readFileSync(join(guessed, ANA), "utf8").replace("hidden: true", 'hidden: "no"'));
    await expect(publishEntry(other, { entry: key(ANA), expect: (await readEntryVersion(other, key(ANA))).id })).rejects.toMatchObject({
      code: "invalid",
      message: "This post's hidden field says “no”. Set it to true or false, then publish.",
    });
  });

  it("refuses a post with nothing waiting", async () => {
    const root = makeSite();
    const { site } = await openSite(root);

    await expect(readEntryVersion(site, key(POST))).rejects.toMatchObject({ code: "conflict", message: "Nothing in this post is waiting to be published." });
  });
});

describe("publishing a post with the posts it links to that aren't live", () => {
  const NEW_ANA = "---\nname: Ana Ruiz\nrole: Site lead\nphoto: /images/team/nell-okafor.webp\nbio: Ana runs the site visits.\n---\n";

  it("offers the new author it names, then puts both live in one version, its draft field off there and where it waits", async () => {
    const root = makeSite();
    const { site } = await openSite(root);

    write(root, ANA, NEW_ANA);
    write(root, ROOF, post({ author: "ana-ruiz", draft: true }));
    const version = await readEntryVersion(site, key(ROOF));
    const ana = await readEntryVersion(site, key(ANA));

    expect(await groupOf(site, version)).toEqual({ together: [{ entry: ANA, version: ana.id, title: "Ana Ruiz", files: [ANA] }] });
    const result = await publishEntry(site, { entry: key(ROOF), expect: version.id, together: [{ entry: key(ANA), expect: ana.id }] });

    expect(result.ok).toBe(true);
    expect(committed(root)).toEqual([ANA, ROOF]);
    expect(sh(root, "log", "-1", "--format=%s")).toBe("Publish “A new roof for an old barn”, “Ana Ruiz”");
    // Each post in the version is named in a trailer, the one published first.
    expect(sh(root, "log", "-1", "--format=%(trailers:key=Galley-Entry,valueonly)").trim().split("\n")).toEqual([ROOF, ANA]);
    expect(sh(root, "show", `HEAD:${ROOF}`)).toContain("draft: false");
    expect(pending(root)).toEqual([]);
  });

  it("names the author that can't go with it, and refuses one it doesn't link to, publishing nothing", async () => {
    const root = makeSite();
    const { site } = await openSite(root);
    const head = sh(root, "rev-parse", "HEAD");

    write(root, ANA, NEW_ANA);
    write(root, "src/content/authors/lena-park.md", NEW_ANA.replace("Ana Ruiz", "Lena Park"));
    write(root, ROOF, post({ author: "ana-ruiz" }));
    // Ana's photo is deleted, so she can't go live as she is.
    rmSync(join(root, "public/images/team/nell-okafor.webp"));
    const version = await readEntryVersion(site, key(ROOF));
    const ana = await readEntryVersion(site, key(ANA));

    expect(await groupOf(site, version)).toEqual({
      together: [],
      blocked: { entry: ANA, title: "Ana Ruiz", sentence: "It links to “Ana Ruiz” in Authors, which isn't published yet. Publish that first." },
    });
    await expect(publishEntry(site, { entry: key(ROOF), expect: version.id, together: [{ entry: key(ANA), expect: ana.id }] })).rejects.toMatchObject({ code: "invalid" });
    const lena = await readEntryVersion(site, key("src/content/authors/lena-park.md"));

    await expect(publishEntry(site, { entry: key(ROOF), expect: version.id, together: [{ entry: lena.entry, expect: lena.id }] })).rejects.toMatchObject({
      message: "Only posts this one links to that aren't live yet can go live with it.",
    });
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
  });
});

describe("a collection whose folder moves", () => {
  const NETS = "src/content/journal/nets.md";
  const TIDES = "src/content/journal/tides.md";
  const page = (title: string) => `---\ntitle: ${title}\n---\nAt the quay.\n`;

  /** A site whose collections are its folders, committed, and then its journal moved to a folder of another name. */
  function movedJournal(): string {
    const root = tempDir("quay-");

    writeTree(root, {
      "src/content/pages/index.md": page("Home"),
      "src/content/pages/about.md": page("About"),
      [NETS]: page("Mending nets"),
      [TIDES]: page("Spring tides"),
      "galley.config.json": `${JSON.stringify({ name: "Quay Journal" })}\n`,
    });
    sh(root, "init", "-q", "-b", "main");
    sh(root, "add", "-A");
    sh(root, "commit", "-q", "-m", "Initial");
    mkdirSync(join(root, "src/content/notes"));
    for (const name of ["nets.md", "tides.md"]) renameSync(join(root, "src/content/journal", name), join(root, "src/content/notes", name));
    return root;
  }

  const waiting = async (site: Awaited<ReturnType<typeof openSite>>["site"]) => {
    const split = await splitOf(site);

    return { posts: [...split.posts.keys()], site: split.site.files.map((file) => file.path).sort() };
  };

  it("publishes a move that changes the content config from Proof, with the pages it moves, and refuses one without the other", async () => {
    const root = makeSite();
    const config = "src/content.config.ts";
    const names = ["kitchen-extension-questions.md", "living-through-a-renovation.md", "measured-survey.md", "permitted-development.md"];
    const moved = [config, ...names.flatMap((name) => [`src/content/blog/${name}`, `src/content/journal/${name}`])].sort();

    writeFileSync(join(root, config), readFileSync(join(root, config), "utf8").replace('base: "./src/content/blog"', 'base: "./src/content/journal"'));
    renameSync(join(root, "src/content/blog"), join(root, "src/content/journal"));
    const { site } = await openSite(root);
    const head = sh(root, "rev-parse", "HEAD");

    // The live config reads the blog from its old folder, so the config and the pages it moves go live together, from Proof.
    const now = await waiting(site);

    expect(now.posts).toEqual([]);
    expect([...now.site].sort()).toEqual(moved);
    await expect(readEntryVersion(site, key(`src/content/journal/${names[0]}`))).rejects.toMatchObject({ code: "conflict" });
    for (const named of [[config], [`src/content/journal/${names[0]}`], moved.filter((path) => path !== config)]) {
      await expect(proofPaths(site, named)).rejects.toMatchObject({
        message: "The pages in src/content/blog moved to src/content/journal while src/content.config.ts waits. Publish them together.",
      });
    }
    await expect(proofPaths(site, [config], "schedule")).rejects.toMatchObject({
      message: "The pages in src/content/blog moved to src/content/journal while src/content.config.ts waits. Schedule them together.",
    });
    expect((await proofPaths(site)).sort()).toEqual(moved);
    expect((await proofPaths(site, moved, "schedule")).sort()).toEqual(moved);
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
  });

  it("names the settings file a selection leaves out of a move", async () => {
    const root = makeSite();
    const config = "src/content.config.ts";
    const pages = ["kitchen-extension-questions.md", "living-through-a-renovation.md", "measured-survey.md", "permitted-development.md"].flatMap((name) => [`src/content/blog/${name}`, `src/content/journal/${name}`]);

    writeFileSync(join(root, config), readFileSync(join(root, config), "utf8").replace('base: "./src/content/blog"', 'base: "./src/content/journal"'));
    writeFileSync(join(root, "astro.config.ts"), `${readFileSync(join(root, "astro.config.ts"), "utf8")}\n// A note for whoever reads this next.\n`);
    renameSync(join(root, "src/content/blog"), join(root, "src/content/journal"));
    const { site } = await openSite(root);
    const leftOut = (file: string) => `The pages in src/content/blog moved to src/content/journal while ${file} waits. Publish them together.`;

    await expect(proofPaths(site, ["astro.config.ts", ...pages])).rejects.toMatchObject({ message: leftOut(config) });
    await expect(proofPaths(site, [config, ...pages])).rejects.toMatchObject({ message: leftOut("astro.config.ts") });
  });

  it("refuses a move while a page it moves was edited, until that page goes live from its own page", async () => {
    const root = makeSite();
    const config = "src/content.config.ts";
    const EDITED = "src/content/journal/measured-survey.md";
    const LEFT = "src/content/blog/measured-survey.md";
    const pairs = ["kitchen-extension-questions.md", "living-through-a-renovation.md", "permitted-development.md"].flatMap((name) => [`src/content/blog/${name}`, `src/content/journal/${name}`]);
    const edited = (then: string) => `“What a measured survey tells you before anything gets knocked down” was edited as it moved to src/content/journal. Publish it from its own page first, then ${then} the move.`;

    writeFileSync(join(root, config), readFileSync(join(root, config), "utf8").replace('base: "./src/content/blog"', 'base: "./src/content/journal"'));
    renameSync(join(root, "src/content/blog"), join(root, "src/content/journal"));
    writeFileSync(join(root, EDITED), `${readFileSync(join(root, EDITED), "utf8")}\nOne more thing about measuring.\n`);
    const { site } = await openSite(root);

    // The edited page is a post. Its deletion from the old folder waits in Proof with the move.
    expect(await waiting(site)).toEqual({ posts: [EDITED], site: [config, LEFT, ...pairs].sort() });
    // Live, the move without the page would take it off the site.
    for (const named of [undefined, [config, ...pairs], [LEFT]]) {
      await expect(proofPaths(site, named)).rejects.toMatchObject({ message: edited("publish") });
    }
    await expect(proofPaths(site, undefined, "schedule", "2026-12-02T09:00:00.000Z")).rejects.toMatchObject({ message: edited("schedule") });
    await publishEntry(site, { entry: key(EDITED), expect: (await readEntryVersion(site, key(EDITED))).id });
    expect((await proofPaths(site)).sort()).toEqual([config, LEFT, ...pairs].sort());
  });

  it("isn't taken from a deleted page and a new post of the same name, so the new post stays a post, even while a settings file waits", async () => {
    const root = makeSite();
    const NEW = "src/content/blog/welcome.md";

    write(root, "docs/welcome.md", "# Welcome\n\nNotes for the team.\n");
    write(root, "docs/notes.md", "# Notes\n");
    sh(root, "add", "-A");
    sh(root, "commit", "-q", "-m", "Team notes");
    const { site } = await openSite(root);

    rmSync(join(root, "docs"), { recursive: true });
    write(root, NEW, post());
    // Nothing else is new under docs/: neither deletion is a post, and the old folder isn't the blog's.
    expect(await waiting(site)).toEqual({ posts: [NEW], site: ["docs/notes.md", "docs/welcome.md"] });

    // An edit to the framework's config waits too: the new post still publishes from its own page.
    writeFileSync(join(root, "astro.config.ts"), `${readFileSync(join(root, "astro.config.ts"), "utf8")}\n// A note for whoever reads this next.\n`);
    expect(await waiting(site)).toEqual({ posts: [NEW], site: ["astro.config.ts", "docs/notes.md", "docs/welcome.md"] });
    expect((await readEntryVersion(site, key(NEW))).files.map((file) => file.path)).toEqual([NEW]);
    expect((await proofPaths(site)).sort()).toEqual(["astro.config.ts", "docs/notes.md", "docs/welcome.md"]);
  });

  it("keeps its moved pages posts, read before anything else, after another version, and after a restart", async () => {
    const root = movedJournal();
    const first = await openSite(root);
    const moved = { posts: [NETS, TIDES, "src/content/notes/nets.md", "src/content/notes/tides.md"], site: [] };

    // Nothing read what waits before the move.
    expect(await waiting(first.site)).toEqual(moved);
    // Another version: the old Mending nets goes off the site from its own page.
    const nets = await readEntryVersion(first.site, key(NETS));

    await publishEntry(first.site, { entry: key(NETS), expect: nets.id });
    expect(sh(root, "show", "--name-status", "--format=", "HEAD")).toBe(`D\t${NETS}`);
    expect(await waiting(first.site)).toEqual({ posts: [TIDES, "src/content/notes/nets.md", "src/content/notes/tides.md"], site: [] });
    await expect(proofPaths(first.site)).rejects.toMatchObject({ message: "Nothing but posts is waiting. Posts publish from their own page." });
    await first.site.dispose();

    // A restart reads it the same, and the old Spring tides opens on its own screen as it is live.
    const second = await openSite(root);

    expect(await waiting(second.site)).toEqual({ posts: [TIDES, "src/content/notes/nets.md", "src/content/notes/tides.md"], site: [] });
    expect(await second.site.readEntry(TIDES, { deleted: true })).toMatchObject({ title: "Spring tides", status: "deleted" });
  });
});
