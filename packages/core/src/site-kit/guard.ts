/**
 * The write surface's rule for a form's custom code (Principle 6). A
 * `script` action runs on every visitor's browser with the page's
 * privileges, so adding or changing one is a build-mode change: refused in
 * content mode (the assistant or an AI tool editing content, which is also
 * what an "agent" write without a mode counts as), and refused when the site
 * doesn't allow build mode, or the person's account can't use build mode.
 * Removing one, or editing anything else in the form, is ordinary content
 * editing.
 */
import { say, type Said } from "../messages/said";
import { BUILD_MODE_LEVEL } from "../install/route-access";
import { BUILD_MODE_REFUSAL, callerMay, callerRefusal, callerViaPreview } from "../install/caller";
import { normalizePath } from "../content/entries/paths";
import { pageSaveRefusal } from "../site/content-code";
import type { AgentMode, ChangeOrigin, Collection } from "../types";
import { SCRIPTS_FILE } from "./detect";

type Json = Record<string, unknown>;

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Whether `raw` is a safe web or root-relative URL (never `javascript:`, `data:`, `vbscript:`, `file:`, `//`, or `/\`). */
function isSafeSiteUrl(raw: unknown, allowAnchor = false): boolean {
  if (typeof raw !== "string") return true;
  const value = raw.trim();

  if (!value) return true;
  if (CONTROL_CHARS.test(value)) return false;
  if (value.startsWith("/")) return !value.startsWith("//") && !value.startsWith("/\\");
  if (allowAnchor && value.startsWith("#")) return true;
  try {
    const parsed = new URL(value);

    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function unsafeFormUrls(text: string | null): string[] {
  if (text === null) return [];
  let data: unknown;

  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return [];
  const doc = data as Json;
  const found: string[] = [];

  if (Array.isArray(doc.afterSubmit)) {
    for (const action of doc.afterSubmit) {
      if (!action || typeof action !== "object") continue;
      const item = action as Json;

      if ((item.type === "download" || item.type === "redirect") && !isSafeSiteUrl(item.url)) {
        found.push(`afterSubmit:${String(item.type)}:${String(item.url ?? "")}`);
      }
    }
  }
  if (Array.isArray(doc.destinations)) {
    for (const destination of doc.destinations) {
      if (!destination || typeof destination !== "object") continue;
      const dest = destination as Json;
      const settings = dest.settings;

      if (settings && typeof settings === "object" && !Array.isArray(settings)) {
        const endpoint = (settings as Json).endpoint;

        if (!isSafeSiteUrl(endpoint)) found.push(`destination:endpoint:${String(endpoint ?? "")}`);
      }
    }
  }
  return found;
}

function addedUnsafeFormUrls(before: string | null, after: string): string[] {
  const left = [...unsafeFormUrls(before)];

  return unsafeFormUrls(after).filter((entry) => {
    const at = left.indexOf(entry);

    if (at === -1) return true;
    left.splice(at, 1);
    return false;
  });
}

function unsafePolicyUrl(text: string | null): string | null {
  if (text === null) return null;
  let data: unknown;

  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const consent = data && typeof data === "object" && !Array.isArray(data) ? (data as Json).consent : undefined;
  const banner = consent && typeof consent === "object" && !Array.isArray(consent) ? (consent as Json).banner : undefined;
  const policyUrl = banner && typeof banner === "object" && !Array.isArray(banner) ? (banner as Json).policyUrl : undefined;

  return typeof policyUrl === "string" && policyUrl.trim() !== "" && !isSafeSiteUrl(policyUrl, true) ? policyUrl : null;
}

function scriptCodes(text: string | null): string[] {
  if (text === null) return [];
  let data: unknown;

  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const actions = data && typeof data === "object" && !Array.isArray(data) ? (data as Json).afterSubmit : undefined;

  return Array.isArray(actions) ? actions.filter((action): action is Json => !!action && typeof action === "object" && (action as Json).type === "script").map((action) => String(action.code ?? "")) : [];
}

/** The code a new version adds that the old one didn't have. */
export function addedFormCode(before: string | null, after: string): string[] {
  const left = [...scriptCodes(before)];

  return scriptCodes(after).filter((code) => {
    const at = left.indexOf(code);

    if (at === -1) return true;
    left.splice(at, 1);
    return false;
  });
}

/** Why this write of a form file may not add custom code, or null when it may. */
export function formCodeRefusal(before: string | null, after: string, who: { origin: ChangeOrigin; mode?: AgentMode; allowBuild: boolean }): Said | null {
  const unsafeUrls = addedUnsafeFormUrls(before, after);
  const addsScript = addedFormCode(before, after).length > 0;

  if (!addsScript && unsafeUrls.length === 0) return null;
  // A save the previewed page asked for is the page's, not the person's: held to the lowest level whoever is signed in.
  if (callerViaPreview()) return pageSaveRefusal();
  const mode = who.mode ?? (who.origin === "agent" ? "content" : undefined);

  if (unsafeUrls.length > 0 && (mode === "content" || !callerMay(BUILD_MODE_LEVEL))) {
    return say({ id: "mkzhkyce", defaultMessage: "Form action and download addresses must use https://, http://, or a site path starting with /. Nothing was changed." });
  }
  if (!addsScript) return null;
  // i18n: Build mode lets the assistant change the site's code (glossary).
  if (mode === "content") return say({ id: "apjzqard", defaultMessage: "Custom code in a form runs in every visitor's browser, so it can only be added in build mode. Nothing was changed." });
  // The person in the app counts as build mode here, so their account must allow build mode too.
  if (!callerMay(BUILD_MODE_LEVEL)) return callerRefusal(BUILD_MODE_REFUSAL);
  // i18n: Build mode lets the assistant change the site's code (glossary).
  if (!who.allowBuild) return say({ id: "wz262kce", defaultMessage: "Custom code in a form can only be added on sites that allow build mode. Nothing was changed." });
  return null;
}

// ── The site kit's scripts file: the scripts that run on every page

/** A value as JSON with its object keys in order, so the same settings compare equal however they were written. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as Json)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson((value as Json)[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * What runs from a scripts file: each script that is on, by what makes its code
 * (its kind and settings — a custom one is written from them as it is — and
 * whether it also runs in the preview). Null when the text isn't JSON.
 */
function runningScripts(text: string | null): string[] | null {
  if (text === null) return [];
  let data: unknown;

  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const scripts = data && typeof data === "object" && !Array.isArray(data) ? (data as Json).scripts : undefined;

  if (!Array.isArray(scripts)) return [];
  return scripts
    .filter((entry): entry is Json => !!entry && typeof entry === "object" && (entry as Json).enabled === true)
    .map((entry) => stableJson({ kind: entry.kind, settings: entry.settings, inPreview: entry.inPreview }));
}

/** The scripts a new version of the scripts file turns on or changes that the old one didn't run. A file that isn't JSON counts as a change. */
export function addedScripts(before: string | null, after: string): string[] {
  const now = runningScripts(after);

  if (now === null) return ["(a scripts file that can't be read)"];
  const left = [...(runningScripts(before) ?? [])];

  return now.filter((code) => {
    const at = left.indexOf(code);

    if (at === -1) return true;
    left.splice(at, 1);
    return false;
  });
}

/** Whether `path` is the site kit's scripts file: tagged so, at its usual place, or a data file named scripts.json. */
export function isScriptsFile(path: string, collection: Collection | null): boolean {
  const normal = normalizePath(path);

  return collection?.kit === "scripts" || normal === SCRIPTS_FILE || (collection?.kind === "data" && /(^|\/)scripts\.json$/i.test(normal));
}

/**
 * Why this write of the scripts file may not turn on or change a script, or
 * null when it may. Every script on runs in every visitor's browser, so adding
 * or changing one is a build-mode change, gated as a form's custom code is:
 * refused for a save the previewed page asked for, in content mode, below the
 * build-mode level, and where the site doesn't allow build mode. Turning one
 * off, removing it, or editing its label, placement or consent is content.
 */
export function scriptCodeRefusal(before: string | null, after: string, who: { origin: ChangeOrigin; mode?: AgentMode; allowBuild: boolean }): Said | null {
  const beforePolicy = unsafePolicyUrl(before);
  const afterPolicy = unsafePolicyUrl(after);
  const addsUnsafePolicy = afterPolicy !== null && afterPolicy !== beforePolicy;
  const addsScripts = addedScripts(before, after).length > 0;

  if (!addsScripts && !addsUnsafePolicy) return null;
  if (callerViaPreview()) return pageSaveRefusal();
  const mode = who.mode ?? (who.origin === "agent" ? "content" : undefined);

  if (addsUnsafePolicy && (mode === "content" || !callerMay(BUILD_MODE_LEVEL))) {
    return say({ id: "xi14gq32", defaultMessage: "The consent banner's privacy policy link must use https://, http://, /, or #. Nothing was changed." });
  }
  if (!addsScripts) return null;
  // Each sentence says why and what the person can do instead. Where the site keeps build mode off nobody may, so that
  // comes first (asking someone with build mode wouldn't help); then the account's level; then the mode.
  if (!who.allowBuild) return SCRIPT_BUILD_OFF_REFUSAL;
  if (!callerMay(BUILD_MODE_LEVEL)) return callerRefusal(SCRIPT_LEVEL_REFUSAL);

  return mode === "content" ? SCRIPT_CONTENT_MODE_REFUSAL : null;
}

/** Said when an account below build-mode level would turn a script on or change one that is on. */
// i18n: “Owner” and “editor” are account roles; “this editor” is this app. Build mode lets the assistant change the site's code (glossary).
export const SCRIPT_LEVEL_REFUSAL = say({ id: "yt3x37sa", defaultMessage: "A script on the site's pages runs in every visitor's browser, so only an account with build mode may turn one on or change one. You can turn one off, remove it, or change where it loads. Ask an owner or an editor of this editor." });
/** Said when the site's settings keep build mode off. */
// i18n: “Allow build mode” is a setting's label, and Site settings › Assistant where it is; “Owner” is an account role. Build mode lets the assistant change the site's code (glossary).
export const SCRIPT_BUILD_OFF_REFUSAL = say({ id: "vbeqbygh", defaultMessage: "A script on the site's pages runs in every visitor's browser, and this site's settings keep build mode off, so scripts can't be turned on or changed. An owner can turn on “Allow build mode” in Site settings › Assistant. Nothing was changed." });
/** Said in content mode: the assistant in a content conversation, or a write of the file that isn't in build mode. */
// i18n: Build mode lets the assistant change the site's code (glossary). Scripts is the screen of that name.
export const SCRIPT_CONTENT_MODE_REFUSAL = say({ id: "i7hmmeuq", defaultMessage: "A script on the site's pages runs in every visitor's browser, so it can only be turned on or changed in build mode: on the Scripts screen, or by the assistant in a build-mode conversation. Nothing was changed." });
