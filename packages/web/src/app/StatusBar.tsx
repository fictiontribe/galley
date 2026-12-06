import type { PreviewState } from "@galley/core/types";
import { useConnection } from "@/lib/events";
import { count, relativeTime } from "@/lib/format";
import { useHostedInstall } from "@/lib/stores/meta";
import { usePreviewStatus } from "@/lib/stores/preview";
import { useSite } from "@/lib/stores/site";
import { useState } from "react";
import { Link } from "react-router-dom";
import { sendNowWithToast } from "@/features/proof/sendNow";
import { notify } from "@/lib/stores/toasts";
import { useMay } from "@/lib/may";
import { ProofMark, Spinner } from "@/ui";
import { DeployStatusItem } from "@/features/deploy/DeployStatusItem";
import { AttentionIndicator } from "@/features/sites/AttentionIndicator";

const PREVIEW_TEXT: Record<Exclude<PreviewState, "ready">, string> = {
  idle: "Preview off",
  stopped: "Preview off",
  installing: "Preparing preview",
  starting: "Preview starting",
  error: "Preview stopped",
};

/**
 * The preview only while it isn't running: running is the normal state, and
 * the editor shows it. When it stopped on a problem, Details says what the
 * site's own build reported, for the keyboard and screen readers too.
 */
function PreviewItem({ siteId }: { siteId: string }) {
  const status = usePreviewStatus(siteId);
  const state = status?.state ?? "idle";
  if (state === "ready") return null;
  const working = state === "installing" || state === "starting";
  const detail = state === "error" ? status?.detail : undefined;
  return (
    <span className={`g-statusbar__item app-status--${state}`} title={status?.detail}>
      {working ? <Spinner label={PREVIEW_TEXT[state]} /> : <ProofMark kind={state === "error" ? "bang" : "reg"} className="app-status__mark" />}
      {PREVIEW_TEXT[state]}
      {detail ? (
        <>
          <span aria-hidden="true">·</span>
          <button type="button" className="app-link-button app-status__action" onClick={() => notify({ tone: "danger", title: "The preview stopped", body: detail })}>
            Details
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
  const { state, retryIn, problem } = useConnection();
  if (state === "limited") {
    return (
      <span className="g-statusbar__item app-status--offline" role="status" title={problem ?? undefined}>
        <ProofMark kind="bang" />
        Live updates paused — too many windows open
      </span>
    );
  }
  // Nobody was at the window, so it stopped asking: the first sign of someone reconnects, and this says which signs.
  if (state === "resting") {
    return (
      <span className="g-statusbar__item app-status--offline" role="status">
        <ProofMark kind="bang" />
        Live updates paused — move the pointer or press a key to reconnect
      </span>
    );
  }
  if (state !== "down") return null;
  return (
    <span className="g-statusbar__item app-status--offline" role="status">
      <ProofMark kind="bang" />
      Live updates paused — reconnecting{retryIn ? ` in ${retryIn} s` : ""}
    </span>
  );
}

/** Versions published here that haven't reached the host: "2 versions not sent yet · Send now". */
function UnsentItem({ siteId }: { siteId: string }) {
  const git = useSite((s) => s.detail?.git);
  const [sending, setSending] = useState(false);
  const may = useMay();
  const ahead = git?.hasRemote ? git.ahead : 0;
  if (ahead <= 0 || !may("POST /api/sites/:siteId/send")) return null;
  return (
    <span className="g-statusbar__item app-status--unsent">
      <ProofMark kind="bang" />
      {count(ahead, "version")} not sent yet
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
        {sending ? "Sending…" : "Send now"}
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
  const hosted = useHostedInstall();
  const behind = useSite((s) => (s.detail?.git.hasRemote ? s.detail.git.behind : 0));
  if (!hosted || behind <= 0) return null;
  return (
    <Link className="g-statusbar__item app-status--waiting" to={`/sites/${encodeURIComponent(siteId)}/history`}>
      <ProofMark kind="bang" />
      Newer versions are waiting
    </Link>
  );
}

/** Bottom status line: the last publish, and only what needs a look. The pending count is Proof's, in the top bar. */
export function SiteStatusBar({ siteId }: { siteId: string }) {
  const lastCommit = useSite((s) => s.detail?.git.lastCommit);
  return (
    <footer className="g-statusbar app-statusbar">
      {lastCommit ? <span className="g-statusbar__item">Last published {relativeTime(lastCommit.date)}</span> : null}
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
