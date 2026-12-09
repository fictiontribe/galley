#!/usr/bin/env node
// Captures each starter in each of its looks. The demos show only the first
// look, so this builds the starter from $GALLEY_REPO (default: this repo) once
// per look (a look is its theme file copied over src/styles/tokens.css, as the
// starters' READMEs say), serves the build, and captures the home page on a
// tablet. Sarking's looks each have a dark mode too, so it also gets a phone in
// dark mode. Needs Node 22.23.4+ (Astro 7).
//
//   node docs/astro-catalog/covers/capture-looks.mjs [theme ...]
//
// Writes out/captures/<theme>/look-<id>.png (and look-<id>-dark.png) and looks.json.

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync, createReadStream } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, dirname, extname, join } from "node:path";
import { shoot } from "./capture-demos.mjs";
import { CAPTURES, REPO as THIS_REPO } from "./paths.mjs";
import { chromium } from "./playwright.mjs";

const REPO = process.env.GALLEY_REPO ?? THIS_REPO;
const WORK = process.env.LOOKS_DIR ?? join(tmpdir(), "galley-catalog", "looks");

export const FOLDERS = { lowfield: "astro-starter", ferrow: "astro-saas", caddow: "astro-editorial", sarking: "astro-blog" };
const DARK = { sarking: () => localStorage.setItem("theme", "dark") };
// Caddow opens on a full-bleed photograph that every look shares, so its looks are shown from the section below it.
const SCROLL = { caddow: ".section--statement" };

const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".json": "application/json", ".xml": "application/xml", ".txt": "text/plain" };
function serve(dir) {
  const server = createServer((req, res) => {
    let file = join(dir, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

const themes = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(FOLDERS);
const browser = await chromium.launch();
try {
  for (const theme of themes) {
    const source = join(REPO, "starters", FOLDERS[theme]);
    const work = join(WORK, theme);
    rmSync(work, { recursive: true, force: true });
    cpSync(source, work, { recursive: true, filter: (p) => !/\/(node_modules|dist|\.astro)(\/|$)/.test(p.slice(source.length)) });
    symlinkSync(join(source, "node_modules"), join(work, "node_modules"));
    const { looks } = JSON.parse(readFileSync(join(source, "starter.json"), "utf8"));
    const out = join(CAPTURES, theme);
    mkdirSync(out, { recursive: true });

    for (const look of looks) {
      cpSync(join(work, look.file), join(work, "src/styles/tokens.css"));
      const dist = join(work, `dist-${look.id}`);
      // The .bin/astro shim runs whichever node is first on PATH; this puts the one running this script there.
      execFileSync(join(work, "node_modules/.bin/astro"), ["build", "--outDir", dist], { cwd: work, env: { ...process.env, PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH}` }, stdio: "ignore" });
      const server = await serve(dist);
      const url = `http://127.0.0.1:${server.address().port}/`;
      await shoot(browser, url, { viewport: { width: 834, height: 1112 }, scale: 2 }, join(out, `look-${look.id}.png`), { scrollTo: SCROLL[theme] });
      if (DARK[theme]) await shoot(browser, url, { viewport: { width: 390, height: 844 }, scale: 3 }, join(out, `look-${look.id}-dark.png`), { colorScheme: "dark", init: DARK[theme] });
      server.close();
      console.log(`captures/${theme}/look-${look.id}.png  ${look.label}`);
    }
    writeFileSync(join(out, "looks.json"), JSON.stringify({ source: `${REPO}/starters/${FOLDERS[theme]}`, commit: execFileSync("git", ["-C", REPO, "rev-parse", "HEAD"]).toString().trim(), looks }, null, 2));
  }
} finally {
  await browser.close();
}
