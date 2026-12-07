/**
 * "What loads where": for one page address, the scripts the site would load
 * there, in order, and what each waits for — computed from the setup file
 * with the same page rules the runtime uses.
 */
import type { ConsentCategory, ConsentSettings, ScriptEntry, ScriptsConfig } from "@galley/core/kit";
import { currentIntl } from "@/lib/intl";
import { consentOf, loadOf, scriptName } from "./entries";
import { pageVerdict } from "./match";

export interface PageLoad {
  index: number;
  id: string;
  name: string;
  load: NonNullable<ScriptEntry["load"]>;
  consent: ConsentCategory;
  /** What has to happen before it loads, in words. */
  waitsFor: string | null;
}

export interface Skipped {
  index: number;
  name: string;
  reason: string;
}

/** Whether a category needs the visitor's agreement first under these consent settings. */
export function needsAgreement(category: ConsentCategory, consent: ConsentSettings | undefined): boolean {
  if (category === "necessary") return false;
  const mode = consent?.mode ?? "none";
  if (mode === "none") return false;
  return !(consent?.defaults ?? []).includes(category);
}

function waitsFor(entry: ScriptEntry, consent: ConsentSettings | undefined): string | null {
  const category = consentOf(entry);
  if (!needsAgreement(category, consent)) return null;
  const intl = currentIntl();
  return consent?.mode === "external"
    ? intl.formatMessage(
        /* i18n: Scripts, What loads where: what a script waits for before it loads, when another consent tool
           (the site's own) asks visitors. {category} is the consent category the script needs. */
        { id: "omzdgiyf", defaultMessage: "Waits until your consent tool allows {category, select, analytics {analytics} marketing {marketing} preferences {preferences} other {{category}}}" },
        { category },
      )
    : intl.formatMessage(
        /* i18n: Scripts, What loads where: what a script waits for before it loads, when the site's own banner
           asks visitors. {category} is the consent category the script needs. */
        { id: "qt6mdzth", defaultMessage: "Waits until the visitor allows {category, select, analytics {analytics} marketing {marketing} preferences {preferences} other {{category}}}" },
        { category },
      );
}

/** The scripts that load on `address` (live site, not preview), in file order, and the ones that don't with why. */
export function loadsAt(config: ScriptsConfig, address: string, options: { preview?: boolean } = {}): { loads: PageLoad[]; skipped: Skipped[] } {
  const intl = currentIntl();
  const loads: PageLoad[] = [];
  const skipped: Skipped[] = [];
  config.scripts.forEach((entry, index) => {
    const name = scriptName(entry);
    if (!entry.enabled) {
      return void skipped.push({
        index,
        name,
        // i18n: Scripts, What loads where: why a script doesn't load on the address, beside its name. Short.
        reason: intl.formatMessage({ id: "jl8sq8tr", defaultMessage: "Switched off" }),
      });
    }
    if (options.preview && !entry.inPreview) {
      return void skipped.push({
        index,
        name,
        // i18n: Scripts, What loads where: why a script doesn't load: it is set not to load in the preview. Short.
        reason: intl.formatMessage({ id: "tfaj9wt8", defaultMessage: "Not loaded in preview" }),
      });
    }
    const verdict = pageVerdict(entry, address);
    if (!verdict.loads) {
      const reason = verdict.because
        ? /* i18n: Scripts, What loads where: why a script doesn't load on the address. {pattern} is a page address pattern such as /admin/**. */ intl.formatMessage(
            { id: "ml8ergub", defaultMessage: "Not on pages matching {pattern}" },
            { pattern: verdict.because.pattern },
          )
        : /* i18n: Scripts, What loads where: why a script doesn't load on the address. {patterns} is the list of page address patterns it loads on, such as /pricing/*. */ intl.formatMessage(
            { id: "thawduwo", defaultMessage: "Only on {patterns}" },
            { patterns: (entry.include ?? []).join(", ") },
          );
      return void skipped.push({ index, name, reason });
    }
    loads.push({ index, id: entry.id, name, load: loadOf(entry), consent: consentOf(entry), waitsFor: waitsFor(entry, config.consent) });
  });
  return { loads, skipped };
}
