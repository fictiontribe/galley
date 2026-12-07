/**
 * Provider and integration settings, checked against the catalogue: the
 * required ones, and each one's pattern — with a plain message that shows
 * the catalogue's placeholder as the example.
 */
import type { JsonValue } from "@galley/core/types";
import type { FormProviderInfo } from "@galley/core/kit";
import { currentIntl } from "@/lib/intl";
import { settingText } from "./json";

export type SettingSpec = FormProviderInfo["settings"][number];

/** What's wrong with one setting, or null. Empty optional settings are fine. */
export function settingProblem(spec: SettingSpec, value: JsonValue | undefined): string | null {
  const intl = currentIntl();
  const text = settingText(value).trim();
  if (!text) {
    if (!spec.required) return null;
    /* i18n: Under a required setting left empty, for a form destination (Forms) or a script (Scripts). {setting} is the setting's name as
       its catalogue gives it, such as “Hub ID” or “Measurement ID”. */
    return intl.formatMessage({ id: "wvnoutpg", defaultMessage: "Add the {setting}." }, { setting: spec.label });
  }
  if (!spec.pattern) return null;
  let pattern: RegExp;
  try {
    pattern = new RegExp(spec.pattern);
  } catch {
    return null;
  }
  if (pattern.test(text)) return null;
  if (!spec.placeholder) {
    // i18n: Under a setting that doesn't look right, for a form destination (Forms) or a script (Scripts). {setting} is the setting's name, such as “Hub ID”.
    return intl.formatMessage({ id: "beek2pmp", defaultMessage: "Check the {setting}." }, { setting: spec.label });
  }
  /* i18n: Under a setting that doesn't look right, for a form destination (Forms) or a script (Scripts). {setting} is the setting's name, such as
     “Hub ID”; {sample} is a sample value, such as 12345678 or G-XXXXXXX. {stop} is yes when the sentence needs a full stop after the sample,
     no when the sample already ends in one (or in “…”). */
  return intl.formatMessage(
    { id: "a6r6r6ke", defaultMessage: "{stop, select, no {Check the {setting} — it usually looks like {sample}} other {Check the {setting} — it usually looks like {sample}.}}" },
    { setting: spec.label, sample: spec.placeholder, stop: /[.…]$/.test(spec.placeholder) ? "no" : "yes" },
  );
}

/** Every setting's problem, keyed by setting. */
export function settingProblems(specs: readonly SettingSpec[], settings: { [key: string]: JsonValue }): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const spec of specs) {
    const problem = settingProblem(spec, settings[spec.key]);
    if (problem) problems[spec.key] = problem;
  }
  return problems;
}

/** Whether the settings are complete enough to use (required ones present and well-formed). */
export function settingsReady(specs: readonly SettingSpec[], settings: { [key: string]: JsonValue }): boolean {
  return Object.keys(settingProblems(specs, settings)).length === 0;
}
