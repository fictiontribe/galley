// Loads Playwright from PLAYWRIGHT_CORE, or from node_modules in this folder or above it.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const candidates = [process.env.PLAYWRIGHT_CORE, "playwright-core", "playwright"].filter(Boolean);

let pw;
for (const name of candidates) {
  try {
    pw = require(name);
    break;
  } catch {}
}
if (!pw) {
  console.error(
    "Playwright isn't installed. From the repo root run: npm install --no-save --prefix docs/astro-catalog/covers playwright-core && docs/astro-catalog/covers/node_modules/.bin/playwright-core install chromium (or set PLAYWRIGHT_CORE to a playwright-core folder)."
  );
  process.exit(1);
}

export const { chromium } = pw;
