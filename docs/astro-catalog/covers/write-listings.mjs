#!/usr/bin/env node
// Writes each theme's listing, every portal field in the order the kit pastes them, as Markdown:
// docs/astro-catalog/theme-listing-<theme>.md, and out/final/<theme>/listing.md beside its images.
//
//   node docs/astro-catalog/covers/write-listings.mjs

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { COPY } from "./copy.mjs";
import { IMAGES } from "./images.mjs";
import { OUT, REPO } from "./paths.mjs";

const block = (text) => "```text\n" + text + "\n```";

for (const [theme, c] of Object.entries(COPY)) {
  const name = c.title.split(":")[0];
  const md = `# ${name}: listing for portal.astro.build

${c.listed ? `${name} is already in the catalog (${c.listed}). Sign in at https://portal.astro.build/ with GitHub, open it from your themes and replace each field and image below.` : `${name} isn't in the catalog yet. Sign in at https://portal.astro.build/themes/submit with GitHub and fill in each field below.`}
Paste each block as plain text. The description's paragraphs are separated by one empty line.

## Title

${block(c.title)}

## Summary

${block(c.summary)}

## Description

${block(c.description.join("\n\n"))}

## Categories

${c.categories.join(", ")} (leave Official unticked)

## Technology

${c.technology.join(", ")}

## Price

${c.price}

## Repository ("Get started")

${c.repository}

## Live demo

${c.demo}

## Images

Upload them in this order; the first is the cover. Each is 1600 × 900 PNG, made by \`docs/astro-catalog/covers\` from real captures.

${IMAGES.map((image) => `- \`${image.id}.png\`: ${image.about(theme)}`).join("\n")}
`;
  const final = join(OUT, "final", theme);
  mkdirSync(final, { recursive: true });
  for (const file of [join(REPO, "docs/astro-catalog", `theme-listing-${theme}.md`), join(final, "listing.md")]) {
    writeFileSync(file, md);
    console.log(file);
  }
}
