#!/usr/bin/env node
// Captures each deployed starter demo for the catalog images. Every screen on
// a cover or gallery image comes from here (or from capture-editor.mjs and
// capture-looks.mjs); nothing is drawn.
//
//   node docs/astro-catalog/covers/capture-demos.mjs [theme ...]     (default: all four)
//
// Writes out/captures/<theme>/: desktop, tablet and phone of the home page, two
// inner pages on desktop (page-1, page-2) and three pages on a phone
// (phone-1 … phone-3), plus out/captures/<theme>/demo-manifest.json.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CAPTURES } from "./paths.mjs";

export const DEMOS = {
  lowfield: {
    url: "https://lowfield.galleycms.com/",
    pages: [{ path: "pricing/", label: "Pricing" }, { path: "blog/measured-survey/", label: "Journal post" }],
    phones: [{ path: "", label: "Home" }, { path: "services/", label: "Services" }, { path: "blog/", label: "Journal" }],
  },
  ferrow: {
    url: "https://ferrow.galleycms.com/",
    pages: [{ path: "pricing/", label: "Pricing" }, { path: "changelog/", label: "Changelog" }],
    phones: [{ path: "", label: "Home" }, { path: "product/", label: "Product" }, { path: "customers/ostrell-logistics/", label: "Customer story" }],
  },
  caddow: {
    url: "https://caddow.galleycms.com/",
    pages: [{ path: "collections/aw26-the-long-afternoon/", label: "Lookbook" }, { path: "journal/", label: "Journal" }],
    phones: [{ path: "", label: "Home" }, { path: "collections/aw26-the-long-afternoon/", label: "Lookbook" }, { path: "journal/eleven-tries-at-rust/", label: "Journal post" }],
  },
  sarking: {
    url: "https://sarking.galleycms.com/",
    pages: [
      { path: "blog/heat-pump-or-boiler/", label: "Post" },
      { path: "blog/heat-pump-or-boiler/", label: "A chart in the post", scrollTo: ".embed:has(.chart)" },
    ],
    phones: [{ path: "", label: "Home" }, { path: "blog/heat-pump-or-boiler/", label: "Post" }, { path: "archive/", label: "Archive" }],
  },
};

const VIEWS = {
  desktop: { viewport: { width: 1440, height: 900 }, scale: 2 },
  tablet: { viewport: { width: 834, height: 1112 }, scale: 2 },
  phone: { viewport: { width: 390, height: 844 }, scale: 3 },
};

/** Opens a page with the demo notice hidden, every picture loaded, and `scrollTo` (a selector) near the top. */
export async function shoot(browser, url, view, file, { scrollTo, colorScheme = "light", init } = {}) {
  const ctx = await browser.newContext({ viewport: view.viewport, deviceScaleFactor: view.scale, reducedMotion: "reduce", colorScheme });
  // The demo notice can be hidden by a visitor; the images show the site as it looks then.
  await ctx.addInitScript(() => localStorage.setItem("starter-notice", "hidden"));
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const response = await page.goto(url, { waitUntil: "networkidle" });
  if (!response?.ok()) throw new Error(`${url} answered ${response?.status()}`);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(async () => {
    for (const img of document.images) img.loading = "eager";
    for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) {
      scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
    await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((done) => (img.onload = img.onerror = done)))));
    scrollTo(0, 0);
  });
  if (scrollTo) {
    const target = page.locator(scrollTo).first();
    await target.waitFor();
    await target.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY));
  }
  await page.waitForTimeout(500);
  await page.screenshot({ path: file });
  await ctx.close();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Loaded here, not at the top, so write-listings.mjs (which reads DEMOS through images.mjs) runs without Playwright.
  const { chromium } = await import("./playwright.mjs");
  const themes = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(DEMOS);
  const browser = await chromium.launch();
  try {
    for (const theme of themes) {
      const demo = DEMOS[theme];
      if (!demo) throw new Error(`No demo for ${theme}`);
      const out = join(CAPTURES, theme);
      mkdirSync(out, { recursive: true });
      const shots = [];
      const take = async (name, path, view, options) => {
        const url = new URL(path, demo.url).href;
        await shoot(browser, url, VIEWS[view], join(out, `${name}.png`), options);
        shots.push({ name, url, view, ...VIEWS[view], ...options, at: new Date().toISOString() });
        console.log(`captures/${theme}/${name}.png  ${url}`);
      };
      for (const view of Object.keys(VIEWS)) await take(view, "", view);
      for (const [i, p] of demo.pages.entries()) await take(`page-${i + 1}`, p.path, "desktop", { scrollTo: p.scrollTo, label: p.label });
      for (const [i, p] of demo.phones.entries()) await take(`phone-${i + 1}`, p.path, "phone", { label: p.label });
      writeFileSync(join(out, "demo-manifest.json"), JSON.stringify(shots, null, 2));
    }
  } finally {
    await browser.close();
  }
}
