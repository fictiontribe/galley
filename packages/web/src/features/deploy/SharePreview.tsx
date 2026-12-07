/**
 * "Share a preview link" (Proof): the site exactly as it is here, pending
 * changes included, at an address of its own — to send to a colleague before
 * publishing. Says plainly that the link shows unpublished changes, and who
 * can open it and for how long, per the host's docs.
 */
import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import { errorShape } from "@/lib/api";
import { usePendingCount } from "@/lib/stores/changes";
import { useJob, useShowingJob } from "@/lib/stores/jobs";
import { Button, Dialog, ErrorState, Field, Input } from "@/ui";
import { failureFor, targetName } from "./logic";
import { AddressBlock, DeployProgress, JobFailure } from "./parts";
import { startDeploy, useDeployStatus, useDeployTargets, useDeployUi } from "./useDeploy";
import { useMay } from "@/lib/may";

export function SharePreviewButton({ siteId }: { siteId: string }) {
  const status = useDeployStatus(siteId);
  const config = status.data?.config;
  const may = useMay();
  const intl = useIntl();
  // Making a preview link puts a copy online: a publisher's to do. Without a host yet, sharing starts by choosing one — an owner's.
  if (!may("POST /api/sites/:siteId/deploy")) return null;
  if (status.data && config?.previewOnShare === false) return null;
  if (status.data && !config && !may("PUT /api/sites/:siteId/deploy")) return null;
  return (
    <Button
      variant="secondary"
      size="sm"
      icon="link"
      onClick={() => (config ? useDeployUi.getState().setShare(true) : useDeployUi.getState().openSetup("preview"))}
      disabled={!status.data}
    >
      {/* i18n: Button in Proof: puts the site, unpublished changes included, at an address of its own to send to someone. */ intl.formatMessage({ id: "labr9ra2", defaultMessage: "Share a preview link" })}
    </Button>
  );
}

export function SharePreviewDialog({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const open = useDeployUi((s) => s.share);
  const setShare = useDeployUi((s) => s.setShare);
  const pending = usePendingCount();
  const status = useDeployStatus(siteId);
  const targets = useDeployTargets();
  const [label, setLabel] = useState("");
  const [jobId, setJobId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const job = useJob(jobId);
  const config = status.data?.config;
  const target = targets.data?.find((candidate) => candidate.id === config?.target);
  const host = targetName(targets.data, config?.target);

  useShowingJob(jobId, open);
  useEffect(() => {
    if (!open) return;
    setJobId(null);
    setLabel("");
    setError(null);
  }, [open]);

  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      setJobId((await startDeploy(siteId, "preview", label.trim() || undefined)).id);
    } catch (caught) {
      setError(failureFor(errorShape(caught), host).body);
    } finally {
      setBusy(false);
    }
  };
  const close = () => setShare(false);
  const state = job?.state ?? null;

  const title =
    state === "done"
      ? /* i18n: Title of the Share a preview link dialog once the link works. */ intl.formatMessage({ id: "yr2ob3hb", defaultMessage: "The preview link is ready" })
      : state === "running"
        ? /* i18n: Title of the Share a preview link dialog while the link is being made. */ intl.formatMessage({ id: "w6r0nrls", defaultMessage: "Making a preview link…" })
        : state === "error"
          ? /* i18n: Title of the Share a preview link dialog after making the link failed. */ intl.formatMessage({ id: "w314eagt", defaultMessage: "Couldn’t make the preview link" })
          : /* i18n: Title of the Share a preview link dialog, opened from Proof. */ intl.formatMessage({ id: "x6295k8c", defaultMessage: "Share a preview link" });
  const footer =
    state === "done" ? (
      <Button variant="primary" onClick={close} data-autofocus>
        {/* i18n: Button that closes the Share a preview link dialog once the link is ready. Short. */ intl.formatMessage({ id: "aumlwgce", defaultMessage: "Done" })}
      </Button>
    ) : state === "running" ? (
      <Button variant="secondary" onClick={close}>
        {/* i18n: Button that closes the dialog while the preview link is still being made; making it carries on. */ intl.formatMessage({ id: "f1zvz1h9", defaultMessage: "Keep going in the background" })}
      </Button>
    ) : (
      <>
        <Button variant="secondary" onClick={close} disabled={busy}>
          {/* i18n: Button that closes the Share a preview link dialog without making a link. Short. */ intl.formatMessage({ id: "qwun23ed", defaultMessage: "Not now" })}
        </Button>
        <Button
          variant="primary"
          busy={busy}
          // i18n: The Make preview link button while it starts. Short.
          busyLabel={intl.formatMessage({ id: "aj09qi1p", defaultMessage: "Starting…" })}
          onClick={() => void make()}
        >
          {state === "error"
            ? /* i18n: Button in the Share a preview link dialog after making the link failed. Short. */ intl.formatMessage({ id: "xcbx1mzq", defaultMessage: "Try again" })
            : /* i18n: Main button of the Share a preview link dialog. Short. */ intl.formatMessage({ id: "rf13ywww", defaultMessage: "Make preview link" })}
        </Button>
      </>
    );

  return (
    <Dialog open={open} onClose={close} title={title} size="md" footer={footer} dismissible={!busy}>
      <div className="deploy-setup">
        {state === "running" ? (
          <DeployProgress job={job} intent="preview" />
        ) : state === "done" && job?.url ? (
          <>
            <AddressBlock
              url={job.url}
              // i18n: Small heading above the address of a preview link that is ready.
              caption={intl.formatMessage({ id: "h1syuje3", defaultMessage: "Preview link" })}
            />
            <p className="deploy-setup__note">
              <span>
                {/* i18n: Under a ready preview link. Followed by the host's own note on who can open it and for how long. */ intl.formatMessage({ id: "eeodtugs", defaultMessage: "This link shows your unpublished changes. The live site stays as it is until you publish." })} {target?.previewNote}
              </span>
            </p>
          </>
        ) : (
          <>
            {state === "error" && job ? <JobFailure job={job} /> : null}
            <p className="deploy-setup__lede">
              {pending > 0
                ? intl.formatMessage(
                    /* i18n: Opening line of the Share a preview link dialog, with changes waiting in Proof. {count} is how many
                       unpublished changes there are; {host} is the host (Cloudflare, Vercel). */
                    { id: "y0zlrj3y", defaultMessage: "Puts the site as it is here — with your {count, plural, one {# unpublished change} other {# unpublished changes}} — at an address of its own on {host}, so someone can check it before you publish. The live site doesn’t change." },
                    { count: pending, host },
                  )
                : intl.formatMessage(
                    /* i18n: Opening line of the Share a preview link dialog, with no changes waiting. {host} is the host (Cloudflare, Vercel). */
                    { id: "jtdph8gn", defaultMessage: "Puts the site as it is here at an address of its own on {host}, so someone can check it before you publish. The live site doesn’t change." },
                    { host },
                  )}
            </p>
            <p className="g-hint">{target?.previewNote}</p>
            <Field
              // i18n: Label of the optional note kept with a preview link. Short.
              label={intl.formatMessage({ id: "lfplawo0", defaultMessage: "Note" })}
              // i18n: Under the Note field of the Share a preview link dialog.
              hint={intl.formatMessage({ id: "pukqjxxi", defaultMessage: "Optional. Who it’s for, or what to check — kept with the preview." })}
            >
              <Input
                value={label}
                maxLength={120}
                // i18n: Sample text in the empty Note field of the Share a preview link dialog. Sam is a sample colleague's name; use a common name in the language.
                placeholder={intl.formatMessage({ id: "mpbnlfss", defaultMessage: "For Sam: the new pricing section" })}
                onChange={(event) => setLabel(event.target.value)}
                data-autofocus
              />
            </Field>
            {error ? (
              <ErrorState
                compact
                // i18n: Error title in the Share a preview link dialog; the reason follows.
                title={intl.formatMessage({ id: "vndq8sfc", defaultMessage: "Couldn’t make the preview link" })}
                message={error}
              />
            ) : null}
          </>
        )}
      </div>
    </Dialog>
  );
}
