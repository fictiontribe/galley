/**
 * The built-in form destinations and scripts are said in the app's language
 * from the web's own messages (features/plugins/kitWords.ts), keyed by entry
 * id and setting key, never by matching English. In English they read as core
 * kit-catalog.ts writes them; a plugin's entry keeps its own words.
 */
import { afterAll, describe, expect, it } from "vitest";
import { FORM_PROVIDERS, SCRIPT_INTEGRATIONS } from "@galley/core/kit-catalog";
import { providerInfo } from "@/features/forms/logic/providers";
import { spokenFormProvider, spokenScriptIntegration } from "@/features/plugins/kitWords";
import { integrationOf } from "@/features/scripts/logic/entries";
import { setCatalogForTests, showLanguage } from "@/lib/intl";

afterAll(() => void showLanguage("en"));

describe("the built-in catalogue's words in the app", () => {
  it("read in English as kit-catalog.ts writes them", async () => {
    await showLanguage("en");
    for (const entry of FORM_PROVIDERS) expect(spokenFormProvider(entry), entry.id).toEqual(entry);
    for (const entry of SCRIPT_INTEGRATIONS) expect(spokenScriptIntegration(entry), entry.kind).toEqual(entry);
  });

  it("follow the app's language by id, where the pickers and cards look entries up", async () => {
    setCatalogForTests("fr", {
      vr4s3xc2: { message: "Envoie vers un formulaire HubSpot.", source: "00000000" },
      nl3ymvwf: { message: "Un conteneur qui charge vos autres balises.", source: "00000000" },
    });
    await showLanguage("fr");
    expect(providerInfo("hubspot")?.description).toBe("Envoie vers un formulaire HubSpot.");
    expect(integrationOf("gtm")?.description).toBe("Un conteneur qui charge vos autres balises.");
    expect(providerInfo("hubspot")?.settings.map((setting) => setting.pattern)).toEqual(FORM_PROVIDERS.find((entry) => entry.id === "hubspot")!.settings.map((setting) => setting.pattern));
  });
});
