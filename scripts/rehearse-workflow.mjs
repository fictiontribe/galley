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
 * @typedef {{ origin: string; siteId: string; people: Record<Who, Person>; page(who: Who): import("playwright-core").Page; repo: { log(): Promise<Commit[]> } }} Ctx
 * @typedef {{ name: string; run(ctx: Ctx): Promise<void> }} Step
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
      await step.run(ctx);
      const wrong = problems.splice(0);
      check(wrong.length === 0, `in the pages:\n${wrong.map((problem) => `  ${problem.who}, ${problem.kind}: ${problem.text}`).join("\n")}`);
    } catch (error) {
      const shots = join(harness.scratch, "screenshots");
      const open = Object.entries(pages);

      mkdirSync(shots, { recursive: true });
      for (const [who, page] of open) await page.screenshot({ path: join(shots, `${step.name}-${who}.png`), fullPage: true }).catch(() => undefined);
      throw new Failed(`${step.name}: ${error instanceof Failed ? error.message : (error?.stack ?? String(error))}${open.length ? `\nScreenshots: ${shots}` : ""}`);
    }
  });
}
