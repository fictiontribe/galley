/** The check that keeps the server's catalogs out of the browser: it passes on a clean bundle and fails on one that carries a server translation, escaped or not. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("../../../../scripts/i18n/check-web-bundle.mjs", import.meta.url));
const { findServerWords } = (await import(script)) as { findServerWords: (dist: string, catalogs: string, webCatalogs?: string) => string[] };

const folders: string[] = [];
afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true })));

function bundle(js: string): { dist: string; catalogs: string } {
  const folder = mkdtempSync(join(tmpdir(), "galley-web-bundle-"));
  folders.push(folder);
  mkdirSync(join(folder, "dist/assets"), { recursive: true });
  mkdirSync(join(folder, "locales"));
  writeFileSync(join(folder, "dist/assets/index.js"), js);
  writeFileSync(join(folder, "locales/en.json"), JSON.stringify({ a1: { message: "That site isn't open here.", files: [] } }));
  writeFileSync(join(folder, "locales/ru.json"), JSON.stringify({ a1: { message: "Этот сайт здесь не открыт.", source: "00000000" } }));
  writeFileSync(join(folder, "locales/en-XA.json"), JSON.stringify({ a1: { message: "[Ŧħȧȧȧŧ şīīīŧḗḗḗ īīīşƞ''ŧ ǿǿǿƥḗḗƞ ħḗḗřḗḗ.]", source: "00000000" } }));
  return { dist: join(folder, "dist"), catalogs: join(folder, "locales") };
}

describe("check-web-bundle", () => {
  it("passes a bundle with none of the server's translations, its English included", () => {
    const { dist, catalogs } = bundle(`const m = "That site isn't open here.";`);
    expect(findServerWords(dist, catalogs)).toEqual([]);
  });

  it("leaves out a message the web has too, in its own words", () => {
    const { dist, catalogs } = bundle(`const m = "Этот сайт здесь не открыт.";`);
    const web = join(dist, "..", "web-locales");
    mkdirSync(web);
    writeFileSync(join(web, "en.json"), JSON.stringify({ w1: { message: "That site isn't open here.", files: [] } }));
    expect(findServerWords(dist, catalogs, web)).toEqual([]);
  });

  it("leaves out a translation that keeps the English as it is", () => {
    const { dist, catalogs } = bundle(`const label = "Secret Access Key";`);
    writeFileSync(join(catalogs, "en.json"), JSON.stringify({ k1: { message: "Secret Access Key", files: [] } }));
    writeFileSync(join(catalogs, "zh-Hans.json"), JSON.stringify({ k1: { message: "Secret Access Key", source: "00000000" } }));
    expect(findServerWords(dist, catalogs)).toEqual([]);
  });

  it("finds a translation, written out or escaped", () => {
    const plain = bundle(`const m = "Этот сайт здесь не открыт.";`);
    expect(findServerWords(plain.dist, plain.catalogs)).toEqual([expect.stringContaining("ru a1")]);
    const escaped = bundle(`const m = "\\u042d\\u0442\\u043e\\u0442 \\u0441\\u0430\\u0439\\u0442 \\u0437\\u0434\\u0435\\u0441\\u044c \\u043d\\u0435 \\u043e\\u0442\\u043a\\u0440\\u044b\\u0442.";`);
    expect(findServerWords(escaped.dist, escaped.catalogs)).toEqual([expect.stringContaining("ru a1")]);
  });
});
