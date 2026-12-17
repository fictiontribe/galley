/**
 * The personalization module stays pure: no import but `import type`, so
 * the web can use it and its JavaScript can be copied out of it as is.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const FOLDER = new URL("../../src/personalization/", import.meta.url);
const files = readdirSync(FOLDER).filter((name) => name.endsWith(".ts"));

describe("src/personalization", () => {
  it.each(files)("%s imports nothing but types", (name) => {
    const source = readFileSync(new URL(name, FOLDER), "utf8");
    const imports = source.split("\n").filter((line) => /^\s*import\b/.test(line));

    expect(imports.filter((line) => !/^import type \{[^}]*\} from "\.\.\/(kit|types)";$/.test(line))).toEqual([]);
    expect(source).not.toMatch(/\bimport\s*\(|\brequire\s*\(/);
    if (name !== "index.ts") expect(source).not.toMatch(/^export\b[^;]*\bfrom\b/m);
  });

  it("index.ts only re-exports its neighbours", () => {
    const source = readFileSync(new URL("index.ts", FOLDER), "utf8");
    const from = [...source.matchAll(/\bfrom\s+"([^"]+)"/g)].map((match) => match[1]);

    expect(from.length).toBeGreaterThan(0);
    expect(from.filter((specifier) => !/^\.\/(hash|markup|merge)$/.test(specifier!))).toEqual([]);
  });
});
