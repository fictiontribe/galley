#!/usr/bin/env node
// A rehearsal of the site's real preview on a hosted install: Ben Okafor
// (editor) arranges a page's sections in a headless Chromium, on the
// astro-starter's own dev server behind the editor, with the overlay the
// server injects into it. The server is started the way a program that embeds
// Galley starts it (scripts/rehearse/embedded-host.ts, through
// scripts/rehearse/embedded.mjs), so a step can pass it ServerOptions the
// command line can't. Cleo Martin (owner) signs in and runs first run over
// raw HTTP. The starter's installed packages are linked into the site, so the
// preview starts without installing. The page's hero is seeded with a `_key`
// and one other version of the section (`_variants`), written by hand.
//
//   GALLEY_PLAYWRIGHT_CORE=<a playwright-core package folder> npx tsx scripts/rehearse-personalization.mjs [--step <name>] [--keep]
//
// playwright-core comes from $GALLEY_PLAYWRIGHT_CORE, with the Chromium that
// package already has: this never downloads a browser. The web app must be
// built (pnpm --filter @galley/web build) after its latest changes.
//
// Setup always runs. Then every step in order, or those up to the one --step
// names: each goes on from where the one before left the page.
// A step fails on any console error, page error, failed request or answer of
// 400 or more in any frame of any page. Then the scratch folder is kept,
// with a screenshot of every open page, and its path is printed.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { embed, linkStarterModules, staleWebApp } from "./rehearse/embedded.mjs";
import { Failed, ROOT, check, createHarness, expectStatus, freePort, waitFor } from "./rehearse/hosted.mjs";

/**
 * @typedef {"ben"} Who
 * @typedef {{ name: string; email: string; role: "owner" | "editor" }} Person
 * @typedef {{ type: string; [key: string]: unknown }} Section
 * @typedef {{ who: Who; kind: "console error" | "page error" | "failed request" | "answer"; text: string }} Problem
 * @typedef {import("./rehearse/hosted.mjs").Browser} Browser
 * @typedef {{ origin: string; siteId: string; owner: Browser; page(who: Who): import("playwright-core").Page; sections(): Promise<Section[]>; previewReady(): Promise<number> }} Ctx  `owner` is Cleo, over raw HTTP.
 * @typedef {{ name: string; run(ctx: Ctx): Promise<string | void> }} Step  What `run` returns is said after the step's name.
 */

const OWNER_PASSWORD = "a long password for the owner";
const PEOPLE_PASSWORD = "a long password for the team";
/** @type {Record<"cleo" | "ben", Person>} */
const PEOPLE = {
  cleo: { name: "Cleo Martin", email: "cleo@example.com", role: "owner" },
  ben: { name: "Ben Okafor", email: "ben@example.com", role: "editor" },
};
const STARTER = "starters/astro-starter";
const PAGE = { file: "src/content/pages/about.md", url: "/about/" };
/** A cold Vite start, with nothing cached yet. */
const PREVIEW_MS = 180_000;
/** The page's hero, written by hand with a `_key` and one other version of the section. */
const HERO_KEY = "about-hero";
const VERSION_HEADING = "Welcome back to the studio.";
const KEYED_HERO = [
  "  - type: hero",
  `    _key: ${HERO_KEY}`,
  "    _variants:",
  "      - audience: returning",
  "        fields:",
  `          heading: ${VERSION_HEADING}`,
  '        writtenAgainst: "0000000000000000"',
].join("\n");

/** The seeded page with KEYED_HERO in place of its hero's first line. */
function withKeyedHero(text) {
  check(text.includes("\n  - type: hero\n"), `${PAGE.file} in ${STARTER} has no hero section to give a _key`);
  return text.replace("\n  - type: hero\n", `\n${KEYED_HERO}\n`);
}

/** The proposed frame's sections, as the page marks them: each one's type, in order. */
function frameTypes(page) {
  return page
    .frameLocator('iframe[name="galley-preview"]')
    .locator("[data-galley-block]")
    .evaluateAll((elements) => elements.map((element) => element.getAttribute("data-galley-block-type")));
}

/**
 * What `read` gives once `done` says so, read again until it does. A read that
 * fails is only not yet: the preview reloads itself after each save, and a
 * read of a page that is navigating fails ("Execution context was destroyed").
 * A failure says what was read last, and why the last read failed if it did.
 */
async function settles(read, done, what, ms) {
  let seen;
  let failed = null;

  await waitFor(
    async () => {
      try {
        seen = await read();
        failed = null;
      } catch (error) {
        failed = String(error?.message ?? error).split("\n")[0];
        return false;
      }
      return done(seen);
    },
    ms,
    what
  ).catch(() => undefined);
  return { seen, ok: failed === null && seen !== undefined && done(seen), failed };
}

/** The proposed frame, once it shows `types` in order; a failure says what it shows instead. */
async function frameShows(page, types, what) {
  const { seen = [], ok, failed } = await settles(() => frameTypes(page), (shown) => shown.join() === types.join(), what, 30_000);

  check(ok, `${what}: the preview shows ${seen.join(", ") || "no sections"}, expected ${types.join(", ")}${failed ? ` (the last read failed: ${failed})` : ""}`);
}

/** The form's section cards, as their keys name them: each one's type, in order. */
async function formTypes(page) {
  const keys = await page.getByRole("region", { name: "Form" }).locator('[data-path="sections"] .app-card__key').allTextContents();

  return keys.map((key) => key.split(" · ").pop());
}

/** The form's card for the section at `index`. */
function formCard(page, index) {
  return page.getByRole("region", { name: "Form" }).locator(`[data-path="sections.${index}"]`);
}

/** The file's sections, once `done` says so; a failure says what they are instead. */
async function sectionsOnceThey(sections, done, what) {
  const { seen = [], ok, failed } = await settles(sections, done, what, 15_000);

  check(ok, `${what}: the file's sections are ${JSON.stringify(seen.map((section) => [section.type, section._key ?? null]))}${failed ? ` (the last read failed: ${failed})` : ""}`);
  return seen;
}

/** @type {Step[]} */
const STEPS = [
  {
    name: "open-page",
    async run({ origin, siteId, page, previewReady }) {
      await page("ben").goto(`${origin}/sites/${siteId}/edit?path=${encodeURIComponent(PAGE.file)}`);
      const seconds = await previewReady();

      return `the preview was ready ${seconds} s after Ben opened ${PAGE.file}`;
    },
  },
  {
    name: "preview-loads",
    async run({ page, sections }) {
      const ben = page("ben");
      const types = (await sections()).map((section) => section.type);

      await frameShows(ben, types, "the page in the preview");
      const frame = ben.frame({ name: "galley-preview" });

      check(new URL(frame?.url() ?? "about:blank").pathname === PAGE.url, `the preview shows ${frame?.url()}, expected ${PAGE.url}`);
      return `${types.length} sections: ${types.join(", ")}`;
    },
  },
  {
    name: "section-keys-stay-out",
    async run({ siteId, owner, page, sections }) {
      const entry = `/api/sites/${siteId}/entry?path=${encodeURIComponent(PAGE.file)}`;
      // What Proof lists.
      const pending = async () => expectStatus(await owner.call("GET", `/api/sites/${siteId}/changes`), 200, "the pending changes").body.files;
      const before = await sections();
      const types = before.map((section) => section.type);
      const [hero] = before;

      check(hero._key === HERO_KEY && Array.isArray(hero._variants) && hero._variants.length === 1, `the hero reads back as ${JSON.stringify(hero)}`);
      const shown = await page("ben").frameLocator('iframe[name="galley-preview"]').locator("body").innerText();

      check(!shown.includes(VERSION_HEADING), "the preview shows the other version's heading");
      const opened = await pending();

      check(opened.length === 0, `opening a page with a keyed section left changes in ${opened.map((file) => file.path).join(", ")}`);
      // A whole copy of the hero, as anything that sends a section's every key might write it.
      expectStatus(await owner.call("PATCH", entry, { ops: [{ op: "insert", path: ["sections"], index: 1, value: hero }] }), 200, "inserting a copy of the hero");
      const copy = (await sections())[1];

      check(typeof copy._key === "string" && copy._key !== HERO_KEY, `the copy's _key is ${JSON.stringify(copy._key)}, and the hero's is ${HERO_KEY}`);
      check(JSON.stringify(copy._variants) === JSON.stringify(hero._variants), `the copy has _variants ${JSON.stringify(copy._variants)}`);
      await frameShows(page("ben"), [types[0], ...types], "the preview with the copy");
      const rows = (await pending()).flatMap((file) => file.fieldChanges ?? []);
      const said = rows.map((row) => `${row.kind} ${row.label}`).join("; ");

      check(rows.length === 1 && rows[0].kind === "added", `Proof reads the copy as: ${said}`);
      expectStatus(await owner.call("PATCH", entry, { ops: [{ op: "remove", path: ["sections"], index: 1 }] }), 200, "removing the copy");
      const left = await pending();

      check(left.length === 0, `removing the copy left changes in ${left.map((file) => file.path).join(", ")}`);
      // The next step starts from a settled preview.
      await frameShows(page("ben"), types, "the preview without the copy");
      return `the copy got _key ${copy._key}, and Proof read it as "${said}"`;
    },
  },
  {
    name: "arrange-maps-every-section",
    async run({ page, sections }) {
      const ben = page("ben");
      const count = (await sections()).length;
      const panel = ben.locator('aside[aria-label="Arrange"]');

      await ben.getByRole("radiogroup", { name: "On the page" }).getByRole("radio", { name: "Arrange" }).click();
      await panel.getByRole("region", { name: "Add a section" }).waitFor({ timeout: 30_000 });
      const busy = await panel.locator('.builder-panel__status[aria-busy="true"]').count();
      const said = await panel.locator(".builder-panel__count").textContent();

      check(busy === 0, "the Arrange panel is still finding the sections");
      check(said === `${count} sections`, `the Arrange panel says "${said}", expected ${count} sections`);
      return said;
    },
  },
  {
    name: "move-keeps-order",
    async run({ page, sections }) {
      const ben = page("ben");
      const before = await sections();
      const swapped = [before[1], before[0], ...before.slice(2)];
      const frame = ben.frameLocator('iframe[name="galley-preview"]');
      const panel = ben.locator('aside[aria-label="Arrange"]');

      await frame.locator("[data-galley-block]").first().click();
      await panel.getByText(`Selected · 1 of ${before.length}`).waitFor({ timeout: 10_000 });
      await frame.locator("[data-galley-arrange]").getByRole("button", { name: "Move down" }).click();
      let after = before;

      await waitFor(async () => JSON.stringify((after = await sections())) !== JSON.stringify(before), 15_000, "the move reaching the page's file").catch(() => undefined);
      check(JSON.stringify(after) === JSON.stringify(swapped), `after Move down the file's sections are ${after.map((section) => section.type).join(", ")}, expected ${swapped.map((section) => section.type).join(", ")}`);
      // The preview reloads itself after the save. Reloading Ben's page before it settles would cancel that load.
      await frameShows(ben, swapped.map((section) => section.type), "the preview after the move");
      await ben.reload();
      await frameShows(ben, swapped.map((section) => section.type), "the reloaded page");
      return `${before[0].type} below ${before[1].type}, in the file, the live preview and the reloaded page`;
    },
  },
  {
    name: "form-hides-section-keys",
    async run({ page, sections }) {
      const ben = page("ben");
      const at = (await sections()).findIndex((section) => section._key === HERO_KEY);
      const card = formCard(ben, at);

      await card.getByRole("button", { name: /, section \d+ of \d+\./, expanded: false }).click();
      await card.locator(`[data-path="sections.${at}.heading"]`).waitFor({ timeout: 10_000 });
      const others = await card.getByRole("button", { name: /^Other fields/ }).allInnerTexts();
      const keyed = await card.locator(`[data-path="sections.${at}._key"], [data-path="sections.${at}._variants"]`).count();
      const values = await card.locator("input, textarea").evaluateAll((controls) => controls.map((control) => control.value));

      check(others.length === 0, `the hero's card has a row "${others.join(" ").replace(/\s+/g, " ")}"`);
      check(keyed === 0, `the hero's card has ${keyed} controls for _key or _variants`);
      check(!values.includes(HERO_KEY) && !values.includes(VERSION_HEADING), `the hero's card has a control holding ${values.includes(HERO_KEY) ? HERO_KEY : VERSION_HEADING}`);
      return `the hero's card shows ${values.length} controls, none for _key or _variants, and no Other fields`;
    },
  },
  {
    name: "duplicate-gives-own-key",
    async run({ siteId, page, sections }) {
      const ben = page("ben");
      const before = await sections();
      const at = before.findIndex((section) => section._key === HERO_KEY);
      const hero = before[at];
      const panel = ben.locator('aside[aria-label="Arrange"]');
      const frame = ben.frameLocator('iframe[name="galley-preview"]');
      const duplicateInForm = async () => {
        await formCard(ben, at).getByRole("button", { name: "More for Hero" }).click();
        await ben.getByRole("menu", { name: "Hero options" }).getByRole("menuitem", { name: "Duplicate" }).click();
      };

      // The engine re-keys a copy that repeats a _key. Only what the editor sends shows that it gave the copy its own.
      const edit = ben.waitForRequest((request) => request.method() === "PATCH" && new URL(request.url()).pathname === `/api/sites/${siteId}/entry`, { timeout: 10_000 });

      await duplicateInForm();
      const sent = (await edit).postDataJSON().ops.find((op) => op.op === "insert")?.value;

      check(typeof sent?._key === "string" && sent._key !== HERO_KEY, `the editor sent the copy with _key ${JSON.stringify(sent?._key)}`);
      const copied = await sectionsOnceThey(sections, (now) => now.length === before.length + 1, "the form's copy reaching the file");

      check(copied[at]._key === HERO_KEY && typeof copied[at + 1]._key === "string" && copied[at + 1]._key !== HERO_KEY, `after Duplicate the hero's _key is ${copied[at]._key} and the copy's is ${copied[at + 1]._key}`);
      await ben.getByRole("region", { name: "Notifications" }).getByRole("button", { name: "Undo" }).click();
      const undone = await sectionsOnceThey(sections, (now) => JSON.stringify(now) === JSON.stringify(before), "Undo putting the file back");

      check(undone[at]._key === HERO_KEY, `after Undo the hero's _key is ${undone[at]._key}`);
      await frameShows(ben, before.map((section) => section.type), "the preview after Undo");
      await duplicateInForm();
      const once = await sectionsOnceThey(sections, (now) => now.length === before.length + 1, "the second copy reaching the file");
      const types = once.map((section) => section.type);

      await frameShows(ben, types, "the preview with the copy");
      await frame.locator("[data-galley-block]").nth(at).click();
      await panel.getByText(`Selected · ${at + 1} of ${types.length}`).waitFor({ timeout: 10_000 });
      await frame.locator("[data-galley-arrange]").getByRole("button", { name: "Duplicate" }).click();
      const twice = await sectionsOnceThey(sections, (now) => now.length === before.length + 2, "Arrange's copy reaching the file");

      // The preview reloads itself after the save. Reloading Ben's page before it settles would cancel that load.
      await frameShows(ben, twice.map((section) => section.type), "the preview with both copies");
      await ben.reload();
      const after = await sections();
      const heroes = after.filter((section) => section.type === hero.type);
      const keys = heroes.map((section) => section._key);
      const copies = heroes.filter((section) => section._key !== HERO_KEY);

      check(heroes.length === 3 && new Set(keys).size === 3 && keys.includes(HERO_KEY), `the file holds ${heroes.length} hero sections with _keys ${keys.join(", ")}`);
      check(copies.every((copy) => JSON.stringify(copy._variants) === JSON.stringify(hero._variants)), `the copies have _variants ${copies.map((copy) => JSON.stringify(copy._variants)).join(" and ")}`);
      await frameShows(ben, after.map((section) => section.type), "the reloaded preview");
      const form = await settles(() => formTypes(ben), (shown) => shown.join() === after.map((section) => section.type).join(), "the reloaded form", 10_000);

      check(form.ok, `the form shows ${form.seen?.join(", ") ?? "no sections"}, and the file holds ${after.map((section) => section.type).join(", ")}${form.failed ? ` (the last read failed: ${form.failed})` : ""}`);
      return `Undo took the first copy away, the hero kept ${HERO_KEY}, and the copies got ${copies.map((copy) => copy._key).join(" and ")}`;
    },
  },
  {
    name: "add-section-has-no-keys",
    async run({ page, sections }) {
      const ben = page("ben");
      const before = await sections();
      const form = ben.getByRole("region", { name: "Form" });

      await form.getByRole("button", { name: "Add section", exact: true }).click();
      await ben.getByRole("dialog", { name: "Add a section" }).locator('[role="option"][data-block-type="hero"]').click();
      await sectionsOnceThey(sections, (now) => now.length === before.length + 1, "the new section reaching the file");
      await frameShows(ben, [...before.map((section) => section.type), "hero"], "the preview with the new section");
      await ben.reload();
      const added = (await sections()).at(-1);

      check(added.type === "hero" && !("_key" in added) && !("_variants" in added), `the new section reads back as ${JSON.stringify(added)}`);
      await frameShows(ben, [...before.map((section) => section.type), "hero"], "the reloaded preview");
      return `the new hero, added beside three with a _key, holds only ${Object.keys(added).join(" and ")}`;
    },
  },
];

const { values } = parseArgs({ options: { step: { type: "string" }, keep: { type: "boolean", default: false } } });
const last = values.step === undefined ? STEPS.length - 1 : STEPS.findIndex((step) => step.name === values.step);

if (last === -1) quit(`No step is called ${values.step}. The steps are ${STEPS.map((step) => step.name).join(", ")}.`);
const playwright = loadPlaywright();
const stale = staleWebApp();
if (stale) quit(stale);
// Chromium sends every *.localhost name to this computer by itself, so cms.localhost and the preview's names need no resolver rule.
const chromium = await playwright.chromium.launch().catch((error) => quit(`Chromium didn't start from the playwright-core in GALLEY_PLAYWRIGHT_CORE, and this never downloads one. ${String(error?.message).split("\n")[0]}`));
const harness = await createHarness({ scratch: realpathSync(mkdtempSync(join(tmpdir(), "rehearse-personalization-"))), keep: values.keep ? "always" : "on-failure" });
process.stdout.write("The server here is scripts/rehearse/embedded-host.ts, from source: a bundle in packages/cli/dist isn't used.\n");
/** @type {Partial<Record<Who, import("playwright-core").Page>>} */
const pages = {};
/** @type {Problem[]} Everything that went wrong in any page since the last step ended. */
const problems = [];

await harness.run(async () => {
  try {
    /** @type {Ctx | undefined} */
    let ctx;

    await guarded({
      name: "setup",
      async run() {
        ctx = await setup();
      },
    });
    for (const step of STEPS.slice(0, last + 1)) await guarded(step, ctx);
  } finally {
    await chromium.close();
  }
});

/** @returns {never} */
function quit(sentence) {
  process.stderr.write(`${sentence}\n`);
  process.exit(1);
}

function loadPlaywright() {
  try {
    const loaded = createRequire(import.meta.url)(process.env.GALLEY_PLAYWRIGHT_CORE ?? "");

    if (loaded?.chromium) return loaded;
  } catch {
    // Missing, or not a package: the same sentence either way.
  }
  return quit("Set GALLEY_PLAYWRIGHT_CORE to the folder of a playwright-core package that has its Chromium installed.");
}

/** The server, the site with the starter's packages, Ben, and his signed-in page. */
async function setup() {
  const tracked = harness.git(["ls-files", "-z", STARTER], ROOT).split("\0").filter(Boolean);
  const files = Object.fromEntries(tracked.map((path) => [path.slice(STARTER.length + 1), readFileSync(join(ROOT, path))]));

  files[PAGE.file] = withKeyedHero(String(files[PAGE.file]));
  const bare = harness.siteRepository(files);
  const home = join(harness.scratch, "install");
  const port = await freePort();
  const origin = `http://cms.localhost:${port}`;
  const server = await embed(harness, home, {
    program: join(ROOT, "scripts/rehearse/embedded-host.ts"),
    port,
    env: {
      GALLEY_PUBLIC_URL: origin,
      GALLEY_PREVIEW_URL: `http://preview.cms.localhost:${port}`,
      GALLEY_LIVE_VIEW_URL: `http://live.cms.localhost:${port}`,
      GALLEY_PASSWORD: OWNER_PASSWORD,
      GALLEY_OWNER_NAME: PEOPLE.cleo.name,
      GALLEY_OWNER_EMAIL: PEOPLE.cleo.email,
      // The starter's packages are linked in, so nothing installs: if something does, it fails at once instead of downloading.
      npm_config_offline: "true",
      ASTRO_TELEMETRY_DISABLED: "1",
    },
  });
  const cleo = harness.browser(server, PEOPLE.cleo.name);

  expectStatus(await cleo.call("POST", "/api/auth/login", { email: PEOPLE.cleo.email, password: OWNER_PASSWORD }), 200, "Cleo signing in");
  await harness.firstRun(cleo, bare);
  linkStarterModules(home, STARTER);
  const { code } = await harness.invite(cleo, PEOPLE.ben.email, PEOPLE.ben.role);
  await harness.accept(server, { code, ...PEOPLE.ben, invitedBy: PEOPLE.cleo.name, password: PEOPLE_PASSWORD });
  const siteId = expectStatus(await cleo.call("GET", "/api/meta"), 200, "Cleo's meta").body.install.siteId;
  // Wide enough that the preview gives the Arrange panel a column of its own.
  const context = await chromium.newContext({ viewport: { width: 1600, height: 1000 }, extraHTTPHeaders: { "x-forwarded-for": "198.51.100.1" } });
  const page = await context.newPage();

  watch(page, "ben");
  pages.ben = page;
  // The session cookie is the editor's hostname's own (SameSite=Strict), so Ben signs in from a page there.
  await page.goto(`${origin}/api/meta`);
  const status = await page.evaluate(
    async (body) => (await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).status,
    { email: PEOPLE.ben.email, password: PEOPLE_PASSWORD }
  );
  check(status === 200, `${PEOPLE.ben.name} signing in in the browser: ${status}`);
  return {
    origin,
    siteId,
    owner: cleo,
    page: (who) => pages[who],
    async sections() {
      const entry = expectStatus(await cleo.call("GET", `/api/sites/${siteId}/entry?path=${encodeURIComponent(PAGE.file)}`), 200, `reading ${PAGE.file}`);

      return entry.body.data.sections;
    },
    async previewReady() {
      const started = Date.now();

      for (;;) {
        const { body: preview } = expectStatus(await cleo.call("GET", `/api/sites/${siteId}/preview`), 200, "the preview's state");

        if (preview.state === "ready") return Math.round((Date.now() - started) / 1000);
        check(preview.state !== "error", `the preview stopped with an error: ${preview.detail ?? "it gave no reason"}\n${preview.log.slice(-15).join("\n")}`);
        check(Date.now() - started < PREVIEW_MS, `the preview wasn't ready within ${PREVIEW_MS / 1000} s: it is ${preview.state}${preview.detail ? ` (${preview.detail})` : ""}`);
        await new Promise((later) => setTimeout(later, 1000));
      }
    },
  };
}

/** @param {import("playwright-core").Page} page @param {Who} who */
function watch(page, who) {
  page.on("console", (message) => {
    if (message.type() === "error") problems.push({ who, kind: "console error", text: message.text() });
  });
  page.on("pageerror", (error) => problems.push({ who, kind: "page error", text: error.message }));
  page.on("requestfailed", (request) => {
    const error = request.failure()?.errorText ?? "";

    // The browser cancels a page that is still loading when a newer one replaces it. The server did nothing wrong.
    if (request.isNavigationRequest() && error === "net::ERR_ABORTED") return;
    problems.push({ who, kind: "failed request", text: `${request.method()} ${request.url()} ${error}` });
  });
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push({ who, kind: "answer", text: `${response.request().method()} ${response.url()} ${response.status()}` });
  });
}

/** A step under watch: what it checks, then nothing wrong in any frame of any page. A failure keeps a screenshot of every page. */
async function guarded(step, ctx) {
  await harness.step(step.name, async () => {
    try {
      const said = await step.run(ctx);
      const wrong = problems.splice(0);
      check(wrong.length === 0, `in the pages:\n${wrong.map((problem) => `  ${problem.who}, ${problem.kind}: ${problem.text}`).join("\n")}`);
      return said;
    } catch (error) {
      const shots = join(harness.scratch, "screenshots");
      const open = Object.entries(pages);

      mkdirSync(shots, { recursive: true });
      for (const [who, page] of open) await page.screenshot({ path: join(shots, `${step.name}-${who}.png`), fullPage: true }).catch(() => undefined);
      throw new Failed(`${step.name}: ${error instanceof Failed ? error.message : (error?.stack ?? String(error))}${open.length ? `\nScreenshots: ${shots}` : ""}`);
    }
  });
}
