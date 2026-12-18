#!/usr/bin/env node
// A rehearsal of the site's real preview on a hosted install: Ben Okafor
// (editor) arranges a page's sections in a headless Chromium, on a starter's
// own dev server behind the editor (astro-starter, or the one --starter
// names), with the overlay the server injects into it. The server is started
// the way a program that embeds Galley starts it
// (scripts/rehearse/embedded-host.ts, through scripts/rehearse/embedded.mjs),
// so a step can pass it ServerOptions the command line can't. Cleo Martin (owner) signs in and runs first run over
// raw HTTP. The starter's installed packages are linked into the site, so the
// preview starts without installing. The section that opens the page (the
// keyed section) is seeded with a `_key` and one other version of the section
// (`_variants`), written by hand, with the `writtenAgainst` packages/core
// computes for it. The starter renders versions on its own, the way docs
// "Personalized sections" says, so only the page's content is seeded.
//
//   GALLEY_PLAYWRIGHT_CORE=<a playwright-core package folder> npx tsx scripts/rehearse-personalization.mjs [--starter <name>] [--step <name>] [--keep]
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
import { tsImport } from "tsx/esm/api";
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
/**
 * The starters this can open, by --starter: the page Ben opens, and the
 * section that opens it, which is written by hand with a `_key` and one other
 * version of the section. `label` is what the editor calls its type.
 * @type {Record<string, { page: { file: string; url: string }; keyed: { type: string; label: string; key: string } }>}
 */
const STARTERS = {
  "astro-starter": { page: { file: "src/content/pages/about.md", url: "/about/" }, keyed: { type: "hero", label: "Hero", key: "about-hero" } },
  "astro-editorial": { page: { file: "src/content/pages/index.md", url: "/" }, keyed: { type: "campaign-hero", label: "Campaign hero", key: "home-hero" } },
  "astro-storefront": { page: { file: "src/content/pages/index.md", url: "/" }, keyed: { type: "campaign-hero", label: "Campaign hero", key: "home-hero" } },
};
const { values } = parseArgs({ options: { starter: { type: "string", default: "astro-starter" }, step: { type: "string" }, keep: { type: "boolean", default: false } } });
const NAME = values.starter;
if (!Object.hasOwn(STARTERS, NAME)) quit(`There's no starter called ${NAME} here. The starters are ${Object.keys(STARTERS).join(", ")}.`);
const STARTER = `starters/${NAME}`;
const { page: PAGE, keyed: KEYED } = STARTERS[NAME];
/** A cold Vite start, with nothing cached yet. */
const PREVIEW_MS = 180_000;
const VERSION_HEADING = "Welcome back to the studio.";
/** What the form says on a section's card once it has one version too many. */
const TOO_MANY = "has 6 other versions. A section can have at most 5.";
/** How the warning for a version whose section changed under it starts. */
const STALE = "Original changed, check this.";

/** @type {typeof import("../packages/core/src/personalization/hash.ts")} */
const { overriddenPaths, sectionHash } = await tsImport("../packages/core/src/personalization/hash.ts", import.meta.url);
/** @type {typeof import("../packages/core/src/content/document/parse.ts")} */
const { parseDocument } = await tsImport("../packages/core/src/content/document/parse.ts", import.meta.url);

/** A version of `section` for `audience` that changes `fields`, written against the section as it is. */
function versionOf(section, audience, fields) {
  const version = { audience, fields, writtenAgainst: "" };

  return { ...version, writtenAgainst: sectionHash(section, overriddenPaths(version)) };
}

/** The seeded page, its first section given a `_key` and a version written against the section as the starter has it. */
function withKeyedSection(text) {
  const [first] = parseDocument(text, "markdown").data.sections;
  const line = `\n  - type: ${KEYED.type}\n`;

  // Steps rely on the keyed section being the first, and the first of its type.
  check(first?.type === KEYED.type && text.includes(line), `${PAGE.file} in ${STARTER} doesn't open with a ${KEYED.type} section to give a _key`);
  const { writtenAgainst } = versionOf(first, "returning", { heading: VERSION_HEADING });
  const keyed = [
    `  - type: ${KEYED.type}`,
    `    _key: ${KEYED.key}`,
    "    _variants:",
    "      - audience: returning",
    "        fields:",
    `          heading: ${VERSION_HEADING}`,
    // Quoted, so a hash of only digits stays text.
    `        writtenAgainst: "${writtenAgainst}"`,
  ].join("\n");

  return text.replace(line, `\n${keyed}\n`);
}

/** Where each section of the preview's page is, in the page's own coordinates, once fonts and pictures stop moving them. */
async function sectionBoxes(page) {
  const frame = page.frameLocator('iframe[name="galley-preview"]');
  const measure = () =>
    frame.locator("[data-galley-block]").evaluateAll(async (elements) => {
      await document.fonts.ready;
      return elements.map((element) => {
        const box = element.getBoundingClientRect();

        return `${element.getAttribute("data-galley-block")} ${Math.round(box.left)},${Math.round(box.top + window.scrollY)} ${Math.round(box.width)}x${Math.round(box.height)}`;
      });
    });
  let last = [];
  let boxes = await measure();

  await waitFor(
    async () => {
      [last, boxes] = [boxes, await new Promise((later) => setTimeout(later, 500)).then(measure)];
      return boxes.join() === last.join();
    },
    15_000,
    "the sections settling",
  );
  return boxes;
}

/** How many sets of other versions the preview's page holds, once it holds `count`. */
async function versionSets(page, count, what) {
  const sets = page.frameLocator('iframe[name="galley-preview"]').locator("template[data-galley-variants-of]");
  let found = -1;

  await waitFor(async () => (found = await sets.count()) === count, 30_000, what).catch(() => undefined);
  check(found === count, `${what}: the page has ${found} sets of other versions, expected ${count}`);
}

/** The keyed section in the file's sections, and its place. */
async function keyedSection(sections) {
  const all = await sections();
  const index = all.findIndex((section) => section._key === KEYED.key);

  check(index !== -1, `no section of ${PAGE.file} has the _key ${KEYED.key}: ${all.map((section) => section.type).join(", ")}`);
  return { all, index, keyed: all[index] };
}

/** A section's card in Ben's form, folded. */
async function foldedCard(page, index) {
  const card = page.locator(`.app-form .app-card[data-path="sections.${index}"]`);
  const toggle = card.locator(".app-card__toggle");

  if ((await toggle.getAttribute("aria-expanded", { timeout: 10_000 })) === "true") await toggle.click();
  check((await toggle.getAttribute("aria-expanded")) === "false", `the card of section ${index + 1} in the form didn't fold`);
  return card;
}

/** The first line of `locator`'s text that has `words` in it, once there is one; a failure says what it shows instead. */
async function lineWith(locator, words, what) {
  let text = "";

  await waitFor(async () => (text = await locator.innerText().catch(() => "")).includes(words), 20_000, what).catch(() => undefined);
  const line = text.split("\n").find((candidate) => candidate.includes(words));
  const shown = text.replace(/\s+/g, " ").trim();

  check(line !== undefined, `${what}: it shows "${shown.length > 300 ? `${shown.slice(0, 300)}…` : shown}"`);
  return line.trim();
}

/** Until `locator`'s text no longer has `words` in it; a failure says what it still shows. */
async function goneFrom(locator, words, what) {
  let text = "";

  await waitFor(async () => !(text = await locator.innerText().catch(() => words)).includes(words), 20_000, what).catch(() => undefined);
  check(!text.includes(words), `${what}: it still shows "${text.split("\n").find((line) => line.includes(words))?.trim()}"`);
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

/**
 * The proposed frame, once Arrange takes a click there: its layer is on, it
 * has marked `count` sections, and it isn't updating the page. After a save
 * the reloaded page shows the change before Arrange is ready on it. Until the
 * overlay's script has run there is no layer to take a click, and then the
 * overlay ignores a click until it has matched the new page to the entry
 * (arrange.ts, usable()). Waiting for the sections alone loses the click.
 */
async function arrangeTakesClicks(page, count, what) {
  const { seen, ok, failed } = await settles(
    () =>
      page
        .frameLocator('iframe[name="galley-preview"]')
        .locator("html")
        .evaluate((root) => {
          const layer = root.querySelector(":scope > [data-galley-arrange]");

          // The note says "Updating the page…" (arrange.ts, paint()).
          return { on: Boolean(layer && !layer.hidden), updating: Boolean(layer?.shadowRoot?.querySelector(".note:not([hidden])")), marked: root.querySelectorAll("[data-galley-arrange-root]").length };
        }),
    (state) => state.on && !state.updating && state.marked === count,
    what,
    30_000
  );

  check(ok, `${what}: Arrange is ${seen?.on ? "on" : "off"}, ${seen?.updating ? "updating the page" : "not updating"}, with ${seen?.marked ?? 0} of ${count} sections marked${failed ? ` (the last read failed: ${failed})` : ""}`);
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
    name: "seeded-version-is-current",
    async run({ siteId, owner, page, sections }) {
      const { index, keyed } = await keyedSection(sections);
      const entry = expectStatus(await owner.call("GET", `/api/sites/${siteId}/entry?path=${encodeURIComponent(PAGE.file)}`), 200, `reading ${PAGE.file}`).body;
      const found = entry.issues.filter((issue) => issue.code.startsWith("variant-"));
      const [version] = keyed._variants;

      check(found.length === 0, `the seeded page has ${found.map((issue) => `${issue.code}: ${issue.message}`).join("; ")}`);
      await goneFrom(page("ben").locator(".app-form"), STALE, "the form at the start");
      await goneFrom(await foldedCard(page("ben"), index), "other versions", "the keyed section's card at the start");
      return `the "${version.audience}" version was written against ${version.writtenAgainst}, and nothing about it is flagged`;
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
      const [keyed] = before;

      check(keyed._key === KEYED.key && Array.isArray(keyed._variants) && keyed._variants.length === 1, `the keyed section reads back as ${JSON.stringify(keyed)}`);
      const shown = await page("ben").frameLocator('iframe[name="galley-preview"]').locator("body").innerText();

      check(!shown.includes(VERSION_HEADING), "the preview shows the other version's heading");
      const opened = await pending();

      check(opened.length === 0, `opening a page with a keyed section left changes in ${opened.map((file) => file.path).join(", ")}`);
      // A whole copy of the keyed section, as anything that sends a section's every key might write it.
      expectStatus(await owner.call("PATCH", entry, { ops: [{ op: "insert", path: ["sections"], index: 1, value: keyed }] }), 200, "inserting a copy of the keyed section");
      const copy = (await sections())[1];

      check(typeof copy._key === "string" && copy._key !== KEYED.key, `the copy's _key is ${JSON.stringify(copy._key)}, and the keyed section's is ${KEYED.key}`);
      check(JSON.stringify(copy._variants) === JSON.stringify(keyed._variants), `the copy has _variants ${JSON.stringify(copy._variants)}`);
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
    name: "only-the-default-shows",
    async run({ page }) {
      const frame = page("ben").frameLocator('iframe[name="galley-preview"]');

      await versionSets(page("ben"), 1, "the preview of the page");
      const shown = await frame.locator("body").innerText();

      check(!shown.includes(VERSION_HEADING), `the preview shows the "returning" version's heading "${VERSION_HEADING}"`);
      return `the keyed section's version is in the page, and the preview shows only the keyed section`;
    },
  },
  {
    name: "section-root-is-the-default",
    async run({ page, sections }) {
      const frame = page("ben").frame({ name: "galley-preview" });
      const { index } = await keyedSection(sections);
      const found = await frame.evaluate((key) => ({
        roots: [...document.querySelectorAll("[data-galley-block]")].map((element) => [element.getAttribute("data-galley-block"), element.getAttribute("data-galley-section")]),
        matching: document.querySelectorAll(`[data-galley-section="${key}"]`).length,
      }), KEYED.key);
      const unmarked = found.roots.filter(([, key]) => key === null).map(([block]) => block);
      const keyed = found.roots.filter(([, key]) => key);

      check(unmarked.length === 0, `section roots without data-galley-section: ${unmarked.join(", ")}`);
      check(found.matching === 1, `document.querySelectorAll('[data-galley-section="${KEYED.key}"]') finds ${found.matching} elements, expected the keyed section's root alone`);
      check(keyed.length === 1 && keyed[0][0] === `sections.${index}` && keyed[0][1] === KEYED.key, `the section roots with a key are ${JSON.stringify(keyed)}, expected only the keyed section at sections.${index}`);
      return `the keyed section's root at sections.${index} carries ${KEYED.key}, and the other ${found.roots.length - 1} section roots an empty key`;
    },
  },
  {
    name: "version-root-matches",
    async run({ page }) {
      const frame = page("ben").frame({ name: "galley-preview" });
      const found = await frame.evaluate((key) => {
        const root = document.querySelector(`[data-galley-section="${key}"]`);
        const set = document.querySelector(`template[data-galley-variants-of="${key}"]`);
        const inner = set?.content.querySelector('template[data-galley-variant="returning"]');
        const first = inner?.content.firstElementChild;
        const marks = (element) => ["data-galley-block", "data-galley-block-type", "data-galley-section"].map((name) => element?.getAttribute(name)).join(" ");

        return { root: marks(root), version: marks(first), tag: first?.tagName ?? "nothing", next: root?.nextElementSibling === set, text: first?.textContent ?? "" };
      }, KEYED.key);

      check(found.next, "the keyed section's versions aren't directly after the keyed section");
      check(found.tag === "SECTION" && found.version === found.root, `the "returning" version's first element is ${found.tag} with ${found.version}, expected a SECTION with the keyed section's ${found.root}`);
      check(found.text.includes(VERSION_HEADING), `the "returning" version doesn't hold its heading "${VERSION_HEADING}"`);
      return `the "returning" version's root is a section with ${found.root}`;
    },
  },
  {
    name: "click-to-edit-default-heading",
    async run({ siteId, owner, page, sections }) {
      const ben = page("ben");
      const { index, keyed } = await keyedSection(sections);
      const root = ben.frameLocator('iframe[name="galley-preview"]').locator(`[data-galley-section="${KEYED.key}"]`);
      // The heading, and the keyed section's text, which the "returning" version repeats word for word in its template.
      const targets = [
        ["heading", root.locator("h1, h2").first()],
        ["text", root.locator("p").filter({ hasText: String(keyed.text).slice(0, 40) }).first()],
      ];
      const resolvedFor = (field) => `${PAGE.file} ${JSON.stringify(["sections", index, field])}`;
      const popover = ben.getByRole("dialog", { name: "Edit on the page" });
      const said = [];

      await ben.getByRole("radiogroup", { name: "On the page" }).getByRole("radio", { name: "Click to edit" }).click();
      for (const [field, target] of targets) {
        const answer = ben.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname === `/api/sites/${siteId}/resolve`, { timeout: 30_000 });

        // Near the corner, off the heading's emphasis: the click names the whole element.
        await target.click({ position: { x: 4, y: 4 } });
        const result = await (await answer).json();
        const places = (result.matches ?? []).map((match) => `${match.path} ${JSON.stringify(match.location?.field ?? match.location?.kind)}`);

        check(result.status === "unique" && places.join() === resolvedFor(field), `clicking the keyed section's ${field} resolved ${result.status} to ${places.join("; ") || "nothing"}${result.reason ? ` (${result.reason})` : ""}, expected ${resolvedFor(field)}`);
        // Text the page shows as stored is edited in place; text with marks the page doesn't show, in the popover.
        const open = async () => (await popover.count()) + (await root.locator("[contenteditable]").count());

        await waitFor(async () => (await open()) > 0, 10_000, `the edit opening on the keyed section's ${field}`);
        const how = (await popover.count()) > 0 ? "in the popover" : "in place";

        await ben.keyboard.press("Escape");
        await waitFor(async () => (await open()) === 0, 10_000, `the edit on the keyed section's ${field} closing`);
        said.push(`${field} to ${places[0]}, edited ${how}`);
      }
      const left = expectStatus(await owner.call("GET", `/api/sites/${siteId}/changes`), 200, "the pending changes").body.files;

      check(left.length === 0, `clicking the keyed section left changes in ${left.map((file) => file.path).join(", ")}`);
      return `the keyed section's ${said.join("; its ")}`;
    },
  },
  {
    name: "boxes-match-without-versions",
    async run({ siteId, owner, page, sections }) {
      const ben = page("ben");
      const entry = `/api/sites/${siteId}/entry?path=${encodeURIComponent(PAGE.file)}`;
      const { index, keyed } = await keyedSection(sections);
      const withVersions = await sectionBoxes(ben);

      expectStatus(await owner.call("PATCH", entry, { ops: [{ op: "unset", path: ["sections", index, "_variants"] }] }), 200, "taking the keyed section's versions off");
      await versionSets(ben, 0, "the preview without the keyed section's versions");
      const without = await sectionBoxes(ben);
      const moved = withVersions.filter((box, at) => box !== without[at]);

      check(withVersions.length === without.length && moved.length === 0, `the sections moved when the keyed section's versions went: with them ${moved.join("; ")}, without them ${without.filter((box) => !withVersions.includes(box)).join("; ")}`);
      expectStatus(await owner.call("PATCH", entry, { ops: [{ op: "set", path: ["sections", index, "_variants"], value: keyed._variants }] }), 200, "putting the keyed section's versions back");
      await versionSets(ben, 1, "the preview with the keyed section's versions back");
      return `${withVersions.length} sections in the same place with and without the keyed section's versions`;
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

      await arrangeTakesClicks(ben, before.length, "the page before the click");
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
    name: "sixth-version-on-folded-card",
    async run({ siteId, owner, page, sections }) {
      const ben = page("ben");
      const entry = `/api/sites/${siteId}/entry?path=${encodeURIComponent(PAGE.file)}`;
      const { all, index, keyed } = await keyedSection(sections);
      const types = all.map((section) => section.type);
      const more = ["partners", "press", "students", "neighbours", "builders"].map((audience) => versionOf(keyed, audience, { heading: `${keyed.heading} For ${audience}.` }));
      const card = await foldedCard(ben, index);

      // Five more versions, each valid on its own: only the count is wrong.
      expectStatus(await owner.call("PATCH", entry, { ops: [{ op: "set", path: ["sections", index, "_variants"], value: [...keyed._variants, ...more] }] }), 200, "giving the keyed section a sixth version");
      const said = await lineWith(card, TOO_MANY, "the keyed section's folded card with six versions");

      check((await card.locator(".app-card__toggle").getAttribute("aria-expanded")) === "false", "the keyed section's card opened by itself");
      expectStatus(await owner.call("PATCH", entry, { ops: [{ op: "set", path: ["sections", index, "_variants"], value: keyed._variants }] }), 200, "taking the five versions off again");
      await goneFrom(card, TOO_MANY, "the keyed section's folded card with one version");
      await frameShows(ben, types, "the preview with the keyed section's one version");
      return `the folded card said "${said}", and nothing once the keyed section was back to one version`;
    },
  },
  {
    name: "edited-heading-marks-its-version",
    async run({ siteId, owner, page, sections }) {
      const ben = page("ben");
      const { all, index, keyed } = await keyedSection(sections);
      const [version] = keyed._variants;
      const form = ben.locator(".app-form");
      const card = await foldedCard(ben, index);
      // Its name is "Heading (required)".
      const heading = card.getByLabel(/^Heading\b/);
      const edited = `${keyed.heading} Since 2013.`;
      // What Proof lists: the issues of the files waiting to publish.
      const proof = async () => expectStatus(await owner.call("POST", `/api/sites/${siteId}/validate`, {}), 200, "Proof's checks").body.issues.filter((issue) => issue.code === "variant-stale");
      const headingIs = (text) => waitFor(async () => (await keyedSection(sections)).keyed.heading === text, 15_000, `the keyed section's heading reaching the file as "${text}"`);

      check(version?.fields?.heading !== undefined, `the keyed section's first version doesn't change its heading: ${JSON.stringify(version)}`);
      await card.locator(".app-card__toggle").click();
      await heading.fill(edited);
      await headingIs(edited);
      const said = await lineWith(form, STALE, "the form after Ben changed the keyed section's heading");
      const listed = await proof();

      check(said.includes(`“${version.audience}”`), `the warning doesn't name the "${version.audience}" version: "${said}"`);
      check(listed.length === 1 && listed[0].message.startsWith(STALE), `Proof lists ${listed.length ? listed.map((issue) => `"${issue.message}"`).join(", ") : "no such warning"}`);
      await heading.fill(keyed.heading);
      await headingIs(keyed.heading);
      await goneFrom(form, STALE, "the form with the heading put back");
      const left = await proof();

      check(left.length === 0, `Proof still lists "${left[0]?.message}"`);
      await card.locator(".app-card__toggle").click();
      await frameShows(ben, all.map((section) => section.type), "the preview with the heading put back");
      return `the form and Proof said "${said}", and neither once the heading was put back`;
    },
  },
  {
    name: "form-hides-section-keys",
    async run({ page, sections }) {
      const ben = page("ben");
      const at = (await sections()).findIndex((section) => section._key === KEYED.key);
      const card = formCard(ben, at);

      await card.getByRole("button", { name: /, section \d+ of \d+\./, expanded: false }).click();
      await card.locator(`[data-path="sections.${at}.heading"]`).waitFor({ timeout: 10_000 });
      const others = await card.getByRole("button", { name: /^Other fields/ }).allInnerTexts();
      const keyed = await card.locator(`[data-path="sections.${at}._key"], [data-path="sections.${at}._variants"]`).count();
      const values = await card.locator("input, textarea").evaluateAll((controls) => controls.map((control) => control.value));

      check(others.length === 0, `the keyed section's card has a row "${others.join(" ").replace(/\s+/g, " ")}"`);
      check(keyed === 0, `the keyed section's card has ${keyed} controls for _key or _variants`);
      check(!values.includes(KEYED.key) && !values.includes(VERSION_HEADING), `the keyed section's card has a control holding ${values.includes(KEYED.key) ? KEYED.key : VERSION_HEADING}`);
      return `the keyed section's card shows ${values.length} controls, none for _key or _variants, and no Other fields`;
    },
  },
  {
    name: "duplicate-gives-own-key",
    async run({ siteId, page, sections }) {
      const ben = page("ben");
      const before = await sections();
      const at = before.findIndex((section) => section._key === KEYED.key);
      const keyed = before[at];
      const panel = ben.locator('aside[aria-label="Arrange"]');
      const frame = ben.frameLocator('iframe[name="galley-preview"]');
      const duplicateInForm = async () => {
        await formCard(ben, at).getByRole("button", { name: `More for ${KEYED.label}` }).click();
        await ben.getByRole("menu", { name: `${KEYED.label} options` }).getByRole("menuitem", { name: "Duplicate" }).click();
      };

      // The engine re-keys a copy that repeats a _key. Only what the editor sends shows that it gave the copy its own.
      const edit = ben.waitForRequest((request) => request.method() === "PATCH" && new URL(request.url()).pathname === `/api/sites/${siteId}/entry`, { timeout: 10_000 });

      await duplicateInForm();
      const sent = (await edit).postDataJSON().ops.find((op) => op.op === "insert")?.value;

      check(typeof sent?._key === "string" && sent._key !== KEYED.key, `the editor sent the copy with _key ${JSON.stringify(sent?._key)}`);
      const copied = await sectionsOnceThey(sections, (now) => now.length === before.length + 1, "the form's copy reaching the file");

      check(copied[at]._key === KEYED.key && typeof copied[at + 1]._key === "string" && copied[at + 1]._key !== KEYED.key, `after Duplicate the keyed section's _key is ${copied[at]._key} and the copy's is ${copied[at + 1]._key}`);
      await ben.getByRole("region", { name: "Notifications" }).getByRole("button", { name: "Undo" }).click();
      const undone = await sectionsOnceThey(sections, (now) => JSON.stringify(now) === JSON.stringify(before), "Undo putting the file back");

      check(undone[at]._key === KEYED.key, `after Undo the keyed section's _key is ${undone[at]._key}`);
      await frameShows(ben, before.map((section) => section.type), "the preview after Undo");
      await duplicateInForm();
      const once = await sectionsOnceThey(sections, (now) => now.length === before.length + 1, "the second copy reaching the file");
      const types = once.map((section) => section.type);

      await frameShows(ben, types, "the preview with the copy");
      await arrangeTakesClicks(ben, types.length, "the preview with the copy");
      await frame.locator("[data-galley-block]").nth(at).click();
      await panel.getByText(`Selected · ${at + 1} of ${types.length}`).waitFor({ timeout: 10_000 });
      await frame.locator("[data-galley-arrange]").getByRole("button", { name: "Duplicate" }).click();
      const twice = await sectionsOnceThey(sections, (now) => now.length === before.length + 2, "Arrange's copy reaching the file");

      // The preview reloads itself after the save. Reloading Ben's page before it settles would cancel that load.
      await frameShows(ben, twice.map((section) => section.type), "the preview with both copies");
      await ben.reload();
      const after = await sections();
      const ofType = after.filter((section) => section.type === keyed.type);
      const keys = ofType.map((section) => section._key);
      const copies = ofType.filter((section) => section._key !== KEYED.key);

      check(ofType.length === 3 && new Set(keys).size === 3 && keys.includes(KEYED.key), `the file holds ${ofType.length} ${KEYED.type} sections with _keys ${keys.join(", ")}`);
      check(copies.every((copy) => JSON.stringify(copy._variants) === JSON.stringify(keyed._variants)), `the copies have _variants ${copies.map((copy) => JSON.stringify(copy._variants)).join(" and ")}`);
      await frameShows(ben, after.map((section) => section.type), "the reloaded preview");
      const form = await settles(() => formTypes(ben), (shown) => shown.join() === after.map((section) => section.type).join(), "the reloaded form", 10_000);

      check(form.ok, `the form shows ${form.seen?.join(", ") ?? "no sections"}, and the file holds ${after.map((section) => section.type).join(", ")}${form.failed ? ` (the last read failed: ${form.failed})` : ""}`);
      return `Undo took the first copy away, the keyed section kept ${KEYED.key}, and the copies got ${copies.map((copy) => copy._key).join(" and ")}`;
    },
  },
  {
    name: "add-section-has-no-keys",
    async run({ page, sections }) {
      const ben = page("ben");
      const before = await sections();
      const form = ben.getByRole("region", { name: "Form" });

      await form.getByRole("button", { name: "Add section", exact: true }).click();
      await ben.getByRole("dialog", { name: "Add a section" }).locator(`[role="option"][data-block-type="${KEYED.type}"]`).click();
      await sectionsOnceThey(sections, (now) => now.length === before.length + 1, "the new section reaching the file");
      await frameShows(ben, [...before.map((section) => section.type), KEYED.type], "the preview with the new section");
      await ben.reload();
      const added = (await sections()).at(-1);

      check(added.type === KEYED.type && !("_key" in added) && !("_variants" in added), `the new section reads back as ${JSON.stringify(added)}`);
      await frameShows(ben, [...before.map((section) => section.type), KEYED.type], "the reloaded preview");
      return `the new ${KEYED.type}, added beside three with a _key, holds only ${Object.keys(added).join(" and ")}`;
    },
  },
];

const last = values.step === undefined ? STEPS.length - 1 : STEPS.findIndex((step) => step.name === values.step);

if (last === -1) quit(`No step is called ${values.step}. The steps are ${STEPS.map((step) => step.name).join(", ")}.`);
const playwright = loadPlaywright();
const stale = staleWebApp();
if (stale) quit(stale);
// Chromium sends every *.localhost name to this computer by itself, so cms.localhost and the preview's names need no resolver rule.
const chromium = await playwright.chromium.launch().catch((error) => quit(`Chromium didn't start from the playwright-core in GALLEY_PLAYWRIGHT_CORE, and this never downloads one. ${String(error?.message).split("\n")[0]}`));
const harness = await createHarness({ scratch: realpathSync(mkdtempSync(join(tmpdir(), "rehearse-personalization-"))), keep: values.keep ? "always" : "on-failure" });
process.stdout.write("The server here is scripts/rehearse/embedded-host.ts, from source: a bundle in packages/cli/dist isn't used.\n");
process.stdout.write(`The starter is ${NAME}: Ben opens ${PAGE.file}, whose ${KEYED.type} has the _key ${KEYED.key}.\n`);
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

  files[PAGE.file] = withKeyedSection(String(files[PAGE.file]));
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
      throw new Failed(`${NAME}, ${step.name}: ${error instanceof Failed ? error.message : (error?.stack ?? String(error))}${open.length ? `\nScreenshots: ${shots}` : ""}`);
    }
  });
}
