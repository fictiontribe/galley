// Every site in this repository that carries the kit as plain files
// (the starters and apps/site) carries the current kit: a change to the kit
// re-vendors them in the same change.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-ignore — a plain .mjs script
import { snapshot, vendoredFiles } from "../scripts/vendor.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const sites = [...readdirSync(join(ROOT, "starters")).map((name) => `starters/${name}`), "apps/site"].filter((site) => existsSync(join(ROOT, site, "src/galley")));

describe("vendored copies of the kit", () => {
  it("finds the five starters and apps/site", () => {
    expect(sites).toHaveLength(6);
  });

  it.each(sites)("%s/src/galley matches the kit", (site) => {
    const expected: Record<string, string> = vendoredFiles();
    const actual: Record<string, string> = snapshot(join(ROOT, site, "src/galley"));
    const stale = Object.keys(expected).filter((file) => actual[file] !== expected[file]);
    const extra = Object.keys(actual).filter((file) => file !== "settings.json" && !(file in expected));

    expect({ stale, extra }, `Refresh it: node packages/astro/scripts/vendor.mjs ${site}`).toEqual({ stale: [], extra: [] });
  });
});
