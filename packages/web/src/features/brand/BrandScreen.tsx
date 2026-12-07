/**
 * /sites/:siteId/brand — the site's look and voice, written down.
 *
 * States: loading · error · no brand yet (two ways in) · reading (the real
 * steps, cancellable, with what has been found so far) · the proposal under
 * review (questions first, then the sheet, then Save) · the saved brand
 * (the same sheet; any edit becomes a proposal again).
 */
import { useEffect, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { ApplyPlan, BrandFinding, BrandProposal, BrandQuestion, DriftReport, SiteBrandFile, SiteBrandState } from "@galley/core/sitebrand/types";
import { useTopBar } from "@/app/chrome";
import { api, buildUrl, isApiFailure } from "@/lib/api";
import { formatUsdAsCredits, useManagedAi } from "@/lib/credits";
import { download } from "@/lib/download";
import { notify } from "@/lib/stores/toasts";
import { useSite } from "@/lib/stores/site";
import { Badge, Button, Dialog, EmptyState, ErrorState, Icon, Input, Menu, Skeleton, Spinner, buttonClass } from "@/ui";
import "./brand.css";
import { Specimen } from "./Specimen";
import { SourceDrop, SourceList, Start, WebsiteField } from "./Start";
import { setBrandState, useBrandState, useMeasure, useProposalSaver } from "./useBrand";
import { ROLE_LABEL, whereFrom } from "./words";

function Progress({ state, measuring, onCancel }: { state: SiteBrandState; measuring: { path: string; index: number; total: number } | null | "starting"; onCancel: () => void }) {
  const analysis = state.analysis;
  const steps = analysis?.steps ?? [];
  const partial = analysis?.partial;
  const intl = useIntl();
  // i18n: Screen reader label of the spinner beside a Brand screen step that is running.
  const working = intl.formatMessage({ id: "tem7kgb5", defaultMessage: "Working" });

  return (
    <div className="brand-progress-view" role="status" aria-live="polite">
      <h2 className="brand-progress-view__title">
        {measuring
          ? /* i18n: Brand screen heading while the site's pages are measured in the preview (the site running with its changes). */ intl.formatMessage({ id: "fr51fep1", defaultMessage: "Measuring the site" })
          : /* i18n: Brand screen heading while the brand (colors, fonts, voice) is read from the site or from added files. */ intl.formatMessage({ id: "j834n9kw", defaultMessage: "Reading the brand" })}
      </h2>
      <ol className="brand-steps">
        {measuring ? (
          <li className="brand-step brand-step--running">
            <Spinner label={working} />
            <span>
              {measuring === "starting"
                ? /* i18n: Brand screen step while the preview (the site running with its changes) starts. */ intl.formatMessage({ id: "st2capcp", defaultMessage: "Starting the preview" })
                : intl.formatMessage(
                    /* i18n: Brand screen step while one page is measured. {path} is the page's address (e.g. /pricing/),
                       {number} which page this is and {total} how many will be measured (at most 5). */
                    { id: "fj25zvs2", defaultMessage: "Measuring {path} — {number} of {total}" },
                    { path: measuring.path, number: measuring.index + 1, total: measuring.total },
                  )}
            </span>
          </li>
        ) : (
          steps.map((step, index) => (
            <li key={`${step.label}-${index}`} className={`brand-step brand-step--${step.state}`}>
              {step.state === "running" ? <Spinner label={working} /> : step.state === "done" ? <Icon name="check" /> : step.state === "error" ? <Icon name="warning" /> : <span className="brand-step__dot" aria-hidden="true" />}
              <span className="brand-step__label">{step.label}</span>
              {step.detail ? <span className="brand-step__detail">{step.detail}</span> : null}
            </li>
          ))
        )}
      </ol>
      {partial?.colors?.length ? (
        <div className="brand-partial">
          <span className="g-eyebrow">{/* i18n: Brand screen, while reading: label over the colors found so far. Short. */ intl.formatMessage({ id: "zz4yymbt", defaultMessage: "Found so far" })}</span>
          <ul className="brand-partial__swatches">
            {partial.colors.map((color) => (
              <li key={color.id}>
                <span style={{ background: color.value }} aria-hidden="true" />
                {intl.formatMessage(ROLE_LABEL[color.role])} <code>{color.value}</code>
              </li>
            ))}
          </ul>
          {partial.typography?.fonts.length ? (
            <p className="brand-partial__fonts">
              {intl.formatMessage(
                // i18n: Brand screen, while reading: the fonts found so far. {fonts} is a list of font names, such as "Inter, Newsreader".
                { id: "osxftytf", defaultMessage: "Fonts: {fonts}" },
                { fonts: intl.formatList(partial.typography.fonts.map((f) => f.family), { type: "unit" }) },
              )}
            </p>
          ) : null}
        </div>
      ) : null}
      <Button variant="secondary" onClick={onCancel}>
        {/* i18n: Button on the Brand screen that stops reading the brand. */ intl.formatMessage({ id: "zi79hpe9", defaultMessage: "Stop" })}
      </Button>
    </div>
  );
}

function Questions({ questions, onAnswer }: { questions: BrandQuestion[]; onAnswer: (id: string, value: string) => void }) {
  const open = questions.filter((q) => !q.answer);
  const intl = useIntl();

  if (!questions.length) return null;
  return (
    <section className="brand-questions" aria-labelledby="brand-questions-title">
      <h2 id="brand-questions-title" className="brand-questions__title">
        {open.length
          ? intl.formatMessage(
              // i18n: Brand screen heading over questions reading the brand left open; all must be answered before saving it. {count} is how many are open.
              { id: "hzjovnen", defaultMessage: "{count, plural, one {# question before saving} other {# questions before saving}}" },
              { count: open.length },
            )
          : /* i18n: Brand screen heading over the questions from reading the brand, once all are answered. */ intl.formatMessage({ id: "tn9ppknr", defaultMessage: "Questions answered" })}
      </h2>
      <ul>
        {questions.map((question) => (
          <li key={question.id} className="brand-question">
            <p className="brand-question__text">{question.text}</p>
            <div className="brand-question__options" role="radiogroup" aria-label={question.text}>
              {question.options.map((option) => {
                const hex = /^#[0-9A-F]{6}$/i.test(option.value) ? option.value : null;

                return (
                  <button key={option.value} type="button" role="radio" aria-checked={question.answer === option.value} className={`brand-option${question.answer === option.value ? " brand-option--chosen" : ""}`} onClick={() => onAnswer(question.id, option.value)}>
                    {hex ? <span className="brand-option__chip" style={{ background: hex }} aria-hidden="true" /> : null}
                    <span className="brand-option__label">{option.label}</span>
                    {option.evidence.length ? <span className="brand-option__where">{whereFrom(option.evidence)}</span> : null}
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Findings({ findings }: { findings: BrandFinding[] }) {
  const [all, setAll] = useState(false);
  const intl = useIntl();

  if (!findings.length) return null;
  // i18n: Brand screen heading (and screen reader label) over notes from reading the brand that someone should check. Short.
  const title = intl.formatMessage({ id: "qaspgfew", defaultMessage: "Worth a look" });
  return (
    <section className="brand-findings" aria-label={title}>
      <span className="g-eyebrow">{title}</span>
      <ul>
        {findings.slice(0, all ? 20 : 3).map((finding) => (
          <li key={finding.id} className={`brand-finding brand-finding--${finding.kind}`}>
            {finding.text}
            {finding.about?.filter((v) => /^#[0-9A-F]{6}$/i.test(v)).length ? (
              <span className="brand-logo__colors">
                {finding.about.filter((v) => /^#[0-9A-F]{6}$/i.test(v)).map((c) => (
                  <i key={c} style={{ background: c }} title={c} />
                ))}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {findings.length > 3 ? (
        <button type="button" className="app-link-button brand-more" onClick={() => setAll(!all)}>
          {all
            ? /* i18n: Link-style button on the Brand screen that folds a long list of notes back to the first few. */ intl.formatMessage({ id: "kkhjgh95", defaultMessage: "Show fewer" })
            : intl.formatMessage(
                // i18n: Link-style button on the Brand screen under the first few notes from reading the brand. {count} is how many more there are.
                { id: "y4mfvyxg", defaultMessage: "{count, plural, one {Show # more} other {Show # more}}" },
                { count: findings.length - 3 },
              )}
        </button>
      ) : null}
    </section>
  );
}

function Ask({ siteId, onDone }: { siteId: string; onDone: (proposal: BrandProposal, reply: string) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const intl = useIntl();

  return (
    <form
      className="brand-ask"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!text.trim()) return;
        setBusy(true);
        setError(null);
        try {
          const result = await api("POST /api/sites/:siteId/brand/ask", { params: { siteId }, body: { text } });

          setReply(result.reply);
          setText("");
          onDone(result.proposal, result.reply);
        } catch (caught) {
          setError(isApiFailure(caught) ? caught.shape.message : /* i18n: Error under the Brand screen's "Ask for a change" field when the assistant couldn't change the brand. */ intl.formatMessage({ id: "vlpwxxke", defaultMessage: "That change couldn't be made." }));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Icon name="chat" />
      <Input
        value={text}
        onChange={(event) => setText(event.target.value)}
        // i18n: Placeholder of the Brand screen's field for asking the assistant to change the brand, with a sample request in quotes (translate it too).
        placeholder={intl.formatMessage({ id: "iugqp6iq", defaultMessage: "Ask for a change… “make the accent warmer and check the contrast still passes”" })}
        // i18n: Screen reader label of the Brand screen's field for asking the assistant to change the brand.
        aria-label={intl.formatMessage({ id: "xf9mv6iu", defaultMessage: "Ask for a change to the brand" })}
        maxLength={2000}
        disabled={busy}
      />
      <Button
        type="submit"
        size="sm"
        variant="secondary"
        busy={busy}
        // i18n: Label of the Brand screen's Ask button while the assistant changes the brand. Short.
        busyLabel={intl.formatMessage({ id: "gy2uoz68", defaultMessage: "Changing…" })}
        disabled={!text.trim()}
      >
        {/* i18n: Button that sends a request to the assistant to change the brand. Short. */ intl.formatMessage({ id: "r46e48rn", defaultMessage: "Ask" })}
      </Button>
      {reply || error ? <p className={error ? "g-error-text brand-ask__reply" : "brand-ask__reply"}>{error ?? reply}</p> : null}
    </form>
  );
}

function ApplyDialog({ siteId, open, onClose }: { siteId: string; open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const intl = useIntl();
  const [plan, setPlan] = useState<ApplyPlan | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const loaded = useRef(false);

  if (open && !loaded.current) {
    loaded.current = true;
    void api("GET /api/sites/:siteId/brand/apply", { params: { siteId } }).then(setPlan, setError);
  }
  const close = () => {
    loaded.current = false;
    setPlan(null);
    setError(null);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      // i18n: Title of the dialog that writes the brand's colors and fonts into the site's style file.
      title={intl.formatMessage({ id: "xcageqrl", defaultMessage: "Apply the brand to the site" })}
      description={
        plan
          ? intl.formatMessage(
              /* i18n: Under the title of the dialog that writes the brand into the site. {count} is how many values
                 change, {file} the site's style file (e.g. src/styles/tokens.css). Proof is the screen of changes
                 waiting to be published. Glossary term. */
              { id: "lpegmjna", defaultMessage: "Changes {count, plural, one {# value} other {# values}} in {file}. You'll see the site before and after in Proof." },
              { count: plan.edits.length, file: plan.file },
            )
          : undefined
      }
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            {/* i18n: Button that closes the Brand screen's apply dialog without changing anything. */ intl.formatMessage({ id: "qxetf46o", defaultMessage: "Not now" })}
          </Button>
          <Button
            variant="primary"
            busy={busy}
            // i18n: Label of the apply dialog's main button while the brand is written into the site. Short.
            busyLabel={intl.formatMessage({ id: "f47i7grx", defaultMessage: "Applying…" })}
            disabled={!plan?.edits.length}
            onClick={async () => {
              setBusy(true);
              try {
                const result = await api("POST /api/sites/:siteId/brand/apply", { params: { siteId } });

                notify({
                  tone: "success",
                  // i18n: Toast title after the brand was written into the site's style file. Short.
                  title: intl.formatMessage({ id: "dnt6q33l", defaultMessage: "Applied" }),
                  body: intl.formatMessage(
                    /* i18n: Toast after the brand was written into the site. {count} is how many changes, {file} the
                       site's style file (e.g. src/styles/tokens.css). Proof is the screen of changes waiting to be
                       published. Glossary term. */
                    { id: "y6oy9h8x", defaultMessage: "{count, plural, one {# change to {file} is waiting in Proof.} other {# changes to {file} are waiting in Proof.}}" },
                    { count: result.plan.edits.length, file: result.plan.file },
                  ),
                  action: {
                    // i18n: Toast button that opens Proof, the screen of changes waiting to be published. Glossary term.
                    label: intl.formatMessage({ id: "zwtcogp8", defaultMessage: "Open the proof" }),
                    onClick: () => navigate(`/sites/${siteId}/proof`),
                  },
                });
                close();
              } catch (caught) {
                setError(caught);
              } finally {
                setBusy(false);
              }
            }}
          >
            {plan?.edits.length
              ? intl.formatMessage(
                  // i18n: Main button of the dialog that writes the brand into the site. {count} is how many values it changes.
                  { id: "ntupgvdy", defaultMessage: "{count, plural, one {Apply # change} other {Apply # changes}}" },
                  { count: plan.edits.length },
                )
              : /* i18n: Main button of the dialog that writes the brand into the site, before its plan has loaded. Short. */ intl.formatMessage({ id: "hw1xvppm", defaultMessage: "Apply" })}
          </Button>
        </>
      }
    >
      {error ? <ErrorState compact title={/* i18n: Error in the apply dialog when the plan for writing the brand into the site can't be made. */ intl.formatMessage({ id: "dek0444o", defaultMessage: "Couldn't plan the change" })} error={error} /> : null}
      {!plan && !error ? <Skeleton lines={4} /> : null}
      {plan ? (
        <div className="brand-apply">
          {plan.edits.length ? (
            <ul className="brand-apply__edits">
              {plan.edits.map((edit) => (
                <li key={edit.token}>
                  <span className="brand-apply__label">{edit.label}</span>
                  <code className="brand-apply__code">
                    <del className="g-del">{edit.before}</del>
                    <ins className="g-ins">{edit.after}</ins>
                  </code>
                  <span className="brand-apply__where">
                    {intl.formatMessage(
                      // i18n: Apply dialog, under one change: where it is in the site's style file. {token} is a code name (e.g. --color-accent), {line} a line number.
                      { id: "tw4amr31", defaultMessage: "{token} · line {line}" },
                      { token: edit.token, line: String(edit.line) },
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>{/* i18n: Apply dialog when the site's style file already has every brand value. */ intl.formatMessage({ id: "e8ltfiak", defaultMessage: "The site already wears the brand: nothing to change." })}</p>
          )}
          {[...plan.warnings, ...plan.notes].map((line) => (
            <p key={line} className={plan.warnings.includes(line) ? "brand-apply__warning" : "brand-note"}>
              {line}
            </p>
          ))}
        </div>
      ) : null}
    </Dialog>
  );
}

function DriftDialog({ report, onClose }: { report: DriftReport | null; onClose: () => void }) {
  const intl = useIntl();

  return (
    <Dialog
      open={report !== null}
      onClose={onClose}
      // i18n: Title of the dialog listing how the site's pages differ from its brand (colors and fonts).
      title={intl.formatMessage({ id: "krdfcky6", defaultMessage: "Checked against the site" })}
      description={
        report
          ? intl.formatMessage(
              /* i18n: Under the title of the dialog comparing the site's pages with its brand. {pages} is a list of
                 page addresses (e.g. "/, /pricing/"); {count} how many colors and fonts match. English says "things"
                 for every number. */
              { id: "h0sar19z", defaultMessage: "Measured {pages}. {count, plural, other {# things match the brand.}}" },
              { pages: intl.formatList(report.pages, { type: "unit" }), count: report.matching },
            )
          : undefined
      }
      size="lg"
    >
      {report ? (
        <div className="brand-drift">
          <h3 className="brand-subhead">{/* i18n: Heading in the dialog comparing the site with its brand, over colors and fonts the pages use that the brand doesn't have. */ intl.formatMessage({ id: "oy6vh2al", defaultMessage: "On the site, not in the brand" })}</h3>
          {report.unknown.length ? (
            <ul>
              {report.unknown.map((item) => (
                <li key={`${item.kind}-${item.value}`}>
                  {item.kind === "colour" ? <i className="brand-drift__chip" style={{ background: item.value }} /> : null}
                  <code>{item.value}</code>{" "}
                  {item.kind === "colour" && item.area
                    ? `· ${intl.formatMessage(
                        // i18n: After a color found on the site but not in its brand: how much of the page it covers. {area} is a percentage, such as 12.5.
                        { id: "nn7hc2a8", defaultMessage: "{area}% of the page" },
                        { area: item.area },
                      )}`
                    : ""}{" "}
                  · {intl.formatList(item.where, { type: "unit" })}
                </li>
              ))}
            </ul>
          ) : (
            <p>{/* i18n: Dialog comparing the site with its brand, when the pages use nothing outside the brand. */ intl.formatMessage({ id: "d4e2d2y9", defaultMessage: "Nothing new: the pages use only the brand’s colors and fonts." })}</p>
          )}
          <h3 className="brand-subhead">{/* i18n: Heading in the dialog comparing the site with its brand, over brand colors and fonts the measured pages don't use. */ intl.formatMessage({ id: "o4iim73w", defaultMessage: "In the brand, not seen on these pages" })}</h3>
          {report.unused.length ? (
            <ul>
              {report.unused.map((item) => (
                <li key={`${item.kind}-${item.value}`}>
                  {item.kind === "colour" ? <i className="brand-drift__chip" style={{ background: item.value }} /> : null}
                  {item.name} <code>{item.value}</code>
                </li>
              ))}
            </ul>
          ) : (
            <p>{/* i18n: Dialog comparing the site with its brand, when the measured pages use every brand color and font. */ intl.formatMessage({ id: "m756kfp3", defaultMessage: "Everything in the brand is in use." })}</p>
          )}
        </div>
      ) : null}
    </Dialog>
  );
}

export function BrandScreen() {
  const { siteId = "" } = useParams();
  const navigate = useNavigate();
  const intl = useIntl();
  const { managed, creditMillicents } = useManagedAi();
  const query = useBrandState(siteId);
  const { measure, stop, progress, starting } = useMeasure(siteId);
  const [applyOpen, setApplyOpen] = useState(false);
  const [drift, setDrift] = useState<DriftReport | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [local, setLocal] = useState<{ id: string; brand: SiteBrandFile } | null>(null);
  const importer = useRef<HTMLInputElement>(null);
  const saver = useProposalSaver(siteId, (next) => setBrandState(siteId, next));
  const state = query.data;

  // i18n: Body of an error toast on the Brand screen when no reason is known.
  const tryAgain = intl.formatMessage({ id: "afl42ma3", defaultMessage: "Try again." });

  useTopBar({ crumbs: [{ label: /* i18n: Breadcrumb and window title of the Brand screen: the site's measured colors, fonts and voice. Glossary term. */ intl.formatMessage({ id: "z8gca0kn", defaultMessage: "Brand" }) }] });
  const refresh = () => void query.refetch();
  const readSite = async () => {
    const outcome = await measure();

    if (outcome.problem) notify({ tone: "warning", title: /* i18n: Toast title when the site's pages couldn't be measured, so the brand was read from the site's code alone. */ intl.formatMessage({ id: "l4hb5hsu", defaultMessage: "Read from the code only" }), body: outcome.problem });
    try {
      await api("POST /api/sites/:siteId/brand/analyse", { params: { siteId }, body: { from: "site", ...(outcome.pages.length ? { measurements: outcome.pages } : {}) } });
    } catch (caught) {
      notify({ tone: "danger", title: /* i18n: Toast title when reading the brand from the site failed. */ intl.formatMessage({ id: "ehs94sfy", defaultMessage: "Couldn't read the brand" }), body: isApiFailure(caught) ? caught.shape.message : tryAgain });
    }
    refresh();
  };
  const readMaterial = async (sources?: string[]) => {
    try {
      await api("POST /api/sites/:siteId/brand/analyse", { params: { siteId }, body: { from: "material", ...(sources ? { sources } : {}) } });
    } catch (caught) {
      notify({ tone: "danger", title: /* i18n: Toast title when reading the files someone added (guidelines, logos, notes) failed. */ intl.formatMessage({ id: "fg97p9wd", defaultMessage: "Couldn't read the material" }), body: isApiFailure(caught) ? caught.shape.message : tryAgain });
    }
    refresh();
  };

  // The first open after the app starts may come back before the site's fonts are scanned: ask again for them.
  const scanning = Boolean(state?.scanning);

  useEffect(() => {
    if (!scanning) return;
    const timer = window.setTimeout(() => void query.refetch(), 1500);

    return () => window.clearTimeout(timer);
  }, [scanning, state, query.refetch]);

  if (query.status === "error" && !state) return <div className="app-screen"><div className="app-screen__inner"><ErrorState title={/* i18n: Error on the Brand screen when the site's brand can't be loaded. */ intl.formatMessage({ id: "la5nu3kk", defaultMessage: "Couldn't open the brand" })} error={query.error} onRetry={refresh} /></div></div>;
  if (!state) {
    // The heading straight away, so the screen is plainly the Brand screen while the brand is read.
    return (
      <div className="app-screen brand-screen" aria-busy="true">
        <div className="app-screen__inner">
          <header className="app-page-header">
            <div className="app-page-header__text">
              <h1 className="app-page-header__title">{/* i18n: Heading of the Brand screen: the site's measured colors, fonts and voice. Glossary term. */ intl.formatMessage({ id: "jopugyes", defaultMessage: "Brand" })}</h1>
              <p className="app-page-header__description brand-loading" role="status">
                <Spinner label={/* i18n: Screen reader label of the spinner while the Brand screen loads. */ intl.formatMessage({ id: "fnhtijkq", defaultMessage: "Loading" })} /> {/* i18n: Under the Brand screen's heading while it loads. */ intl.formatMessage({ id: "dpkh7m0v", defaultMessage: "Opening the brand…" })}
              </p>
            </div>
          </header>
          <div className="brand-swatches brand-swatches--skeleton">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} height={200} />
            ))}
          </div>
        </div>
      </div>
    );
  }
  const measuring = starting ? ("starting" as const) : progress;
  const running = measuring !== null || state.analysis?.state === "running";
  const proposal = state.proposal;
  // New material to read, whether or not a proposal is open (older servers only report it inside a proposal).
  const unread = (state.unread ?? proposal?.pendingSources ?? []).filter((id) => state.sources.some((source) => source.id === id && !source.ignored));
  const shown: SiteBrandFile | null = proposal?.brand ?? state.brand;
  const brand = local && local.id === (proposal?.id ?? "saved") ? local.brand : shown;
  const edit = (next: SiteBrandFile) => {
    setLocal({ id: proposal?.id ?? "saved", brand: next });
    saver.save(next);
  };
  const header = (
    <header className="app-page-header">
      <div className="app-page-header__text">
        <h1 className="app-page-header__title">{/* i18n: Heading of the Brand screen: the site's measured colors, fonts and voice. Glossary term. */ intl.formatMessage({ id: "wmpcq5jg", defaultMessage: "Brand" })}</h1>
        <p className="app-page-header__description">
          {proposal
            ? intl.formatMessage(
                /* i18n: Under the Brand screen's heading while a brand read by the assistant waits to be checked
                   and saved. {from} is where it was read: "site" (the site itself), "both" (the site and files
                   someone added), else the added files ("material") alone. */
                { id: "b6hng5wr", defaultMessage: "{from, select, site {A proposal read from the site. Check it, answer any questions, then save it.} both {A proposal from the site and your material. Check it, answer any questions, then save it.} other {A proposal from your material. Check it, answer any questions, then save it.}}" },
                { from: proposal.from },
              )
            : state.brand
              ? /* i18n: Under the Brand screen's heading once the site has a saved brand. */ intl.formatMessage({ id: "twyr00x3", defaultMessage: "The site’s look and voice. The assistant works inside it." })
              : /* i18n: Under the Brand screen's heading before the site has a brand. */ intl.formatMessage({ id: "s3llt1jv", defaultMessage: "The site’s look and voice, written down." })}
        </p>
      </div>
      {brand && !running ? (
        <div className="app-page-header__actions">
          <Button
            variant="secondary"
            busy={checking}
            // i18n: Label of the Brand screen's "Check against the site" button while the pages are measured. Short.
            busyLabel={intl.formatMessage({ id: "t56p775c", defaultMessage: "Measuring…" })}
            onClick={async () => {
              setChecking(true);
              try {
                const outcome = await measure();

                if (!outcome.pages.length) {
                  notify({ tone: "warning", title: /* i18n: Toast title when the site's pages couldn't be measured to compare them with the brand. */ intl.formatMessage({ id: "iegnufvq", defaultMessage: "Couldn't check against the site" }), body: outcome.problem ?? tryAgain });
                  return;
                }
                setDrift(await api("POST /api/sites/:siteId/brand/drift", { params: { siteId }, body: { measurements: outcome.pages } }));
              } catch (caught) {
                notify({ tone: "danger", title: /* i18n: Toast title when comparing the site's pages with the brand failed. */ intl.formatMessage({ id: "gsoks2pm", defaultMessage: "Couldn't check against the site" }), body: isApiFailure(caught) ? caught.shape.message : tryAgain });
              } finally {
                setChecking(false);
              }
            }}
          >
            {/* i18n: Brand screen button that measures the site's pages and compares them with the brand. */ intl.formatMessage({ id: "f8p4y8ub", defaultMessage: "Check against the site" })}
          </Button>
          {state.settings.tokensFile ? (
            <Button variant="secondary" onClick={() => setApplyOpen(true)}>
              {/* i18n: Brand screen button that opens the dialog writing the brand's colors and fonts into the site's style file. */ intl.formatMessage({ id: "kqpy8o6z", defaultMessage: "Apply to the site" })}
            </Button>
          ) : null}
          <Menu
            // i18n: Name of the Brand screen's Export menu, for screen readers. Short.
            label={intl.formatMessage({ id: "z0sh4wet", defaultMessage: "Export" })}
            items={[
              { id: "bundle", label: /* i18n: Brand screen Export menu item: download the brand as a file another site can import. */ intl.formatMessage({ id: "h58e50dc", defaultMessage: "Brand file (for another site)" }), icon: "download", onSelect: () => download(buildUrl("GET /api/sites/:siteId/brand/export", { siteId }, { format: "brand" })) },
              { id: "tokens", label: /* i18n: Brand screen Export menu item: download the brand as design tokens in the W3C design tokens format. W3C is a standards body's name. */ intl.formatMessage({ id: "hgyjbwq6", defaultMessage: "Design tokens (W3C format)" }), icon: "download", onSelect: () => download(buildUrl("GET /api/sites/:siteId/brand/export", { siteId }, { format: "tokens" })) },
              { kind: "separator", id: "s" },
              { id: "import", label: /* i18n: Brand screen Export menu item: choose a brand file exported from another site. */ intl.formatMessage({ id: "k7wwva30", defaultMessage: "Import a brand…" }), icon: "upload", onSelect: () => importer.current?.click() },
            ]}
            trigger={(props) => (
              <button type="button" className={buttonClass("secondary", "md")} {...props}>
                {/* i18n: Brand screen menu button: export the brand, or import one. Short. */ intl.formatMessage({ id: "x4pi6hoe", defaultMessage: "Export" })}
                <Icon name="chevron-down" />
              </button>
            )}
          />
        </div>
      ) : null}
      <input
        ref={importer}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={async (event) => {
          const file = event.target.files?.[0];

          event.target.value = "";
          if (!file) return;
          try {
            await api("POST /api/sites/:siteId/brand/import", { params: { siteId }, body: { bundle: JSON.parse(await file.text()) } });
            refresh();
          } catch (caught) {
            notify({
              tone: "danger",
              // i18n: Toast title when a chosen brand file couldn't be imported.
              title: intl.formatMessage({ id: "z1mafrb8", defaultMessage: "Couldn't import that brand" }),
              body: isApiFailure(caught) ? caught.shape.message : /* i18n: Toast body when a chosen file to import isn't a brand file exported from Galley. */ intl.formatMessage({ id: "hhuastgk", defaultMessage: "It isn't a brand file." }),
            });
          }
        }}
      />
    </header>
  );

  return (
    <div className="app-screen brand-screen">
      <div className="app-screen__inner">
        {header}
        {running ? (
          <Progress
            state={state}
            measuring={measuring}
            onCancel={() => {
              stop();
              void api("POST /api/sites/:siteId/brand/cancel", { params: { siteId } }).then(refresh);
            }}
          />
        ) : null}
        {!running && state.analysis?.state === "error" && !proposal ? (
          <ErrorState
            compact
            // i18n: Error on the Brand screen when reading the brand failed.
            title={intl.formatMessage({ id: "hjmmd8bk", defaultMessage: "Couldn't read the brand" })}
            message={state.analysis.error ?? tryAgain}
            onRetry={() => void (state.sources.length ? readMaterial() : readSite())}
          />
        ) : null}
        {!running && !brand ? <Start siteId={siteId} state={state} onReadSite={() => void readSite()} onReadMaterial={() => void readMaterial()} onChange={refresh} /> : null}
        {!running && brand ? (
          <>
            {proposal ? (
              <div className="brand-review" role="region" aria-label={/* i18n: Screen reader label of the Brand screen's bar for saving or discarding a proposed brand. */ intl.formatMessage({ id: "bv52sj20", defaultMessage: "Review the proposal" })}>
                <div className="brand-review__text">
                  {intl.formatMessage(
                    /* i18n: Brand screen bar over a brand the assistant proposed. <strong> marks the words in bold. Proof
                       is the screen of changes waiting to be published. Glossary term. */
                    { id: "gj5t5jvb", defaultMessage: "<strong>Nothing is saved yet.</strong> Saving writes the brand into the site as changes you can check in Proof." },
                    { strong: (chunks) => <strong>{chunks}</strong> },
                  )}
                  {proposal.cost !== null ? (
                    <span className="brand-review__cost">
                      {" "}
                      {managed
                        ? intl.formatMessage(
                            // i18n: After "Nothing is saved yet…" on the Brand screen: what reading the brand used. {credits} is an amount of Galley AI credits, such as "120 credits".
                            { id: "oble44pw", defaultMessage: "Reading it used about {credits}." },
                            { credits: formatUsdAsCredits(proposal.cost, creditMillicents) },
                          )
                        : intl.formatMessage(
                            // i18n: After "Nothing is saved yet…" on the Brand screen: what reading the brand cost. {cost} is US dollars, such as $0.42.
                            { id: "rtunldd6", defaultMessage: "Reading it cost about {cost}." },
                            { cost: `$${proposal.cost.toFixed(2)}` },
                          )}
                    </span>
                  ) : null}
                </div>
                <Button
                  variant="quiet"
                  onClick={async () => {
                    await api("DELETE /api/sites/:siteId/brand/proposal", { params: { siteId } });
                    setLocal(null);
                    refresh();
                  }}
                >
                  {/* i18n: Brand screen button that throws away the proposed brand. */ intl.formatMessage({ id: "qgh1g317", defaultMessage: "Discard" })}
                </Button>
                <Button
                  variant="secondary"
                  busy={saving}
                  // i18n: Label of the Brand screen's "Save the brand" button while it saves. Short.
                  busyLabel={intl.formatMessage({ id: "y4ixlpvp", defaultMessage: "Saving…" })}
                  disabled={proposal.questions.some((q) => !q.answer) || saver.saving}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      const result = await api("POST /api/sites/:siteId/brand/save", { params: { siteId } });

                      setLocal(null);
                      notify({
                        tone: "success",
                        // i18n: Toast title after the brand was saved into the site's files.
                        title: intl.formatMessage({ id: "cb5rtd76", defaultMessage: "Brand saved" }),
                        body: intl.formatMessage(
                          /* i18n: Toast after the brand was saved. {count} is how many of the site's files it wrote. Proof is
                             the screen of changes waiting to be published; Publish puts them live. Glossary terms. */
                          { id: "a7da4y4r", defaultMessage: "{count, plural, one {# file is waiting in Proof. Publish to keep it.} other {# files are waiting in Proof. Publish to keep them.}}" },
                          { count: result.paths.length },
                        ),
                        action: {
                          // i18n: Toast button that opens Proof, the screen of changes waiting to be published. Glossary term.
                          label: intl.formatMessage({ id: "hv2atinb", defaultMessage: "Open the proof" }),
                          onClick: () => navigate(`/sites/${siteId}/proof`),
                        },
                      });
                      refresh();
                    } catch (caught) {
                      notify({ tone: "danger", title: /* i18n: Toast title when saving the brand failed. */ intl.formatMessage({ id: "fhg6640s", defaultMessage: "Couldn't save the brand" }), body: isApiFailure(caught) ? caught.shape.message : tryAgain });
                    } finally {
                      setSaving(false);
                    }
                  }}
                >
                  {/* i18n: Brand screen button that saves the proposed brand into the site (as changes waiting in Proof). */ intl.formatMessage({ id: "lyoudgo3", defaultMessage: "Save the brand" })}
                </Button>
              </div>
            ) : null}
            {proposal ? <Questions questions={proposal.questions} onAnswer={(id, value) => brand && saver.save(brand, { [id]: value })} /> : null}
            {unread.length ? (
              <div className="brand-new">
                <span>
                  {intl.formatMessage(
                    // i18n: Brand screen, when files were added since the brand was last read. {count} is how many.
                    { id: "k6pndcpt", defaultMessage: "{count, plural, one {# new file to read} other {# new files to read}}" },
                    { count: unread.length },
                  )}
                </span>
                <Button size="sm" variant="secondary" onClick={() => void readMaterial(unread)}>
                  {intl.formatMessage(
                    // i18n: Button beside "# new files to read" on the Brand screen: read them for the brand. {count} is how many. Short.
                    { id: "ffxvxs47", defaultMessage: "{count, plural, one {Read it} other {Read them}}" },
                    { count: unread.length },
                  )}
                </Button>
              </div>
            ) : null}
            {state.assistant ? <Ask siteId={siteId} onDone={() => refresh()} /> : null}
            <Findings findings={proposal?.findings ?? []} />
            {saver.error ? (
              <p className="g-error-text">
                {isApiFailure(saver.error)
                  ? intl.formatMessage(
                      // i18n: Error on the Brand screen when an edit to the brand couldn't be saved. {reason} is the server's own message.
                      { id: "dtyh0p9l", defaultMessage: "That change couldn't be kept: {reason}" },
                      { reason: saver.error.shape.message },
                    )
                  : /* i18n: Error on the Brand screen when an edit to the brand couldn't be saved, no reason known. */ intl.formatMessage({ id: "ginxtpd1", defaultMessage: "That change couldn't be kept: try again." })}
              </p>
            ) : null}
            <Specimen siteId={siteId} state={state} brand={brand} onChange={edit} editable />
            <section className="brand-band brand-band--material" aria-labelledby="brand-material">
              <header className="brand-band__label">
                <h2 id="brand-material" className="app-section__title">
                  {/* i18n: Brand screen section heading over the files someone added (guidelines, logos, screenshots, notes) and websites. */ intl.formatMessage({ id: "b5nucw8u", defaultMessage: "Material" })}
                </h2>
              </header>
              <div className="brand-band__body">
                {state.sources.length ? <SourceList siteId={siteId} sources={state.sources} staged={state.staged} settings={state.settings} onChange={refresh} /> : <p className="brand-note">{/* i18n: Brand screen's Material section when no files were added. */ intl.formatMessage({ id: "l45d9y3k", defaultMessage: "Nothing added. Guidelines, logos and screenshots can be added any time; their findings come back here to review." })}</p>}
                <SourceDrop siteId={siteId} onAdded={refresh} compact />
                <WebsiteField siteId={siteId} onAdded={refresh} />
              </div>
            </section>
            {state.digest ? (
              <details className="brand-digest">
                <summary>
                  <span className="g-eyebrow">{/* i18n: Small label on the Brand screen over the text the assistant is given about the brand. Short. */ intl.formatMessage({ id: "etr2v8sh", defaultMessage: "Used by the assistant" })}</span> {/* i18n: Brand screen: opens the exact text the assistant is given about the brand. */ intl.formatMessage({ id: "qzytj9pf", defaultMessage: "What it is told about the brand, word for word" })}
                </summary>
                <pre>{state.digest}</pre>
              </details>
            ) : null}
            {state.pending.length ? (
              <p className="brand-pending-note">
                <Badge tone="change">{/* i18n: Badge on the Brand screen: the brand's files have changes not yet published. Short. */ intl.formatMessage({ id: "xyxnwvrk", defaultMessage: "Unpublished" })}</Badge> {/* i18n: Beside the Unpublished badge on the Brand screen. */ intl.formatMessage({ id: "p7on7ieu", defaultMessage: "The brand’s files have changes waiting." })}{" "}
                <Link className="g-link" to={`/sites/${siteId}/proof`}>
                  {/* i18n: Link on the Brand screen that opens Proof, the screen of changes waiting to be published. Glossary term. */ intl.formatMessage({ id: "bc9k1ptz", defaultMessage: "Open the proof" })}
                </Link>
              </p>
            ) : null}
          </>
        ) : null}
        {!running && !brand && !state.sources.length && state.problem ? <EmptyState compact title={/* i18n: Brand screen when the site's brand file is damaged; the server's reason shows under it. */ intl.formatMessage({ id: "cfmwv95l", defaultMessage: "The brand file can't be read." })} body={state.problem} /> : null}
      </div>
      <ApplyDialog siteId={siteId} open={applyOpen} onClose={() => setApplyOpen(false)} />
      <DriftDialog report={drift} onClose={() => setDrift(null)} />
    </div>
  );
}
