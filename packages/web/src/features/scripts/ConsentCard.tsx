import { useIntl } from "react-intl";
import type { ConsentCategory, ScriptsConfig } from "@galley/core/kit";
import { Checkbox, Field, ProofMark, SegmentedControl, cx } from "@/ui";
import { BoundText, BoundToggle } from "@/features/forms/file/Bound";
import { useEdits } from "@/features/forms/file/hooks";
import { useChangeMarks } from "@/features/forms/file/KitFile";
import { message, type Descriptor } from "@/lib/intl";
import { CONSENT_WORDS } from "./logic/entries";

type Mode = NonNullable<ScriptsConfig["consent"]>["mode"];

const MODES: Array<{ value: Mode; label: Descriptor }> = [
  { value: "none", label: /* i18n: Scripts, Consent: “Ask visitors first” is off. Short (a segmented control). */ message({ id: "fh4pe4nl", defaultMessage: "Off" }) },
  { value: "banner", label: /* i18n: Scripts, Consent: the site's own consent banner asks visitors. Short (a segmented control). */ message({ id: "da0gv7kq", defaultMessage: "Built-in banner" }) },
  { value: "external", label: /* i18n: Scripts, Consent: the site's own consent tool (OneTrust, Cookiebot…) asks visitors. Short (a segmented control). */ message({ id: "nbqaz6l4", defaultMessage: "Another consent tool" }) },
];

const MODE_LINES: Record<Mode, Descriptor> = {
  // i18n: Scripts, Consent: the line under “Ask visitors first” when it is Off.
  none: message({ id: "rdkcu8eg", defaultMessage: "Every switched-on script loads for every visitor, without asking." }),
  // i18n: Scripts, Consent: the line under “Ask visitors first” when it is Built-in banner.
  banner: message({ id: "latsaurf", defaultMessage: "The site asks visitors first, with a small banner. Scripts wait for the categories they need." }),
  // i18n: Scripts, Consent: the line under “Ask visitors first” when it is Another consent tool.
  external: message({ id: "qu4cskou", defaultMessage: "Your own consent tool asks, and tells the site what visitors agreed to. Scripts wait for it." }),
};

const OPTIONAL: ConsentCategory[] = ["analytics", "marketing", "preferences"];

/**
 * The banner's words when the setup leaves them out — the site runtime's own defaults
 * (packages/astro/src/scripts/banner.js), which visitors see in English whatever language the editor
 * is in: the preview and the placeholders show what visitors will read, so they are not translated.
 */
export const BANNER_DEFAULTS = {
  // i18n-ignore: the site runtime's English default, shown as visitors will see it.
  title: "Cookies and tracking",
  // i18n-ignore: the site runtime's English default, shown as visitors will see it.
  text: "This site would like to measure visits and the success of its marketing. Choose what it may use. You can change this at any time from the link at the bottom of each page.",
  // i18n-ignore: the site runtime's English default, shown as visitors will see it.
  acceptLabel: "Accept all",
  // i18n-ignore: the site runtime's English default, shown as visitors will see it.
  rejectLabel: "Reject all",
  // i18n-ignore: the site runtime's English default, shown as visitors will see it.
  settingsLabel: "Choose…",
};

function BannerPreview({ banner }: { banner: NonNullable<NonNullable<ScriptsConfig["consent"]>["banner"]> }) {
  const intl = useIntl();
  return (
    <div className="kit-banner-frame">
      <div className="kit-banner" aria-hidden="true">
        <p className="kit-banner__title">{banner.title || BANNER_DEFAULTS.title}</p>
        <p className="kit-banner__text">
          {banner.text || BANNER_DEFAULTS.text} {banner.policyUrl ? <span className="g-link">{/* i18n-ignore: the site runtime's English link label, shown as visitors will see it. */}Privacy policy</span> : null}
        </p>
        <span className="kit-banner__buttons">
          <span className="kit-pv__button">{banner.acceptLabel || BANNER_DEFAULTS.acceptLabel}</span>
          <span className="kit-pv__button">{banner.rejectLabel || BANNER_DEFAULTS.rejectLabel}</span>
          <span className="kit-pv__button kit-pv__button--back">{banner.settingsLabel || BANNER_DEFAULTS.settingsLabel}</span>
        </span>
      </div>
      <span className="kit-banner-frame__label">{/* i18n: Scripts, Consent: label on the picture of the consent banner as visitors will see it. Short. */ intl.formatMessage({ id: "hs1u0glg", defaultMessage: "Preview" })}</span>
    </div>
  );
}

/** One card for consent: off, the built-in banner, or another tool — with the banner's words and a live preview. */
export function ConsentCard({ config, trackingWithoutConsent }: { config: ScriptsConfig; trackingWithoutConsent: boolean }) {
  const intl = useIntl();
  const edits = useEdits();
  const marks = useChangeMarks();
  const consent = config.consent;
  const mode: Mode = consent?.mode ?? "none";
  const defaults = new Set(consent?.defaults ?? []);
  const banner = consent?.banner ?? {};
  const setDefaults = (category: ConsentCategory, on: boolean) => {
    const next = OPTIONAL.filter((candidate) => (candidate === category ? on : defaults.has(candidate)));
    edits.choose(["consent", "defaults"], next.length ? next : undefined);
  };
  return (
    <section className={cx("g-block kit-consent", marks.has("area:consent") && "kit-consent--flash")} aria-labelledby="consent-title">
      <header className="g-block__head">
        <h2 id="consent-title" className="app-section__title">
          {/* i18n: Scripts: heading of the card about asking visitors for consent before scripts load. */ intl.formatMessage({ id: "uv1ykhrm", defaultMessage: "Consent" })}
        </h2>
      </header>
      <div className="g-block__body kit-consent__body">
        <Field label={/* i18n: Scripts, Consent: label of the choice of how the site asks visitors for consent. */ intl.formatMessage({ id: "fu7igfyo", defaultMessage: "Ask visitors first" })} group hint={intl.formatMessage(MODE_LINES[mode])}>
          <SegmentedControl
            label={/* i18n: Scripts, Consent: label of the choice of how the site asks visitors for consent. */ intl.formatMessage({ id: "fu7igfyo", defaultMessage: "Ask visitors first" })}
            options={MODES.map((option) => ({ value: option.value, label: intl.formatMessage(option.label) }))}
            value={mode}
            onChange={(next) => edits.choose(["consent", "mode"], next)}
          />
        </Field>
        {trackingWithoutConsent ? (
          <p className="g-margin-note kit-note kit-note--warning" role="status">
            <ProofMark kind="bang" />
            <span>
              {/* i18n: Scripts, Consent: a warning when analytics or marketing scripts are on and the site doesn't ask visitors. */ intl.formatMessage({
                id: "czvodq94",
                defaultMessage: "Analytics or marketing scripts are switched on with consent off. In many countries visitors must agree before these load.",
              })}
            </span>
          </p>
        ) : null}
        {mode === "banner" ? (
          <>
            <div className="kit-consent__texts">
              <BoundText path={["consent", "banner", "title"]} label={/* i18n: Scripts, Consent: the field for the consent banner's title. */ intl.formatMessage({ id: "vrygrdio", defaultMessage: "Title" })} placeholder={BANNER_DEFAULTS.title} />
              <BoundText path={["consent", "banner", "text"]} label={/* i18n: Scripts, Consent: the field for the consent banner's text. */ intl.formatMessage({ id: "oafm1zg0", defaultMessage: "Text" })} placeholder={BANNER_DEFAULTS.text} multiline />
              <div className="app-form-row">
                <BoundText
                  path={["consent", "banner", "acceptLabel"]}
                  // i18n: Scripts, Consent: the field for the words on the consent banner's button that accepts everything.
                  label={intl.formatMessage({ id: "iokkurv5", defaultMessage: "Accept button" })}
                  placeholder={BANNER_DEFAULTS.acceptLabel}
                />
                <BoundText
                  path={["consent", "banner", "rejectLabel"]}
                  // i18n: Scripts, Consent: the field for the words on the consent banner's button that refuses everything.
                  label={intl.formatMessage({ id: "heyxpjo8", defaultMessage: "Refuse button" })}
                  placeholder={BANNER_DEFAULTS.rejectLabel}
                />
              </div>
              <div className="app-form-row">
                <BoundText
                  path={["consent", "banner", "settingsLabel"]}
                  // i18n: Scripts, Consent: the field for the words on the consent banner's button that opens the choices.
                  label={intl.formatMessage({ id: "k9a6n7b8", defaultMessage: "Choices button" })}
                  placeholder={BANNER_DEFAULTS.settingsLabel}
                />
                <BoundText
                  path={["consent", "banner", "policyUrl"]}
                  // i18n: Scripts, Consent: the field for the address of the site's privacy policy page, linked from the banner.
                  label={intl.formatMessage({ id: "o02e66z5", defaultMessage: "Privacy policy page" })}
                  mono
                  placeholder={/* i18n-ignore: a sample page address */ "/privacy/"}
                />
              </div>
            </div>
            <BannerPreview banner={banner} />
          </>
        ) : null}
        {mode !== "none" ? (
          <>
            <Field
              // i18n: Scripts, Consent: label over the consent categories that count as agreed until the visitor chooses.
              label={intl.formatMessage({ id: "vgass7g2", defaultMessage: "On before the visitor chooses" })}
              group
              // i18n: Scripts, Consent: hint under “On before the visitor chooses”.
              hint={intl.formatMessage({ id: "v0mz6u8w", defaultMessage: "Necessary scripts always load. Leave these off where the law asks for agreement first." })}
            >
              <div className="kit-checks">
                {OPTIONAL.map((category) => (
                  <Checkbox
                    key={category}
                    label={intl.formatMessage(CONSENT_WORDS[category].label)}
                    description={intl.formatMessage(CONSENT_WORDS[category].line)}
                    checked={defaults.has(category)}
                    onChange={(on) => setDefaults(category, on)}
                  />
                ))}
              </div>
            </Field>
            <BoundToggle
              path={["consent", "googleConsentMode"]}
              // i18n: Scripts, Consent: a switch. Consent Mode is Google's feature of that name.
              label={intl.formatMessage({ id: "h6o7v5lj", defaultMessage: "Tell Google tags about consent (Consent Mode)" })}
              // i18n: Scripts, Consent: under the Consent Mode switch. Google Analytics and Tag Manager are product names.
              description={intl.formatMessage({ id: "wltu132a", defaultMessage: "Google Analytics and Tag Manager are told what visitors agreed to, so they can adjust what they record." })}
            />
          </>
        ) : null}
      </div>
    </section>
  );
}
