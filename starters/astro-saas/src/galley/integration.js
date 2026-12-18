// Vendored from @galleycms/astro 0.5.6 by scripts/vendor.mjs. Don't edit: run the script again to update.
// @ts-check
// The site kit's build steps for a vendored kit. In astro.config:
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
import { variantsHooks } from "./variants-index.js";
import { visibilityHooks } from "./visibility/integration.js";

/** @typedef {Record<string, (options: any) => unknown>} Hooks */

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
  return { name: "galley-kit", hooks: /** @type {import("astro").AstroIntegration["hooks"]} */ (together(/** @type {Hooks} */ (visibilityHooks(options.visibility)), variantsHooks())) };
}
