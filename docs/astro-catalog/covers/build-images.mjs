#!/usr/bin/env node
// Renders each theme's upload set into out/final/<theme>/: 01-cover.png and
// four gallery images at 1600×900, plus small copies at 600 and 297 px wide in
// out/check/<theme>/ (600 is the image a catalog card loads, 297 the width a
// card is shown at on a 1440 px screen) to check that each still reads.
//
//   node docs/astro-catalog/covers/build-images.mjs [theme ...]

import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { IMAGES, THEMES } from "./images.mjs";
import { OUT } from "./paths.mjs";
import { chromium } from "./playwright.mjs";

const themes = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(THEMES);

const browser = await chromium.launch();
try {
  const full = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const small = await browser.newPage({ viewport: { width: 600, height: 338 }, deviceScaleFactor: 1 });
  for (const theme of themes) {
    const final = join(OUT, "final", theme);
    const check = join(OUT, "check", theme);
    const html = join(OUT, "html", theme);
    for (const dir of [check, html]) rmSync(dir, { recursive: true, force: true });
    for (const dir of [final, check, html]) mkdirSync(dir, { recursive: true });
    for (const image of IMAGES) {
      const source = join(html, `${image.id}.html`);
      const png = join(final, `${image.id}.png`);
      writeFileSync(source, image.html(theme));
      await full.goto(`file://${source}`, { waitUntil: "load" });
      await full.evaluate(() => document.fonts.ready);
      const missing = await full.evaluate(() => [...document.images].filter((img) => !img.naturalWidth).map((img) => img.src));
      if (missing.length) throw new Error(`${theme} ${image.id}: missing ${missing.join(", ")}`);
      await full.screenshot({ path: png });

      for (const [w, h] of [[600, 338], [297, 167]]) {
        const wrapper = join(html, `${image.id}-${w}.html`);
        writeFileSync(wrapper, `<body style="margin:0"><img src="file://${png}" style="width:${w}px;height:${h}px;display:block"></body>`);
        await small.setViewportSize({ width: w, height: h });
        await small.goto(`file://${wrapper}`, { waitUntil: "load" });
        await small.screenshot({ path: join(check, `${image.id}-${w}.png`) });
      }
      console.log(`${theme}/${image.id}.png  ${(statSync(png).size / 1024).toFixed(0)} kB`);
    }
  }
} finally {
  await browser.close();
}
