#!/usr/bin/env node
// A rehearsal of three people working on one hosted install, each in a
// browser of their own: Cleo Martin (owner), Ben Okafor (editor) and Ana Ruiz
// (contributor). It starts the real server in hosted mode, from
// scripts/rehearse/hosted.mjs, with the astro-blog starter as the site and
// hostnames of its own (cms.localhost, and preview. and live. in front of it
// for the preview), then drives a headless Chromium context per person.
//
//   GALLEY_PLAYWRIGHT_CORE=<a playwright-core package folder> npx tsx scripts/rehearse-workflow.mjs [--step <name>] [--keep]
//
// playwright-core comes from $GALLEY_PLAYWRIGHT_CORE, with the Chromium that
// package already has: this never downloads a browser. The web app must be
// built (pnpm --filter @galley/web build).
//
// Setup always runs. Then every step in order, or only the one --step names.
// A step fails on any console error, page error, failed request or answer of
// 400 or more in any page. Then the scratch folder is kept, with a screenshot
// of every open page, and its path is printed.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Failed, ROOT, check, createHarness, expectStatus, freePort, waitFor } from "./rehearse/hosted.mjs";

/**
 * @typedef {"ana" | "ben" | "cleo"} Who
 * @typedef {{ name: string; email: string; role: "owner" | "editor" | "contributor" }} Person
 * @typedef {{ hash: string; author: string; subject: string }} Commit
 * @typedef {{ who: Who; kind: "console error" | "page error" | "failed request" | "answer"; text: string }} Problem
 * @typedef {{ origin: string; siteId: string; people: Record<Who, Person>; page(who: Who): import("playwright-core").Page; repo: { log(): Promise<Commit[]>; file(path: string): string } }} Ctx
 * @typedef {{ name: string; run(ctx: Ctx): Promise<string | void> }} Step  What `run` returns is said after the step's name.
 */

const OWNER_PASSWORD = "a long password for the owner";
const PEOPLE_PASSWORD = "a long password for the team";
/** @type {Record<Who, Person>} */
const PEOPLE = {
  cleo: { name: "Cleo Martin", email: "cleo@example.com", role: "owner" },
  ben: { name: "Ben Okafor", email: "ben@example.com", role: "editor" },
  ana: { name: "Ana Ruiz", email: "ana@example.com", role: "contributor" },
};
const STARTER = "starters/astro-blog";

/** Proof's count as Ben sees it, beside Proof in the sidebar and on the top bar's Proof button: "none" where it isn't shown. Runs in the page. */
function proofCounts() {
  const sidebar = document.querySelector('nav[aria-label="Site"] a[href$="/proof"] .g-nav__meta');
  const button = [...document.querySelectorAll(".app-toolbar button")].find((candidate) => candidate.textContent.trim().startsWith("Proof"));
  return { sidebar: sidebar?.textContent ?? "none", topBar: button?.querySelector(".g-count > [aria-hidden]")?.textContent ?? "none" };
}

/** A request made from a person's page, as the web app makes it: its status, its text, and the JSON (or null). */
function call(page, method, path, body) {
  return page.evaluate(
    async ({ method, path, body }) => {
      const response = await fetch(path, body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const text = await response.text();
      let json = null;

      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      return { status: response.status, text, body: json };
    },
    { method, path, body }
  );
}

/** The row of the scheduled release with this note, on Proof. */
function scheduledItem(page, message) {
  return page.locator(".scheduled-item").filter({ has: page.locator(".scheduled-item__title", { hasText: message }) });
}

/** A scheduled release's row on Proof as a person sees it, or null while there is none. */
async function scheduledRow(page, message) {
  const row = scheduledItem(page, message);

  if ((await row.count()) === 0) return null;
  const alert = row.getByRole("alert");

  return {
    badge: (await row.locator(".g-badge").textContent()) ?? "",
    alert: (await alert.count()) ? await alert.locator("p").allTextContents() : null,
    buttons: await row.locator(".scheduled-item__actions").getByRole("button").allTextContents(),
    busy: (await row.locator("[aria-busy=true]").count()) > 0,
  };
}

/** A row from scheduledRow in words, for a failure. */
function shown(row) {
  return row ? `shown as ${row.badge}${row.alert ? `, saying "${row.alert.join(" ")}"` : ""}, with ${row.buttons.join(", ") || "no buttons"}` : "missing from the Scheduled list";
}

/** Sets an entry's title as the editor does, from a person's page. */
async function setTitle(page, siteId, path, title) {
  const answer = await call(page, "PATCH", `/api/sites/${siteId}/entry?path=${encodeURIComponent(path)}`, { ops: [{ op: "set", path: ["title"], value: title }] });
  check(answer.status === 200 && answer.body.applied === 1, `setting the title of ${path} to "${title}": ${answer.status} ${answer.text.slice(0, 300)}`);
}

/** An entry's title as it is now, through the API. */
async function titleNow(page, siteId, path) {
  const answer = await call(page, "GET", `/api/sites/${siteId}/entry?path=${encodeURIComponent(path)}`);
  check(answer.status === 200, `reading ${path}: ${answer.status} ${answer.text.slice(0, 300)}`);
  return answer.body.data.title;
}

/**
 * Takes a refusal the step asked for out of what the pages reported: the
 * answer itself, and the console error Chromium logs for it.
 * @param {Who} who @param {number} status @param {string} path
 */
function refusedAsExpected(who, status, path) {
  for (let index = problems.length - 1; index >= 0; index -= 1) {
    const problem = problems[index];
    const answer = problem.kind === "answer" && problem.text.includes(path) && problem.text.endsWith(` ${status}`);
    const logged = problem.kind === "console error" && problem.text.includes(`status of ${status}`);

    if (problem.who === who && (answer || logged)) problems.splice(index, 1);
  }
}

/** The name a file's row in Proof's list of changes shows, or null while it isn't listed. */
async function changeRow(page, path) {
  const row = page.locator(`.proof-row__select[data-path="${path}"]`);
  return (await row.count()) ? ((await row.locator(".g-file__title").textContent()) ?? "") : null;
}


/** @type {Step[]} */
const STEPS = [
  {
    name: "ana-sees-no-publish",
    async run({ page }) {
      const line = "You can change the site and see Proof. An editor or owner publishes.";
      const bar = page("ana").locator(".app-toolbar");
      const note = bar.locator(".accounts-no-publish");
      // The whole sentence is the note's tooltip and what a screen reader reads; on screen it is shortened.
      const title = await note.getAttribute("title", { timeout: 10_000 });
      const spoken = await note.locator(".g-sr").textContent();
      check(title === line && spoken === line, `Ana's top bar says "${spoken}" to a screen reader, with the tooltip "${title}"`);
      const publish = await bar.getByRole("button", { name: "Publish", exact: true }).count();
      check(publish === 0, `Ana sees ${publish} Publish button`);
    },
  },
  {
    name: "ben-sees-publish",
    async run({ page }) {
      await page("ben").locator(".app-toolbar").getByRole("button", { name: "Publish", exact: true }).waitFor({ state: "visible", timeout: 10_000 });
    },
  },
  {
    name: "ben-changes-two-posts",
    async run({ page, siteId, repo }) {
      const ben = page("ben");
      const expected = "2";

      for (const [slug, title] of [["heat-pump-or-boiler", "Heat pump or boiler, as Ben left it"], ["solar-on-a-north-east-roof", "Solar on a north-east roof, as Ben left it"]]) {
        const url = `/api/sites/${siteId}/entry?path=${encodeURIComponent(`src/content/blog/${slug}.md`)}`;
        const answer = await ben.evaluate(
          async ({ url, title }) => {
            const response = await fetch(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: [{ op: "set", path: ["title"], value: title }] }) });
            return { status: response.status, text: await response.text() };
          },
          { url, title }
        );
        check(answer.status === 200 && JSON.parse(answer.text).applied === 1, `Ben changing ${slug}: ${answer.status} ${answer.text.slice(0, 300)}`);
      }
      let seen;
      await waitFor(async () => {
        seen = await ben.evaluate(proofCounts);
        return seen.sidebar === expected && seen.topBar === expected;
      }, 15_000, "Proof's count").catch(() => undefined);
      check(seen.sidebar === expected && seen.topBar === expected, `Proof's count is ${seen.sidebar} in the sidebar and ${seen.topBar} in the top bar, expected ${expected} in both`);
      const log = await repo.log();
      check(log.length === 1, `changes waiting in Proof reached the site's repository: ${log.map((commit) => commit.subject).join("; ")}`);
    },
  },
  {
    name: "ben-schedule-deploy-fails",
    async run({ page, siteId, people, repo }) {
      const cleo = page("cleo");
      const ben = page("ben");
      const api = `/api/sites/${siteId}`;
      const data = "src/data/site.json";
      const tagline = "Notes from a draughty 1930s house, as Ben left them.";
      const message = "A new tagline from Ben";

      // No access key: the deploy stops at its first step, before anything is installed, built or sent.
      const configured = await call(cleo, "PUT", `${api}/deploy`, { target: "cloudflare", account: "0123456789abcdef0123456789abcdef", project: "sarking", autoDeploy: false });
      check(configured.status === 200 && configured.body.config?.target === "cloudflare" && configured.body.config.autoDeploy === false, `Cleo choosing Cloudflare: ${configured.status} ${configured.text.slice(0, 300)}`);
      const changed = await call(ben, "PATCH", `${api}/entry?path=${encodeURIComponent(data)}`, { ops: [{ op: "set", path: ["tagline"], value: tagline }] });
      check(changed.status === 200 && changed.body.applied === 1, `Ben changing the site's tagline: ${changed.status} ${changed.text.slice(0, 300)}`);
      const before = await repo.log();
      // The product refuses a time less than a minute ahead.
      const at = Date.now() + 65_000;
      const scheduled = await call(ben, "POST", `${api}/schedules`, { paths: [data], scheduledAt: new Date(at).toISOString(), deployAfterPublish: true, message });
      check(scheduled.status === 200 && scheduled.body.state === "scheduled" && scheduled.body.deployAfterPublish === true, `Ben scheduling the tagline: ${scheduled.status} ${scheduled.text.slice(0, 300)}`);
      const release = async () => (await call(ben, "GET", `${api}/schedules`)).body.items.find((item) => item.id === scheduled.body.id);
      const deployJob = async () => (await call(ben, "GET", `${api}/deploy`)).body.job;
      let seen = null;

      await ben.locator('nav[aria-label="Site"] a[href$="/proof"]').click();
      await waitFor(async () => (seen = await scheduledRow(ben, message))?.badge === "Scheduled", 10_000, "the release in Ben's Scheduled list").catch(() => undefined);
      check(seen?.badge === "Scheduled", `before its time, on Ben's Proof page the release is ${shown(seen)}`);

      await new Promise((later) => setTimeout(later, Math.max(0, at - Date.now())));
      let first;
      // The server looks for due releases every 15 s.
      await waitFor(async () => !["scheduled", "publishing"].includes((first = await release()).state), 45_000, "the release going out at its time");
      const notLive = "These changes are published in Version history, but the live site wasn’t updated.";
      const failed = (row) => row?.badge === "Not live yet" && row.alert?.[0] === notLive && row.buttons.includes("Try again") && !row.busy;

      await waitFor(async () => failed((seen = await scheduledRow(ben, message))), 10_000, "Ben's list following the release").catch(() => undefined);
      check(failed(seen), `on Ben's Proof page the release is ${shown(seen)}, and it is ${first.state}${first.failedStep ? ` at the ${first.failedStep}` : ""}: expected Not live yet, failed at the deploy`);
      check(seen.alert[1]?.startsWith("Add a Cloudflare access key first.") && seen.alert[1] === first.error, `the release's alert says "${seen.alert.join(" ")}", and its reason is "${first.error}"`);
      check(seen.buttons.length === 1, `the failed release offers ${seen.buttons.join(", ")}, expected only Try again: its changes are live`);
      const firstJob = await deployJob();

      check(firstJob?.state === "error" && firstJob.detail === seen.alert[1], `the site's last deploy: ${JSON.stringify(firstJob)}`);
      const published = await repo.log();
      const newOnes = published.slice(0, published.length - before.length);

      check(newOnes.length === 1 && newOnes[0].subject === message && newOnes[0].author.includes(people.ben.email), `the site's repository has ${newOnes.length} new versions: ${newOnes.map((commit) => `${commit.subject} (${commit.author})`).join("; ")}`);
      check(JSON.parse(repo.file(data)).tagline === tagline, `the published ${data} doesn't have Ben's tagline`);

      await scheduledItem(ben, message).getByRole("button", { name: "Try again", exact: true }).click();
      let secondJob;
      await waitFor(async () => Boolean((secondJob = await deployJob()) && secondJob.id !== firstJob.id && secondJob.state !== "running"), 30_000, "a second deploy");
      await waitFor(async () => failed((seen = await scheduledRow(ben, message))), 10_000, "Ben's list after Try again").catch(() => undefined);
      const second = await release();

      check(failed(seen) && seen.buttons.length === 1, `after Try again, on Ben's Proof page the release is ${shown(seen)}`);
      check(second.state === "failed" && second.failedStep === "deploy" && second.error === first.error && seen.alert[1] === first.error, `after Try again the release is ${second.state} at the ${second.failedStep}, saying "${second.error}"`);
      check(secondJob.state === "error" && secondJob.detail === first.error, `the second deploy: ${JSON.stringify(secondJob)}`);
      const after = await repo.log();

      check(after.length === published.length && after[0].hash === published[0].hash && second.commit === first.commit, `Try again published again: ${after.length - published.length} more versions`);
      return `deploy job ${firstJob.id.slice(0, 8)} at its time, then ${secondJob.id.slice(0, 8)} on Try again, both failed`;
    },
  },
  {
    name: "ben-edits-a-scheduled-post",
    async run({ page, siteId, people, repo }) {
      const ben = page("ben");
      const api = `/api/sites/${siteId}`;
      const post = "src/content/blog/insulating-the-loft-with-wool.md";
      const scheduledTitle = "Insulating the loft with wool, as scheduled";
      const laterTitle = "Insulating the loft with wool, edited after scheduling";
      const message = "Ben's loft post, scheduled";

      await setTitle(ben, siteId, post, scheduledTitle);
      const before = await repo.log();
      // The product refuses a time less than a minute ahead.
      const at = Date.now() + 65_000;
      const scheduled = await call(ben, "POST", `${api}/schedules`, { paths: [post], scheduledAt: new Date(at).toISOString(), deployAfterPublish: false, message });
      check(scheduled.status === 200 && scheduled.body.state === "scheduled", `Ben scheduling the post: ${scheduled.status} ${scheduled.text.slice(0, 300)}`);
      await setTitle(ben, siteId, post, laterTitle);

      await ben.locator('nav[aria-label="Site"] a[href$="/proof"]').click();
      const marker = scheduledItem(ben, message).locator(".scheduled-item__changed");
      await waitFor(async () => (await marker.count()) > 0, 10_000, "the marker on Ben's scheduled release").catch(() => undefined);
      const seen = await scheduledRow(ben, message);
      const said = (await marker.count()) ? await marker.first().textContent() : null;
      check(seen?.badge === "Scheduled" && said === "Changed since it was scheduled", `before its time, on Ben's Proof page the release is ${shown(seen)}, marked "${said ?? "nothing"}"`);
      const waiting = (await call(ben, "GET", `${api}/changes`)).body;
      const count = waiting.totals.files;
      const sidebar = (await ben.evaluate(proofCounts)).sidebar;
      const heading = (await ben.locator(".proof-head__title").first().textContent()) ?? "";
      check((await changeRow(ben, post)) === null && !waiting.files.some((file) => file.path === post), `the scheduled post is in Proof's list of changes`);
      check(waiting.held?.some((held) => held.path === post && held.releaseId === scheduled.body.id && held.changed), `the changes say of what the release holds: ${JSON.stringify(waiting.held)}`);
      check(sidebar === (count ? String(count) : "none") && heading.startsWith(count ? `${count} change` : "Nothing waiting"), `Proof's count is ${sidebar} in the sidebar and its heading says "${heading}", with ${count} changes waiting`);

      await new Promise((later) => setTimeout(later, Math.max(0, at - Date.now())));
      let release;
      // The server looks for due releases every 15 s.
      await waitFor(async () => !["scheduled", "publishing"].includes((release = (await call(ben, "GET", `${api}/schedules`)).body.items.find((item) => item.id === scheduled.body.id)).state), 45_000, "the release going out at its time");
      check(release.state === "published", `at its time the release is ${release.state}${release.error ? `, saying "${release.error}"` : ""}`);
      const log = await repo.log();
      const newOnes = log.slice(0, log.length - before.length);
      check(newOnes.length === 1 && newOnes[0].subject === message && newOnes[0].author.includes(people.ben.email), `the site's repository has ${newOnes.length} new versions: ${newOnes.map((commit) => `${commit.subject} (${commit.author})`).join("; ")}`);
      const published = repo.file(post);
      check(published.includes(scheduledTitle) && !published.includes(laterTitle), `the published post's title isn't the scheduled one: ${published.split("\n").find((line) => line.startsWith("title:"))}`);

      let row = null;
      await waitFor(async () => (row = await changeRow(ben, post))?.includes(laterTitle) === true, 10_000, "Ben's later edit in his list of changes").catch(() => undefined);
      const title = await titleNow(ben, siteId, post);
      check(row?.includes(laterTitle) && title === laterTitle, `after the release went live, Proof lists the post as ${row === null ? "nothing" : `"${row}"`} and its title is "${title}": Ben's later edit is lost`);
      return `${newOnes[0].hash.slice(0, 7)} put "${scheduledTitle}" live, and "${laterTitle}" waits in Proof`;
    },
  },
  {
    name: "ben-unschedules-and-keeps-his-edit",
    async run({ page, siteId, repo }) {
      const ben = page("ben");
      const api = `/api/sites/${siteId}`;
      const post = "src/content/blog/wood-fibre-on-a-solid-wall.md";
      const laterTitle = "Wood fibre on a solid wall, edited after scheduling";
      const message = "Ben's wood fibre post, scheduled";

      await setTitle(ben, siteId, post, "Wood fibre on a solid wall, as scheduled");
      const before = await repo.log();
      const scheduled = await call(ben, "POST", `${api}/schedules`, { paths: [post], scheduledAt: new Date(Date.now() + 10 * 60_000).toISOString(), deployAfterPublish: false, message });
      check(scheduled.status === 200 && scheduled.body.state === "scheduled", `Ben scheduling the post: ${scheduled.status} ${scheduled.text.slice(0, 300)}`);
      await setTitle(ben, siteId, post, laterTitle);

      await ben.locator('nav[aria-label="Site"] a[href$="/proof"]').click();
      const unschedule = scheduledItem(ben, message).getByRole("button", { name: "Unschedule", exact: true });
      await unschedule.waitFor({ timeout: 10_000 });
      await unschedule.click();
      let seen = await scheduledRow(ben, message);
      await waitFor(async () => (seen = await scheduledRow(ben, message)) === null, 10_000, "the release leaving Ben's Scheduled list").catch(() => undefined);
      check(seen === null, `after Unschedule, on Ben's Proof page the release is ${shown(seen)}`);
      const release = (await call(ben, "GET", `${api}/schedules`)).body.items.find((item) => item.id === scheduled.body.id);
      check(release.state === "cancelled", `after Unschedule the release is ${release.state}`);

      let row = null;
      // Until the list asked for after Unschedule arrives, Proof can still show the one from before scheduling, with the scheduled title.
      await waitFor(async () => (row = await changeRow(ben, post))?.includes(laterTitle) === true, 10_000, "Ben's later edit in his list of changes").catch(() => undefined);
      const title = await titleNow(ben, siteId, post);
      check(row?.includes(laterTitle) && title === laterTitle, `after Unschedule, Proof lists the post as ${row === null ? "nothing" : `"${row}"`} and its title is "${title}"`);
      const after = await repo.log();
      check(after.length === before.length && after[0].hash === before[0].hash, `Unschedule made ${after.length - before.length} new versions`);
      return `"${laterTitle}" waits in Proof, and no version was made`;
    },
  },
  {
    name: "ben-publishes-one-post",
    async run({ page, siteId, people, repo }) {
      const ben = page("ben");
      const ana = page("ana");
      const api = `/api/sites/${siteId}`;
      const post = "src/content/blog/secondary-glazing-the-back-sashes.md";
      const other = "src/content/blog/what-the-thermal-camera-saw.md";
      const title = "Secondary glazing the back sashes, published on its own";
      const otherTitle = "What the thermal camera saw, still waiting";
      const versionOf = (path) => call(ben, "GET", `${api}/entries/version?entry=${encodeURIComponent(path)}`);

      await setTitle(ben, siteId, post, title);
      const drafted = await call(ben, "PATCH", `${api}/entry?path=${encodeURIComponent(post)}`, { ops: [{ op: "set", path: ["draft"], value: true }] });
      check(drafted.status === 200 && drafted.body.applied === 1, `Ben marking the post as a draft: ${drafted.status} ${drafted.text.slice(0, 300)}`);
      await setTitle(ben, siteId, other, otherTitle);
      const before = await repo.log();
      const read = await versionOf(post);
      check(read.status === 200 && JSON.stringify(read.body.files) === JSON.stringify([post]), `the post's version: ${read.status} ${read.text.slice(0, 300)}`);

      const refused = await call(ana, "POST", `${api}/entries/publish`, { entry: post, expect: read.body.version });
      check(refused.status === 403, `Ana publishing the post: ${refused.status} ${refused.text.slice(0, 300)}`);
      refusedAsExpected("ana", 403, "/entries/publish");

      const published = await call(ben, "POST", `${api}/entries/publish`, { entry: post, expect: read.body.version });
      check(published.status === 200 && published.body.ok === true, `Ben publishing the post: ${published.status} ${published.text.slice(0, 300)}`);
      const log = await repo.log();
      const newOnes = log.slice(0, log.length - before.length);
      check(newOnes.length === 1 && newOnes[0].subject === `Publish “${title}”` && newOnes[0].author.includes(people.ben.email), `the site's repository has ${newOnes.length} new versions: ${newOnes.map((commit) => `${commit.subject} (${commit.author})`).join("; ")}`);
      const live = repo.file(post);
      check(live.includes(title) && /^draft: false$/m.test(live), `the published post's title and draft lines: ${live.split("\n").filter((line) => /^(title|draft):/.test(line)).join("; ")}`);
      check(!repo.file(other).includes(otherTitle), `the other post went live with it`);
      const waiting = (await call(ben, "GET", `${api}/changes`)).body.files.map((file) => file.path);
      check(waiting.includes(other), `the other post no longer waits in Proof: ${waiting.join(", ")}`);

      // A version nobody looked at is refused, and changes nothing.
      const stale = await versionOf(other);
      await setTitle(ben, siteId, other, `${otherTitle}, edited again`);
      const conflict = await call(ben, "POST", `${api}/entries/publish`, { entry: other, expect: stale.body.version });
      check(conflict.status === 409, `Ben publishing a version he didn't see: ${conflict.status} ${conflict.text.slice(0, 300)}`);
      refusedAsExpected("ben", 409, "/entries/publish");
      const after = await repo.log();
      check(after.length === log.length, `the refused publish made ${after.length - log.length} versions`);
      return `${newOnes[0].hash.slice(0, 7)} put "${title}" live on its own, Ana was refused with 403, and a version Ben didn't see with 409`;
    },
  },
];

const { values } = parseArgs({ options: { step: { type: "string" }, keep: { type: "boolean", default: false } } });
const chosen = values.step === undefined ? STEPS : STEPS.filter((step) => step.name === values.step);

if (chosen.length === 0) quit(`No step is called ${values.step}. The steps are ${STEPS.map((step) => step.name).join(", ")}.`);
const playwright = loadPlaywright();
if (!existsSync(join(ROOT, "packages/web/dist/index.html"))) quit("The web app isn't built yet. Run pnpm --filter @galley/web build, then run this again.");
// Chromium sends every *.localhost name to this computer by itself, so cms.localhost and the preview's names need no resolver rule.
const chromium = await playwright.chromium.launch().catch((error) => quit(`Chromium didn't start from the playwright-core in GALLEY_PLAYWRIGHT_CORE, and this never downloads one. ${String(error?.message).split("\n")[0]}`));
const harness = await createHarness({ scratch: realpathSync(mkdtempSync(join(tmpdir(), "rehearse-workflow-"))), keep: values.keep ? "always" : "on-failure" });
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
    for (const step of chosen) await guarded(step, ctx);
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

/** The server, the site, the three people, and a signed-in page each. */
async function setup() {
  const tracked = harness.git(["ls-files", "-z", STARTER], ROOT).split("\0").filter(Boolean);
  const bare = harness.siteRepository(Object.fromEntries(tracked.map((path) => [path.slice(STARTER.length + 1), readFileSync(join(ROOT, path))])));
  const port = await freePort();
  const origin = `http://cms.localhost:${port}`;
  const server = await harness.serve(join(harness.scratch, "install"), {
    port,
    env: {
      GALLEY_PUBLIC_URL: origin,
      GALLEY_PREVIEW_URL: `http://preview.cms.localhost:${port}`,
      GALLEY_LIVE_VIEW_URL: `http://live.cms.localhost:${port}`,
      GALLEY_PASSWORD: OWNER_PASSWORD,
      GALLEY_OWNER_NAME: PEOPLE.cleo.name,
      GALLEY_OWNER_EMAIL: PEOPLE.cleo.email,
      // Only the site's preview installs its packages, and no step here opens it: if one does, the install fails at once instead of downloading.
      npm_config_offline: "true",
    },
  });
  const cleo = harness.browser(server, PEOPLE.cleo.name);

  expectStatus(await cleo.call("POST", "/api/auth/login", { email: PEOPLE.cleo.email, password: OWNER_PASSWORD }), 200, "Cleo signing in");
  await harness.firstRun(cleo, bare);
  for (const who of ["ben", "ana"]) {
    const { code } = await harness.invite(cleo, PEOPLE[who].email, PEOPLE[who].role);
    await harness.accept(server, { code, ...PEOPLE[who], invitedBy: PEOPLE.cleo.name, password: PEOPLE_PASSWORD });
  }
  const siteId = expectStatus(await cleo.call("GET", "/api/meta"), 200, "Cleo's meta").body.install.siteId;

  for (const [index, who] of ["ana", "ben", "cleo"].entries()) {
    // Sign-in limits count per address: each person comes from their own.
    const context = await chromium.newContext({ extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${index + 1}` } });
    const page = await context.newPage();

    watch(page, who);
    pages[who] = page;
    // The session cookie is the editor's hostname's own (SameSite=Strict), so each signs in from a page there.
    await page.goto(`${origin}/api/meta`);
    const status = await page.evaluate(
      async (body) => (await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).status,
      { email: PEOPLE[who].email, password: who === "cleo" ? OWNER_PASSWORD : PEOPLE_PASSWORD }
    );
    check(status === 200, `${PEOPLE[who].name} signing in in the browser: ${status}`);
    await page.goto(`${origin}/sites/${siteId}`);
    await page.locator(".app-toolbar").waitFor();
  }
  return {
    origin,
    siteId,
    people: PEOPLE,
    page: (who) => pages[who],
    repo: {
      async log() {
        return harness
          .git(["--git-dir", bare, "log", "--format=%H%x09%an <%ae>%x09%s", "main"], harness.scratch)
          .split("\n")
          .map((line) => {
            const [hash, author, subject] = line.split("\t");
            return { hash, author, subject };
          });
      },
      file(path) {
        return harness.git(["--git-dir", bare, "show", `main:${path}`], harness.scratch);
      },
    },
  };
}

/** @param {import("playwright-core").Page} page @param {Who} who */
function watch(page, who) {
  page.on("console", (message) => {
    if (message.type() === "error") problems.push({ who, kind: "console error", text: message.text() });
  });
  page.on("pageerror", (error) => problems.push({ who, kind: "page error", text: error.message }));
  page.on("requestfailed", (request) => problems.push({ who, kind: "failed request", text: `${request.method()} ${request.url()} ${request.failure()?.errorText ?? ""}` }));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push({ who, kind: "answer", text: `${response.request().method()} ${response.url()} ${response.status()}` });
  });
}

/** A step under watch: what it checks, then nothing wrong in any page. A failure keeps a screenshot of every page. */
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
