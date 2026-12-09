import type { PreviewState } from "@galley/core/types";
import { useConnection } from "@/lib/events";
import { relativeTime, saidAsDate } from "@/lib/format";
import { message } from "@/lib/intl";
import { useHostedInstall } from "@/lib/stores/meta";
import { usePreviewStatus } from "@/lib/stores/preview";
import { useSite } from "@/lib/stores/site";
import { useState } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import { sendNowWithToast } from "@/features/proof/sendNow";
import { notify } from "@/lib/stores/toasts";
import { useMay, useShows } from "@/lib/may";
import { ProofMark, Spinner } from "@/ui";
import { DeployStatusItem } from "@/features/deploy/DeployStatusItem";
import { AttentionIndicator } from "@/features/sites/AttentionIndicator";

// i18n: Status bar item while the site's preview isn't running. Preview is a glossary term. Keep it short.
const PREVIEW_OFF = message({ id: "wie11qp8", defaultMessage: "Preview off" });
const PREVIEW_TEXT = {
  idle: PREVIEW_OFF,
  stopped: PREVIEW_OFF,
  // i18n: Status bar item while the preview's dependencies install, before it starts. Keep it short.
  installing: message({ id: "c8iklio0", defaultMessage: "Preparing preview" }),
  // i18n: Status bar item while the preview starts. Keep it short.
  starting: message({ id: "gab57948", defaultMessage: "Preview starting" }),
  // i18n: Status bar item when the preview stopped on a problem. Keep it short.
  error: message({ id: "nnxsz6dq", defaultMessage: "Preview stopped" }),
} satisfies Record<Exclude<PreviewState, "ready">, unknown>;

/**
 * The preview only while it isn't running: running is the normal state, and
 * the editor shows it. When it stopped on a problem, Details says what the
 * site's own build reported, for the keyboard and screen readers too.
 */
function PreviewItem({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const status = usePreviewStatus(siteId);
  const state = status?.state ?? "idle";
  if (state === "ready") return null;
  const working = state === "installing" || state === "starting";
  const detail = state === "error" ? status?.detail : undefined;
  const text = intl.formatMessage(PREVIEW_TEXT[state]);
  return (
    <span className={`g-statusbar__item app-status--${state}`} title={status?.detail}>
      {working ? <Spinner label={text} /> : <ProofMark kind={state === "error" ? "bang" : "reg"} className="app-status__mark" />}
      {text}
      {detail ? (
        <>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            className="app-link-button app-status__action"
            onClick={() =>
              notify({
                tone: "danger",
                // i18n: Toast title from the status bar's Details button: the site's preview stopped on a problem; the body is what the site's build reported.
                title: intl.formatMessage({ id: "a1xtiz81", defaultMessage: "The preview stopped" }),
                body: detail,
              })
            }
          >
            {/* i18n: Status bar link-style button beside “Preview stopped”: shows what went wrong. Keep it short. */ intl.formatMessage({ id: "l5ff830h", defaultMessage: "Details" })}
          </button>
        </>
      ) : null}
    </span>
  );
}

/** "3 sites need attention" — only where there are other sites. */
function OtherSitesItem() {
  const hosted = useHostedInstall();
  return hosted ? null : <AttentionIndicator />;
}

function ConnectionItem() {
  const intl = useIntl();
  const { state, retryIn, problem } = useConnection();
  if (state === "limited") {
    return (
      <span className="g-statusbar__item app-status--offline" role="status" title={problem ?? undefined}>
        <ProofMark kind="bang" />
        {/* i18n: Status bar: the app stopped receiving changes as they happen because too many of its windows are open. */ intl.formatMessage({ id: "jp9xuue4", defaultMessage: "Live updates paused — too many windows open" })}
      </span>
    );
  }
  // Nobody was at the window, so it stopped asking: the first sign of someone reconnects, and this says which signs.
  if (state === "resting") {
    return (
      <span className="g-statusbar__item app-status--offline" role="status">
        <ProofMark kind="bang" />
        {/* i18n: Status bar: nobody used the window for a while, so the app stopped receiving changes as they happen until someone does. */ intl.formatMessage({ id: "svrojzkd", defaultMessage: "Live updates paused — move the pointer or press a key to reconnect" })}
      </span>
    );
  }
  if (state !== "down") return null;
  return (
    <span className="g-statusbar__item app-status--offline" role="status">
      <ProofMark kind="bang" />
      {retryIn
        ? intl.formatMessage(
            // i18n: Status bar: the connection to the app's server dropped; the next try is in {seconds} seconds (“s” is the short unit).
            { id: "eb369ngn", defaultMessage: "Live updates paused — reconnecting in {seconds} s" },
            { seconds: retryIn },
          )
        : /* i18n: Status bar: the connection to the app's server dropped and the app is trying again. */ intl.formatMessage({ id: "t3dr33vl", defaultMessage: "Live updates paused — reconnecting" })}
    </span>
  );
}

/** Versions published here that haven't reached the host: "2 versions not sent yet · Send now". */
function UnsentItem({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const git = useSite((s) => s.detail?.git);
  const [sending, setSending] = useState(false);
  const may = useMay();
  const ahead = git?.hasRemote ? git.ahead : 0;
  if (ahead <= 0 || !may("POST /api/sites/:siteId/send")) return null;
  return (
    <span className="g-statusbar__item app-status--unsent">
      <ProofMark kind="bang" />
      {intl.formatMessage(
        // i18n: Status bar: versions published in this editor that haven't reached the site's host yet. Version is a glossary term.
        { id: "ahtw0ttk", defaultMessage: "{count, plural, one {# version not sent yet} other {# versions not sent yet}}" },
        { count: ahead },
      )}
      <span aria-hidden="true">·</span>
      <button
        type="button"
        className="app-link-button app-status__action"
        disabled={sending}
        onClick={() => {
          setSending(true);
          void sendNowWithToast(siteId, ahead).finally(() => setSending(false));
        }}
      >
        {sending
          ? /* i18n: Status bar button while waiting versions are sent to the site's host. */ intl.formatMessage({ id: "pegqkhvx", defaultMessage: "Sending…" })
          : /* i18n: Status bar button: send the waiting versions to the site's host now. Keep it short. */ intl.formatMessage({ id: "vas2a945", defaultMessage: "Send now" })}
      </button>
    </span>
  );
}

/**
 * "Newer versions are waiting", to Version history — only when something
 * needs a person: a hosted editor brings newer versions in by itself, so
 * this shows only while they can't come in (or haven't yet). Not on a
 * person's own computer, where nothing looks by itself.
 */
function WaitingItem({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const hosted = useHostedInstall();
  const behind = useSite((s) => (s.detail?.git.hasRemote ? s.detail.git.behind : 0));
  const showsHistory = useShows()("history");
  if (!hosted || behind <= 0 || !showsHistory) return null;
  return (
    <Link className="g-statusbar__item app-status--waiting" to={`/sites/${encodeURIComponent(siteId)}/history`}>
      <ProofMark kind="bang" />
      {/* i18n: Status bar link to Version history on a hosted editor: the site's repository has versions this editor hasn't brought in. */ intl.formatMessage({ id: "w688vgd2", defaultMessage: "Newer versions are waiting" })}
    </Link>
  );
}

/** Bottom status line: the last publish, and only what needs a look. The pending count is Proof's, in the top bar. */
export function SiteStatusBar({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const lastCommit = useSite((s) => s.detail?.git.lastCommit);
  return (
    <footer className="g-statusbar app-statusbar">
      {lastCommit ? (
        <span className="g-statusbar__item">
          {saidAsDate(lastCommit.date)
            ? intl.formatMessage(
                // i18n: Status bar: when the site was last published. {date} is a date and time, such as “12 Mar, 14:05”.
                { id: "ocv1qucq", defaultMessage: "Last published {date}" },
                { date: relativeTime(lastCommit.date) },
              )
            : intl.formatMessage(
                // i18n: Status bar: when the site was last published. {when} is a time just past, such as “2 min ago” or “yesterday”.
                { id: "h4nx7iaf", defaultMessage: "Last published {when}" },
                { when: relativeTime(lastCommit.date) },
              )}
        </span>
      ) : null}
      <PreviewItem siteId={siteId} />
      <UnsentItem siteId={siteId} />
      <WaitingItem siteId={siteId} />
      <DeployStatusItem siteId={siteId} />
      <span className="g-toolbar__spacer" />
      <OtherSitesItem />
      <ConnectionItem />
    </footer>
  );
}

export function HomeStatusBar() {
  return (
    <footer className="g-statusbar app-statusbar">
      <span className="g-toolbar__spacer" />
      <OtherSitesItem />
      <ConnectionItem />
    </footer>
  );
}
