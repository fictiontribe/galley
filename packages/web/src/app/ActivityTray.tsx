import { useIntl } from "react-intl";
import { useNavigate } from "react-router-dom";
import type { Job } from "@galley/core/types";
import { useShows } from "@/lib/may";
import { useJobs } from "@/lib/stores/jobs";
import { Button, IconButton, ProofMark, Spinner } from "@/ui";

function JobRow({ job }: { job: Job }) {
  const intl = useIntl();
  const navigate = useNavigate();
  const dismiss = useJobs((s) => s.dismiss);
  const showsMedia = useShows()("media");
  const percent = job.progress !== undefined ? Math.round(job.progress * 100) : null;
  return (
    <div className={`g-toast app-job app-job--${job.state}`} role="status" aria-live="polite">
      {job.state === "running" ? <Spinner label={/* i18n: Screen reader label of the spinner on a long-running job in the activity tray (cloning, creating or installing a site, making a video, moving media). */ intl.formatMessage({ id: "gtptfdo1", defaultMessage: "Working" })} /> : <ProofMark kind={job.state === "done" ? "reg" : "bang"} />}
      <span className="g-toast__title">{job.label}</span>
      <div className="g-toast__actions">
        {job.kind === "media" && job.state !== "running" && job.siteId && (job.state === "done" || showsMedia) ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              dismiss(job.id);
              // What a move changed waits in Proof; what went wrong is listed on the Media screen.
              navigate(job.state === "done" ? `/sites/${job.siteId}/proof` : `/sites/${job.siteId}/media`);
            }}
          >
            {job.state === "done"
              ? /* i18n: Button on a finished media move in the activity tray: opens Proof, where the moved files wait to be published. Proof is a glossary term. Keep it short. */ intl.formatMessage({ id: "ytzpt6jn", defaultMessage: "Review in Proof" })
              : /* i18n: Button on a media move that failed, in the activity tray: opens the Media screen listing what went wrong. Keep it short. */ intl.formatMessage({ id: "cdftoygn", defaultMessage: "See what went wrong" })}
          </Button>
        ) : job.state === "done" && job.siteId && (job.kind !== "video" || showsMedia) ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              dismiss(job.id);
              // A made video waits on the Media screen to be saved.
              navigate(job.kind === "video" ? `/sites/${job.siteId}/media` : `/sites/${job.siteId}`);
            }}
          >
            {job.kind === "video"
              ? /* i18n: Button on a finished video job in the activity tray: opens the Media screen, where the new video waits to be saved. Keep it short. */ intl.formatMessage({ id: "d4s0955b", defaultMessage: "See the video" })
              : /* i18n: Button on a finished job in the activity tray (a site cloned, created or installed): opens the site. Keep it short. */ intl.formatMessage({ id: "j8yhnz1j", defaultMessage: "Open site" })}
          </Button>
        ) : null}
        {job.state !== "running" ? <IconButton icon="close" label={/* i18n: Screen reader label of the close button on a finished job in the activity tray. */ intl.formatMessage({ id: "w3ymuzw9", defaultMessage: "Dismiss" })} tooltip={false} onClick={() => dismiss(job.id)} /> : null}
      </div>
      <span className="g-toast__body">
        {job.detail ??
          (job.state === "running"
            ? /* i18n: Line under a long-running job in the activity tray while it runs, when the job reports nothing more. */ intl.formatMessage({ id: "kkac8h46", defaultMessage: "Working…" })
            : job.state === "done"
              ? /* i18n: Line under a job in the activity tray once it finished, when the job reports nothing more. */ intl.formatMessage({ id: "ol6qm7ye", defaultMessage: "Finished." })
              : /* i18n: Line under a job in the activity tray that stopped before finishing, when the job reports nothing more. */ intl.formatMessage({ id: "r2824uni", defaultMessage: "Stopped." }))}
      </span>
      {job.state === "running" ? (
        <div
          className="app-progress g-toast__body"
          role="progressbar"
          aria-label={job.label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
        >
          <span className={percent === null ? "app-progress__bar app-progress__bar--indeterminate" : "app-progress__bar"} style={percent === null ? undefined : { inlineSize: `${percent}%` }} />
        </div>
      ) : null}
    </div>
  );
}

/** Slim tray of long-running work (clone, create, install, a video, a move of the site's files) above the toasts. */
export function ActivityTray() {
  const jobs = useJobs((s) => s.jobs);
  const dismissed = useJobs((s) => s.dismissed);
  const shown = useJobs((s) => s.shown);
  // A job whose own dialog or screen is open shows its progress there, not twice.
  const visible = jobs.filter((job) => !dismissed.includes(job.id) && !shown.includes(job.id) && (job.kind === "clone" || job.kind === "create" || job.kind === "install" || job.kind === "video" || job.kind === "media"));
  if (visible.length === 0) return null;
  return (
    <>
      {visible.map((job) => (
        <JobRow key={job.id} job={job} />
      ))}
    </>
  );
}
