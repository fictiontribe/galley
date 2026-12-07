/**
 * Step 3 — bringing it over: each step with its real count, one calm bar,
 * and Stop. Stopping keeps whatever already arrived, and says what that is.
 */
import { useIntl } from "react-intl";
import type { ImportRunStatus } from "@galley/core/types";
import { Button, Icon, ProofMark, Spinner, cx } from "@/ui";
import { stepLine, visibleSteps } from "./logic";

export function RunStep({ status, onStop, stopping }: { status: ImportRunStatus; onStop: () => void; stopping: boolean }) {
  const intl = useIntl();
  const percent = Math.round((status.state === "running" ? (status.job.progress ?? 0) : 1) * 100);
  return (
    <div className="imp-run">
      <ol className="imp-steps" aria-live="polite">
        {visibleSteps(status).map((step) => (
          <li key={step.id} className={cx("imp-step", `imp-step--${step.state}`)}>
            <span className="imp-step__mark" aria-hidden="true">
              {step.state === "done" ? <Icon name="check" /> : step.state === "running" ? <Spinner label={/* i18n: Screen reader text of the spinner on the import step that is running. */ intl.formatMessage({ id: "k4xyujg6", defaultMessage: "Working" })} /> : step.state === "stopped" ? <Icon name="stop" /> : <span className="imp-step__dot" />}
            </span>
            <span className="imp-step__text">{stepLine(step)}</span>
            {step.state === "running" && step.total ? (
              <span className="imp-step__bar" aria-hidden="true">
                <span style={{ inlineSize: `${Math.round(((step.done ?? 0) / step.total) * 100)}%` }} />
              </span>
            ) : null}
            <span className="g-sr">
              {intl.formatMessage(
                // i18n: Screen reader text after each step of a running WordPress import: its state, lower case.
                { id: "como4srh", defaultMessage: "{state, select, done {done} running {in progress} stopped {stopped} other {waiting}}" },
                { state: step.state },
              )}
            </span>
          </li>
        ))}
      </ol>
      <div
        className="imp-run__bar"
        role="progressbar"
        // i18n: Screen reader name of the WordPress import's progress bar.
        aria-label={intl.formatMessage({ id: "iuy9nj95", defaultMessage: "Bringing the site over" })}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <span style={{ inlineSize: `${Math.max(3, percent)}%` }} />
      </div>
      {status.state === "running" ? (
        <div className="imp-run__foot">
          <p className="imp-run__note">{/* i18n: Under the steps of a running WordPress import. */ intl.formatMessage({ id: "srxakguz", defaultMessage: "Everything lands as pending changes — nothing goes live. You can leave this screen; it keeps going." })}</p>
          <Button
            variant="danger-quiet"
            icon="stop"
            busy={stopping}
            // i18n: The Stop the import button while the import stops.
            busyLabel={intl.formatMessage({ id: "jjvzsnjr", defaultMessage: "Stopping…" })}
            onClick={onStop}
          >
            {/* i18n: Button that stops a running WordPress import; what already arrived is kept. */ intl.formatMessage({ id: "mxo1oqg2", defaultMessage: "Stop the import" })}
          </Button>
        </div>
      ) : status.state === "error" ? (
        <div className="imp-problem" role="alert">
          <ProofMark kind="bang" />
          <p>{status.problem?.message ?? status.message}</p>
        </div>
      ) : (
        <p className={cx("imp-run__end", status.state === "stopped" && "imp-run__end--stopped")} role="status">
          {status.message}
        </p>
      )}
    </div>
  );
}
