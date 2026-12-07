/**
 * Pieces every deploy surface shares: the live progress of a job in plain
 * words, the address shown big with Open and Copy, and a failed job explained.
 */
import { useState } from "react";
import { useIntl } from "react-intl";
import type { Job } from "@galley/core/types";
import { currentIntl } from "@/lib/intl";
import { notify } from "@/lib/stores/toasts";
import { Button, Icon, ProofMark, Spinner, buttonClass, cx } from "@/ui";
import { hostOf, jobFailureTitle, progressSteps, type SetupIntent } from "./logic";
import "./deploy.css";

/**
 * Copies `text`, and says so in a toast. `what` names what was copied: one
 * of the words the toast's message has a sentence for (Address, the
 * default, Value, Key, Link, Text, Policy), or a file's name.
 */
export function copyText(text: string, what = "Address"): void {
  void navigator.clipboard?.writeText(text).then(
    () =>
      notify({
        tone: "success",
        title: currentIntl().formatMessage(
          /* i18n: Toast title after a Copy button, one per thing copied: a site's address, a DNS record's value, a
             public SSH key, an invitation link, the text of a server setup step, a storage bucket's access policy. In
             the last branch {what} is the name of a file whose contents were copied (“Caddyfile”). */
          {
            id: "hoag0rp4",
            defaultMessage:
              "{what, select, Address {Address copied} Value {Value copied} Key {Key copied} Link {Link copied} Text {Text copied} Policy {Policy copied} other {{what} copied}}",
          },
          { what },
        ),
      }),
    () =>
      notify({
        tone: "warning",
        // i18n: Toast title when copying to the clipboard failed.
        title: currentIntl().formatMessage({ id: "yfkez3it", defaultMessage: "Couldn’t copy" }),
        // i18n: Under “Couldn’t copy”.
        body: currentIntl().formatMessage({ id: "c07psisb", defaultMessage: "Select the address and copy it yourself." }),
      })
  );
}

/** "Building the site ✓ · Uploading 37 of 214 files… · Live" — the job's own words under three steps. */
export function DeployProgress({ job, intent }: { job: Job | null; intent: SetupIntent }) {
  const intl = useIntl();
  const steps = progressSteps(job, intent);
  const percent = Math.round((job?.state === "done" ? 1 : (job?.progress ?? 0)) * 100);
  return (
    <div className="deploy-progress" role="status" aria-live="polite">
      <ol className="deploy-progress__steps">
        {steps.map((step) => (
          <li key={step.label} className={cx("deploy-progress__step", `deploy-progress__step--${step.state}`)}>
            {step.state === "done" ? <Icon name="check" /> : step.state === "current" ? <Spinner label={step.label} /> : <span className="deploy-progress__dot" aria-hidden="true" />}
            <span>{step.label}</span>
          </li>
        ))}
      </ol>
      <div className="deploy-progress__bar" aria-hidden="true">
        <span style={{ inlineSize: `${percent}%` }} />
      </div>
      {/* i18n-server-text: compares the job detail with the server's English "Getting ready…" and says it in this editor's words. */}
      <p className="deploy-progress__detail">{job?.detail && job.detail !== "Getting ready…" ? job.detail : /* i18n: Under the progress steps while putting the site online or making a preview link, before the host reports anything. */ intl.formatMessage({ id: "fabspc00", defaultMessage: "Getting ready…" })}</p>
    </div>
  );
}

/** The address, big, with Open and Copy. */
export function AddressBlock({ url, caption }: { url: string; caption: string }) {
  const intl = useIntl();
  return (
    <div className="deploy-address">
      <p className="g-eyebrow">{caption}</p>
      <a className={cx("deploy-address__link", hostOf(url).length > 30 && "deploy-address__link--long")} href={url} target="_blank" rel="noopener noreferrer">
        {hostOf(url)}
      </a>
      <div className="deploy-address__actions">
        <a className={buttonClass("primary", "md")} href={url} target="_blank" rel="noopener noreferrer">
          <Icon name="external" />
          {/* i18n: Button under a site's address (live address or preview link): opens it in a new tab. Short. */ intl.formatMessage({ id: "mefer7lh", defaultMessage: "Open" })}
        </a>
        <Button variant="secondary" icon="copy" onClick={() => copyText(url)}>
          {/* i18n: Button under a site's address (live address or preview link): copies it. Short. */ intl.formatMessage({ id: "ovy9pw8u", defaultMessage: "Copy" })}
        </Button>
      </div>
    </div>
  );
}

/** A failed deploy job: what happened, that the live site is safe, the readable tail behind Technical details. */
export function JobFailure({ job }: { job: Job }) {
  const intl = useIntl();
  const [open, setOpen] = useState(false);
  return (
    <div className="deploy-failure" role="alert">
      <ProofMark kind="bang" className="deploy-failure__mark" />
      <div>
        <h3 className="deploy-failure__title">{jobFailureTitle(job)}</h3>
        <p className="deploy-failure__body">{job.detail}</p>
        {job.output ? (
          <details className="app-details" open={open} onToggle={(event) => setOpen((event.target as HTMLDetailsElement).open)}>
            <summary>{/* i18n: Expander under a failed attempt to put the site online: shows the host's or build's own output. */ intl.formatMessage({ id: "bnx9qxi2", defaultMessage: "Technical details" })}</summary>
            <pre className="app-error__detail deploy-failure__output">{job.output}</pre>
          </details>
        ) : null}
      </div>
    </div>
  );
}
