/**
 * The status bar's deploy line — "Live at example.workers.dev · updated
 * 3 min ago", "2 published versions not live yet · Put live" — plus the
 * site-wide deploy dialogs and the toasts that say how a deploy ended when no
 * dialog is showing it.
 */
import { useState } from "react";
import { createPortal } from "react-dom";
import { useIntl } from "react-intl";
import { errorShape } from "@/lib/api";
import { useServerEvent } from "@/lib/events";
import { currentIntl } from "@/lib/intl";
import { notify } from "@/lib/stores/toasts";
import { useChrome } from "@/app/chrome";
import { useMay } from "@/lib/may";
import { ProofMark, Spinner } from "@/ui";
import { DeploySetupDialog } from "./DeploySetupDialog";
import { DomainDialog } from "./Domain";
import { failureFor, hostOf, jobFailureTitle, statusLine } from "./logic";
import { SharePreviewDialog } from "./SharePreview";
import { startDeploy, useDeployStatus, useDeployUi } from "./useDeploy";
import "./deploy.css";

/** Put the published version live from anywhere (status bar, Version history, the Online screen). Errors become a toast. */
export async function putLive(siteId: string): Promise<void> {
  try {
    await startDeploy(siteId, "production");
  } catch (caught) {
    const failure = failureFor(errorShape(caught));
    notify({ tone: "danger", title: failure.title, body: failure.body, detail: errorShape(caught).detail });
  }
}

function useFinishToasts(siteId: string) {
  useServerEvent("job", (event) => {
    const job = event.job;
    if ((job.kind !== "deploy" && job.kind !== "domain") || job.siteId !== siteId || job.state === "running") return;
    const ui = useDeployUi.getState();
    const intl = currentIntl();
    if (job.kind === "domain") {
      if (ui.domain) return;
      if (job.state === "done") {
        notify({
          tone: job.url ? "success" : "neutral",
          title: job.url
            ? /* i18n: Toast title when the person's own domain started answering for the site. {host} is that domain (www.example.com). */ intl.formatMessage({ id: "g30evdb7", defaultMessage: "{host} answers" }, { host: hostOf(job.url) })
            : /* i18n: Toast title when a domain needs one DNS record the person creates at their DNS provider before it works. */ intl.formatMessage({ id: "qa25gbjl", defaultMessage: "One DNS record to go" }),
          body: job.url ? /* i18n: Under “{host} answers”: the domain is now the site's live address. */ intl.formatMessage({ id: "u62bow63", defaultMessage: "It’s the site’s live address now." }) : job.detail,
        });
      } else {
        notify({
          tone: "danger",
          // i18n: Toast title when setting up the person's own domain for the site failed.
          title: intl.formatMessage({ id: "r2f685i6", defaultMessage: "Couldn’t use that address" }),
          body: job.detail,
          detail: job.output,
        });
      }
      return;
    }
    // An open dialog (setup, share, or the Publish dialog's result) is already showing this job.
    if (ui.setup.open || ui.share || useChrome.getState().publishOpen) return;
    if (job.state === "done" && job.url) {
      // i18n-server-text: tells a preview-link job by its English label, which starts with "Making".
      const preview = job.label.startsWith("Making");
      const host = hostOf(job.url);
      notify({
        tone: "success",
        title: preview
          ? /* i18n: Toast title when a preview link is ready. Short. */ intl.formatMessage({ id: "ereftd52", defaultMessage: "Preview ready" })
          : /* i18n: Toast title when the published version is on the live site. Short. */ intl.formatMessage({ id: "kvdwa3pf", defaultMessage: "Live" }),
        body: preview
          ? /* i18n: Under “Preview ready”. {host} is the preview link's address. */ intl.formatMessage({ id: "noy20m5r", defaultMessage: "The preview is at {host}. It shows unpublished changes." }, { host })
          : /* i18n: Under the toast title “Live”. {host} is the site's live address. */ intl.formatMessage({ id: "aqbanm7a", defaultMessage: "The published version is online at {host}." }, { host }),
        action: { label: /* i18n: Toast button that opens the preview link or live site in a new tab. Short. */ intl.formatMessage({ id: "dydiqyb3", defaultMessage: "Open" }), onClick: () => window.open(job.url, "_blank", "noopener") },
      });
    } else if (job.state === "error") {
      notify({ tone: "danger", title: jobFailureTitle(job), body: job.detail, detail: job.output });
    }
  });
}

export function DeployStatusItem({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const status = useDeployStatus(siteId);
  const statusNow = statusLine(status.data, status.job);
  const [starting, setStarting] = useState(false);
  const may = useMay();
  useFinishToasts(siteId);
  // Setting up where the site is hosted is an owner's; putting it live is a publish. Someone who can't sees the line without the button.
  const allowed = !statusNow.action || statusNow.action.kind === "details" || may(statusNow.action.kind === "setup" ? "PUT /api/sites/:siteId/deploy" : "POST /api/sites/:siteId/deploy");
  const line = allowed ? statusNow : { ...statusNow, action: null };

  const act = () => {
    if (!line.action) return;
    if (line.action.kind === "setup") useDeployUi.getState().openSetup();
    else if (line.action.kind === "details") notifyDetails();
    else {
      setStarting(true);
      void putLive(siteId).finally(() => setStarting(false));
    }
  };
  const notifyDetails = () => {
    const job = status.job;
    if (job) notify({ tone: "danger", title: jobFailureTitle(job), body: job.detail, detail: job.output });
  };

  // Until the site has a host the line would only repeat the setup offer Site home and the Online page make.
  const shown = Boolean(status.data?.config) || line.tone === "danger" || line.tone === "busy";

  return (
    <>
      {shown ? (
        <span className={`g-statusbar__item deploy-status deploy-status--${line.tone}`} title={line.href}>
          {line.tone === "busy" ? <Spinner label={line.text} /> : <ProofMark kind={line.tone === "danger" || line.tone === "warning" ? "bang" : line.tone === "success" ? "reg" : "stet"} className="app-status__mark" />}
          {line.href && line.tone === "success" ? (
            <a className="deploy-status__link" href={line.href} target="_blank" rel="noopener noreferrer">
              {line.text}
            </a>
          ) : (
            <span className="deploy-status__text">{line.text}</span>
          )}
          {line.action ? (
            <>
              <span aria-hidden="true">·</span>
              <button type="button" className="app-link-button app-status__action" disabled={starting} onClick={act}>
                {starting ? /* i18n: Status bar button while putting the site live is starting. Short. */ intl.formatMessage({ id: "iyvjuavh", defaultMessage: "Starting…" }) : line.action.label}
              </button>
            </>
          ) : null}
        </span>
      ) : null}
      {/* Out of the status bar: a native dialog inherits its parent's (mono, small) type. */}
      {createPortal(
        <>
          <DeploySetupDialog siteId={siteId} />
          <SharePreviewDialog siteId={siteId} />
          <DomainDialog siteId={siteId} />
        </>,
        document.body
      )}
    </>
  );
}
