/**
 * "Rebuild all": the pages, the model and the estimated cost are shown
 * before anything starts; then the queue's progress, page by page, with Stop.
 */
import { useState } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { ImportRebuildStatus } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { useQuery } from "@/lib/query";
import { useJob, useJobs } from "@/lib/stores/jobs";
import { Button, Dialog, ErrorState, Icon, ProofMark, Skeleton, Spinner, buttonClass, cx } from "@/ui";
import { importKeys } from "./data";
import { costRange } from "./logic";
import { SettingsLink } from "@/features/accounts/SettingsLink";

export function RebuildAllDialog({ siteId, open, onClose, onFinished }: { siteId: string; open: boolean; onClose: () => void; onFinished: () => void }) {
  const intl = useIntl();
  const plan = useQuery(importKeys.rebuildPlan(siteId), () => api("GET /api/sites/:siteId/import/rebuild-all", { params: { siteId } }), { enabled: open });
  const [status, setStatus] = useState<ImportRebuildStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const job = useJob(status?.job.id ?? null);
  const running = job ? job.state === "running" : status?.job.state === "running";

  const start = async () => {
    setStarting(true);
    setProblem(null);
    try {
      const started = await api("POST /api/sites/:siteId/import/rebuild-all", { params: { siteId }, body: {} });
      useJobs.getState().upsert(started.job);
      setStatus(started);
      const poll = async () => {
        const now = await api("GET /api/sites/:siteId/import/rebuild-all/:jobId", { params: { siteId, jobId: started.job.id } });
        setStatus(now);
        if (now.job.state === "running") setTimeout(() => void poll(), 1200);
        else onFinished();
      };
      setTimeout(() => void poll(), 800);
    } catch (error) {
      setProblem(errorShape(error).message);
    } finally {
      setStarting(false);
    }
  };
  const stop = async () => {
    if (!status) return;
    setStatus(await api("POST /api/sites/:siteId/import/rebuild-all/:jobId/cancel", { params: { siteId, jobId: status.job.id } }));
  };
  const cost = costRange(plan.data?.estimate ?? null);
  const pages = plan.data?.pages ?? [];
  const model = plan.data?.model ?? null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      // i18n: Title of the dialog that rebuilds every imported page made with a page builder (a WordPress layout plugin).
      title={intl.formatMessage({ id: "a1kzgyx8", defaultMessage: "Rebuild every page-builder page" })}
      // i18n: Under the title of the dialog that rebuilds every page-builder page. Proof is the screen of changes waiting to be published (glossary term).
      description={intl.formatMessage({ id: "zrusemg3", defaultMessage: "Each page gets its own conversation with the assistant, one after another. Every result lands in Proof for you to check." })}
      size="md"
      footer={
        status ? (
          running ? (
            <Button variant="danger-quiet" icon="stop" onClick={() => void stop()}>
              {/* i18n: Button in the rebuild-all dialog while it runs: stop once the page being rebuilt is done. */ intl.formatMessage({ id: "s21te37t", defaultMessage: "Stop after this page" })}
            </Button>
          ) : (
            <>
              <Button variant="quiet" onClick={onClose}>
                {/* i18n: Button that closes the rebuild-all dialog once it has finished. */ intl.formatMessage({ id: "ogzeotzh", defaultMessage: "Close" })}
              </Button>
              <Link className={buttonClass("primary", "md")} to={`/sites/${siteId}/proof`}>
                {/* i18n: Link button in the rebuild-all dialog that opens Proof (glossary term). */ intl.formatMessage({ id: "pazs8m3r", defaultMessage: "Open Proof" })}
              </Link>
            </>
          )
        ) : (
          <>
            <Button variant="quiet" onClick={onClose}>
              {/* i18n: Button that closes the rebuild-all dialog without starting. */ intl.formatMessage({ id: "l09k3rdz", defaultMessage: "Not now" })}
            </Button>
            {plan.data && !plan.data.connected ? (
              <SettingsLink
                route="PUT /api/secrets/:name"
                className={buttonClass("primary", "md")}
                to="/settings"
                // i18n: Shown in place of the Connect the assistant button to someone who may not change this app's settings. Owner is a role; this editor is this app.
                fallback={intl.formatMessage({ id: "e2ixppem", defaultMessage: "An owner of this editor can connect the assistant." })}
              >
                {/* i18n: Link button in the rebuild-all dialog that opens App settings to connect an AI for the assistant. */ intl.formatMessage({ id: "vvaawed3", defaultMessage: "Connect the assistant" })}
              </SettingsLink>
            ) : (
              <Button
                variant="primary"
                busy={starting}
                // i18n: The rebuild-all dialog's main button while the rebuild starts.
                busyLabel={intl.formatMessage({ id: "hgij4h8c", defaultMessage: "Starting…" })}
                disabled={!plan.data || pages.length === 0}
                onClick={() => void start()}
              >
                {intl.formatMessage(
                  // i18n: The rebuild-all dialog's main button. {count} is how many pages it rebuilds.
                  { id: "orfhmmsr", defaultMessage: "{count, plural, one {Rebuild # page} other {Rebuild # pages}}" },
                  { count: pages.length },
                )}
              </Button>
            )}
          </>
        )
      }
    >
      {plan.loading ? (
        <div aria-busy="true">
          <Skeleton height={64} />
        </div>
      ) : plan.status === "error" && !plan.data ? (
        <ErrorState compact title={/* i18n: Error in the rebuild-all dialog when its cost estimate can't be loaded. */ intl.formatMessage({ id: "ua89h4un", defaultMessage: "Couldn’t work out the cost" })} error={plan.error} onRetry={() => void plan.refetch()} />
      ) : status ? (
        <ol className="imp-queue" aria-live="polite">
          {status.pages.map((page) => (
            <li key={page.path} className={cx("imp-queue__item", `imp-queue__item--${page.state}`)}>
              <span className="imp-queue__mark" aria-hidden="true">
                {page.state === "done" ? <Icon name="check" /> : page.state === "working" ? <Spinner label={/* i18n: Screen reader text of the spinner beside the page being rebuilt. */ intl.formatMessage({ id: "csbwgg85", defaultMessage: "Working" })} /> : page.state === "failed" ? <ProofMark kind="bang" /> : <span className="imp-step__dot" />}
              </span>
              <span className="imp-queue__title">{page.title}</span>
              <span className="imp-queue__state">
                {page.state === "done"
                  ? /* i18n: State of a page in the rebuild-all queue: its rebuild is done and waits in Proof (glossary term). Keep it short. */ intl.formatMessage({ id: "cx181a7l", defaultMessage: "In Proof" })
                  : page.state === "working"
                    ? /* i18n: State of a page in the rebuild-all queue: being rebuilt now. Keep it short. */ intl.formatMessage({ id: "dp3jeey0", defaultMessage: "Rebuilding…" })
                    : page.state === "failed"
                      ? (page.reason ?? /* i18n: State of a page in the rebuild-all queue whose rebuild failed with no reason given. Keep it short. */ intl.formatMessage({ id: "mns37nbn", defaultMessage: "Couldn’t finish" }))
                      : page.state === "stopped"
                        ? /* i18n: State of a page in the rebuild-all queue after it was stopped before this page. Keep it short. */ intl.formatMessage({ id: "yjdmhytv", defaultMessage: "Not started" })
                        : /* i18n: State of a page in the rebuild-all queue: its turn hasn't come yet. Keep it short. */ intl.formatMessage({ id: "vz3u2f3g", defaultMessage: "Waiting" })}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="imp-cost">
          <p className="imp-cost__figure">{cost ?? /* i18n: In place of the rebuild-all dialog's cost when the AI model's price isn't known. */ intl.formatMessage({ id: "f7e9d9z5", defaultMessage: "No price known for this model" })}</p>
          <p className="imp-cost__text">
            {intl.formatMessage(
              /* i18n: Under the rebuild-all dialog's cost. {count} is how many pages; {hasModel} is yes when the AI model's
                 name, {model}, is known (for example “claude-sonnet-4-5”), else the sentence says “the assistant’s model”.
                 App settings › Usage is a screen and its section. */
              { id: "xihlg60b", defaultMessage: "Estimated for {count, plural, one {# page} other {# pages}} with {hasModel, select, yes {{model}} other {the assistant’s model}}, at list prices. What is really spent shows in App settings › Usage." },
              { count: pages.length, hasModel: model === null ? "no" : "yes", model: model ?? "" },
            )}
          </p>
          <ul className="imp-chips">
            {pages.map((page) => (
              <li key={page.path} className="g-tag">
                {page.rebuilt
                  ? intl.formatMessage(
                      // i18n: A page in the rebuild-all dialog whose rebuild was started before. {title} is the page's title. Keep it short.
                      { id: "i099igr3", defaultMessage: "{title} · started before" },
                      { title: page.title },
                    )
                  : page.title}
              </li>
            ))}
          </ul>
          {problem ? (
            <p className="g-error-text" role="alert">
              <ProofMark kind="bang" />
              <span>{problem}</span>
            </p>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
