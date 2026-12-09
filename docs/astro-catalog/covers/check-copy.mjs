#!/usr/bin/env node
// Checks the listings against the catalog's rules and the kit's: plain text, no forbidden names,
// Galley named inside what a card shows, no links to our own site, fields the portal offers.
// With --online it also checks that every link answers.
//
//   node docs/astro-catalog/covers/check-copy.mjs [--online]

import { COPY } from "./copy.mjs";

const FORBIDDEN = [/official/i, /partner/i, /endorse/i, /houston/i, /galley cloud/i, /fiction tribe/i, /[–—]/, /!/, /[*_`#\[\]<>]/, /https?:|www\.|\.com\b/i];
const CATEGORIES = ["Blog", "Docs", "E-commerce", "Landing Page", "Minimal", "Other", "Portfolio"];
const TECHNOLOGY = ["Alpine.js", "Lit", "MDX", "PostCSS", "Preact", "React", "SASS", "SolidJS", "Svelte", "Tailwind", "TypeScript", "UnoCSS", "Vue"];
const CARD_SUMMARY = 95;
let failed = 0;
const fail = (theme, what) => {
  failed++;
  console.log(`✗ ${theme}: ${what}`);
};

for (const [theme, c] of Object.entries(COPY)) {
  const description = c.description.join("\n\n");
  for (const [field, text] of [["title", c.title], ["summary", c.summary], ["description", description]]) {
    for (const rule of FORBIDDEN) if (rule.test(text)) fail(theme, `${field} matches ${rule}: “${text.match(rule)[0]}”`);
  }
  if (!/Galley/.test(c.title) || !/Astro/.test(c.title)) fail(theme, "the title must name Astro and Galley");
  if (!/Galley/.test(c.summary.slice(0, CARD_SUMMARY))) fail(theme, `Galley isn't in the summary's first ${CARD_SUMMARY} characters, which the card shows`);
  if (!/ready for Galley/.test(description)) fail(theme, "the description must say it comes ready for Galley");
  for (const category of c.categories) if (!CATEGORIES.includes(category)) fail(theme, `“${category}” isn't a category the catalog offers (and Official is never ours)`);
  for (const tech of c.technology) if (!TECHNOLOGY.includes(tech)) fail(theme, `“${tech}” isn't a technology the catalog offers`);
  if (c.price !== "Free") fail(theme, "the starters are free");
  if (!c.repository.startsWith("https://github.com/fictiontribe/galley/tree/main/starters/")) fail(theme, "Get started must point at the starter in the open-source repository");
  if (process.argv.includes("--online")) {
    for (const link of [c.repository, c.demo, c.listed].filter(Boolean)) {
      const response = await fetch(link, { redirect: "follow" }).catch((error) => ({ status: error.message }));
      if (response.status !== 200) fail(theme, `${link} answered ${response.status}`);
    }
  }
  console.log(`${theme.padEnd(9)} title ${String(c.title.length).padStart(3)} · summary ${String(c.summary.length).padStart(3)} · description ${description.length} characters, ${description.split(/\s+/).length} words`);
}
if (failed) process.exit(1);
console.log(`✓ the listings follow the rules${process.argv.includes("--online") ? ", and every link answers" : ""}`);
