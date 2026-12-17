// Vendored from @galleycms/astro 0.5.4 by scripts/vendor.mjs. Don't edit: run the script again to update.
// @ts-check
// The site kit's hooks for a vendored kit. In astro.config:
//
//   import galley from "./src/galley/integration.js";
//   export default defineConfig({ integrations: [galley()] });
//
// - The agent-readable version of the site (markdown twins, llms.txt,
//   llms-full.txt, agent.md, structured data, robots.txt and sitemap.xml
//   when the site has none of its own), from src/data/visibility.json.
//   galley({ visibility: false }) turns it off; galley({ visibility: { file } })
//   reads another data file.
// - After the build, when a page has sections with other versions
//   (<Variants>), _galley/variants.json lists them for a host. With no
//   versions it writes nothing.
// - When src/content/forms has a form, a script on every page that runs
//   the forms on a page that has one. A page script, not one inside the
//   first form, so a host that takes a section out of a page leaves the
//   other forms working.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { variantsHooks } from "./variants-index.js";
import { visibilityHooks } from "./visibility/integration.js";

/** @typedef {Record<string, (options: any) => unknown>} Hooks */

const FORMS_RUNTIME = fileURLToPath(new URL("./client/forms.js", import.meta.url));

/** @type {Hooks} */
const forms = {
  "astro:config:setup": ({ config, injectScript }) => {
    const dir = join(fileURLToPath(config.root), "src/content/forms");

    if (existsSync(dir) && readdirSync(dir).some((name) => name.endsWith(".json"))) {
      injectScript("page", `if (document.querySelector(".galley-form")) import(${JSON.stringify(FORMS_RUNTIME)}).then(({ initForms }) => initForms());`);
    }
  },
};

/** One set of hooks that runs each part's hook of the same name, in order. */
function together(/** @type {Hooks[]} */ ...parts) {
  /** @type {Hooks} */
  const hooks = {};

  for (const name of new Set(parts.flatMap((part) => Object.keys(part)))) {
    hooks[name] = async (options) => {
      for (const part of parts) await part[name]?.(options);
    };
  }
  return hooks;
}

/**
 * @param {{ visibility?: { file?: string } | false }} [options]
 * @returns {import("astro").AstroIntegration}
 */
export default function galley(options = {}) {
  return { name: "galley-kit", hooks: /** @type {import("astro").AstroIntegration["hooks"]} */ (together(/** @type {Hooks} */ (visibilityHooks(options.visibility)), variantsHooks(), forms)) };
}
