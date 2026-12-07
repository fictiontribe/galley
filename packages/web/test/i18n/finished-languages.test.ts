/** A language listed as finished (picked from the browser, shown without "(preview)") must really be: every message translated, none a draft or stale. */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FINISHED_LANGUAGES, SOURCE_LANGUAGE } from "../../src/lib/language";

const LOCALES = join(dirname(fileURLToPath(import.meta.url)), "../../src/locales");
const read = (tag: string): Record<string, unknown> => JSON.parse(readFileSync(join(LOCALES, `${tag}.json`), "utf8")) as Record<string, unknown>;

describe("finished languages", () => {
  const english = read(SOURCE_LANGUAGE);

  for (const language of FINISHED_LANGUAGES) {
    if (language === SOURCE_LANGUAGE) continue;
    it(`${language} has every message, none a draft`, () => {
      const catalog = read(language);
      const missing = Object.keys(english).filter((id) => !(id in catalog));
      const drafts = Object.entries(catalog).filter(([, entry]) => typeof entry === "object" && entry !== null && (entry as { draft?: boolean }).draft === true).map(([id]) => id);
      expect({ missing, drafts }).toEqual({ missing: [], drafts: [] });
    });
  }

  it("always include the source language", () => {
    expect(FINISHED_LANGUAGES.has(SOURCE_LANGUAGE)).toBe(true);
  });
});
