/**
 * The setup screens' words for the built-in hosts and storage services are
 * said where the answer is made, in the language of whoever asks; never
 * kept formatted from an earlier answer. Ids, URLs and limits stay as data.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createDeployService } from "../../src/deploy/index";
import { createMediaStorageService } from "../../src/media-storage/service";
import { setCatalogForTests, withLanguage } from "../../src/messages/language";
import { createEventBus } from "../../src/site/index";
import type { Settings } from "../../src/types";
import { tempDir } from "../workspace/helpers";

const FRENCH = {
  plcf61tc: "Gratuit pour la plupart des petits sites.",
  svvciy81: "Des fichiers de tout type, servis depuis votre adresse.",
};

afterEach(() => setCatalogForTests("fr", null));

const asking = <T>(language: "en" | "fr", run: () => T) => withLanguage({ language, installDefault: null }, run);

describe("the built-in setup words", () => {
  it("are said in the asker's language each time a host list is asked for", async () => {
    setCatalogForTests("fr", FRENCH);
    const deploy = createDeployService({
      home: tempDir("setup-words-"),
      settings: { readSecret: async () => null, get: async () => ({}) as Settings, setSecret: async (name) => ({ name, configured: false, source: null }) },
      events: createEventBus(),
      env: {},
    });
    const french = (await asking("fr", () => deploy.targets())).find((target) => target.id === "cloudflare")!;
    const english = (await asking("en", () => deploy.targets())).find((target) => target.id === "cloudflare")!;

    expect(french.blurb).toBe("Gratuit pour la plupart des petits sites.");
    expect(english.blurb).toBe("Free for most small sites, fast everywhere, and its access key can be limited to just this job.");
    expect(french.limits).toEqual(english.limits);
    expect(french.keyUrl).toBe(english.keyUrl);
    expect(english.credentials[0]).toMatchObject({ secret: "cloudflare", label: "Cloudflare access key" });
  });

  it("are said in the asker's language each time the storage services are asked for", () => {
    setCatalogForTests("fr", FRENCH);
    const storage = createMediaStorageService({ home: tempDir("setup-words-media-"), env: {} });
    const french = asking("fr", () => storage.connectors()).find((connector) => connector.id === "r2")!;
    const english = asking("en", () => storage.connectors()).find((connector) => connector.id === "r2")!;

    expect(french.blurb).toBe("Des fichiers de tout type, servis depuis votre adresse.");
    expect(english.blurb).toBe("Files of any kind, served from your own address. No charge for visitors downloading them.");
    expect(french.fields.map((field) => field.id)).toEqual(english.fields.map((field) => field.id));
    expect(asking("en", () => storage.connectors()).map((connector) => connector.name)).toEqual(["Cloudflare R2", "Amazon S3", "Another S3-compatible store", "Cloudflare Images"]);
  });
});
