/**
 * Translating a page whose sections have other versions: the target page
 * keeps its own, a new translation starts with none, and a page that
 * refuses part of its translation is left as it was and stays out of date.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createSettingsService } from "../../src/ai/settings";
import { createI18nService } from "../../src/i18n";
import { readManifest } from "../../src/i18n/manifest";
import { createEventBus } from "../../src/site";
import type { JsonValue } from "../../src/types";
import { cleanupAll, disposeAll, makeSite, openSite, tempDir } from "../site/helpers";

afterEach(async () => {
  await disposeAll();
  cleanupAll();
});

const SOURCE = "src/content/pages/lantern.md";
const TARGET = "src/content/pages/es/lantern.md";
const TARGET_VERSIONS = [{ audience: "returning", fields: { heading: "Bienvenido de nuevo al muelle norte" }, writtenAgainst: "def456" }];
const MEMORY: Array<[string, string]> = [
  ["About the lantern", "Sobre el farol"],
  ["The lantern, again", "El farol, otra vez"],
  ["A small light with a long history", "Una luz pequeña con una larga historia"],
  ["It has stood on the pier for a hundred years.", "Lleva cien años en el muelle."],
];

/** A site whose lantern page has a hero with other versions, and memory for every one of its words, so translating needs no model. */
async function translatable() {
  const root = makeSite();
  const page = [
    "---",
    "title: About the lantern",
    "sections:",
    "  - type: hero",
    "    _key: kherokey",
    "    heading: A small light with a long history",
    "    _variants:",
    "      - audience: returning",
    "        fields:",
    "          heading: Welcome back to the north pier",
    "        writtenAgainst: abc123",
    "---",
    "",
    "It has stood on the pier for a hundred years.",
    "",
  ].join("\n");

  writeFileSync(join(root, SOURCE), page);
  const { site } = await openSite(root);
  const settings = createSettingsService({ home: tempDir("i18n-home-"), env: { PATH: process.env.PATH } });
  const service = createI18nService({ settings, events: createEventBus(), env: { PATH: process.env.PATH } });

  await service.saveConfig(site, { defaultLocale: "en", locales: [{ code: "en", label: "British English" }, { code: "es", label: "Español" }] });
  await service.saveMemory(site, {
    version: 1,
    entries: MEMORY.map(([source, target], index) => ({ id: String(index), sourceLocale: "en", targetLocale: "es", source, target, updatedAt: "" })),
  });
  const translate = async () => {
    let status = await service.startTranslation(site, { paths: [SOURCE], targetLocales: ["es"], mode: "all" });

    for (let round = 0; round < 80 && status.job.state === "running"; round += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      status = service.translationStatus(status.job.id) ?? status;
    }
    return status.items[0]!;
  };
  const sections = async () => (await site.readEntry(TARGET)).data.sections as Array<{ [key: string]: JsonValue }>;

  return { root, site, service, translate, sections };
}

describe("translating a page with sections that have other versions", () => {
  it("starts a new translation with no versions, and keeps the target's own through a re-translation", async () => {
    const { site, service, translate, sections } = await translatable();

    expect((await translate()).jobState).toBe("reused_tm");
    expect(await sections()).toEqual([{ type: "hero", _key: "kherokey", heading: "Una luz pequeña con una larga historia" }]);
    await site.updateEntry(TARGET, [{ op: "set", path: ["sections", 0, "_variants"], value: TARGET_VERSIONS }]);
    expect((await translate()).jobState).toBe("reused_tm");
    expect((await sections())[0]!._variants).toEqual(TARGET_VERSIONS);
    service.dispose();
  });

  it("fails the page and changes nothing on it when the page has other versions the source lacks", async () => {
    const { root, site, service, translate } = await translatable();

    await translate();
    const before = (await readManifest(site)).links[TARGET]!;

    await site.updateEntry(TARGET, [{ op: "insert", path: ["sections"], index: 1, value: { type: "faq", _key: "kfaqonly", heading: "Preguntas", _variants: TARGET_VERSIONS } }]);
    await site.updateEntry(SOURCE, [{ op: "set", path: ["title"], value: "The lantern, again" }]);
    const bytes = readFileSync(join(root, TARGET));
    const item = await translate();

    expect(item.jobState).toBe("failed");
    expect(readFileSync(join(root, TARGET))).toEqual(bytes);
    expect(item.reason).toBe(
      "This page has other versions of sections that the British English page doesn't, so translating it again would drop them. Nothing was changed. Remove those versions here, or add the sections to the British English page first."
    );
    expect((await readManifest(site)).links[TARGET]).toEqual(before);
    service.dispose();
  });
});
