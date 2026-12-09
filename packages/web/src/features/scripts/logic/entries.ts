/**
 * Scripts as entries in the setup file: what a new one starts as (the
 * catalogue's placement and consent, a sensible loading time), and the plain
 * words for each choice.
 */
import type { JsonValue } from "@galley/core/types";
import type { ConsentCategory, ScriptEntry, ScriptIntegrationInfo } from "@galley/core/kit";
import { SCRIPT_INTEGRATIONS } from "@galley/core/kit-catalog";
import { settingText } from "@/features/forms/logic/json";
import { pluginScriptIntegration } from "@/features/plugins/catalog";
import { spokenScriptIntegration } from "@/features/plugins/kitWords";
import { message, type Descriptor } from "@/lib/intl";

/** The built-in catalogue first, in the app's language; then a kind a plugin active for the site adds (from the last catalogue read). */
export function integrationOf(kind: string): ScriptIntegrationInfo | null {
  const builtIn = SCRIPT_INTEGRATIONS.find((integration) => integration.kind === kind);
  return builtIn ? spokenScriptIntegration(builtIn) : pluginScriptIntegration(kind);
}

/** What a script is called in the app. */
export function scriptName(entry: Pick<ScriptEntry, "label" | "kind">): string {
  return entry.label?.trim() || integrationOf(entry.kind)?.name || entry.kind;
}

/** The setting that identifies the script (the container, measurement or pixel id), or the address of a custom one. */
export function primarySetting(entry: Pick<ScriptEntry, "kind" | "settings">): string | null {
  const integration = integrationOf(entry.kind);
  const key = entry.kind === "custom" ? (settingText(entry.settings.src) ? "src" : null) : (integration?.settings.find((setting) => setting.required)?.key ?? integration?.settings[0]?.key ?? null);
  if (!key) return null;
  const value = settingText(entry.settings[key]).trim();
  return value || null;
}

/** When a script loads, unless the person chooses otherwise. Tag managers and analytics start with the page; chat waits for a first tap. */
export function defaultLoad(integration: ScriptIntegrationInfo): NonNullable<ScriptEntry["load"]> {
  if (integration.category === "tag-manager" || integration.category === "analytics") return "eager";
  if (integration.category === "support") return "interaction";
  return "idle";
}

/** A new entry for an integration, with an id no other script has. Keys in reading order. */
export function newScript(integration: ScriptIntegrationInfo, settings: { [key: string]: JsonValue }, taken: Iterable<string>): ScriptEntry {
  const used = new Set(taken);
  let id = integration.kind;
  for (let n = 2; used.has(id); n++) id = `${integration.kind}-${n}`;
  const clean: { [key: string]: JsonValue } = {};
  for (const [key, value] of Object.entries(settings)) if (settingText(value).trim()) clean[key] = typeof value === "string" ? value.trim() : value;
  return {
    id,
    kind: integration.kind,
    enabled: true,
    settings: clean,
    placement: integration.defaultPlacement,
    load: defaultLoad(integration),
    consent: integration.defaultConsent,
  };
}

/** When a script loads, as the switch and the hint under it say it. */
export const LOAD_WORDS: Record<NonNullable<ScriptEntry["load"]>, { label: Descriptor; line: Descriptor }> = {
  eager: {
    // i18n: Scripts: a choice of when a script loads (a segmented control and a fact in the script's row). Short.
    label: message({ id: "uqd35fgv", defaultMessage: "Straight away" }),
    // i18n: Scripts: the line under "When it loads" when "Straight away" is chosen.
    line: message({ id: "jchrxbjc", defaultMessage: "Loads with the page. Needed for tags that must see the first page view." }),
  },
  idle: {
    // i18n: Scripts: a choice of when a script loads: once the page is idle. Short.
    label: message({ id: "tss5wl41", defaultMessage: "When idle" }),
    // i18n: Scripts: the line under "When it loads" when "When idle" is chosen.
    line: message({ id: "mj6ooq89", defaultMessage: "Waits until the page has finished loading, so it doesn’t slow the page down." }),
  },
  interaction: {
    // i18n: Scripts: a choice of when a script loads: at the visitor's first interaction with the page. Short.
    label: message({ id: "ptiw580j", defaultMessage: "First interaction" }),
    // i18n: Scripts: the line under "When it loads" when "First interaction" is chosen.
    line: message({ id: "k47gp2it", defaultMessage: "Waits for the visitor’s first scroll, tap or key press. Best for chat and pop-ups." }),
  },
};

/** The consent categories a script can ask for, as the app names and explains them. */
export const CONSENT_WORDS: Record<ConsentCategory, { label: Descriptor; line: Descriptor }> = {
  necessary: {
    // i18n: Scripts: a consent category (the kind of agreement a script needs from the visitor). Short: a chip and a segmented control.
    label: message({ id: "c42haqtn", defaultMessage: "Necessary" }),
    // i18n: Scripts: what the "Necessary" consent category means.
    line: message({ id: "x9u3g8k6", defaultMessage: "Always loads. Only for scripts the site can’t work without, or that keep no record of the visitor." }),
  },
  analytics: {
    // i18n: Scripts: a consent category (the kind of agreement a script needs from the visitor). Short: a chip and a segmented control.
    label: message({ id: "e0gedweb", defaultMessage: "Analytics" }),
    // i18n: Scripts: what the "Analytics" consent category means.
    line: message({ id: "qyzlrdd5", defaultMessage: "Measures visits. Loads once the visitor agrees to analytics." }),
  },
  marketing: {
    // i18n: Scripts: a consent category (the kind of agreement a script needs from the visitor). Short: a chip and a segmented control.
    label: message({ id: "ov1yg14p", defaultMessage: "Marketing" }),
    // i18n: Scripts: what the "Marketing" consent category means.
    line: message({ id: "v8vhq83f", defaultMessage: "Advertising and follow-up. Loads once the visitor agrees to marketing." }),
  },
  preferences: {
    // i18n: Scripts: a consent category (the kind of agreement a script needs from the visitor). Short: a chip and a segmented control.
    label: message({ id: "i09ikflb", defaultMessage: "Preferences" }),
    // i18n: Scripts: what the "Preferences" consent category means.
    line: message({ id: "k6bu2j8v", defaultMessage: "Remembers choices and powers extras like chat. Loads once the visitor agrees to preferences." }),
  },
};

/** Where in the page a script goes. */
export const PLACEMENT_WORDS: Record<NonNullable<ScriptEntry["placement"]>, Descriptor> = {
  // i18n: Scripts: where in the page's HTML a script is put: inside <head>. An option in a menu, and a line ending in a full stop in the Add a script dialog.
  head: message({ id: "ymicq8yd", defaultMessage: "In the page head" }),
  // i18n: Scripts: where in the page's HTML a script is put: first thing in <body>. An option in a menu, and a line in the Add a script dialog.
  "body-start": message({ id: "zydl2qml", defaultMessage: "At the start of the page" }),
  // i18n: Scripts: where in the page's HTML a script is put: last thing in <body>. An option in a menu, and a line in the Add a script dialog.
  "body-end": message({ id: "esye16xw", defaultMessage: "At the end of the page" }),
};

/** The catalogue's groups in the Add a script dialog. */
export const CATEGORY_WORDS: Record<ScriptIntegrationInfo["category"], Descriptor> = {
  // i18n: Add a script dialog: heading of a group of scripts in the catalogue (Google Tag Manager and the like). Also searched.
  "tag-manager": message({ id: "nclf2v26", defaultMessage: "Tag managers" }),
  // i18n: Add a script dialog: heading of a group of scripts in the catalogue. Also searched.
  analytics: message({ id: "t8pd40ze", defaultMessage: "Analytics" }),
  // i18n: Add a script dialog: heading of a group of scripts in the catalogue (ad tracking pixels). Also searched.
  advertising: message({ id: "pj6ezd31", defaultMessage: "Advertising" }),
  // i18n: Add a script dialog: heading of a group of scripts in the catalogue. Also searched.
  marketing: message({ id: "x1zixtu7", defaultMessage: "Marketing" }),
  // i18n: Add a script dialog: heading of a group of scripts in the catalogue (live chat and help widgets). Also searched.
  support: message({ id: "x9sz024b", defaultMessage: "Support and chat" }),
  // i18n: Add a script dialog: heading of the catalogue's last group of scripts. Also searched.
  other: message({ id: "xyo4s9xi", defaultMessage: "Other" }),
};

/** The consent category a script asks for (absent = the integration's default, or necessary). */
export function consentOf(entry: Pick<ScriptEntry, "consent" | "kind">): ConsentCategory {
  return entry.consent ?? integrationOf(entry.kind)?.defaultConsent ?? "necessary";
}

export function loadOf(entry: Pick<ScriptEntry, "load">): NonNullable<ScriptEntry["load"]> {
  return entry.load ?? "eager";
}
