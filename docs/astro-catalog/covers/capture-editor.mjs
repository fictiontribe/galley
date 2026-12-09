#!/usr/bin/env node
// Captures the real Galley editor editing a starter's site, for the
// "made for Galley" gallery image. Nothing on the image is drawn: the site is
// made with `galley new`, Galley runs from $GALLEY_REPO (default: this repo),
// and the edit below is typed into its form like an editor would.
//
//   node docs/astro-catalog/covers/capture-editor.mjs <theme> [--port 4791]
//
// Needs Node 22.23.4+ (Astro 7), with `corepack pnpm install` and
// `corepack pnpm --filter @galley/web build` done first at the repo root. The
// first run per theme makes the site with `galley new` in $SITES and points
// its site.json url at the demo. Every run first discards the previous run's
// edit, so it starts from the starter's own words.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { DEMOS } from "./capture-demos.mjs";
import { CAPTURES, REPO as THIS_REPO } from "./paths.mjs";
import { chromium } from "./playwright.mjs";

const REPO = process.env.GALLEY_REPO ?? THIS_REPO;
const SITES = process.env.SITES ?? join(tmpdir(), "galley-catalog", "sites");
const HOME = process.env.GALLEY_HOME ?? join(tmpdir(), "galley-catalog", "home");

export const EDITS = {
  lowfield: {
    name: "Lowfield Studio",
    folder: "lowfield-studio",
    page: "src/content/pages/index.md",
    section: "Hero",
    field: "Heading",
    from: "Make more of the *home you already have*.",
    to: "Make more of the *house you already love*.",
  },
  ferrow: {
    name: "Ferrow",
    folder: "ferrow",
    page: "src/content/pages/index.md",
    section: "Hero",
    field: "Heading",
    from: "Every inspection planned, done and *proven*.",
    to: "Every inspection planned, done and *signed off*.",
  },
  caddow: {
    name: "Caddow",
    folder: "caddow",
    page: "src/content/pages/index.md",
    section: "Campaign hero",
    field: "Heading",
    from: "Coats for *the long afternoon*.",
    to: "Coats for *the first cold morning*.",
  },
  // A post, not the home page: on the home page Galley flags the /blog/ link (a [...page] route) as missing.
  sarking: {
    name: "Sarking",
    folder: "sarking",
    page: "src/content/blog/heat-pump-or-boiler.md",
    field: "Title",
    from: "Heat pump or a new boiler? What the numbers said",
    to: "Heat pump or a new boiler? What a year of bills said",
  },
};

const theme = process.argv[2];
const port = process.argv.includes("--port") ? process.argv[process.argv.indexOf("--port") + 1] : "4791";
const edit = EDITS[theme];
if (!edit) throw new Error(`Usage: capture-editor.mjs <${Object.keys(EDITS).join("|")}>`);
if (!existsSync(join(REPO, "packages/web/dist"))) {
  console.error("Galley's editor isn't built. Run corepack pnpm --filter @galley/web build first.");
  process.exit(1);
}
const site = join(SITES, edit.folder);
const out = join(CAPTURES, theme);
mkdirSync(out, { recursive: true });

const galley = join(REPO, "packages/cli/bin/galley.js");
const env = { ...process.env, GALLEY_HOME: HOME, PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH}` };
if (!existsSync(site)) {
  execFileSync(process.execPath, [galley, "new", edit.name, "--starter", theme, "--dir", SITES, "--use", "npm", "--no-start"], { cwd: REPO, env, stdio: "inherit" });
}
execFileSync("git", ["-C", site, "checkout", "--", "."]);

// Proof compares the site with this address, so it compares with the live demo.
const siteJson = join(site, "src/data/site.json");
const data = JSON.parse(readFileSync(siteJson, "utf8"));
if (data.url !== DEMOS[theme].url) {
  data.url = DEMOS[theme].url;
  writeFileSync(siteJson, JSON.stringify(data, null, 2) + "\n");
  execFileSync("git", ["-C", site, "-c", "user.name=Galley catalog", "-c", "user.email=catalog@example.com", "commit", "-m", "Point the site at its live demo", "--", "src/data/site.json"]);
}

const server = spawn(process.execPath, [galley, site, "--port", port, "--no-open"], { cwd: REPO, env, stdio: ["ignore", "pipe", "pipe"] });
const link = await new Promise((resolve, reject) => {
  let log = "";
  const timer = setTimeout(() => reject(new Error(`Galley didn't start:\n${log}`)), 60_000);
  const read = (chunk) => {
    log += chunk;
    const match = /Open: (\S+)/.exec(log);
    if (match) {
      clearTimeout(timer);
      resolve(match[1]);
    }
  };
  server.stdout.on("data", read);
  server.stderr.on("data", read);
  server.on("exit", (code) => reject(new Error(`Galley exited (${code}):\n${log}`)));
});
const siteUrl = link.split("?")[0];

const browser = await chromium.launch();
const shots = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto(link, { waitUntil: "load" });
  await page.goto(`${siteUrl}/edit?path=${encodeURIComponent(edit.page)}`, { waitUntil: "load" });

  const shoot = async (name) => {
    const file = join(out, `${name}.png`);
    await page.screenshot({ path: file });
    shots.push({ theme, name, file: `captures/${theme}/${name}.png`, page: page.url().replace(/\?.*$/, ""), at: new Date().toISOString() });
  };
  const preview = page.frameLocator("iframe").first();
  await preview.locator("h1").first().waitFor({ timeout: 180_000 });

  if (edit.section) await page.getByRole("button", { name: new RegExp(`^${edit.section}`) }).first().click();
  const field = page.getByLabel(new RegExp(`^${edit.field}`)).first();
  await field.waitFor();
  if ((await field.inputValue()) !== edit.from) throw new Error(`${edit.field} reads “${await field.inputValue()}”, not the starter's words`);
  await page.waitForTimeout(1500);
  await shoot("editor-open");
  await field.fill(edit.to);
  await field.blur();
  await preview.locator("h1", { hasText: edit.to.replace(/\*/g, "").replace(/\.$/, "") }).first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);

  await shoot("editor-form");

  await page.goto(`${siteUrl}/proof`, { waitUntil: "load" });
  await page.getByRole("button", { name: "Put back" }).first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1000);
  await shoot("editor-proof");

  // The change itself, as Proof draws it: the card around the struck and inserted words.
  const card = await page.getByRole("button", { name: "Put back" }).first().evaluate((button) => {
    let el = button;
    while (el.parentElement && el.getBoundingClientRect().width < 600) el = el.parentElement;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  const cardFile = join(out, "editor-proof-card.png");
  await page.screenshot({ path: cardFile, clip: { x: card.x - 1, y: card.y - 1, width: card.width + 2, height: card.height + 2 } });
  shots.push({ theme, name: "editor-proof-card", file: `captures/${theme}/editor-proof-card.png`, page: page.url(), at: new Date().toISOString() });

  await page.getByRole("tab", { name: "On the page" }).click();
  await page.waitForTimeout(8000);
  await shoot("editor-proof-page");
  await ctx.close();
} finally {
  await browser.close();
  server.kill("SIGINT");
}

writeFileSync(join(out, "editor-manifest.json"), JSON.stringify({ edit, shots }, null, 2));
for (const s of shots) console.log(s.file);
