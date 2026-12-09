/**
 * The Online screen's "Editor online" section: an offer to host the editor
 * when there is none, or the editor that exists — its address, health and
 * host, and (when this computer made it) finishing first run, upgrading,
 * backing up and removing. On a hosted install the section isn't there and
 * none of its routes are called: a hosted install never makes others.
 */
import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import type { HostedEditorBackup, HostedEditorStatus } from "@galley/core/hosting/types";
import { api, errorShape } from "@/lib/api";
import { useHostedInstall, useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { invalidate } from "@/lib/query";
import { keys } from "@/lib/sync";
import { Button, ErrorState, Icon, Skeleton, buttonClass, cx } from "@/ui";
import { HostEditorDialog } from "./HostEditorDialog";
import { cardState, editorAddress, healthWords, upgradeLine } from "./logic";
import { EditorJobFailure, EditorProgress, FilesList, StepsList } from "./parts";
import { RemoveEditorDialog } from "./RemoveEditorDialog";
import { openFirstRun, track, useEditorHosts, useEditorHostingUi, useEditorStatus, useLatestEditorJob } from "./useHosting";

/** Local mode only, decided before anything is asked of the server. */
export function EditorOnlineSection({ siteId }: { siteId: string }) {
  const known = useMeta((s) => s.meta !== null);
  const hosted = useHostedInstall();
  if (!known || hosted) return null;
  return <EditorOnline siteId={siteId} />;
}

function BackupResult({ result }: { result: HostedEditorBackup }) {
  const intl = useIntl();
  return (
    <p className="host-card__result" role="status">
      <Icon name={result.kind === "snapshot" ? "check" : "download"} />
      <span>
        {result.message}
        {result.snapshot ? (
          <>
            {" "}
            <span className="g-mono">{result.snapshot}</span>
          </>
        ) : null}
      </span>
      {result.kind === "page" && result.url ? (
        <a className={buttonClass("secondary", "sm")} href={result.url} target="_blank" rel="noopener noreferrer">
          <Icon name="external" />
          {/* i18n: Button after backing up a hosted editor whose host can't copy its disk: opens the editor's People and server page, where its backup is downloaded. Keep it short. */ intl.formatMessage({ id: "sfu9n4i2", defaultMessage: "Open the server page" })}
        </a>
      ) : null}
    </p>
  );
}

function EditorOnline({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const status = useEditorStatus(siteId);
  const data = status.data;
  const state = cardState(data);
  const hosts = useEditorHosts(state !== "none");
  const live = useLatestEditorJob(siteId);
  const fromStatus = data?.job ?? null;
  const job = live && (!fromStatus || live.startedAt >= fromStatus.startedAt) ? live : fromStatus;
  /** Kept while the removal dialog is open, so it can say "removed" after the editor is gone. */
  const [removing, setRemoving] = useState<{ address: string; hostId: string; hostName: string } | null>(null);
  const [busy, setBusy] = useState<"upgrade" | "backup" | "check" | null>(null);
  const [backup, setBackup] = useState<HostedEditorBackup | null>(null);
  const [notYet, setNotYet] = useState<string | null>(null);

  const refetch = () => status.refetch();
  const wanted = useEditorHostingUi((s) => s.openFor === siteId);
  // Asked to host it (the palette, a new site) when the site already has an editor: the card says so instead.
  useEffect(() => {
    if (wanted && data && cardState(data) !== "none") useEditorHostingUi.getState().close();
  }, [wanted, data === undefined]);
  const dialog = <HostEditorDialog siteId={siteId} status={data} onStatus={refetch} />;
  const heading = (
    <h2 className="app-section__title host-section-title">
      {/* i18n: Section heading on the Online screen, above the editor running online (Host the editor online). Glossary term “Editor online”. */ intl.formatMessage({ id: "mipl0jbl", defaultMessage: "Editor online" })}
    </h2>
  );

  if (status.loading) {
    return (
      <>
        {heading}
        <Skeleton height={120} />
        {dialog}
      </>
    );
  }
  if (!data) {
    return (
      <>
        {heading}
        <ErrorState
          compact
          // i18n: Error on the Online screen's Editor online section when the hosted editor's state couldn't be read; the reason follows.
          title={intl.formatMessage({ id: "nk4kwbdj", defaultMessage: "Couldn’t check for an editor online" })}
          error={status.error}
          onRetry={() => void refetch()}
        />
        {dialog}
      </>
    );
  }

  const address = editorAddress(data);
  const record = data.record;
  const hostId = record?.host ?? data.config?.host ?? null;
  const hostName = hosts.data?.hosts.find((entry) => entry.id === hostId)?.name ?? hostId;
  const running = job?.state === "running";
  const health = healthWords(data.health);
  const failedCreate = job?.state === "error" && job.label === "Putting the editor online";

  const act = async (what: "upgrade" | "backup" | "check") => {
    setBusy(what);
    setNotYet(null);
    try {
      if (what === "upgrade") track(await api("POST /api/sites/:siteId/editor/upgrade", { params: { siteId } }));
      else if (what === "backup") setBackup(await api("POST /api/sites/:siteId/editor/backup", { params: { siteId } }));
      else {
        const next: HostedEditorStatus = await api("POST /api/sites/:siteId/editor/check", { params: { siteId } });
        invalidate(keys.editor(siteId));
        const answering = editorAddress(next);
        if (next.pending) {
          setNotYet(
            answering
              ? /* i18n: On the Online screen's Editor online card after “I’ve started it — check”, when the hosted editor doesn't answer yet. {address} is its address (cms.example.com). */ intl.formatMessage(
                  { id: "pcsakzoj", defaultMessage: "{address} isn’t answering yet. Check the steps, give it a minute, then check again." },
                  { address: answering },
                )
              : /* i18n: On the Online screen's Editor online card after “I’ve started it — check”, when the hosted editor (the app) doesn't answer yet. */ intl.formatMessage({
                  id: "odw514no",
                  defaultMessage: "The editor isn’t answering yet. Check the steps, give it a minute, then check again.",
                }),
          );
        }
      }
    } catch (caught) {
      const shape = errorShape(caught);
      notify({
        tone: "danger",
        title:
          what === "upgrade"
            ? /* i18n: Toast title when Upgrade on the Online screen's Editor online card couldn't start; the reason follows. */ intl.formatMessage({ id: "ypf5lggl", defaultMessage: "Couldn’t start the upgrade" })
            : what === "backup"
              ? /* i18n: Toast title when Back up on the Online screen's Editor online card failed; the reason follows. The editor is the hosted app. */ intl.formatMessage({ id: "rj0b8t3m", defaultMessage: "Couldn’t back up the editor" })
              : /* i18n: Toast title when checking whether the hosted editor answers failed; the reason follows. The editor is the hosted app. */ intl.formatMessage({ id: "vbwpszlt", defaultMessage: "Couldn’t check the editor" }),
        body: shape.message,
        ...(shape.detail ? { detail: shape.detail } : {}),
      });
    } finally {
      setBusy(null);
    }
  };

  let card;
  if (running) {
    card = (
      <div className="app-card app-card--pad deploy-card">
        <p className="host-card__title">{job.label}</p>
        <EditorProgress job={job} managed={hosts.data?.hosts.find((entry) => entry.id === hostId)?.kind !== "self-run"} stages={false} />
      </div>
    );
  } else if (state === "none") {
    card = (
      <div className="app-card app-card--pad deploy-card">
        <p className="deploy-card__text">
          {/* i18n: On the Online screen's Editor online card when the site has no hosted editor yet. The editor is the app; a host is a company like Fly.io. */ intl.formatMessage({
            id: "vy41h6zi",
            defaultMessage: "Edit this site from any browser, not just this computer. The editor runs on your own account with a host, with its own sign-in: you create its first account, then invite the people who work on the site.",
          })}
        </p>
        {failedCreate ? (
          <EditorJobFailure job={job} title={/* i18n: Heading of the failure on the Online screen's Editor online card when putting the editor online failed; the host's reason follows. */ intl.formatMessage({ id: "hfrzyuu9", defaultMessage: "Couldn’t put the editor online" })} />
        ) : null}
        <div className="deploy-card__actions">
          <Button variant="secondary" size="sm" icon="globe" onClick={() => useEditorHostingUi.getState().open(siteId)}>
            {/* i18n: Button on the Online screen's Editor online card that opens the guided setup. Glossary term “Host the editor online”. Keep it short. */ intl.formatMessage({ id: "uce0m65m", defaultMessage: "Host the editor online" })}
          </Button>
        </div>
      </div>
    );
  } else if (state === "unfinished") {
    card = (
      <div className="app-card app-card--pad deploy-card">
        <p className="host-card__title">
          {/* i18n: Title of the Online screen's Editor online card when putting the editor online stopped half-way. */ intl.formatMessage({ id: "loy0h1b7", defaultMessage: "Putting the editor online didn’t finish" })}
        </p>
        <p className="deploy-card__text">
          {/* i18n: On the Online screen's Editor online card when putting the editor online stopped half-way. {host} is the host's name (Fly.io, Google Cloud…). */ intl.formatMessage(
            { id: "knwq3jld", defaultMessage: "Some of it was created on {host}. Remove it, then host the editor again." },
            // An unfinished editor has a record on this computer, so its host is known.
            { host: hostName ?? "" },
          )}
        </p>
        {failedCreate ? <EditorJobFailure job={job} title={/* i18n: Heading of the host's reason, under “Putting the editor online didn’t finish”. */ intl.formatMessage({ id: "hm8grsfp", defaultMessage: "What happened" })} /> : null}
        <div className="deploy-card__actions">
          <Button variant="danger-quiet" size="sm" icon="trash" onClick={() => address && setRemoving({ address, hostId: hostId ?? "", hostName: hostName ?? "" })}>
            {/* i18n: Button on the Online screen's Editor online card when putting the editor online stopped half-way: removes what the host made. Keep it short. */ intl.formatMessage({ id: "vb0hv50w", defaultMessage: "Remove what was created" })}
          </Button>
        </div>
      </div>
    );
  } else {
    card = (
      <div className="app-card app-card--pad deploy-card">
        <p className="host-card__title">
          {/* i18n: Title of the Online screen's Editor online card when the site has a hosted editor. The editor is the app. */ intl.formatMessage({ id: "zuwv0eoc", defaultMessage: "This site also has an editor online" })}
        </p>
        {address ? (
          <a className="deploy-card__address" href={`https://${address}`} target="_blank" rel="noopener noreferrer">
            {address}
            <Icon name="external" />
          </a>
        ) : null}
        <p className="host-card__facts">
          <span className={cx("host-card__health", `host-card__health--${health.tone}`)}>
            <span className="host-card__dot" aria-hidden="true" />
            {health.text}
          </span>
          <span>
            {hostName
              ? /* i18n: A fact on the Online screen's Editor online card: where the hosted editor runs. {host} is the host's name (Fly.io, Google Cloud…). Short. */ intl.formatMessage({ id: "jx3vj6mh", defaultMessage: "On {host}" }, { host: hostName })
              : /* i18n: A fact on the Online screen's Editor online card, when the site's settings don't say which host the editor runs on. Short. */ intl.formatMessage({ id: "ou48q10s", defaultMessage: "On its host" })}
          </span>
          {data.runningVersion ? (
            <span>{/* i18n: A fact on the Online screen's Editor online card: the hosted editor's version (“0.1.0”). Short. */ intl.formatMessage({ id: "eyashg93", defaultMessage: "Version {version}" }, { version: data.runningVersion })}</span>
          ) : null}
        </p>
        {job?.state === "error" ? (
          <EditorJobFailure
            job={job}
            title={
              job.label === "Upgrading the editor"
                ? /* i18n: Heading of the failure on the Online screen's Editor online card when upgrading the hosted editor failed; the host's reason follows. */ intl.formatMessage({ id: "gfic7fbo", defaultMessage: "Couldn’t upgrade the editor" })
                : job.label === "Removing the editor"
                  ? /* i18n: Heading of the failure on the Online screen's Editor online card when removing the hosted editor stopped with some of it left; the host's reason follows. */ intl.formatMessage({ id: "zwx250ii", defaultMessage: "Couldn’t remove all of it" })
                  : /* i18n: Heading of the failure on the Online screen's Editor online card when a step on the hosted editor failed; the host's reason follows. */ intl.formatMessage({ id: "w00c1da2", defaultMessage: "Couldn’t finish" })
            }
          />
        ) : null}
        {record ? (
          <div className="deploy-card__actions">
            {record.setup === "pending" && !data.pending ? (
              <Button variant="secondary" size="sm" icon="external" onClick={() => openFirstRun(siteId)}>
                {/* i18n: Button on the Online screen's Editor online card: opens the hosted editor's first run (its one-time setup page) in a new tab. Keep it short. */ intl.formatMessage({ id: "v9ngsg9y", defaultMessage: "Finish setting it up" })}
              </Button>
            ) : null}
            {data.upgradeAvailable ? (
              <Button
                variant="secondary"
                size="sm"
                busy={busy === "upgrade"}
                // i18n: The Upgrade button on the Online screen's Editor online card while the upgrade starts. Short.
                busyLabel={intl.formatMessage({ id: "o7zu7ic1", defaultMessage: "Starting…" })}
                onClick={() => void act("upgrade")}
              >
                {/* i18n: Button on the Online screen's Editor online card: puts this app's newer version on the hosted editor. {version} is that version (“0.1.0”). Keep it short. */ intl.formatMessage({ id: "z5zkp2v6", defaultMessage: "Upgrade to {version}" }, { version: data.currentVersion })}
              </Button>
            ) : null}
            {!data.pending ? (
              <Button
                variant="secondary"
                size="sm"
                busy={busy === "backup"}
                // i18n: The Back up button on the Online screen's Editor online card while it works. Short.
                busyLabel={intl.formatMessage({ id: "xn9yxd8m", defaultMessage: "Backing up…" })}
                onClick={() => void act("backup")}
              >
                {/* i18n: Button on the Online screen's Editor online card: copies the hosted editor's disk on its host, or offers its backup. Short. */ intl.formatMessage({ id: "siam2242", defaultMessage: "Back up" })}
              </Button>
            ) : null}
            <Button variant="danger-quiet" size="sm" icon="trash" onClick={() => address && setRemoving({ address, hostId: hostId ?? "", hostName: hostName ?? "" })}>
              {/* i18n: Button on the Online screen's Editor online card: opens the dialog that removes the hosted editor and what was created for it. Keep it short. */ intl.formatMessage({ id: "y0e09aib", defaultMessage: "Remove the hosted editor" })}
            </Button>
          </div>
        ) : (
          <p className="g-hint">
            {/* i18n: On the Online screen's Editor online card when another computer put this hosted editor online. */ intl.formatMessage({
              id: "wk9su9yk",
              defaultMessage: "It was set up from another computer, so it can be opened here, but upgraded or removed only from there or on the host itself.",
            })}
          </p>
        )}
        {record && data.upgradeAvailable ? <p className="g-hint">{upgradeLine(data)}</p> : null}
        {backup ? <BackupResult result={backup} /> : null}
        {data.pending ? (
          <div className="host-card__pending">
            <p className="host-card__title">{/* i18n: Heading on the Online screen's Editor online card over the steps and files the person still has to run for the hosted editor. */ intl.formatMessage({ id: "jj1fa5e6", defaultMessage: "Still to do" })}</p>
            {data.pending.steps.length ? <StepsList steps={data.pending.steps} /> : null}
            {data.pending.files.length ? <FilesList files={data.pending.files} /> : null}
            {notYet ? <p className="deploy-card__line deploy-card__line--warning">{notYet}</p> : null}
            <div className="deploy-card__actions">
              <Button
                variant="secondary"
                size="sm"
                busy={busy === "check"}
                // i18n: The button “I’ve started it — check” on the Online screen's Editor online card while it checks. Short.
                busyLabel={intl.formatMessage({ id: "k35rtd9a", defaultMessage: "Checking…" })}
                onClick={() => void act("check")}
              >
                {/* i18n: Button on the Online screen's Editor online card, after the steps to start the hosted editor: checks that it answers. Keep it short. */ intl.formatMessage({ id: "o8dqy8xg", defaultMessage: "I’ve started it — check" })}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <>
      {heading}
      {card}
      {dialog}
      {removing ? <RemoveEditorDialog siteId={siteId} address={removing.address} hostId={removing.hostId} hostName={removing.hostName} open onClose={() => setRemoving(null)} /> : null}
    </>
  );
}
