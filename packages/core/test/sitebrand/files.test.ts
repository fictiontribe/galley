import { describe, expect, it } from "vitest";
import { BUNDLE_KIND, readBundle } from "../../src/sitebrand/export";
import { brandLocation, readSavedBrand } from "../../src/sitebrand/files";
import type { SiteService } from "../../src/types";

const where = brandLocation(null);
const siteWith = (brand: string) =>
  ({
    readFile: async (path: string) => {
      if (path !== where.brandFile) throw new Error("no such file");
      return { path, content: brand, binary: false };
    },
  }) as unknown as SiteService;

describe("a brand file that doesn't fit", () => {
  it("says why under the screen's own title, without saying again that it can't be read", async () => {
    const atField = (await readSavedBrand(siteWith('{"version":1}'), where)).problem;
    const whole = (await readSavedBrand(siteWith("[]"), where)).problem;

    expect(atField).toMatch(/^It doesn't fit the brand format at [\w.]+: \S/);
    expect(whole).toMatch(/^It doesn't fit the brand format: \S/);
    for (const problem of [atField, whole]) expect(problem).not.toMatch(/can't be read|the file:/);
  });

  it("names the reason once when another site's brand doesn't fit as a whole", () => {
    expect(() => readBundle({ kind: BUNDLE_KIND, version: 1, brand: [], guide: null, sources: { version: 1, sources: [] } })).toThrow(/^That brand file can't be used: (?!the file:)\S.*\.$/);
  });
});
