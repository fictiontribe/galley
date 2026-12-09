/**
 * Pieces first run and the Install page share: the editor's public key with
 * Copy and where to add it, a job's progress in plain words, and the backup
 * restore (upload → passphrase → the job).
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useIntl } from "react-intl";
import type { Job } from "@galley/core/types";
import type { DeployKeyInfo, RestoreUpload } from "@galley/core/install/types";
import { api, errorShape } from "@/lib/api";
import { connectEvents, disconnectEvents } from "@/lib/events";
import { bytes } from "@/lib/format";
import { useMeta } from "@/lib/stores/meta";
import { Button, ErrorState, Field, Icon, Input, ProofMark, Spinner, buttonClass } from "@/ui";
import { copyText } from "@/features/deploy/parts";
import { codeHostName, keyPageFor } from "@/lib/hosted";
import { uploadBackup, useFollowJob } from "./transport";
import "./install.css";

/** The public half of the editor's key, ready to paste, with Copy. */
export function KeyBox({ info }: { info: DeployKeyInfo }) {
  const intl = useIntl();
  return (
    <div className="install-key">
      <textarea
        className="install-key__text g-mono"
        readOnly
        rows={3}
        value={info.publicKey}
        // i18n: Screen reader name of the box that holds this editor's public SSH key, to paste into the code host.
        aria-label={intl.formatMessage({ id: "ybtf0mp2", defaultMessage: "This editor’s public key" })}
        spellCheck={false}
        onFocus={(event) => event.currentTarget.select()}
      />
      <div className="install-key__foot">
        <span className="install-key__print g-mono" title={/* i18n: Tooltip on the key's fingerprint, the short code under the public key that names it. */ intl.formatMessage({ id: "mz5f5sov", defaultMessage: "The key’s fingerprint, as code hosts list it" })}>
          {info.fingerprint}
        </span>
        <Button size="sm" variant="secondary" icon="copy" onClick={() => copyText(info.publicKey, "Key")}>
          {/* i18n: Button under this editor's public key: copies it. Short. */ intl.formatMessage({ id: "l6uet44x", defaultMessage: "Copy key" })}
        </Button>
      </div>
    </div>
  );
}

/** Where and how to add the key: the code host's own page when it is known, and "allow write access". */
export function KeySteps({ info, repository }: { info: DeployKeyInfo; repository: string }) {
  const intl = useIntl();
  const page = info.addUrl ?? (repository ? keyPageFor(repository) : null);
  const host = codeHostName(page ?? repository);
  return (
    <div className="install-keysteps">
      <ol className="install-keysteps__list">
        <li>
          {page
            ? host
              ? /* i18n: Step 1 of adding this editor's key to the repository. {host} is the code host's name (GitHub, GitLab or Bitbucket). */ intl.formatMessage(
                  { id: "t0xzi1e2", defaultMessage: "Open the repository’s key settings on {host}." },
                  { host },
                )
              : /* i18n: Step 1 of adding this editor's key to the repository, when the code host's name isn't known but its key page is. */ intl.formatMessage({
                  id: "txq0x00n",
                  defaultMessage: "Open the repository’s key settings on the code host.",
                })
            : /* i18n: Step 1 of adding this editor's key to the repository, when its key page isn't known. */ intl.formatMessage({
                id: "fg0rgrwk",
                defaultMessage: "On your code host, open the repository’s settings and find its keys.",
              })}
        </li>
        <li>{/* i18n: Step 2 of adding this editor's key to the repository, on the code host's key settings page. */ intl.formatMessage({ id: "pzis2uqf", defaultMessage: "Add a new key, and paste this one in." })}</li>
        <li>
          {intl.formatMessage(
            /* i18n: Step 3 of adding this editor's key to the repository. The text between <strong> and </strong> is the
               name of a checkbox on the code host's page: write it as the code host shows it (GitHub's pages are
               English). */
            { id: "mzhdjaoa", defaultMessage: "Tick <strong>Allow write access</strong>, then save. Without it the editor can read the site but can’t publish." },
            { strong: (chunks) => <strong>{chunks}</strong> },
          )}
        </li>
      </ol>
      <KeyBox info={info} />
      {page ? (
        <a className={buttonClass("secondary", "sm")} href={page} target="_blank" rel="noopener noreferrer">
          <Icon name="external" />
          {host
            ? /* i18n: Button that opens the code host's page for adding a key to the repository. {host} is GitHub, GitLab or Bitbucket. Short. */ intl.formatMessage(
                { id: "lixf2uhm", defaultMessage: "Open {host}’s key settings" },
                { host },
              )
            : /* i18n: Button that opens the code host's page for adding a key to the repository, when the code host's name isn't known. Short. */ intl.formatMessage({
                id: "e674cepd",
                defaultMessage: "Open the key settings",
              })}
        </a>
      ) : null}
    </div>
  );
}

/** A running (or finished) job: its words, a bar, its own detail. */
export function JobProgress({ job, title }: { job: Job | null; title: string }) {
  const intl = useIntl();
  const percent = job?.progress !== undefined ? Math.round(job.progress * 100) : null;
  return (
    <div className="install-progress" role="status" aria-live="polite">
      <p className="install-progress__title">
        <Spinner label={/* i18n: Screen reader name of the spinner beside a running job's title (restoring a backup, connecting the site). */ intl.formatMessage({ id: "sabr9xq0", defaultMessage: "Working" })} />
        <span>{title}</span>
      </p>
      <div className="app-progress" role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
        <span className={percent === null ? "app-progress__bar app-progress__bar--indeterminate" : "app-progress__bar"} style={percent === null ? undefined : { inlineSize: `${Math.max(4, percent)}%` }} />
      </div>
      <p className="install-progress__detail">{job?.detail ?? /* i18n: Under a job's progress bar before the server has said what it is doing. */ intl.formatMessage({ id: "c53p14sz", defaultMessage: "Getting ready…" })}</p>
    </div>
  );
}

/** A problem said in plain words beside the mark, for errors under a form. */
export function Problem({ children }: { children: string }) {
  return (
    <p className="g-error-text install-problem" role="alert">
      <ProofMark kind="bang" />
      <span>{children}</span>
    </p>
  );
}

type RestoreStage = { at: "file" } | { at: "passphrase"; upload: RestoreUpload; name: string } | { at: "working"; job: Job } | { at: "done" } | { at: "failed"; job: Job };

const META_POLL_MS = 1500;

/**
 * Restoring a backup: choose the file (it uploads at once), give the
 * passphrase it was sealed with, then follow the job. During first run the
 * setup code goes along (lib/api.ts); if the server can't tell this browser
 * about the job any more — it restarted into the restored state — the
 * install's own status says when it is back.
 */
export function RestoreFlow({ onDone, onBusy }: { onDone: () => void; onBusy?: (busy: boolean) => void }) {
  const intl = useIntl();
  const [stage, setStage] = useState<RestoreStage>({ at: "file" });
  const [uploading, setUploading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [lost, setLost] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const job = useFollowJob(stage.at === "working" ? stage.job : null, () => setLost(true));
  // A server with accounts brings the backup's people back: each signs in as themselves.
  const accounts = useMeta((s) => s.meta?.install?.signInWith !== undefined);

  useEffect(() => {
    onBusy?.(uploading || starting || stage.at === "working");
  }, [uploading, starting, stage.at, onBusy]);

  useEffect(() => {
    if (stage.at !== "working" || !job || job.state === "running") return;
    setStage(job.state === "done" ? { at: "done" } : { at: "failed", job });
  }, [job, stage.at]);

  // Putting a backup back signs everyone out, this browser too, and the server ends every live connection there.
  // The app would take that for a lost sign-in and leave this screen before it has said how the restore went.
  // So the connection is closed here first, and the job is followed by asking. A restore that changed nothing opens it again.
  useEffect(() => {
    if (stage.at === "working") disconnectEvents();
    else if (stage.at === "failed" && useMeta.getState().meta?.authenticated) connectEvents();
  }, [stage.at]);

  // The server lost track of the job: it is back when it answers again, no longer mid-restore.
  useEffect(() => {
    if (!lost || stage.at !== "working") return;
    const timer = window.setInterval(() => {
      void useMeta
        .getState()
        .load()
        .then((meta) => {
          if (meta?.install && !meta.install.setupNeeded) setStage({ at: "done" });
        });
    }, META_POLL_MS);
    return () => window.clearInterval(timer);
  }, [lost, stage.at]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    setUploading(true);
    try {
      const upload = await uploadBackup(file);
      setStage({ at: "passphrase", upload, name: file.name });
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const start = async (event: FormEvent) => {
    event.preventDefault();
    if (stage.at !== "passphrase") return;
    if (!passphrase) {
      // i18n: Error under the Passphrase field when restoring a backup, when it is empty. The passphrase seals the backup file; it is not the sign-in password.
      setProblem(intl.formatMessage({ id: "y0joorxa", defaultMessage: "Enter the passphrase the backup was sealed with." }));
      return;
    }
    setProblem(null);
    setStarting(true);
    try {
      const started = await api("POST /api/install/restore", { body: { upload: stage.upload.id, passphrase } });
      setPassphrase("");
      setStage(started.state === "error" ? { at: "failed", job: started } : { at: "working", job: started });
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setStarting(false);
    }
  };

  if (stage.at === "working") return <JobProgress job={job} title={/* i18n: Title over the progress bar while a backup is restored. */ intl.formatMessage({ id: "z03l0y3u", defaultMessage: "Putting the backup back…" })} />;
  if (stage.at === "done") {
    return (
      <div className="install-done" role="status">
        <p className="install-done__title">
          <ProofMark kind="reg" />
          <span>{/* i18n: Heading once a backup has been restored. */ intl.formatMessage({ id: "yjkswtxh", defaultMessage: "The backup is back in place." })}</span>
        </p>
        <p className="install-done__text">
          {accounts
            ? /* i18n: Under “The backup is back in place.” on an editor with accounts: everyone was signed out, and the accounts are the backup's. */ intl.formatMessage({
                id: "laeec0ik",
                defaultMessage: "Sign in with your e-mail and password on the editor the backup came from.",
              })
            : /* i18n: Under “The backup is back in place.” on an editor with one shared password (no accounts): the password is the backup's. */ intl.formatMessage({
                id: "ns7nk7qp",
                defaultMessage: "Sign in with the password of the editor the backup came from.",
              })}
        </p>
        <div>
          <Button variant="primary" onClick={onDone} data-autofocus>
            {/* i18n: Button after a backup has been restored: goes to the sign-in screen. Short. */ intl.formatMessage({ id: "cr940eu0", defaultMessage: "Sign in" })}
          </Button>
        </div>
      </div>
    );
  }
  if (stage.at === "failed") {
    return (
      <ErrorState
        compact
        // i18n: Error title when restoring a backup failed.
        title={intl.formatMessage({ id: "ydcmkrd0", defaultMessage: "Couldn’t restore the backup" })}
        message={stage.job.detail ?? /* i18n: Error under “Couldn’t restore the backup” when the server didn't say why. */ intl.formatMessage({ id: "u8kt2wky", defaultMessage: "The backup couldn’t be put back." })}
        detail={stage.job.output}
        // i18n: Button under “Couldn’t restore the backup”: back to choosing a backup file. Short.
        retryLabel={intl.formatMessage({ id: "c2fdprti", defaultMessage: "Try another file" })}
        onRetry={() => setStage({ at: "file" })}
      />
    );
  }
  if (stage.at === "passphrase") {
    return (
      <form className="app-form-stack" onSubmit={(event) => void start(event)} noValidate>
        <p className="install-file" role="status">
          <Icon name="check" />
          <span>
            {intl.formatMessage(
              // i18n: After a backup file has been uploaded for restoring. {name} is the file's name; {size} its size (“2.4 MB”).
              { id: "jj58ic52", defaultMessage: "{name} · {size} uploaded" },
              { name: stage.name, size: bytes(stage.upload.bytes) },
            )}
          </span>
        </p>
        <Field
          // i18n: Label of the field for the passphrase a backup was sealed with, when restoring it. Not the sign-in password.
          label={intl.formatMessage({ id: "kgamsu89", defaultMessage: "Passphrase" })}
          // i18n: Hint under the Passphrase field when restoring a backup.
          hint={intl.formatMessage({ id: "qivuxjmy", defaultMessage: "The one the backup was sealed with. It can’t be recovered if it’s lost." })}
        >
          <Input type="password" autoComplete="off" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} data-autofocus autoFocus />
        </Field>
        {problem ? <Problem>{problem}</Problem> : null}
        <div className="install-actions">
          <Button type="button" variant="quiet" onClick={() => setStage({ at: "file" })}>
            {/* i18n: Button beside Restore, when a backup file has been uploaded: back to choosing the file. Keep it short. */ intl.formatMessage({ id: "n30kepkq", defaultMessage: "Choose another file" })}
          </Button>
          <span className="g-toolbar__spacer" />
          <Button type="submit" variant="danger" busy={starting} busyLabel={/* i18n: The Restore button's label while the restore starts. Short. */ intl.formatMessage({ id: "o5oop6m3", defaultMessage: "Starting…" })}>
            {/* i18n: Button that restores the uploaded backup, replacing everything this editor keeps. Short. */ intl.formatMessage({ id: "ce8rycpo", defaultMessage: "Restore" })}
          </Button>
        </div>
      </form>
    );
  }
  return (
    <div className="app-form-stack">
      <Field
        // i18n: Label of the file field for the backup to restore.
        label={intl.formatMessage({ id: "ld2ugceo", defaultMessage: "Backup file" })}
        // i18n: Hint under Backup file. The server page is People and server (or Server, without accounts) on a hosted editor.
        hint={intl.formatMessage({ id: "pjxtok8e", defaultMessage: "A file downloaded from an editor’s server page" })}
      >
        <input ref={fileInput} className="install-file-input" type="file" disabled={uploading} onChange={(event) => void choose(event.target.files?.[0])} />
      </Field>
      {uploading ? (
        <p className="install-file" role="status">
          <Spinner label={/* i18n: Screen reader name of the spinner while a backup file uploads. */ intl.formatMessage({ id: "s32t0ud7", defaultMessage: "Uploading" })} />
          <span>{/* i18n: While the chosen backup file uploads. */ intl.formatMessage({ id: "nhp5bbsk", defaultMessage: "Uploading the backup…" })}</span>
        </p>
      ) : null}
      {problem ? <Problem>{problem}</Problem> : null}
    </div>
  );
}
