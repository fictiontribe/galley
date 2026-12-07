import { useEffect, useState, type FormEvent } from "react";
import { useIntl } from "react-intl";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { useJob, useJobs, useShowingJob } from "@/lib/stores/jobs";
import { Button, Dialog, ErrorState, Field, Input } from "@/ui";

export interface CloneDialogProps {
  open: boolean;
  onClose: () => void;
}

const LOOKS_LIKE_GIT = /^(https?:\/\/\S+|git@[^:\s]+:\S+|ssh:\/\/\S+)$/;

/** Clone a site from GitHub (or any git host): address + optional version → progress → open. */
export function CloneDialog({ open, onClose }: CloneDialogProps) {
  const intl = useIntl();
  const navigate = useNavigate();
  const [url, setUrl] = useState("");
  const [branch, setBranch] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [startError, setStartError] = useState<unknown>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const job = useJob(jobId);
  useShowingJob(jobId, open);

  useEffect(() => {
    if (!open) return;
    setUrl("");
    setBranch("");
    setFieldError(null);
    setStartError(null);
    setJobId(null);
  }, [open]);

  useEffect(() => {
    if (job?.state === "done" && job.siteId) {
      useJobs.getState().dismiss(job.id);
      onClose();
      navigate(`/sites/${job.siteId}`);
    }
  }, [job, navigate, onClose]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const address = url.trim();
    if (!LOOKS_LIKE_GIT.test(address)) {
      setFieldError(
        /* i18n: Error under the Site address field of Clone a site, when what was typed isn't a git
           address. “Code” is the label of GitHub's green button, which stays English on GitHub. Keep
           the example address as it is. */
        intl.formatMessage({ id: "z89iuq51", defaultMessage: "That doesn’t look like a site address. Copy it from the green “Code” button on GitHub, for example https://github.com/you/site.git." }),
      );
      return;
    }
    setFieldError(null);
    setStartError(null);
    setStarting(true);
    try {
      const started = await api("POST /api/sites/clone", { body: { url: address, branch: branch.trim() || undefined } });
      useJobs.getState().upsert(started);
      setJobId(started.id);
    } catch (error) {
      setStartError(error);
    } finally {
      setStarting(false);
    }
  };

  const running = job?.state === "running";
  const percent = job?.progress !== undefined ? Math.round(job.progress * 100) : null;
  // i18n: Shown on the Clone site button, in place of its label, while the site is being copied; also the progress bar's screen reader label. Keep it short.
  const cloning = intl.formatMessage({ id: "kflqeyie", defaultMessage: "Cloning" });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      // i18n: Title of the dialog that copies a site from a code host (such as GitHub) to this computer. Clone is a glossary term.
      title={intl.formatMessage({ id: "v344r35n", defaultMessage: "Clone a site" })}
      // i18n: Under the title of Clone a site. Code host is a glossary term (GitHub, GitLab, Bitbucket).
      description={intl.formatMessage({ id: "kxvyod8d", defaultMessage: "Copy a site from GitHub or another code host to this computer, then edit it here." })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {running
              ? /* i18n: Button in Clone a site while the copy runs: closes the dialog and lets the copy go on. */ intl.formatMessage({ id: "i1igoxbe", defaultMessage: "Keep working in the background" })
              : /* i18n: Button in Clone a site: closes it without cloning. Keep it short. */ intl.formatMessage({ id: "q1m4gitn", defaultMessage: "Cancel" })}
          </Button>
          <Button variant="primary" type="submit" form="clone-form" busy={starting || running} busyLabel={cloning} disabled={job?.state === "error"}>
            {/* i18n: Button in Clone a site that starts copying the site to this computer. Keep it short. */ intl.formatMessage({ id: "rxjslqzv", defaultMessage: "Clone site" })}
          </Button>
        </>
      }
    >
      <form id="clone-form" className="app-form-stack" onSubmit={submit} noValidate>
        <Field
          // i18n: Field label in Clone a site: the git address of the site's repository.
          label={intl.formatMessage({ id: "pob5oqpa", defaultMessage: "Site address" })}
          error={fieldError ?? undefined}
          // i18n: Hint under the Site address field of Clone a site. https and ssh are the two kinds of git address; keep them as they are.
          hint={intl.formatMessage({ id: "q621vnm3", defaultMessage: "The address you would use to clone it, https or ssh" })}
        >
          <Input
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            /* i18n-ignore: a sample git address */ placeholder="https://github.com/you/site.git"
            mono
            spellCheck={false}
            autoComplete="off"
            disabled={Boolean(job)}
            data-autofocus
          />
        </Field>
        <Field
          // i18n: Field label in Clone a site: the branch of the repository to edit, which most people leave empty.
          label={intl.formatMessage({ id: "pz03d1v1", defaultMessage: "Which version (optional)" })}
          // i18n: Hint under Which version in Clone a site: empty means the branch the site publishes from.
          hint={intl.formatMessage({ id: "nexm7mbh", defaultMessage: "Leave empty to edit the version the site publishes from" })}
        >
          <Input value={branch} onChange={(event) => setBranch(event.target.value)} /* i18n-ignore: a sample branch name */ placeholder="main" mono spellCheck={false} autoComplete="off" disabled={Boolean(job)} />
        </Field>
      </form>
      {job && running ? (
        <div className="app-job-inline" role="status">
          <span>{job.detail ?? /* i18n: Progress line in Clone a site while the copy starts, before the server reports what it is doing. */ intl.formatMessage({ id: "cgn5hrne", defaultMessage: "Cloning…" })}</span>
          <div className="app-progress" role="progressbar" aria-label={cloning} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
            <span className={percent === null ? "app-progress__bar app-progress__bar--indeterminate" : "app-progress__bar"} style={percent === null ? undefined : { inlineSize: `${percent}%` }} />
          </div>
        </div>
      ) : null}
      {job?.state === "error" ? (
        <ErrorState
          compact
          // i18n: Error title in Clone a site when copying the site failed.
          title={intl.formatMessage({ id: "pnnhmx49", defaultMessage: "Couldn’t clone the site" })}
          // i18n: Under “Couldn’t clone the site.”
          message={intl.formatMessage({ id: "z81z1yph", defaultMessage: "Nothing was copied. Check the address and that you have access to it." })}
          detail={job.detail}
        />
      ) : null}
      {startError ? (
        <ErrorState
          compact
          // i18n: Error title in Clone a site when the server couldn't start copying the site; the error below says why.
          title={intl.formatMessage({ id: "qi2tklwg", defaultMessage: "Couldn’t start cloning" })}
          error={startError}
        />
      ) : null}
    </Dialog>
  );
}
