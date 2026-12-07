/**
 * /sites/:siteId/import — "Bring your WordPress site": where it is → what
 * will come across → bringing it over → the report. One step on screen at a
 * time. Everything lands as pending changes; the flow never publishes.
 *
 * The application password, when one is needed, lives in this screen's
 * memory only: it is sent with the requests that read the site and is never
 * stored in the browser.
 */
import { useEffect, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { ImportInspection, ImportPlanView, ImportRunStatus, ImportSource } from "@galley/core/types";
import { useTopBar } from "@/app/chrome";
import { useChatUi } from "@/features/chat/store";
import { api, errorShape } from "@/lib/api";
import { invalidate, setQueryData, useQuery } from "@/lib/query";
import { useChanges } from "@/lib/stores/changes";
import { useJobs } from "@/lib/stores/jobs";
import { useSite } from "@/lib/stores/site";
import { notify } from "@/lib/stores/toasts";
import { Button, ErrorState, ProofMark, Skeleton, buttonClass, cx } from "@/ui";
import { importKeys } from "./data";
import { FLOW, FLOW_LABEL, reportHead, reportStanding, type FlowStep } from "./logic";
import { PlanStep } from "./PlanStep";
import { RebuildAllDialog } from "./RebuildAllDialog";
import { ReportStep } from "./ReportStep";
import { RunStep } from "./RunStep";
import { SourceStep } from "./SourceStep";
import "./import.css";
import { useMay } from "@/lib/may";

function Stepper({ step }: { step: FlowStep }) {
  const intl = useIntl();
  const at = FLOW.indexOf(step);
  return (
    <ol className="imp-stepper" aria-label={/* i18n: Screen reader name of the row of four steps at the top of Bring your WordPress site. */ intl.formatMessage({ id: "cbg9wned", defaultMessage: "Steps" })}>
      {FLOW.map((item, index) => (
        <li key={item} className={cx("imp-stepper__item", index === at && "imp-stepper__item--current", index < at && "imp-stepper__item--done")} aria-current={index === at ? "step" : undefined}>
          <span className="imp-stepper__number">{index + 1}</span>
          <span className="imp-stepper__label">{intl.formatMessage(FLOW_LABEL[item])}</span>
        </li>
      ))}
    </ol>
  );
}

export function ImportScreen() {
  const intl = useIntl();
  const { siteId = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const detail = useSite((s) => s.detail);
  const mayPublish = useMay()("POST /api/sites/:siteId/publish");
  // i18n: Name of the screen that imports a WordPress site's posts, pages and images (glossary term). Breadcrumb, window title and the small line above its heading. WordPress stays as it is.
  const screenName = intl.formatMessage({ id: "haxa5igi", defaultMessage: "Bring your WordPress site" });
  useTopBar({ crumbs: [{ label: screenName }] });
  const fresh = params.get("from") === "new";
  const stored = useQuery(importKeys.report(siteId), () => api("GET /api/sites/:siteId/import/report", { params: { siteId } }));
  const [step, setStep] = useState<FlowStep | null>(null);
  const [ready, setReady] = useState<{ source: ImportSource; look: ImportInspection } | null>(null);
  const [plan, setPlan] = useState<ImportPlanView | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [planning, setPlanning] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [run, setRun] = useState<ImportRunStatus | null>(null);
  const [stopping, setStopping] = useState(false);
  const [rebuilding, setRebuilding] = useState<string | null>(null);
  const [rebuildAll, setRebuildAll] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  // A site that was imported into before opens on its report; otherwise on step 1.
  useEffect(() => {
    if (step !== null || stored.loading) return;
    setStep(stored.data?.report && params.get("again") === null && !fresh ? "report" : "source");
  }, [stored.loading, stored.data, step, params, fresh]);
  useEffect(() => heading.current?.focus({ preventScroll: true }), [step]);
  // The report says where its changes stand (waiting, published, discarded): read it again whenever the pending changes move.
  const pending = useChanges((s) => s.changes);
  useEffect(() => {
    if (pending) invalidate(importKeys.report(siteId));
  }, [pending, siteId]);

  // Follow the run until it ends; the job events keep the activity tray in step too.
  useEffect(() => {
    if (!run || run.state !== "running") return;
    const timer = setTimeout(async () => {
      try {
        const now = await api("GET /api/sites/:siteId/import/runs/:runId", { params: { siteId, runId: run.id } });
        setRun(now);
        if (now.state !== "running") {
          if (now.report) setQueryData(importKeys.report(siteId), { report: now.report });
          invalidate(["site", siteId]);
          // The top bar's count of pending changes follows straight away.
          void useChanges.getState().refresh();
        }
      } catch {
        // A missed poll is retried by the next one.
        setRun({ ...run });
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [run, siteId]);

  const loadPlan = async (source: ImportSource, given: Record<string, string>) => {
    setPlanning(true);
    setProblem(null);
    try {
      const next = await api("POST /api/sites/:siteId/import/plan", { params: { siteId }, body: { source, answers: given } });
      setPlan(next);
      setStep("plan");
    } catch (error) {
      setProblem(errorShape(error).message);
    } finally {
      setPlanning(false);
    }
  };
  const answer = (id: string, value: string) => {
    const given = { ...answers, [id]: value };
    setAnswers(given);
    if (ready) void loadPlan(ready.source, given);
  };
  const start = async () => {
    if (!ready || !plan) return;
    setProblem(null);
    try {
      // Every question goes with the answer the picture showed.
      const given = Object.fromEntries(plan.questions.map((question) => [question.id, answers[question.id] ?? question.answer]));
      const started = await api("POST /api/sites/:siteId/import/run", { params: { siteId }, body: { source: ready.source, answers: given } });
      useJobs.getState().upsert(started.job);
      setRun(started);
      setStep("run");
    } catch (error) {
      setProblem(errorShape(error).message);
    }
  };
  const stop = async () => {
    if (!run) return;
    setStopping(true);
    try {
      setRun(await api("POST /api/sites/:siteId/import/runs/:runId/cancel", { params: { siteId, runId: run.id } }));
    } finally {
      setStopping(false);
    }
  };
  const rebuild = async (path: string) => {
    setRebuilding(path);
    try {
      const { threadId } = await api("POST /api/sites/:siteId/import/rebuild", { params: { siteId }, body: { path } });
      useChatUi.getState().setThread(siteId, threadId);
      useChatUi.getState().confirmBuild(siteId);
      invalidate(importKeys.report(siteId));
      navigate(`/sites/${siteId}/edit?path=${encodeURIComponent(path)}`);
    } catch (error) {
      const shape = errorShape(error);
      notify({
        tone: "warning",
        title:
          shape.code === "unconfigured"
            ? /* i18n: Toast title when a page rebuild can't start because no AI is connected for the assistant. */ intl.formatMessage({ id: "qvo3zqjo", defaultMessage: "Connect the assistant first" })
            : /* i18n: Toast title when rebuilding an imported page with the assistant can't start; the reason follows. */ intl.formatMessage({ id: "t0j8ir93", defaultMessage: "Couldn’t start the rebuild" }),
        body: shape.message,
      });
    } finally {
      setRebuilding(null);
    }
  };

  const report = step === "report" ? (run?.report ?? stored.data?.report ?? null) : null;
  // The old site's and this site's names, when known: a sentence says “the old site” or “this site” otherwise.
  const source = plan?.source.title || ready?.look.title || "";
  const site = detail?.name ?? null;
  const named = { sourceNamed: source ? "yes" : "no", source, siteNamed: site === null ? "no" : "yes", site: site ?? "" };
  const runTitle =
    run?.state === "done"
      ? /* i18n: Heading of Bring your WordPress site's third step once the import finished. */ intl.formatMessage({ id: "ife51jkg", defaultMessage: "It’s all here" })
      : run?.state === "stopped"
        ? /* i18n: Heading of Bring your WordPress site's third step when the import was stopped. */ intl.formatMessage({ id: "ry63gtio", defaultMessage: "Stopped part-way" })
        : run?.state === "error"
          ? /* i18n: Heading of Bring your WordPress site's third step when the import failed. */ intl.formatMessage({ id: "smy3gb87", defaultMessage: "The import couldn’t finish" })
          : /* i18n: Heading of Bring your WordPress site's third step while the import runs. */ intl.formatMessage({ id: "z3gdt0vc", defaultMessage: "Bringing it over…" });
  const head: Record<FlowStep, { title: string; lede: string }> = {
    source: {
      // i18n: Heading of Bring your WordPress site's first step. WordPress stays as it is.
      title: intl.formatMessage({ id: "cn8xfukt", defaultMessage: "Where is your WordPress site?" }),
      lede: fresh
        ? intl.formatMessage(
            /* i18n: Under the first step's heading, right after a new site was made to import into. {siteNamed} is yes when
               the new site has a name, {site}; else the sentence says “Your new site”. */
            { id: "ycnjfo7s", defaultMessage: "{siteNamed, select, yes {{site} is ready.} other {Your new site is ready.}} Paste your WordPress site’s address, or drop an export file, to bring its content in." },
            named,
          )
        : /* i18n: Under the first step's heading in Bring your WordPress site. */ intl.formatMessage({ id: "spui8gvo", defaultMessage: "Paste its address, or drop an export file. Nothing on the old site changes — this only reads what it shows visitors." }),
    },
    plan: {
      title: intl.formatMessage(
        // i18n: Heading of Bring your WordPress site's second step. {sourceNamed} is yes when the WordPress site's title, {source}, is known; else the sentence says “the old site”.
        { id: "r408tbn5", defaultMessage: "{sourceNamed, select, yes {Here’s what comes across from {source}} other {Here’s what comes across from the old site}}" },
        named,
      ),
      lede: intl.formatMessage(
        /* i18n: Under the second step's heading. {siteNamed} is yes when this site's name, {site}, is known; else the
           sentence says “this site”. Proof is the screen of changes waiting to be published (glossary term). */
        { id: "y3er9n0e", defaultMessage: "{siteNamed, select, yes {Into {site}, as pending changes you check in Proof.} other {Into this site, as pending changes you check in Proof.}} Nothing is written until you start." },
        named,
      ),
    },
    run: {
      title: runTitle,
      lede:
        run?.state === "running"
          ? intl.formatMessage(
              /* i18n: Under the third step's heading while the import runs. {source} is the WordPress site's title and {site}
                 this site's name, each when known ({sourceNamed}, {siteNamed} yes); else “the old site” and “this site”. */
              {
                id: "eu9ei7tl",
                defaultMessage:
                  "{sourceNamed, select, yes {{siteNamed, select, yes {From {source} into {site}.} other {From {source} into this site.}}} other {{siteNamed, select, yes {From the old site into {site}.} other {From the old site into this site.}}}}",
              },
              named,
            )
          : "",
    },
    report: report ? reportHead(report, mayPublish) : { title: /* i18n: Heading of the WordPress import's report. */ intl.formatMessage({ id: "x454o7qx", defaultMessage: "Your WordPress site is here" }), lede: "" },
  };

  if (step === null) {
    return (
      <div className="app-screen imp" aria-busy="true">
        <div className="imp-sheet">
          <Skeleton width={180} height={12} />
          <Skeleton width={420} height={36} />
          <Skeleton height={120} />
        </div>
      </div>
    );
  }
  if (stored.status === "error" && !stored.data && step === "report") {
    return (
      <div className="app-screen imp">
        <ErrorState title={/* i18n: Error when the WordPress import's report can't be read. */ intl.formatMessage({ id: "cj2l7g2v", defaultMessage: "Couldn’t load the import" })} error={stored.error} onRetry={() => void stored.refetch()} />
      </div>
    );
  }
  const { title, lede } = head[step];

  return (
    <div className="app-screen imp">
      <div className="imp-sheet">
        <header className="imp-head">
          <p className="g-eyebrow">{screenName}</p>
          <Stepper step={step} />
          <h1 ref={heading} tabIndex={-1} className="imp-title" key={`${step}-${title}`}>
            {title}
          </h1>
          {lede ? <p className="imp-lede">{lede}</p> : null}
        </header>

        <div className="imp-body" key={step}>
          {step === "source" ? <SourceStep siteId={siteId} onReady={setReady} initial={ready} /> : null}
          {step === "plan" && plan ? <PlanStep plan={plan} answers={answers} onAnswer={answer} busy={planning} /> : null}
          {step === "run" && run ? <RunStep status={run} onStop={() => void stop()} stopping={stopping} /> : null}
          {step === "report" && report ? <ReportStep siteId={siteId} report={report} onAgain={() => (setRun(null), ready ? void loadPlan(ready.source, answers) : setStep("source"))} onRebuild={(path) => void rebuild(path)} onRebuildAll={() => setRebuildAll(true)} rebuilding={rebuilding} /> : null}
        </div>

        {problem ? (
          <p className="g-error-text imp-problem-line" role="alert">
            <ProofMark kind="bang" />
            <span>{problem}</span>
          </p>
        ) : null}

        <footer className="imp-actions">
          {step === "source" ? (
            <>
              <Link className={buttonClass("quiet", "md")} to={`/sites/${siteId}`}>
                {/* i18n: Link on Bring your WordPress site's first step that leaves the import for Site home. */ intl.formatMessage({ id: "cvu9hf05", defaultMessage: "Not now" })}
              </Link>
              <span className="g-toolbar__spacer" />
              <Button
                variant="primary"
                disabled={!ready}
                busy={planning}
                // i18n: The Continue button of Bring your WordPress site's first step while it reads the old site.
                busyLabel={intl.formatMessage({ id: "ck3rdm9w", defaultMessage: "Reading the site…" })}
                onClick={() => ready && void loadPlan(ready.source, answers)}
              >
                {/* i18n: Button on Bring your WordPress site's first step that goes on to the second. */ intl.formatMessage({ id: "s9jdveef", defaultMessage: "Continue" })}
              </Button>
            </>
          ) : step === "plan" ? (
            <>
              <Button variant="quiet" onClick={() => setStep("source")}>
                {/* i18n: Button on Bring your WordPress site's second step that goes back to the first. */ intl.formatMessage({ id: "u7dnhu19", defaultMessage: "Back" })}
              </Button>
              <span className="g-toolbar__spacer" />
              <Button variant="primary" disabled={planning || !plan || plan.counts.posts + plan.counts.pages === 0} onClick={() => void start()}>
                {plan
                  ? intl.formatMessage(
                      // i18n: Button on Bring your WordPress site's second step that starts the import. {count} is how many entries (posts and pages) it brings.
                      { id: "f7l6aqb3", defaultMessage: "{count, plural, one {Bring over # entry} other {Bring over # entries}}" },
                      { count: plan.counts.posts + plan.counts.pages },
                    )
                  : /* i18n: Button on Bring your WordPress site's second step that starts the import. */ intl.formatMessage({ id: "sr8dg5eb", defaultMessage: "Bring it over" })}
              </Button>
            </>
          ) : step === "run" && run && run.state !== "running" ? (
            <>
              {run.state === "error" ? (
                <Button variant="quiet" onClick={() => setStep("plan")}>
                  {/* i18n: Button after a failed WordPress import that goes back to its second step (what comes across). */ intl.formatMessage({ id: "jg7pt09o", defaultMessage: "Back to the plan" })}
                </Button>
              ) : null}
              <span className="g-toolbar__spacer" />
              {run.report ? (
                <Button variant="primary" onClick={() => setStep("report")}>
                  {run.state === "stopped"
                    ? /* i18n: Button after a stopped WordPress import that opens its report. */ intl.formatMessage({ id: "cbrk4cx5", defaultMessage: "See what arrived" })
                    : /* i18n: Button after a WordPress import that opens its report. */ intl.formatMessage({ id: "tgogmjjt", defaultMessage: "See the report" })}
                </Button>
              ) : null}
            </>
          ) : step === "report" && report && reportStanding(report) === "discarded" ? (
            <>
              <span className="g-toolbar__spacer" />
              <Button variant="secondary" onClick={() => (setRun(null), setPlan(null), setStep("source"))}>
                {/* i18n: Button on the WordPress import's report, once everything it brought was discarded: back to the first step. */ intl.formatMessage({ id: "qw3ifnhy", defaultMessage: "Start again" })}
              </Button>
            </>
          ) : step === "report" ? (
            <>
              <Button variant="quiet" onClick={() => (setRun(null), setPlan(null), setStep("source"))}>
                {/* i18n: Button on the WordPress import's report: back to the first step to import again. */ intl.formatMessage({ id: "beqjtvsu", defaultMessage: "Import again" })}
              </Button>
              <span className="g-toolbar__spacer" />
              <Link className={buttonClass("secondary", "md")} to={`/sites/${siteId}/proof`}>
                {/* i18n: Link button on the WordPress import's report that opens Proof (glossary term). */ intl.formatMessage({ id: "bgw2jiu1", defaultMessage: "Open Proof" })}
              </Link>
            </>
          ) : null}
        </footer>
      </div>
      <RebuildAllDialog siteId={siteId} open={rebuildAll} onClose={() => setRebuildAll(false)} onFinished={() => invalidate(importKeys.report(siteId))} />
    </div>
  );
}
