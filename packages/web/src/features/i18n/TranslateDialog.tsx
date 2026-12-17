import { useEffect, useMemo, useState } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { I18nLocaleSummary, TranslationJobItemState, TranslationJobStatus, TranslationMode, TranslationPlan } from "@galley/core/i18n/types";
import { api } from "@/lib/api";
import { useManagedAi } from "@/lib/credits";
import { money, numberText } from "@/lib/format";
import { currentIntl, message, type Descriptor } from "@/lib/intl";
import { Badge, Button, buttonClass, Checkbox, Dialog, ErrorState, Field, Input, Select, Skeleton } from "@/ui";
import "./i18n.css";

export interface TranslateDialogProps {
  siteId: string;
  open: boolean;
  onClose: () => void;
  /** Available target locales (non-default). */
  locales: I18nLocaleSummary[];
  /** Optional pre-selected target locale codes. */
  initialLocales?: string[];
  /** Limit to specific source paths (single-page translate); omit for whole-site. */
  paths?: string[];
  /** Optional title override (e.g. page title for single-page translation). */
  scopeLabel?: string;
  defaultTranslateSlugs?: boolean;
  onFinished?: () => void;
}

// i18n: Option in the translate dialog's “Pages to include” menu: translate every page again, existing translations included.
const RETRANSLATE_ALL = message({ id: "sdqv6l74", defaultMessage: "Re-translate all pages" });

const MODE_OPTIONS: Array<{ value: TranslationMode; label: Descriptor }> = [
  { value: "missing_and_outdated", label: /* i18n: Option in the translate dialog's “Pages to include” menu: pages with no translation yet and pages whose translation was made from an older version of the original. */ message({ id: "b588l2g2", defaultMessage: "Missing & outdated pages" }) },
  { value: "missing_only", label: /* i18n: Option in the translate dialog's “Pages to include” menu: only pages with no translation yet. */ message({ id: "tcflir8n", defaultMessage: "Missing pages only" }) },
  { value: "all", label: RETRANSLATE_ALL },
];

const ITEM_STATE: Record<TranslationJobItemState, { label: Descriptor; tone: "neutral" | "success" | "warning" | "danger" }> = {
  pending: { label: /* i18n: Badge on a page in the translate dialog's progress list: not translated yet. Keep it short. */ message({ id: "haoz839i", defaultMessage: "Waiting" }), tone: "neutral" },
  translated: { label: /* i18n: Badge on a page in the translate dialog's progress list: AI translated it. Keep it short. */ message({ id: "fend4vx7", defaultMessage: "Translated" }), tone: "success" },
  reused_tm: { label: /* i18n: Badge on a page in the translate dialog's progress list: every part came from Translation memory (saved translations), at no cost. Glossary term. Keep it short. */ message({ id: "onted6l5", defaultMessage: "From memory (0 credits)" }), tone: "success" },
  skipped: { label: /* i18n: Badge on a page in the translate dialog's progress list: left out (the reason shows beside it). Keep it short. */ message({ id: "k4lmmizd", defaultMessage: "Skipped" }), tone: "warning" },
  failed: { label: /* i18n: Badge on a page in the translate dialog's progress list: its translation failed. Keep it short. */ message({ id: "vk44z2t0", defaultMessage: "Failed" }), tone: "danger" },
};

/** A US-dollar estimate: "$0.00" for nothing, "<$0.01", else "~$0.42" (about; "約 $0.42" in Japanese). */
function formatUsd(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return money(0);
  if (usd < 0.01) return money(usd);
  // i18n: An estimated price in the translate dialog: about this much. English writes a tilde before it; write your language's word or sign for about (“約”, “environ”). {amount} is a price in US dollars, such as “$0.42”.
  return currentIntl().formatMessage({ id: "mn2edw46", defaultMessage: "~{amount}" }, { amount: money(usd) });
}

/** Whole credits, as an amount of credits is shown. */
function wholeCredits(credits: number): number {
  return Number.isFinite(credits) ? Math.max(0, Math.round(credits)) : 0;
}

/**
 * Automatic single-page or whole-site translation dialog with upfront cost,
 * token, Translation Memory savings, and AI credits preview before any
 * request is sent. Everything written lands in Proof.
 */
export function TranslateDialog({
  siteId,
  open,
  onClose,
  locales,
  initialLocales,
  paths,
  scopeLabel,
  defaultTranslateSlugs = true,
  onFinished,
}: TranslateDialogProps) {
  const intl = useIntl();
  const { managed, disabled: aiDisabled, manageUrl } = useManagedAi();
  const nonDefault = useMemo(() => locales.filter((loc) => !loc.isDefault), [locales]);
  const [selectedLocales, setSelectedLocales] = useState<string[]>([]);
  const [mode, setMode] = useState<TranslationMode>("missing_and_outdated");
  const [translateSlugs, setTranslateSlugs] = useState(defaultTranslateSlugs);
  const [cap, setCap] = useState<number>(0);
  const [confirmedHighSpend, setConfirmedHighSpend] = useState(false);

  const [plan, setPlan] = useState<TranslationPlan | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [status, setStatus] = useState<TranslationJobStatus | null>(null);
  const [starting, setStarting] = useState(false);

  const pathKey = paths?.join("\n") ?? "";
  const initialKey = initialLocales?.join(",") ?? "";

  useEffect(() => {
    if (!open) return;
    const defaults = initialLocales?.length ? initialLocales : nonDefault.map((l) => l.code);

    setSelectedLocales(defaults);
    setMode(paths?.length ? "all" : "missing_and_outdated");
    setTranslateSlugs(defaultTranslateSlugs);
    setCap(0);
    setConfirmedHighSpend(false);
    setStatus(null);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by initialKey/pathKey
  }, [open, initialKey, pathKey, defaultTranslateSlugs]);

  const localesKey = selectedLocales.join(",");

  useEffect(() => {
    if (!open || status) return;
    if (selectedLocales.length === 0) {
      setPlan(null);
      return;
    }
    let alive = true;

    setPlanLoading(true);
    setError(null);
    setConfirmedHighSpend(false);
    api("POST /api/sites/:siteId/i18n/translate/plan", {
      params: { siteId },
      body: {
        ...(paths?.length ? { paths } : {}),
        targetLocales: selectedLocales,
        mode,
        translateSlugs,
        ...(cap > 0 ? { limit: cap } : {}),
      },
    })
      .then((next) => {
        if (!alive) return;
        setPlan(next);
      })
      .catch((reason: unknown) => {
        if (alive) setError(reason);
      })
      .finally(() => {
        if (alive) setPlanLoading(false);
      });

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tracked via localesKey/pathKey
  }, [open, siteId, localesKey, mode, translateSlugs, cap, pathKey, Boolean(status)]);

  const running = status?.job.state === "running";

  useEffect(() => {
    if (!status || status.job.state !== "running") return;
    const timer = setInterval(() => {
      void api("GET /api/sites/:siteId/i18n/translate/:jobId", {
        params: { siteId, jobId: status.job.id },
      })
        .then((next) => {
          setStatus(next);
          if (next.job.state !== "running") onFinished?.();
        })
        .catch(() => undefined);
    }, 650);

    return () => clearInterval(timer);
  }, [status, siteId, onFinished]);

  const toggleLocale = (code: string) => {
    setSelectedLocales((current) =>
      current.includes(code) ? current.filter((item) => item !== code) : [...current, code]
    );
  };

  const start = async () => {
    if (!plan || plan.totalItems === 0) return;
    setStarting(true);
    setError(null);
    try {
      const started = await api("POST /api/sites/:siteId/i18n/translate", {
        params: { siteId },
        body: {
          ...(paths?.length ? { paths } : {}),
          targetLocales: selectedLocales,
          mode,
          translateSlugs,
          ...(cap > 0 ? { limit: cap } : {}),
        },
      });

      setStatus(started);
    } catch (reason) {
      setError(reason);
    } finally {
      setStarting(false);
    }
  };

  const stop = () => {
    if (status) {
      void api("POST /api/sites/:siteId/i18n/translate/:jobId/cancel", {
        params: { siteId, jobId: status.job.id },
      });
    }
  };

  const tmOnly = Boolean(plan && plan.totalItems > 0 && plan.requests === 0);
  const blockedByAi = Boolean(plan && plan.requests > 0 && (!plan.connected || aiDisabled));
  const needsHighSpendConfirm = Boolean(plan && plan.requiresConfirmation && !confirmedHighSpend);
  const translatedCount = status?.items.filter((i) => i.jobState === "translated" || i.jobState === "reused_tm").length ?? 0;

  return (
    <Dialog
      open={open}
      onClose={running ? () => undefined : onClose}
      size="lg"
      title={
        scopeLabel
          ? intl.formatMessage(
              // i18n: Title of the translate dialog for one page. {title} is the page's title, as written on the site.
              { id: "eet8dz37", defaultMessage: "Translate “{title}”" },
              { title: scopeLabel },
            )
          : paths?.length
            ? /* i18n: Title of the translate dialog for one page. */ intl.formatMessage({ id: "kjrdezmf", defaultMessage: "Translate page" })
            : /* i18n: Title of the translate dialog for every page of the site. */ intl.formatMessage({ id: "ofelqb7t", defaultMessage: "Translate site" })
      }
      description={
        /* i18n: Under the translate dialog's title. Translation Memory (saved translations, reused for free) and Proof (the
           screen of changes waiting to be published) are glossary terms. */
        intl.formatMessage({ id: "jsqi0plt", defaultMessage: "Upfront cost and Translation Memory savings are calculated before anything is sent. Every translation lands in Proof for review." })
      }
      footer={
        status && !running ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              {/* i18n: Button that closes the translate dialog once the translation has finished. */ intl.formatMessage({ id: "sid3oy0c", defaultMessage: "Close" })}
            </Button>
            {translatedCount > 0 ? (
              <Link className={buttonClass("primary")} to={`/sites/${encodeURIComponent(siteId)}/proof`} onClick={onClose}>
                {intl.formatMessage(
                  // i18n: Button in the translate dialog once it has finished: opens Proof (glossary term, the screen of changes waiting to be published). {count} is how many translations were written.
                  { id: "wy0oalta", defaultMessage: "{count, plural, one {Review # translation in Proof} other {Review # translations in Proof}}" },
                  { count: translatedCount },
                )}
              </Link>
            ) : null}
          </>
        ) : running ? (
          <Button variant="secondary" onClick={stop}>
            {/* i18n: Button in the translate dialog while it translates: stop once the page being translated is done. */ intl.formatMessage({ id: "n4ulhhs1", defaultMessage: "Stop after this page" })}
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              {/* i18n: Button that closes the translate dialog without translating. */ intl.formatMessage({ id: "dznl5cd2", defaultMessage: "Cancel" })}
            </Button>
            <Button
              variant="primary"
              icon="languages"
              busy={starting}
              // i18n: The translate dialog's main button while the translation starts.
              busyLabel={intl.formatMessage({ id: "rzkuydn9", defaultMessage: "Starting…" })}
              disabled={!plan || planLoading || plan.totalItems === 0 || blockedByAi || needsHighSpendConfirm}
              onClick={() => void start()}
            >
              {tmOnly
                ? intl.formatMessage(
                    // i18n: The translate dialog's main button when every translation already sits in Translation memory (glossary term), so nothing is spent. {count} is how many page translations it applies.
                    { id: "txz4zpj6", defaultMessage: "{count, plural, one {Apply # from memory (0 credits)} other {Apply # from memory (0 credits)}}" },
                    { count: plan!.totalItems },
                  )
                : plan && plan.totalItems > 0
                  ? managed
                    ? intl.formatMessage(
                        /* i18n: The translate dialog's main button, paid with Galley AI credits. {count} is how many page
                           translations; {credits} is about how many credits it costs. */
                        { id: "wfivgakq", defaultMessage: "Translate {count, plural, one {# page} other {# pages}} (~{credits, plural, one {# credit} other {# credits}})" },
                        { count: plan.totalItems, credits: wholeCredits(plan.estimatedCredits) },
                      )
                    : intl.formatMessage(
                        /* i18n: The translate dialog's main button, paid with the person's own AI key. {count} is how many page
                           translations; {cost} is the estimated price in US dollars (for example “~$0.42”, ~ meaning about). */
                        { id: "ach4wx78", defaultMessage: "Translate {count, plural, one {# page} other {# pages}} ({cost})" },
                        { count: plan.totalItems, cost: formatUsd(plan.estimatedUsd) },
                      )
                  : /* i18n: The translate dialog's main button before there is anything to translate. */ intl.formatMessage({ id: "v76jkb8c", defaultMessage: "Translate" })}
            </Button>
          </>
        )
      }
    >
      <div className="i18n-dialog">
        {error ? <ErrorState compact title={/* i18n: Error in the translate dialog when the estimate or the translation can't run. */ intl.formatMessage({ id: "zyq81s56", defaultMessage: "Couldn’t run translation" })} error={error} /> : null}

        {!status ? (
          <>
            <div className="i18n-dialog__controls">
              <Field label={/* i18n: Label of the translate dialog's checkboxes, one per content language of the site to translate into. */ intl.formatMessage({ id: "dwlemvh8", defaultMessage: "Target languages" })}>
                <div className="i18n-locale-picks" role="group" aria-label={/* i18n: Screen reader name of the translate dialog's checkboxes, one per content language of the site to translate into. */ intl.formatMessage({ id: "s1qvhuku", defaultMessage: "Target languages" })}>
                  {nonDefault.map((loc) => {
                    const checked = selectedLocales.includes(loc.code);

                    return (
                      <label key={loc.code} className={`i18n-locale-pick ${checked ? "i18n-locale-pick--selected" : ""}`}>
                        <input type="checkbox" checked={checked} onChange={() => toggleLocale(loc.code)} />
                        <span>{loc.label}</span>
                        <span className="g-mono">{loc.code}</span>
                      </label>
                    );
                  })}
                </div>
              </Field>

              <div className="i18n-setup-grid">
                <Field label={/* i18n: Label of the translate dialog's menu of which pages to translate. */ intl.formatMessage({ id: "xe74por9", defaultMessage: "Pages to include" })}>
                  <Select
                    aria-label={/* i18n: Screen reader name of the translate dialog's menu of which pages to translate. */ intl.formatMessage({ id: "oyx7cado", defaultMessage: "Pages to include" })}
                    options={MODE_OPTIONS.map((option) => ({ value: option.value, label: intl.formatMessage(option.label) }))}
                    value={mode}
                    onChange={(value) => setMode(value as TranslationMode)}
                  />
                </Field>
                {!paths?.length ? (
                  <Field
                    // i18n: Label of the translate dialog's number field: the most pages to translate in this run.
                    label={intl.formatMessage({ id: "zr126969", defaultMessage: "Page cap (optional)" })}
                    // i18n: Under the translate dialog's page cap field.
                    hint={intl.formatMessage({ id: "syn5pu9d", defaultMessage: "0 translates all matching pages." })}
                  >
                    <Input
                      type="number"
                      min={0}
                      max={200}
                      value={cap}
                      onChange={(event) => setCap(Math.max(0, Number(event.target.value) || 0))}
                    />
                  </Field>
                ) : null}
              </div>

              <Checkbox
                checked={translateSlugs}
                onChange={(next) => setTranslateSlugs(next)}
                // i18n: Checkbox in the translate dialog: also translate the last part of each page's address. The example shows an English address and its Spanish one; you may use an example in your language.
                label={intl.formatMessage({ id: "kzcx6ucm", defaultMessage: "Translate URL slugs (e.g. /pricing/ → /es/precios/)" })}
                description={intl.formatMessage(
                  // i18n: Under the translate dialog's “Translate URL slugs” checkbox. {home} is the address pattern of a language's home page, /<locale>/, in code.
                  { id: "svtlvlbe", defaultMessage: "Home pages always stay at {home} (index)." },
                  { home: /* i18n-ignore: an address pattern */ "/<locale>/" },
                )}
              />
            </div>

            {selectedLocales.length === 0 ? (
              <p className="i18n-panel__lede">{/* i18n: In the translate dialog when no target language is ticked. */ intl.formatMessage({ id: "utxswrg5", defaultMessage: "Select at least one target language to calculate the translation estimate." })}</p>
            ) : planLoading && !plan ? (
              <Skeleton lines={4} />
            ) : plan && plan.totalItems === 0 ? (
              <div className="i18n-cost-card">
                <span className="i18n-cost-card__headline">{/* i18n: In the translate dialog when the chosen pages and languages need no translation. */ intl.formatMessage({ id: "vrp9vfcg", defaultMessage: "Everything selected is already up to date" })}</span>
                <p className="i18n-cost-card__sub">
                  {intl.formatMessage(
                    // i18n: In the translate dialog when the chosen pages and languages need no translation. {option} is the “Re-translate all pages” option of the “Pages to include” menu, as translated there.
                    { id: "jpjv757r", defaultMessage: "Switch to “{option}” if you want to refresh existing translations." },
                    { option: intl.formatMessage(RETRANSLATE_ALL) },
                  )}
                </p>
              </div>
            ) : plan ? (
              <div
                className={`i18n-cost-card ${
                  tmOnly ? "i18n-cost-card--free" : managed ? "i18n-cost-card--managed" : ""
                }`}
                data-testid="i18n-cost-preview"
              >
                <div className="i18n-cost-card__top">
                  <div>
                    {tmOnly ? (
                      <div className="i18n-cost-card__headline">
                        {/* i18n: Headline of the translate dialog's estimate when every translation already sits in Translation Memory (glossary term), so nothing is spent. */ intl.formatMessage({ id: "vnofp4qi", defaultMessage: "0 credits ($0.00) — 100% matched from Translation Memory" })}
                      </div>
                    ) : managed ? (
                      <div className="i18n-cost-card__headline">
                        {intl.formatMessage(
                          // i18n: Headline of the translate dialog's estimate, paid with Galley AI credits. {credits} is about how many credits it costs.
                          { id: "aj2nos4y", defaultMessage: "Estimated cost: ~{credits, plural, one {# credit} other {# credits}}" },
                          { credits: wholeCredits(plan.estimatedCredits) },
                        )}
                      </div>
                    ) : (
                      <div className="i18n-cost-card__headline">
                        {intl.formatMessage(
                          // i18n: Headline of the translate dialog's estimate, paid with the person's own AI key. {cost} is the price in US dollars (for example “~$0.42”, ~ meaning about).
                          { id: "jg64g4v7", defaultMessage: "Estimated cost: {cost}" },
                          { cost: formatUsd(plan.estimatedUsd) },
                        )}
                      </div>
                    )}
                    <div className="i18n-cost-card__sub">
                      {tmOnly
                        ? /* i18n: Under the translate dialog's estimate when every translation comes from Translation Memory. */ intl.formatMessage({ id: "tc1c9qsu", defaultMessage: "No AI call required — ready to apply immediately even without an AI key." })
                        : managed
                          ? intl.formatMessage(
                              /* i18n: Under the translate dialog's estimate, paid with Galley AI credits. {count} is how many AI requests
                                 it makes; {model} is the AI model's name (for example “claude-sonnet-4-5”). */
                              { id: "xvxx6xnf", defaultMessage: "Billed from workspace AI credits · {count, plural, one {# AI request} other {# AI requests}} · {model}" },
                              { count: plan.requests, model: plan.model },
                            )
                          : intl.formatMessage(
                              /* i18n: Under the translate dialog's estimate, paid with the person's own AI key. {input} and {output} are
                                 about how many tokens go to and come from the AI; {credits} is what that would be in Galley AI credits;
                                 {model} is the AI model's name (for example “claude-sonnet-4-5”). */
                              { id: "y7pkg60u", defaultMessage: "~{input, plural, other {# input}} / ~{output, plural, other {# output tokens}} · ~{credits, plural, one {# credit} other {# credits}} equivalent · {model}" },
                              { input: plan.estimatedInputTokens, output: plan.estimatedOutputTokens, credits: wholeCredits(plan.estimatedCredits), model: plan.model },
                            )}
                    </div>
                  </div>
                  <Badge tone={tmOnly ? "success" : managed ? "accent" : "neutral"}>
                    {tmOnly
                      ? /* i18n: Badge on the translate dialog's estimate: free, because it all comes from Translation Memory (TM). Keep it short. */ intl.formatMessage({ id: "y4b7s9sp", defaultMessage: "Free via TM" })
                      : managed
                        ? /* i18n: Badge on the translate dialog's estimate: paid with Galley AI credits. “Galley” stays as it is. Keep it short. */ intl.formatMessage({ id: "usra9jhn", defaultMessage: "Galley AI credits" })
                        : /* i18n: Badge on the translate dialog's estimate: a price estimate for the person's own AI key (BYOK: bring your own key). Keep it short. */ intl.formatMessage({ id: "qu2rjfqr", defaultMessage: "BYOK estimate" })}
                  </Badge>
                </div>

                <dl className="i18n-cost-facts">
                  <div>
                    <dt>{/* i18n: Label of a figure in the translate dialog's estimate: how many page translations. */ intl.formatMessage({ id: "vxrpf7ol", defaultMessage: "Translations" })}</dt>
                    <dd>
                      {intl.formatMessage(
                        // i18n: A figure in the translate dialog's estimate, under “Translations”. {count} is how many page translations.
                        { id: "jztl4rsc", defaultMessage: "{count, plural, one {# page} other {# pages}}" },
                        { count: plan.totalItems },
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{/* i18n: Label of a figure in the translate dialog's estimate: how many words the original pages have. */ intl.formatMessage({ id: "e4fpzphu", defaultMessage: "Source words" })}</dt>
                    <dd>{numberText(plan.sourceWords)}</dd>
                  </div>
                  <div>
                    <dt>{/* i18n: Label of a figure in the translate dialog's estimate: how many pieces of text (segments) need AI, of all of them. */ intl.formatMessage({ id: "eoptcotv", defaultMessage: "Segments to translate" })}</dt>
                    <dd>
                      {intl.formatMessage(
                        // i18n: A figure in the translate dialog's estimate, under “Segments to translate”. {count} is how many need AI; {total} is how many there are.
                        { id: "zfq76elf", defaultMessage: "{count, number} of {total, number}" },
                        { count: plan.segmentsToTranslate, total: plan.totalSegments },
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{/* i18n: Label of a figure in the translate dialog's estimate: how many requests go to the AI. */ intl.formatMessage({ id: "e0vjxgi8", defaultMessage: "AI requests" })}</dt>
                    <dd>{numberText(plan.requests)}</dd>
                  </div>
                </dl>

                {plan.tmHits > 0 ? (
                  <div className="i18n-cost-tm">
                    <Badge tone="success">{/* i18n: Badge in the translate dialog's estimate, before what saved translations save. Glossary term (Translation memory). */ intl.formatMessage({ id: "uw167bxq", defaultMessage: "Translation Memory" })}</Badge>
                    <span>
                      {managed
                        ? intl.formatMessage(
                            /* i18n: In the translate dialog's estimate, paid with Galley AI credits, after the Translation Memory badge.
                               {count} is how many pieces of text (segments) come from saved translations; {credits} is about how many
                               credits that saves. */
                            { id: "dnh6e0hm", defaultMessage: "{count, plural, one {# segment} other {# segments}} reused for 0 credits (saving ~{credits, plural, one {# credit} other {# credits}})." },
                            { count: plan.tmHits, credits: wholeCredits(plan.tmSavedCredits) },
                          )
                        : intl.formatMessage(
                            /* i18n: In the translate dialog's estimate, paid with the person's own AI key, after the Translation Memory
                               badge. {cost} is the US dollars saved (for example “~$0.42”, ~ meaning about); {tokens} is about how many
                               tokens; {count} is how many saved translations matched. */
                            { id: "yapz58x0", defaultMessage: "Saved {cost} (~{tokens, plural, other {# tokens}}) from {count, plural, one {# memory match} other {# memory matches}}." },
                            { cost: formatUsd(plan.tmSavedUsd), tokens: plan.tmSavedTokens, count: plan.tmHits },
                          )}
                    </span>
                  </div>
                ) : null}

                {plan.requiresConfirmation ? (
                  <Checkbox
                    checked={confirmedHighSpend}
                    onChange={(next) => setConfirmedHighSpend(next)}
                    label={
                      managed
                        ? intl.formatMessage(
                            // i18n: Checkbox in the translate dialog that must be ticked before a costly run. {credits} is about how many Galley AI credits it costs.
                            { id: "jm7g9ow9", defaultMessage: "Confirm large batch (~{credits, plural, one {# credit} other {# credits}} exceeds 600 credits)" },
                            { credits: wholeCredits(plan.estimatedCredits) },
                          )
                        : intl.formatMessage(
                            /* i18n: Checkbox in the translate dialog that must be ticked before a costly run. {cost} is the estimated
                               price in US dollars (for example “~$4.20”, ~ meaning about); {credits} is that in Galley AI credits. */
                            { id: "u8owv9g2", defaultMessage: "Confirm large batch ({cost} / ~{credits, plural, one {# credit} other {# credits}})" },
                            { cost: formatUsd(plan.estimatedUsd), credits: wholeCredits(plan.estimatedCredits) },
                          )
                    }
                  />
                ) : null}

                {blockedByAi ? (
                  <p className="i18n-cost-card__sub">
                    {managed
                      ? intl.formatMessage(
                          /* i18n: In the translate dialog when the site's Galley Cloud workspace has AI switched off. “Galley Cloud”
                             stays as it is; <link> makes it a link to the workspace's settings, when there is one. Workspace manager
                             covers the workspace's owners and admins. */
                          { id: "pk5cbuts", defaultMessage: "AI is switched off for this site. A workspace manager can turn it on in <link>Galley Cloud</link>." },
                          {
                            link: (chunks) =>
                              manageUrl ? (
                                <a className="g-link" href={manageUrl} target="_blank" rel="noopener noreferrer">
                                  {chunks}
                                </a>
                              ) : (
                                chunks
                              ),
                          },
                        )
                      : /* i18n: In the translate dialog when no AI key is connected. App settings is a screen; Translation Memory is a glossary term; “Anthropic” stays as it is. */ intl.formatMessage({
                          id: "r2kk271i",
                          defaultMessage: "Connect an Anthropic key in App settings to run automatic AI translation. Manual translation and 100% Translation Memory matches still work without a key.",
                        })}
                  </p>
                ) : null}
              </div>
            ) : null}
          </>
        ) : (
          <div className={`i18n-progress${status.job.state === "error" ? " i18n-progress--error" : ""}`} role="status" aria-live="polite">
            <progress max={1} value={status.job.progress ?? 0} aria-label={/* i18n: Screen reader name of the translate dialog's progress bar. */ intl.formatMessage({ id: "yxk405no", defaultMessage: "Translation progress" })} />
            <div className="i18n-progress__meta">
              <span className={status.job.state === "error" ? "i18n-progress__detail--error" : undefined}>{status.job.detail}</span>
              <span>
                {managed
                  ? intl.formatMessage(
                      // i18n: In the translate dialog while it translates: what it has cost so far. {credits} is how many Galley AI credits.
                      { id: "tdwl41ve", defaultMessage: "Spent: {credits, plural, one {# credit} other {# credits}}" },
                      { credits: wholeCredits(status.actualCredits) },
                    )
                  : intl.formatMessage(
                      // i18n: In the translate dialog while it translates: what it has cost so far. {cost} is US dollars (for example “~$0.42”, ~ meaning about); {tokens} is how many tokens.
                      { id: "a4kcpels", defaultMessage: "Spent: {cost} ({tokens, plural, other {# tokens}})" },
                      { cost: formatUsd(status.actualUsd), tokens: status.actualInputTokens + status.actualOutputTokens },
                    )}
                {status.tmReusedSegments > 0
                  ? ` · ${intl.formatMessage(
                      // i18n: After what the translation has cost so far, in the translate dialog. {count} is how many pieces of text came from Translation Memory (TM) at no cost.
                      { id: "d26l00b1", defaultMessage: "{count, plural, one {# TM reused} other {# TM reused}}" },
                      { count: status.tmReusedSegments },
                    )}`
                  : ""}
              </span>
            </div>
            <ol className="i18n-job-items" aria-label={/* i18n: Screen reader name of the translate dialog's list of pages, each with how its translation went. */ intl.formatMessage({ id: "glwei4vp", defaultMessage: "Translation progress items" })}>
              {status.items.map((item) => (
                <li key={`${item.sourcePath}:${item.targetLocale}`} className="i18n-job-item">
                  <div className="i18n-job-item__left">
                    <span className="i18n-job-item__title">
                      {item.title} · {item.targetLabel} ({item.targetLocale})
                    </span>
                    <span className="i18n-url">
                      {item.writtenUrl ?? `/${item.targetLocale}/${item.localizedSlug}/`}
                      {item.reason ? ` — ${item.reason}` : ""}
                    </span>
                  </div>
                  <Badge tone={ITEM_STATE[item.jobState].tone}>{intl.formatMessage(ITEM_STATE[item.jobState].label)}</Badge>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </Dialog>
  );
}
