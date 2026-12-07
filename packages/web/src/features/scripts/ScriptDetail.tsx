import { useIntl } from "react-intl";
import type { ConsentCategory, ScriptEntry } from "@galley/core/kit";
import { Field, ProofMark, SegmentedControl, Select } from "@/ui";
import { useAllowBuild, useBuildByOthers } from "@/features/forms/file/assistant";
import { BoundText, BoundToggle } from "@/features/forms/file/Bound";
import { useEdits } from "@/features/forms/file/hooks";
import { ProviderSettings } from "@/features/forms/destinations/ProviderSettings";
import { settingText } from "@/features/forms/logic/json";
import { CONSENT_WORDS, LOAD_WORDS, PLACEMENT_WORDS, consentOf, integrationOf, loadOf } from "./logic/entries";
import { PagesEditor } from "./PagesEditor";

const CATEGORIES: ConsentCategory[] = ["necessary", "analytics", "marketing", "preferences"];

/** Everything about one script: its settings, pages, loading, consent, preview, and a note. */
export function ScriptDetail({ index, entry }: { index: number; entry: ScriptEntry }) {
  const intl = useIntl();
  const edits = useEdits();
  const allowBuild = useAllowBuild();
  const byOthers = useBuildByOthers();
  const integration = integrationOf(entry.kind);
  const p = (...rest: Array<string | number>) => ["scripts", index, ...rest];
  const load = loadOf(entry);
  const consent = consentOf(entry);
  const custom = entry.kind === "custom";
  const hasInline = settingText(entry.settings.inline).trim() !== "";
  const specs = (integration?.settings ?? []).filter((spec) => !(custom && spec.key === "inline" && !allowBuild));

  return (
    <div className="kit-script-detail">
      <div className="kit-script-detail__col">
        <BoundText
          path={p("label")}
          // i18n: Label of the field for a script's own name, shown in this app only (not on the site).
          label={intl.formatMessage({ id: "wo8ccysi", defaultMessage: "Name in this app" })}
          placeholder={integration?.name ?? entry.kind}
        />
        {specs.length > 0 ? (
          <ProviderSettings path={p("settings")} specs={specs} values={entry.settings} />
        ) : (
          <p className="g-hint">
            {/* i18n: In an open script, when its kind isn't one the catalogue knows (a plugin's that is off, or a typo). */ intl.formatMessage({
              id: "nij3u3eo",
              defaultMessage: "This kind of script isn’t in the catalogue; its settings stay as they are in the file.",
            })}
          </p>
        )}
        {custom && !allowBuild ? (
          <p className="g-margin-note kit-note">
            <ProofMark kind="reg" />
            <span>
              {byOthers
                ? hasInline
                  ? /* i18n: In an open custom script with code, for a Contributor (whose role doesn't include build mode). Editor and owner are roles. */ intl.formatMessage({
                      id: "hn6xft2k",
                      defaultMessage: "This script runs code written into the site. An editor or owner can change it.",
                    })
                  : /* i18n: In an open custom script, for a Contributor (whose role doesn't include build mode). Editor and owner are roles. */ intl.formatMessage({
                      id: "sod5303k",
                      defaultMessage: "An editor or owner can add custom code. A script address works for everyone.",
                    })
                : hasInline
                  ? /* i18n: In an open custom script with code, on a site whose settings keep build mode off. */ intl.formatMessage({
                      id: "tnwux401",
                      defaultMessage: "This script runs code written into the site. It can only be changed where build mode is allowed.",
                    })
                  : /* i18n: In an open custom script, on a site whose settings keep build mode off. */ intl.formatMessage({
                      id: "f0535pcb",
                      defaultMessage: "Custom code can only be added on sites where build mode is allowed. A script address works everywhere.",
                    })}
            </span>
          </p>
        ) : null}
        {integration?.docsUrl ? (
          <a className="g-link" href={integration.docsUrl} target="_blank" rel="noreferrer">
            {/* i18n: Link to the provider's help page on where to find a script's ids. {name} is the provider or script (Google Analytics, Meta Pixel). */ intl.formatMessage(
              { id: "hsihfycw", defaultMessage: "Where to find these in {name}" },
              { name: integration.name },
            )}
          </a>
        ) : null}
        <BoundText
          path={p("note")}
          // i18n: Label of a script's note field, for the people who work on the site.
          label={intl.formatMessage({ id: "bunjx8b5", defaultMessage: "Note for colleagues" })}
          multiline
          // i18n: Placeholder of a script's note field, with a sample note in quotes.
          placeholder={intl.formatMessage({ id: "fpt1172m", defaultMessage: "Who asked for it and why — “added for the spring campaign, ask before removing”" })}
        />
      </div>
      <div className="kit-script-detail__col">
        <PagesEditor index={index} entry={entry} />
        <Field label={/* i18n: Label of the choice of when a script loads. */ intl.formatMessage({ id: "qtq2mg08", defaultMessage: "When it loads" })} group hint={intl.formatMessage(LOAD_WORDS[load].line)}>
          <SegmentedControl
            label={/* i18n: Label of the choice of when a script loads. */ intl.formatMessage({ id: "dnzdg2iu", defaultMessage: "When it loads" })}
            options={(Object.keys(LOAD_WORDS) as Array<keyof typeof LOAD_WORDS>).map((value) => ({ value, label: intl.formatMessage(LOAD_WORDS[value].label) }))}
            value={load}
            onChange={(next) => edits.choose(p("load"), next)}
          />
        </Field>
        <Field label={/* i18n: Label of the choice of the consent a script needs from the visitor. */ intl.formatMessage({ id: "b7au50di", defaultMessage: "Consent" })} group hint={intl.formatMessage(CONSENT_WORDS[consent].line)}>
          <SegmentedControl
            label={/* i18n: Label of the choice of the consent a script needs from the visitor. */ intl.formatMessage({ id: "m67fp8zq", defaultMessage: "Consent" })}
            options={CATEGORIES.map((value) => ({ value, label: intl.formatMessage(CONSENT_WORDS[value].label) }))}
            value={consent}
            onChange={(next) => edits.choose(p("consent"), next)}
          />
        </Field>
        <Field label={/* i18n: Label of the menu of where in the page's HTML a script goes. */ intl.formatMessage({ id: "pqgkfmop", defaultMessage: "Where in the page" })}>
          <Select
            value={entry.placement ?? integration?.defaultPlacement ?? "head"}
            options={(Object.keys(PLACEMENT_WORDS) as Array<keyof typeof PLACEMENT_WORDS>).map((value) => ({ value, label: intl.formatMessage(PLACEMENT_WORDS[value]) }))}
            onChange={(next) => edits.choose(p("placement"), next)}
          />
        </Field>
        <BoundToggle
          path={p("inPreview")}
          // i18n: Switch on an open script: also load it in the editor's preview and on the developer's computer.
          label={intl.formatMessage({ id: "ht8yhjun", defaultMessage: "Also load in preview and development" })}
          // i18n: Under the switch “Also load in preview and development”.
          description={intl.formatMessage({ id: "d5n1k59i", defaultMessage: "Off by default, so your own testing isn’t counted as visits or sent to your ad accounts." })}
        />
      </div>
    </div>
  );
}
