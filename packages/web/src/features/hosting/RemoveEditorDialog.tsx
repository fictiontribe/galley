/**
 * "Remove the hosted editor": first exactly what would be deleted, by where
 * each thing lives, what is left alone and why, what stays, and the warning
 * about unpublished changes there — then the editor's address typed to say
 * yes, then the job, and what it took.
 */
import { useEffect, useRef, useState } from "react";
import { useIntl } from "react-intl";
import type { HostedEditorRemoval } from "@galley/core/hosting/types";
import type { Job } from "@galley/core/types";
import { useFollowJob } from "@/features/install/transport";
import { api } from "@/lib/api";
import { invalidate } from "@/lib/query";
import { useShowingJob } from "@/lib/stores/jobs";
import { keys } from "@/lib/sync";
import { Button, Dialog, ErrorState, Field, Icon, Input, ProofMark, Skeleton, buttonClass } from "@/ui";
import { removalConfirmed, removedLine, type KnownNames } from "./logic";
import { EditorJobFailure, EditorProgress, ResourceRow, ResourceSections } from "./parts";
import { removeEditor } from "./useHosting";

/**
 * The names of the accounts and places the record keeps only by id, asked of
 * the host the way the guided flow asks (it creates nothing). Without them —
 * no key any more, the host not answering — the rows show the ids, which are
 * still true.
 */
function useKnownNames(hostId: string, open: boolean): KnownNames {
  const [known, setKnown] = useState<KnownNames>({});
  useEffect(() => {
    if (!open || !hostId || hostId === "own-server") return;
    let current = true;
    api("POST /api/editor-hosts/:hostId/connect", { params: { hostId }, body: {} }).then(
      (account) => current && setKnown({ accounts: account.accounts, regions: account.regions }),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [hostId, open]);
  return known;
}

export function RemoveEditorDialog({ siteId, address, hostId, hostName, open, onClose }: { siteId: string; address: string; hostId: string; hostName: string; open: boolean; onClose: () => void }) {
  const intl = useIntl();
  const [removal, setRemoval] = useState<HostedEditorRemoval | null>(null);
  const known = useKnownNames(hostId, open);
  const host = { id: hostId, name: hostName };
  const confirmInput = useRef<HTMLInputElement>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [startError, setStartError] = useState<unknown>(null);
  const [started, setStarted] = useState<Job | null>(null);
  const job = useFollowJob(started);
  useShowingJob(started?.id ?? null, open);

  const load = () => {
    setLoadError(null);
    setRemoval(null);
    api("GET /api/sites/:siteId/editor/removal", { params: { siteId } }).then(setRemoval, setLoadError);
  };

  useEffect(() => {
    if (!open) return;
    if (started && job?.state === "running") return;
    setTyped("");
    setStarted(null);
    setStartError(null);
    load();
  }, [open]);

  useEffect(() => {
    if (job && job.state !== "running") invalidate(keys.editor(siteId));
  }, [job?.state]);

  // The dialog opens on a skeleton; once the list is in, the confirm field takes the focus it was meant to have.
  useEffect(() => {
    if (removal && !started) confirmInput.current?.focus();
  }, [removal]);

  const confirmed = removalConfirmed(typed, address);
  const remove = async () => {
    if (!confirmed || busy) return;
    setBusy(true);
    setStartError(null);
    try {
      setStarted(await removeEditor(siteId));
    } catch (caught) {
      setStartError(caught);
    } finally {
      setBusy(false);
    }
  };

  const running = job?.state === "running";
  const title =
    job?.state === "done"
      ? /* i18n: Title of the dialog “Remove the hosted editor” once it is removed. */ intl.formatMessage({ id: "rks64n0a", defaultMessage: "The hosted editor is removed" })
      : job?.state === "error"
        ? /* i18n: Title of the dialog “Remove the hosted editor” when removing stopped with some of it left. */ intl.formatMessage({ id: "ch77jwns", defaultMessage: "Couldn’t remove all of it" })
        : running
          ? /* i18n: Title of the dialog “Remove the hosted editor” while it is being removed. */ intl.formatMessage({ id: "dvit0lag", defaultMessage: "Removing the hosted editor…" })
          : /* i18n: Title of the dialog that removes a hosted editor (the app, running on a host). {address} is its address (cms.example.com). */ intl.formatMessage(
              { id: "sm5cns8o", defaultMessage: "Remove the editor at {address}?" },
              { address },
            );

  let body;
  if (job) {
    body =
      job.state === "done" ? (
        <>
          <p className="deploy-setup__note" role="status">
            <Icon name="check" />
            {/* A clean finish (no output: the job lists in it what it left alone) means everything recorded went, so it is counted here by place; when something was left alone at the last check, the server's own sentence says so. */}
            <span>{removal && !job.output ? removedLine({ resources: [...removal.resources, ...removal.skipped.map((entry) => entry.resource)] }, host) : job.detail}</span>
          </p>
          {removal && removal.kept.length > 0 ? (
            <section className="host-section">
              <h3 className="host-section__title">
                {/* i18n: Heading in the dialog “Remove the hosted editor” once it's removed, over what was kept on purpose (the host's own account, the site's repository). */ intl.formatMessage({ id: "hy88xare", defaultMessage: "Kept" })}
              </h3>
              <ul className="host-list">
                {removal.kept.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : job.state === "error" ? (
        <EditorJobFailure job={job} title={/* i18n: Heading of the failure in the dialog “Remove the hosted editor” when removing stopped with some of it left; the host's reason follows. */ intl.formatMessage({ id: "j9kd5xkr", defaultMessage: "Couldn’t remove all of it" })} />
      ) : (
        <EditorProgress job={job} managed stages={false} />
      );
  } else if (loadError) {
    body = (
      <ErrorState
        compact
        // i18n: Error in the dialog “Remove the hosted editor” when the list of what would be deleted couldn't be read; the reason follows.
        title={intl.formatMessage({ id: "ba6ssmiv", defaultMessage: "Couldn’t check what would be removed" })}
        error={loadError}
        onRetry={load}
      />
    );
  } else if (!removal) {
    body = <Skeleton lines={6} />;
  } else {
    body = (
      <>
        {removal.resources.length > 0 ? (
          <ResourceSections
            resources={removal.resources}
            host={host}
            known={known}
            // i18n: Heading in the dialog “Remove the hosted editor” over the numbered list of what will be deleted on one host. {place} is the host (Fly.io, Cloudflare…).
            title={(place) => intl.formatMessage({ id: "p50hs20r", defaultMessage: "Deleted from {place}" }, { place })}
            // i18n: Heading in the dialog “Remove the hosted editor” over the numbered list of what will be deleted, where the host didn't say where it is.
            fallback={intl.formatMessage({ id: "roltzcbj", defaultMessage: "Deleted" })}
          />
        ) : (
          <section className="host-section">
            <h3 className="host-section__title">{/* i18n: Heading in the dialog “Remove the hosted editor” over what will be deleted. */ intl.formatMessage({ id: "rza718tx", defaultMessage: "Deleted" })}</h3>
            <p className="host-text">
              {/* i18n: In the dialog “Remove the hosted editor”, when nothing was created on an account (the editor runs on the person's own computer). */ intl.formatMessage({ id: "ez6o3mfs", defaultMessage: "Nothing on an account. Stop the editor on your own computer too." })}
            </p>
          </section>
        )}
        {removal.skipped.length > 0 ? (
          <section className="host-section">
            <h3 className="host-section__title">
              {/* i18n: Heading in the dialog “Remove the hosted editor” over things it won't delete (each with the host's reason), like a name another site uses. */ intl.formatMessage({ id: "zi6ogkus", defaultMessage: "Left alone" })}
            </h3>
            <ul className="host-list">
              {removal.skipped.map((entry) => (
                <li key={`${entry.resource.kind}-${entry.resource.name}`} className="host-list__item">
                  <ResourceRow resource={entry.resource} known={known} />
                  <span className="host-text">{entry.reason}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {removal.kept.length > 0 ? (
          <section className="host-section">
            <h3 className="host-section__title">
              {/* i18n: Heading in the dialog “Remove the hosted editor” over what stays after removing it (the host's own account, the site's repository). */ intl.formatMessage({ id: "vrvlksth", defaultMessage: "Kept" })}
            </h3>
            <ul className="host-list">
              {removal.kept.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        ) : null}
        <div className="host-warning" role="note">
          <ProofMark kind="bang" />
          <div className="host-warning__body">
            <span>{removal.warning}</span>
            {/* Every hosted editor's own backup is downloaded from its server page (People and server), whatever its host can copy: so the way to it is offered right here. */}
            <a className={buttonClass("secondary", "sm")} href={`https://${address}/install`} target="_blank" rel="noopener noreferrer">
              <Icon name="external" />
              {/* i18n: Button beside the warning in the dialog “Remove the hosted editor”: opens the hosted editor's People and server page, where its backup is downloaded. Short. */ intl.formatMessage({ id: "xqh69f5l", defaultMessage: "Open its server page" })}
            </a>
          </div>
        </div>
        <Field label={/* i18n: Label of the field in the dialog “Remove the hosted editor” where the person types the editor's address to say yes. {address} is it (cms.example.com). */ intl.formatMessage({ id: "ueribfbm", defaultMessage: "Type {address} to confirm" }, { address })}>
          <Input ref={confirmInput} mono value={typed} autoComplete="off" spellCheck={false} placeholder={address} onChange={(event) => setTyped(event.target.value)} data-autofocus />
        </Field>
        {startError ? (
          <ErrorState
            compact
            // i18n: Error in the dialog “Remove the hosted editor” when removing couldn't start; the reason follows.
            title={intl.formatMessage({ id: "rlu18np8", defaultMessage: "Couldn’t start removing it" })}
            error={startError}
          />
        ) : null}
      </>
    );
  }

  const footer = job ? (
    <Button variant={running ? "secondary" : "primary"} onClick={onClose}>
      {running
        ? /* i18n: Button in the dialog “Remove the hosted editor” while it is being removed: closes the dialog, and removing goes on. Keep it short. */ intl.formatMessage({ id: "cm4asc15", defaultMessage: "Keep going in the background" })
        : /* i18n: Button that closes the dialog “Remove the hosted editor” once removing has finished. Short. */ intl.formatMessage({ id: "ud418zc0", defaultMessage: "Close" })}
    </Button>
  ) : (
    <>
      <Button variant="secondary" onClick={onClose} disabled={busy}>
        {/* i18n: Button in the dialog “Remove the hosted editor”: closes it without removing anything. Short. */ intl.formatMessage({ id: "ub90fpas", defaultMessage: "Keep it" })}
      </Button>
      <Button
        variant="danger"
        busy={busy}
        // i18n: The button “Remove the hosted editor” while removing starts. Short.
        busyLabel={intl.formatMessage({ id: "u00g2nbq", defaultMessage: "Starting…" })}
        disabled={!removal || !confirmed}
        onClick={() => void remove()}
      >
        {/* i18n: The button in its dialog that removes the hosted editor (the app, running on a host) and what was created for it. Keep it short. */ intl.formatMessage({ id: "as8byuyr", defaultMessage: "Remove the hosted editor" })}
      </Button>
    </>
  );

  return (
    <Dialog open={open} onClose={onClose} title={title} size="lg" footer={footer} dismissible={!busy}>
      <div className="host-remove">{body}</div>
    </Dialog>
  );
}
