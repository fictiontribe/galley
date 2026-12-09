/**
 * The built-in catalogue's words said on the server (kit-words.ts) read in
 * English exactly as kit-catalog.ts writes them, and follow the request's
 * language. kit-catalog.ts keeps the English as data; this holds the two
 * together.
 */
import { afterEach, describe, expect, it } from "vitest";
import { FORM_PROVIDERS, SCRIPT_INTEGRATIONS } from "../src/kit-catalog";
import { formProviderIn, scriptIntegrationIn } from "../src/kit-words";
import { format, setCatalogForTests } from "../src/messages/language";
import { englishOf } from "../src/messages/said";

afterEach(() => setCatalogForTests("fr", null));

describe("the built-in catalogue's words on the server", () => {
  it("read in English as kit-catalog.ts writes them", () => {
    for (const entry of FORM_PROVIDERS) expect(formProviderIn(entry, englishOf), entry.id).toEqual(entry);
    for (const entry of SCRIPT_INTEGRATIONS) expect(scriptIntegrationIn(entry, englishOf), entry.kind).toEqual(entry);
  });

  it("are said in another language, and leave an entry they don't know as it is", () => {
    setCatalogForTests("fr", { yhz0fzma: "Envoie vers un formulaire HubSpot.", b1br4h7t: "Un conteneur qui charge vos autres balises." });
    const hubspot = formProviderIn(FORM_PROVIDERS.find((entry) => entry.id === "hubspot")!, (said) => format(said, "fr"));
    const gtm = scriptIntegrationIn(SCRIPT_INTEGRATIONS.find((entry) => entry.kind === "gtm")!, (said) => format(said, "fr"));
    const plugins = { id: "fathom-forms", name: "Fathom", description: "A plugin's own line.", settings: [{ key: "site", label: "Site" }], canImportFields: false };

    expect(hubspot.description).toBe("Envoie vers un formulaire HubSpot.");
    expect(hubspot.settings.map((setting) => setting.key)).toEqual(["portalId", "formId", "region"]);
    expect(gtm.description).toBe("Un conteneur qui charge vos autres balises.");
    expect(formProviderIn(plugins, (said) => format(said, "fr"))).toEqual(plugins);
  });
});
