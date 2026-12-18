import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createScheduleService, createScheduleStore, heldIn } from "../../src/schedules";
import { createEventBus } from "../../src/site";
import { openSiteService } from "../../src/site/service";
import { proofPaths } from "../../src/workflow/proof";
import { publishEntry, readEntryVersion } from "../../src/workflow/publish-entry";
import { parseEntryKey, type EntryKey, type VersionId } from "../../src/workflow/types";

const starter = fileURLToPath(new URL("../../../../starters/astro-starter", import.meta.url));
const dirs: string[] = [];
const closing: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const close of closing.splice(0)) await close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const ROOF = "src/content/blog/new-roof.md";
const IMAGE = "public/images/blog/new-roof.png";

function key(path: string): EntryKey {
  const parsed = parseEntryKey(path);

  if (parsed === null) throw new Error("a fixture the parse function refuses");
  return parsed;
}

function post(body: string, draft = true): string {
  return `---\ntitle: A new roof for an old barn\ndescription: What we learned.\ndate: 2026-12-10\nauthor: tomas-reyes\nimage: /images/blog/new-roof.png\ndraft: ${draft}\n---\n\n${body}\n`;
}

async function makeSite(options: { sendsForReview?: boolean; draftAuthors?: boolean } = {}) {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "galley-entry-release-")));
  const root = join(tmp, "site");
  const home = join(tmp, "home");

  dirs.push(tmp);
  cpSync(starter, root, { recursive: true, filter: (src) => !["node_modules", ".astro", "dist"].includes(basename(src)) });
  if (options.sendsForReview) {
    const config = JSON.parse(readFileSync(join(root, "galley.config.json"), "utf8")) as Record<string, unknown>;

    writeFileSync(join(root, "galley.config.json"), `${JSON.stringify({ ...config, publish: { mode: "pull-request" } }, null, 2)}\n`);
  }
  if (options.draftAuthors) {
    const schema = join(root, "src/content.config.ts");

    writeFileSync(schema, readFileSync(schema, "utf8").replace("    bio: z.string(),\n  }),\n});\n\nconst team", "    bio: z.string(),\n    draft: z.boolean().default(false),\n  }),\n});\n\nconst team"));
  }
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Entry Test", "-c", "user.email=entry@example.invalid", ...args], { cwd: root, encoding: "utf8" }).trim();

  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "Initial");
  const site = await openSiteService(root, { id: "site-entry", events: createEventBus(), overlayScript: () => "", author: async () => null, watch: false, held: heldIn(createScheduleStore(home), "site-entry") });

  closing.push(() => site.dispose());
  const write = (path: string, content: string | Uint8Array) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };

  return { root, home, site, git, write };
}

const DAY = "2026-12-01T12:00:00.000Z";
const LATER = "2026-12-02T09:00:00.000Z";

describe("scheduling one post", () => {
  it("puts the scheduled version live when it fires, with its image, while a later edit stays waiting", async () => {
    const { root, home, site, git, write } = await makeSite();

    write(ROOF, post("As scheduled."));
    write(IMAGE, Buffer.from("a png, more or less"));
    write("public/images/blog/unused.png", Buffer.from("not used"));
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });
    const version = await readEntryVersion(site, key(ROOF));
    const release = await schedules.createEntry(site, { entry: ROOF, expect: version.id, scheduledAt: LATER, timezone: "Europe/London" });

    expect(release).toMatchObject({ state: "scheduled", message: "Publish “A new roof for an old barn”", entry: { path: ROOF, title: "A new roof for an old barn", version: version.id, media: [{ path: IMAGE }] } });
    expect(release.files.map((file) => file.path)).toEqual([ROOF]);
    write(ROOF, post("Edited after it was scheduled."));
    const [ran] = await schedules.runDueForSite(site, new Date("2026-12-02T09:01:00.000Z"));

    expect(ran).toMatchObject({ id: release.id, state: "published" });
    expect(git("show", "--name-only", "--format=", "HEAD").split("\n").sort()).toEqual([IMAGE, ROOF]);
    expect(git("show", `HEAD:${ROOF}`)).toBe(post("As scheduled.", false).trimEnd());
    expect(readFileSync(join(root, ROOF), "utf8")).toBe(post("Edited after it was scheduled.", false));
    expect((await site.changes()).files.map((file) => file.path).sort()).toEqual(["public/images/blog/unused.png", ROOF]);
  });

  it("leaves the draft field of a later edit alone when that edit turned it off already", async () => {
    const { root, home, site, write } = await makeSite();

    write(ROOF, post("As scheduled."));
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });
    const version = await readEntryVersion(site, key(ROOF));

    await schedules.createEntry(site, { entry: ROOF, expect: version.id, scheduledAt: LATER });
    const later = post("Edited, and no longer a draft.", false).replace("draft: false\n", "");

    write(ROOF, later);
    const [ran] = await schedules.runDueForSite(site, new Date("2026-12-02T09:01:00.000Z"));

    expect(ran?.state).toBe("published");
    expect(readFileSync(join(root, ROOF), "utf8")).toBe(later);
  });

  it("settles a release a stop cut short as published when its post went live with the draft field off", async () => {
    const { home, site, write } = await makeSite();

    write(ROOF, post("As scheduled."));
    write(IMAGE, Buffer.from("a png, more or less"));
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });
    const release = await schedules.createEntry(site, { entry: ROOF, expect: (await readEntryVersion(site, key(ROOF))).id, scheduledAt: LATER });

    await schedules.runDueForSite(site, new Date("2026-12-02T09:01:00.000Z"));
    // As a stop right after the version went live leaves it: still publishing, its version not noted, and no process holding it.
    const list = join(home, "state", "site-entry", "releases.json");
    const stored = JSON.parse(readFileSync(list, "utf8")) as { schedules: Array<Record<string, unknown>> };

    for (const item of stored.schedules) {
      item.state = "publishing";
      delete item.commit;
      delete item.publishedAt;
      delete item.claimedBy;
    }
    writeFileSync(list, JSON.stringify(stored));
    await createScheduleService({ home, now: () => new Date("2026-12-02T09:02:00.000Z") }).runDueForSite(site);

    expect(await schedules.list(site)).toMatchObject([{ id: release.id, state: "published", commit: expect.stringMatching(/^[0-9a-f]{40}$/) }]);
  });

  it("fails the release in a sentence when its image changed after it was scheduled, and publishes nothing", async () => {
    const { home, site, git, write } = await makeSite();

    write(ROOF, post("As scheduled."));
    write(IMAGE, Buffer.from("a png, more or less"));
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });
    const version = await readEntryVersion(site, key(ROOF));
    const release = await schedules.createEntry(site, { entry: ROOF, expect: version.id, scheduledAt: LATER });
    const head = git("rev-parse", "HEAD");

    write(IMAGE, Buffer.from("a different picture"));
    const [ran] = await schedules.runDueForSite(site, new Date("2026-12-02T09:01:00.000Z"));

    expect(ran).toMatchObject({
      id: release.id,
      state: "failed",
      failedStep: "publish",
      error: `${IMAGE} changed or was removed after this post was scheduled, so the post wasn't published. Put the file back as it was, or unschedule the post and schedule it again.`,
    });
    expect(git("rev-parse", "HEAD")).toBe(head);
  });

  it("refuses to publish or schedule a post whose new image another release holds, saying when that release goes live", async () => {
    const { home, site, git, write } = await makeSite();

    write(ROOF, post("Uses the scheduled image."));
    write(IMAGE, Buffer.from("a png, more or less"));
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });

    await schedules.create(site, { paths: [IMAGE], scheduledAt: LATER, timezone: "Europe/London" });
    const head = git("rev-parse", "HEAD");
    const version = await readEntryVersion(site, key(ROOF));

    await expect(publishEntry(site, { entry: key(ROOF), expect: version.id })).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringMatching(/^new-roof\.png is scheduled to go live .+, so nothing was published\. Use Publish now on the scheduled release, or unschedule it first\.$/),
    });
    await expect(schedules.createEntry(site, { entry: ROOF, expect: version.id, scheduledAt: LATER })).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringMatching(/^new-roof\.png is already in a release scheduled for .+\. Unschedule that release first, or publish it now\.$/),
    });
    expect(git("rev-parse", "HEAD")).toBe(head);
    expect((await schedules.list(site)).length).toBe(1);
  });

  it("says a live image the post uses is scheduled to be deleted, not to go live, when a release holds its deletion", async () => {
    const { root, home, site, git, write } = await makeSite();
    const planning = "public/images/blog/planning.webp";

    rmSync(join(root, planning));
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });

    await schedules.create(site, { paths: [planning], scheduledAt: LATER, timezone: "Europe/London" });
    write(ROOF, post("Uses the photo that goes.", false).replace("/images/blog/new-roof.png", "/images/blog/planning.webp"));
    const head = git("rev-parse", "HEAD");
    const version = await readEntryVersion(site, key(ROOF));
    const sentence = /^It uses planning\.webp, which is scheduled to be deleted Wednesday, December 2 at 9:00\sAM GMT\. Take it out of the post, or unschedule that deletion first\.$/;

    await expect(publishEntry(site, { entry: key(ROOF), expect: version.id })).rejects.toMatchObject({ code: "conflict", message: expect.stringMatching(sentence) });
    await expect(schedules.createEntry(site, { entry: ROOF, expect: version.id, scheduledAt: LATER })).rejects.toMatchObject({ code: "conflict", message: expect.stringMatching(sentence) });
    expect(git("rev-parse", "HEAD")).toBe(head);
  });

  it("refuses a version the person wasn't looking at, and saves nothing", async () => {
    const { home, site, write } = await makeSite();

    write(ROOF, post("First."));
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });
    const version = await readEntryVersion(site, key(ROOF));

    write(ROOF, post("Changed while you read it."));
    await expect(schedules.createEntry(site, { entry: ROOF, expect: version.id, scheduledAt: LATER })).rejects.toMatchObject({ code: "conflict", status: 409 });
    expect(await schedules.list(site)).toEqual([]);
  });

  it("is refused on a site that sends its changes for review", async () => {
    const { home, site, write } = await makeSite({ sendsForReview: true });

    write(ROOF, post("First."));
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });
    const version = await readEntryVersion(site, key(ROOF));

    await expect(schedules.createEntry(site, { entry: ROOF, expect: version.id, scheduledAt: LATER })).rejects.toMatchObject({
      message: "Scheduling needs Publish to go live directly. This site sends changes for review on the code host.",
    });
  });
});

describe("a page and its new form scheduled for the same time", () => {
  it("puts the form live first, so the page that uses it goes too, whichever was scheduled first", async () => {
    const { root, home, site, git, write } = await makeSite();
    const PRICING = "src/content/pages/pricing.md";
    const QUOTE = "src/content/forms/quote.json";
    const contact = JSON.parse(readFileSync(join(root, "src/content/forms/contact.json"), "utf8")) as Record<string, unknown>;

    write(QUOTE, `${JSON.stringify({ ...contact, name: "Get a quote" }, null, 2)}\n`);
    write(PRICING, readFileSync(join(root, PRICING), "utf8").replace("form: contact", "form: quote"));
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });
    const page = await schedules.createEntry(site, { entry: PRICING, expect: (await readEntryVersion(site, key(PRICING))).id, scheduledAt: LATER });
    const form = await schedules.create(site, { paths: [QUOTE], scheduledAt: LATER });
    const ran = await schedules.runDueForSite(site, new Date("2026-12-02T09:01:00.000Z"));

    expect(ran.map((release) => [release.id, release.state])).toEqual([
      [form.id, "published"],
      [page.id, "published"],
    ]);
    expect(git("show", "HEAD:src/content/pages/pricing.md")).toContain("form: quote");
    expect(git("show", "HEAD~1:src/content/forms/quote.json")).toContain("Get a quote");
  });
});

describe("a form's deletion and the page releases that stop using it", () => {
  const CONTACT_PAGE = "src/content/pages/contact.md";
  const PRICING = "src/content/pages/pricing.md";
  const CONTACT = "src/content/forms/contact.json";
  const QUOTE = "src/content/forms/quote.json";
  const NOON = "2026-12-02T12:00:00.000Z";

  /** Both pages that use the contact form scheduled to use a quote form instead: Pricing at 09:00, Contact at noon or `contactAt`. */
  async function scheduledAway(contactAt = NOON) {
    const made = await makeSite();
    const { root, home, site, git, write } = made;

    write(QUOTE, readFileSync(join(root, CONTACT), "utf8").replace(/"name": "[^"]*"/, '"name": "Get a quote"'));
    git("add", "-A");
    git("commit", "-q", "-m", "A quote form");
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });
    const away = async (path: string, scheduledAt: string) => {
      write(path, readFileSync(join(root, path), "utf8").replace("form: contact", "form: quote"));
      return schedules.createEntry(site, { entry: path, expect: (await readEntryVersion(site, key(path))).id, scheduledAt });
    };
    const pricing = await away(PRICING, LATER);
    const contact = await away(CONTACT_PAGE, contactAt);

    rmSync(join(root, CONTACT));
    return { ...made, schedules, pricing, contact };
  }

  it("refuses the deletion scheduled before the last release that takes the form away, and takes it at that time", async () => {
    const { site } = await scheduledAway();

    await expect(proofPaths(site, [CONTACT], "schedule", LATER)).rejects.toThrow(/^It can't be deleted yet: “Contact”, “Pricing” link to it on the live site until .+, when a scheduled release takes the link away\. Schedule this deletion for then or later\.$/);
    expect(await proofPaths(site, [CONTACT], "schedule", NOON)).toEqual([CONTACT]);
  });

  /** A new quote form in the working copy, the contact form deleted, and a way to schedule a page's switch to the quote form. */
  async function swapping() {
    const made = await makeSite();
    const { root, home, site, write } = made;
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });
    const switchAt = async (path: string, scheduledAt: string) => {
      write(path, readFileSync(join(root, path), "utf8").replace("form: contact", "form: quote"));
      return schedules.createEntry(site, { entry: path, expect: (await readEntryVersion(site, key(path))).id, scheduledAt });
    };

    write(QUOTE, readFileSync(join(root, CONTACT), "utf8").replace(/"name": "[^"]*"/, '"name": "Get a quote"'));
    rmSync(join(root, CONTACT));
    return { ...made, schedules, switchAt };
  }

  it("refuses a release that adds a form and deletes another when a page's release at the same time needs the new form", async () => {
    const { site, schedules, switchAt } = await swapping();

    await switchAt(PRICING, LATER);
    // It would go after the page's release, which would then go live without its form.
    await expect(schedules.create(site, { paths: [CONTACT, QUOTE], scheduledAt: LATER })).rejects.toMatchObject({
      message: "“Pricing” goes live at the same time and needs “Get a quote”, which this release puts live. This release also deletes a file, so it would go after that page. Schedule the deletion on its own.",
    });
    // Apart, the new form goes before the page.
    expect((await schedules.create(site, { paths: [QUOTE], scheduledAt: LATER })).files.map((file) => file.path)).toEqual([QUOTE]);
  });

  it("refuses a page's release that needs a form from a release at the same time that also deletes a file", async () => {
    const { site, schedules, switchAt } = await swapping();

    await schedules.create(site, { paths: [CONTACT, QUOTE], scheduledAt: LATER });
    await expect(switchAt(PRICING, LATER)).rejects.toMatchObject({
      message: "This post needs “Get a quote”, which a release at the same time puts live. That release also deletes a file, so it would go after this post. Schedule the deletion on its own, or this post later.",
    });
    // Later, it goes after the form.
    expect((await switchAt(PRICING, NOON)).entry).toMatchObject({ path: PRICING });
  });

  it("lets a release that deletes a form edit a live one a page's release at the same time uses", async () => {
    const { root, site, schedules, write } = await scheduledAway();

    // The quote form is live already, so Contact's release doesn't wait for this edit.
    write(QUOTE, readFileSync(join(root, QUOTE), "utf8").replace('"submitLabel": "Send message"', '"submitLabel": "Ask for a quote"'));
    const release = await schedules.create(site, { paths: await proofPaths(site, [CONTACT, QUOTE], "schedule", NOON), scheduledAt: NOON });

    expect(release.files.map((file) => [file.path, file.status]).sort()).toEqual([
      [CONTACT, "deleted"],
      [QUOTE, "modified"],
    ]);
  });

  it("runs a new schedule's checks when a release moves to another time", async () => {
    const { site, schedules } = await scheduledAway();
    const deletion = await schedules.create(site, { paths: await proofPaths(site, [CONTACT], "schedule", NOON), scheduledAt: NOON });

    // Before Contact's release at noon, the form would be gone while Contact still uses it.
    await expect(schedules.update(site, deletion.id, { scheduledAt: LATER })).rejects.toThrow(/^It can't be deleted yet: “Contact”, “Pricing” link to it on the live site until .+, when a scheduled release takes the link away\. Schedule this deletion for then or later\.$/);
    expect((await schedules.list(site)).find((release) => release.id === deletion.id)?.scheduledAt).toBe(NOON);
  });

  it("refuses moving a page's release after a deletion of the form it stops using, naming the deletion's time", async () => {
    const { site, schedules, pricing, contact } = await scheduledAway();

    await schedules.create(site, { paths: await proofPaths(site, [CONTACT], "schedule", NOON), scheduledAt: NOON });
    // Until its release goes live, Contact uses the form the noon release deletes.
    await expect(schedules.update(site, contact.id, { scheduledAt: "2026-12-02T13:00:00.000Z" })).rejects.toThrow(
      /^This post uses “Tell us about your home” on the live site until this release goes live, and a release at (.+) deletes it\. Keep this release at \1 or earlier, or move the deletion later\.$/
    );
    expect((await schedules.list(site)).find((release) => release.id === contact.id)?.scheduledAt).toBe(NOON);
    // Still before the deletion, it moves.
    expect((await schedules.update(site, pricing.id, { scheduledAt: "2026-12-02T11:00:00.000Z" })).scheduledAt).toBe("2026-12-02T11:00:00.000Z");
  });

  it("refuses moving a page's release to the time of a release that needs to go after it", async () => {
    const { site, schedules, switchAt } = await swapping();
    const page = await switchAt(PRICING, NOON);

    await schedules.create(site, { paths: [CONTACT, QUOTE], scheduledAt: LATER });
    await expect(schedules.update(site, page.id, { scheduledAt: LATER })).rejects.toMatchObject({
      message: "This post needs “Get a quote”, which a release at the same time puts live. That release also deletes a file, so it would go after this post. Schedule the deletion on its own, or this post later.",
    });
  });

  it("fails a form's deletion at its time while a live page still uses the form, and Try again checks it again", async () => {
    const { site, git, schedules, pricing } = await scheduledAway(LATER);
    const TEN = "2026-12-02T10:00:00.000Z";
    const deletion = await schedules.create(site, { paths: await proofPaths(site, [CONTACT], "schedule", TEN), scheduledAt: TEN });
    const stillUsed = "“Tell us about your home” wasn't deleted: “Pricing” still uses it on the live site. Publish that page without the form first, then try again.";

    // Unscheduled, Pricing's release no longer takes the form away.
    await schedules.cancel(site, pricing.id);
    const ran = await schedules.runDueForSite(site, new Date("2026-12-02T10:01:00.000Z"));

    expect(ran.find((release) => release.id === deletion.id)).toMatchObject({ state: "failed", failedStep: "publish", error: stillUsed });
    expect(git("show", `HEAD:${CONTACT}`)).toContain('"submitLabel"');
    expect(await schedules.runNow(site, deletion.id)).toMatchObject({ state: "failed", error: stillUsed });
    // Once Pricing is live without it, the deletion goes.
    await publishEntry(site, { entry: key(PRICING), expect: (await readEntryVersion(site, key(PRICING))).id });
    expect(await schedules.runNow(site, deletion.id)).toMatchObject({ state: "published" });
    expect(git("show", "--name-status", "--format=", "HEAD")).toBe(`D\t${CONTACT}`);
  });

  it("fails a form's deletion at its time when the page release that was to stop using the form failed", async () => {
    const { site, git, schedules, pricing, contact } = await scheduledAway(LATER);
    const TEN = "2026-12-02T10:00:00.000Z";
    const deletion = await schedules.create(site, { paths: await proofPaths(site, [CONTACT], "schedule", TEN), scheduledAt: TEN });
    const ran = await schedules.runDueForSite(site, new Date("2026-12-02T10:01:00.000Z"), { canPublish: (release) => release.id !== pricing.id || "Pricing's release was refused." });

    expect(ran.map((release) => [release.id, release.state])).toEqual([
      [pricing.id, "failed"],
      [contact.id, "published"],
      [deletion.id, "failed"],
    ]);
    expect(ran[2]?.error).toBe("“Tell us about your home” wasn't deleted: “Pricing” still uses it on the live site. Publish that page without the form first, then try again.");
    expect(git("show", `HEAD:${CONTACT}`)).toContain('"submitLabel"');
  });

  it("puts the deletion live after the page release at the same time that stops using the form, whichever was scheduled first", async () => {
    const { site, git, schedules, pricing, contact } = await scheduledAway();
    const deletion = await schedules.create(site, { paths: await proofPaths(site, [CONTACT], "schedule", NOON), scheduledAt: NOON });
    const ran = await schedules.runDueForSite(site, new Date("2026-12-02T12:01:00.000Z"));

    expect(ran.map((release) => release.id)).toEqual([pricing.id, contact.id, deletion.id]);
    expect(ran.map((release) => release.state)).toEqual(["published", "published", "published"]);
    expect(git("show", "--name-status", "--format=", "HEAD")).toBe(`D\t${CONTACT}`);
    expect(git("show", `HEAD~1:${CONTACT_PAGE}`)).toContain("form: quote");
  });
});

describe("scheduling a post with the new posts it links to", () => {
  const ANA = "src/content/authors/ana-ruiz.md";
  const byAna = (body: string, draft = true) => post(body, draft).replace("author: tomas-reyes", "author: ana-ruiz");
  const ana = "---\nname: Ana Ruiz\nrole: Architect\nphoto: /images/team/tomas-reyes.webp\nbio: Ana writes about barns.\n---\n";

  it("keeps the new author with the release and puts both posts live in one version when it fires", async () => {
    const { root, home, site, git, write } = await makeSite({ draftAuthors: true });

    write(ROOF, byAna("As scheduled."));
    write(IMAGE, Buffer.from("a png, more or less"));
    write(ANA, `${ana.slice(0, -4)}draft: true\n---\n`);
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });
    const release = await schedules.createEntry(site, {
      entry: ROOF,
      expect: (await readEntryVersion(site, key(ROOF))).id,
      together: [{ entry: ANA, expect: (await readEntryVersion(site, key(ANA))).id }],
      scheduledAt: LATER,
    });

    expect(release).toMatchObject({ message: "Publish “A new roof for an old barn”, “Ana Ruiz”", entry: { path: ROOF, title: "A new roof for an old barn", media: [{ path: IMAGE }] }, together: [{ path: ANA, title: "Ana Ruiz", media: [] }] });
    expect(release.files.map((file) => file.path)).toEqual([ROOF, ANA]);
    write(ROOF, byAna("Edited after it was scheduled."));
    // Read back from the saved list, as a process started later reads it.
    const [ran] = await createScheduleService({ home, now: () => new Date(LATER) }).runDueForSite(site, new Date("2026-12-02T09:01:00.000Z"));

    expect(ran).toMatchObject({ id: release.id, state: "published" });
    expect(git("show", "--name-only", "--format=", "HEAD").split("\n").sort()).toEqual([IMAGE, ANA, ROOF].sort());
    expect(git("log", "-1", "--format=%(trailers:key=Galley-Entry,valueonly)").split("\n")).toEqual([ROOF, ANA]);
    expect(git("show", `HEAD:${ROOF}`)).toBe(byAna("As scheduled.", false).trimEnd());
    expect(git("show", `HEAD:${ANA}`)).toBe(`${ana.slice(0, -4)}draft: false\n---`);
    // Both went live with their draft fields off, so neither waits to be put back to draft.
    expect(readFileSync(join(root, ROOF), "utf8")).toBe(byAna("Edited after it was scheduled.", false));
    expect(readFileSync(join(root, ANA), "utf8")).toBe(`${ana.slice(0, -4)}draft: false\n---\n`);
  });

  it("refuses a post this one doesn't link to, or one that is live, and saves nothing", async () => {
    const { root, home, site, write } = await makeSite();

    write(ROOF, byAna("As scheduled."));
    write(IMAGE, Buffer.from("a png, more or less"));
    write(ANA, ana);
    write("src/content/authors/tomas-reyes.md", readFileSync(join(root, "src/content/authors/tomas-reyes.md"), "utf8").replace("Architect, conservation", "Architect"));
    write("src/content/authors/lena-park.md", ana.replace("Ana Ruiz", "Lena Park"));
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });
    const version = (await readEntryVersion(site, key(ROOF))).id;

    for (const other of ["src/content/authors/tomas-reyes.md", "src/content/authors/lena-park.md"]) {
      await expect(
        schedules.createEntry(site, { entry: ROOF, expect: version, together: [{ entry: ANA, expect: (await readEntryVersion(site, key(ANA))).id }, { entry: other, expect: (await readEntryVersion(site, key(other))).id }], scheduledAt: LATER })
      ).rejects.toMatchObject({ code: "invalid", message: "Only posts this one links to that aren't live yet can go live with it." });
    }
    expect(await schedules.list(site)).toEqual([]);
  });
});

describe("refusing posts sent along with a post, for what is true of each", () => {
  const ANA = "src/content/authors/ana-ruiz.md";
  const TOMAS = "src/content/authors/tomas-reyes.md";
  const PHOTO = "public/images/team/ana-ruiz.png";
  const byAna = (body: string) => post(body).replace("author: tomas-reyes", "author: ana-ruiz");
  const ana = (bio: string) => `---\nname: Ana Ruiz\nrole: Architect\nphoto: /images/team/ana-ruiz.png\nbio: ${bio}\n---\n`;

  it("refuses a live post with nothing waiting as one this post doesn't link to", async () => {
    const { home, site, git, write } = await makeSite();

    write(ROOF, byAna("With Ana."));
    write(IMAGE, Buffer.from("a png, more or less"));
    write(ANA, ana("Ana writes about barns."));
    write(PHOTO, Buffer.from("another png"));
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });
    const version = (await readEntryVersion(site, key(ROOF))).id;
    const together = [{ entry: key(ANA), expect: (await readEntryVersion(site, key(ANA))).id }, { entry: key(TOMAS), expect: "0".repeat(64) as VersionId }];
    const head = git("rev-parse", "HEAD");
    const refusal = { code: "invalid", message: "Only posts this one links to that aren't live yet can go live with it." };

    await expect(publishEntry(site, { entry: key(ROOF), expect: version, together })).rejects.toMatchObject(refusal);
    await expect(schedules.createEntry(site, { entry: ROOF, expect: version, together, scheduledAt: LATER })).rejects.toMatchObject(refusal);
    expect(git("rev-parse", "HEAD")).toBe(head);
  });

  it("names the post sent along when it changed after it was read", async () => {
    const { home, site, git, write } = await makeSite();

    write(ROOF, byAna("With Ana."));
    write(IMAGE, Buffer.from("a png, more or less"));
    write(ANA, ana("Ana writes about barns."));
    write(PHOTO, Buffer.from("another png"));
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });
    const version = (await readEntryVersion(site, key(ROOF))).id;
    const together = [{ entry: key(ANA), expect: (await readEntryVersion(site, key(ANA))).id }];
    const head = git("rev-parse", "HEAD");
    const refusal = { code: "conflict", message: "“Ana Ruiz”, which goes live with this post, changed while you were looking at it. Look at the post again, then publish." };

    write(ANA, ana("Ana writes about barns and kilns."));
    await expect(publishEntry(site, { entry: key(ROOF), expect: version, together })).rejects.toMatchObject(refusal);
    await expect(schedules.createEntry(site, { entry: ROOF, expect: version, together, scheduledAt: LATER })).rejects.toMatchObject(refusal);
    expect(git("rev-parse", "HEAD")).toBe(head);
  });

  it("names the post sent along when a new image it uses is in a scheduled release", async () => {
    const { home, site, git, write } = await makeSite();

    write(ROOF, byAna("With Ana."));
    write(IMAGE, Buffer.from("a png, more or less"));
    write(ANA, ana("Ana writes about barns."));
    write(PHOTO, Buffer.from("another png"));
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });

    await schedules.create(site, { paths: [PHOTO], scheduledAt: LATER, timezone: "Europe/London" });
    const version = (await readEntryVersion(site, key(ROOF))).id;
    const together = [{ entry: key(ANA), expect: (await readEntryVersion(site, key(ANA))).id }];
    const head = git("rev-parse", "HEAD");

    await expect(publishEntry(site, { entry: key(ROOF), expect: version, together })).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringMatching(/^“Ana Ruiz” uses ana-ruiz\.png, which is scheduled to go live .+, so nothing was published\. Use Publish now on the scheduled release, or unschedule it first\.$/),
    });
    await expect(schedules.createEntry(site, { entry: ROOF, expect: version, together, scheduledAt: LATER })).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringMatching(/^“Ana Ruiz” uses ana-ruiz\.png, which is already in a release scheduled for .+\. Unschedule that release first, or publish it now\.$/),
    });
    expect(git("rev-parse", "HEAD")).toBe(head);
  });
});

describe("deleting an entry while scheduled releases take its links away", () => {
  it("refuses while live posts link to it until their scheduled deletions go live, naming them and that time", async () => {
    const { root, home, site, git } = await makeSite();
    const schedules = createScheduleService({ home, now: () => new Date(DAY) });
    const tomas = "src/content/authors/tomas-reyes.md";

    for (const linker of ["src/content/blog/measured-survey.md", "src/content/blog/permitted-development.md"]) {
      rmSync(join(root, linker));
      await schedules.createEntry(site, { entry: linker, expect: (await readEntryVersion(site, key(linker))).id, scheduledAt: LATER, timezone: "Europe/London" });
    }
    const head = git("rev-parse", "HEAD");

    rmSync(join(root, tomas));
    await expect(publishEntry(site, { entry: key(tomas), expect: (await readEntryVersion(site, key(tomas))).id })).rejects.toMatchObject({
      code: "invalid",
      message: expect.stringMatching(/^It can't be deleted yet: “.+”, “.+” link to it on the live site until Wednesday, December 2 at 9:00\sAM GMT, when a scheduled release takes the link away\. Schedule this deletion for then or later\.$/),
    });
    expect(git("rev-parse", "HEAD")).toBe(head);
  });
});
