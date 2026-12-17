import { useState } from "react";
import { useIntl } from "react-intl";
import type { I18nCounterpart, I18nEntryDetail, I18nLocaleSummary } from "@galley/core/i18n/types";
import { api } from "@/lib/api";
import { invalidate } from "@/lib/query";
import { Badge, Button, Tag } from "@/ui";
import { TranslateDialog } from "./TranslateDialog";
import { i18nKeys } from "./useI18n";
import "./i18n.css";

export interface EditorLocaleBarProps {
  siteId: string;
  detail: I18nEntryDetail;
  showOriginal: boolean;
  onToggleOriginal: () => void;
  onSwitchPath: (path: string) => void;
  onRefresh: () => void;
}

/**
 * Compact locale switcher bar rendered above the entry form on multilingual
 * sites: switches between counterparts, scaffolds missing drafts, highlights
 * outdated translations, toggles side-by-side original language reference, and
 * launches single-page AI translation with upfront cost preview.
 */
export function EditorLocaleBar({
  siteId,
  detail,
  showOriginal,
  onToggleOriginal,
  onSwitchPath,
  onRefresh,
}: EditorLocaleBarProps) {
  const intl = useIntl();
  const [creatingLocale, setCreatingLocale] = useState<string | null>(null);
  const [translateOpen, setTranslateOpen] = useState(false);

  if (!detail.configured || detail.counterparts.length < 2) return null;

  const switchTo = async (counterpart: I18nCounterpart) => {
    if (counterpart.path) {
      onSwitchPath(counterpart.path);
      return;
    }
    setCreatingLocale(counterpart.locale);
    try {
      const created = await api("POST /api/sites/:siteId/i18n/entry/create", {
        params: { siteId },
        body: { sourcePath: detail.sourcePath, targetLocale: counterpart.locale, applyMemory: true },
      });

      invalidate(i18nKeys.overview(siteId));
      invalidate(i18nKeys.entry(siteId, detail.path));
      onSwitchPath(created.path);
    } finally {
      setCreatingLocale(null);
    }
  };

  const dialogLocales: I18nLocaleSummary[] = detail.counterparts.map((c) => ({
    code: c.locale,
    label: c.label,
    prefix: c.prefix,
    direction: c.direction,
    isDefault: c.isDefault,
    translated: c.state === "translated" ? 1 : 0,
    outdated: c.state === "outdated" ? 1 : 0,
    missing: c.state === "missing" ? 1 : 0,
    total: 1,
    percent: c.state === "translated" ? 100 : 0,
    urlPattern: c.isDefault ? "/…" : `/${c.prefix}/…`,
  }));

  const initialTargetLocales = detail.isDefault
    ? detail.counterparts.filter((c) => !c.isDefault).map((c) => c.locale)
    : [detail.locale];

  return (
    <>
      <div
        className="i18n-editor-bar"
        // i18n: Screen reader name of the bar above a page's fields, on a site with its content in several languages: the page's versions in each language.
        aria-label={intl.formatMessage({ id: "wrfx7qk8", defaultMessage: "Page languages" })}
      >
        <div className="i18n-editor-bar__row">
          <div
            className="i18n-editor-bar__pills"
            role="group"
            // i18n: Screen reader name of the row of language buttons above a page's fields. Each button opens the page in one of the site's content languages.
            aria-label={intl.formatMessage({ id: "t1gm6txf", defaultMessage: "Switch language" })}
          >
            {detail.counterparts.map((cp) => {
              const active = cp.locale.toLowerCase() === detail.locale.toLowerCase();
              const missing = cp.state === "missing";
              const code = missing ? `+ ${cp.locale.toUpperCase()}` : cp.locale.toUpperCase();

              return (
                <button
                  key={cp.locale}
                  type="button"
                  disabled={creatingLocale === cp.locale}
                  className={`i18n-locale-pill ${active ? "i18n-locale-pill--active" : ""} ${missing ? "i18n-locale-pill--missing" : ""}`}
                  onClick={() => void switchTo(cp)}
                  title={
                    cp.isDefault
                      ? intl.formatMessage(
                          // i18n: Tooltip of the button for the site's default content language, above a page's fields. {language} is the language's name as the site gives it (for example “English”).
                          { id: "rpzdkl29", defaultMessage: "{language} (Default)" },
                          { language: cp.label },
                        )
                      : missing
                        ? intl.formatMessage(
                            // i18n: Tooltip of a language button above a page's fields, when the page has no version in that language yet: pressing it makes one, which waits to be published. {language} is the language's name as the site gives it (for example “Español”).
                            { id: "s2xtvwts", defaultMessage: "Create the {language} version" },
                            { language: cp.label },
                          )
                        : intl.formatMessage(
                            /* i18n: Tooltip of a language button above a page's fields. {language} is the language's name as the site
                               gives it (for example “Español”); then the state of the page's translation into it, lower case. */
                            { id: "rmw73vr4", defaultMessage: "{language} · {state, select, outdated {outdated} other {translated}}" },
                            { language: cp.label, state: cp.state },
                          )
                  }
                >
                  {!missing && !cp.isDefault ? (
                    <span
                      className={`i18n-locale-dot ${cp.state === "outdated" ? "i18n-locale-dot--outdated" : ""}`}
                      aria-hidden="true"
                    />
                  ) : null}
                  <span>
                    {cp.isDefault
                      ? intl.formatMessage(
                          // i18n: The button for the site's default content language, above a page's fields. {code} is the language's code in capitals (for example “EN”). Keep it short.
                          { id: "omn8dbus", defaultMessage: "{code} (Default)" },
                          { code },
                        )
                      : code}
                  </span>
                </button>
              );
            })}
          </div>
          <Button variant="secondary" size="sm" icon="languages" onClick={() => setTranslateOpen(true)}>
            {/* i18n: Button above a page's fields that opens the dialog to translate this page into the site's other content languages with AI. */ intl.formatMessage({ id: "ev3btufc", defaultMessage: "Translate page…" })}
          </Button>
        </div>

        <div className="i18n-editor-bar__meta">
          <div className="i18n-editor-bar__row">
            {detail.currentUrl ? <Tag variant="mono">{detail.currentUrl}</Tag> : null}
            {detail.outdated ? (
              <Badge tone="warning">
                {/* i18n: Badge above a page's fields: this translation was made from an older version of the page in the default language. Keep it short. */ intl.formatMessage({ id: "svd3eb6h", defaultMessage: "Outdated — source changed" })}
              </Badge>
            ) : null}
          </div>
          {!detail.isDefault && detail.sourceData ? (
            <Button variant={showOriginal ? "secondary" : "quiet"} size="sm" onClick={onToggleOriginal}>
              {showOriginal
                ? intl.formatMessage(
                    // i18n: Button above a translated page's fields that hides the page's text in the default language, shown beside each field. {code} is that language's code in capitals (for example “EN”).
                    { id: "n18hfdp1", defaultMessage: "Hide original ({code})" },
                    { code: detail.defaultLocale.toUpperCase() },
                  )
                : intl.formatMessage(
                    // i18n: Button above a translated page's fields that shows the page's text in the default language beside each field. {code} is that language's code in capitals (for example “EN”).
                    { id: "el8r9wdb", defaultMessage: "Show original ({code})" },
                    { code: detail.defaultLocale.toUpperCase() },
                  )}
            </Button>
          ) : null}
        </div>
      </div>

      <TranslateDialog
        siteId={siteId}
        open={translateOpen}
        onClose={() => setTranslateOpen(false)}
        locales={dialogLocales}
        initialLocales={initialTargetLocales}
        paths={[detail.sourcePath]}
        scopeLabel={detail.sourceTitle}
        onFinished={() => {
          invalidate(i18nKeys.overview(siteId));
          invalidate(i18nKeys.entry(siteId, detail.path));
          onRefresh();
        }}
      />
    </>
  );
}

/** Original default-language Markdown body shown above BodyEditor during side-by-side manual translation. */
export function OriginalBodyReference({
  defaultLocale,
  sourceBody,
}: {
  defaultLocale: string;
  sourceBody: string;
}) {
  const intl = useIntl();
  if (!sourceBody.trim()) return null;
  return (
    <div
      className="i18n-field-ref"
      aria-label={intl.formatMessage(
        // i18n: Screen reader name of the box above a translated page's body that shows the body in the default language. {code} is that language's code as the site writes it (for example “en”).
        { id: "y67bqwzi", defaultMessage: "Original {code} body" },
        { code: defaultLocale },
      )}
    >
      <div className="i18n-field-ref__head">
        <span className="i18n-field-ref__label">
          {intl.formatMessage(
            // i18n: Label of the box above a translated page's body that shows the body in the default language. {code} is that language's code in capitals (for example “EN”).
            { id: "rhgjdaiy", defaultMessage: "Original body ({code})" },
            { code: defaultLocale.toUpperCase() },
          )}
        </span>
      </div>
      <p className="i18n-field-ref__text">{sourceBody}</p>
    </div>
  );
}
