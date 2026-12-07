import { useCallback, useEffect, useState } from "react";
import { useIntl } from "react-intl";
import { useNavigate, useParams } from "react-router-dom";
import type { HistoryEntry } from "@galley/core/types";
import { useTopBar } from "@/app/chrome";
import { versionNote } from "./note";
import { syncLine } from "./sync";
import { api, errorShape } from "@/lib/api";
import { absoluteTime, fileName, relativeTime } from "@/lib/format";
import { invalidate, setQueryData, useQuery } from "@/lib/query";
import { useSite } from "@/lib/stores/site";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { useHostedInstall } from "@/lib/stores/meta";
import { Badge, Button, EmptyState, ErrorState, PageHeader, ProofMark, Skeleton, Spinner } from "@/ui";
import { sendNowWithToast } from "@/features/proof/sendNow";
import { UndoPublishDialog } from "@/features/proof/UndoPublishDialog";
import { ScheduledList } from "@/features/proof/ScheduledList";
import { PutLiveButton } from "@/features/deploy/Online";
import { useMay } from "@/lib/may";

const PAGE = 50;

function SyncStatus({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const navigate = useNavigate();
  const git = useQuery(keys.git(siteId), () => api("GET /api/sites/:siteId/git", { params: { siteId } }));
  // Opening the page is asking: the line waits for a fresh look rather than trusting the last one.
  const [look, setLook] = useState<{ checking: boolean; failed: string | null }>({ checking: true, failed: null });
  const [pulling, setPulling] = useState(false);
  const [sending, setSending] = useState(false);
  const hosted = useHostedInstall();
  const may = useMay();

  const check = useCallback(async () => {
    setLook({ checking: true, failed: null });
    try {
      setQueryData(keys.git(siteId), await api("POST /api/sites/:siteId/git/check", { params: { siteId } }));
      setLook({ checking: false, failed: null });
    } catch (error) {
      setLook({ checking: false, failed: errorShape(error).message });
    }
  }, [siteId]);

  useEffect(() => {
    void check();
  }, [check]);

  const pull = async () => {
    setPulling(true);
    try {
      const status = await api("POST /api/sites/:siteId/pull", { params: { siteId } });
      setQueryData(keys.git(siteId), status);
      invalidate(keys.site(siteId));
      void useSite.getState().refresh();
      notify({
        tone: "success",
        // i18n: Toast title after Get latest brought in the newer versions from the site's repository. Up to date is a glossary term.
        title: intl.formatMessage({ id: "x45bju3l", defaultMessage: "Up to date" }),
        // i18n: Toast body after Get latest brought in the newer versions from the site's repository.
        body: intl.formatMessage({ id: "b0a6oj96", defaultMessage: "This copy now has the newest published versions." }),
      });
    } catch (error) {
      const shape = errorShape(error);
      // Refused for what is here (a change in the way): nothing was touched, and the words say what to do, which may be to discard.
      notify({
        tone: "danger",
        // i18n: Toast title when Get latest couldn't bring in the newer versions from the site's repository.
        title: intl.formatMessage({ id: "tt6ql6u2", defaultMessage: "Couldn’t get the latest versions" }),
        body:
          shape.code === "conflict"
            ? intl.formatMessage(
                // i18n: Toast body when Get latest was refused because a change here is in the way. {reason} is the server's sentence saying why and what to do.
                { id: "zmzfnawf", defaultMessage: "{reason} Nothing here was changed." },
                { reason: shape.message },
              )
            : intl.formatMessage(
                // i18n: Toast body when Get latest failed. {reason} is the server's sentence saying why.
                { id: "cqd1i3oi", defaultMessage: "{reason} Your edits are safe." },
                { reason: shape.message },
              ),
        detail: shape.detail,
      });
    } finally {
      setPulling(false);
    }
  };

  if (git.loading && !look.checking) return <Skeleton width={320} height={36} />;
  if (!git.data && !look.checking && !look.failed && git.status === "error") {
    return (
      <ErrorState
        compact
        title={/* i18n: Error title on Version history when the app couldn't ask about newer versions in the site's repository. */ intl.formatMessage({ id: "mmsniq66", defaultMessage: "Couldn’t check for newer versions" })}
        error={git.error}
        onRetry={() => void git.refetch()}
      />
    );
  }
  const line = syncLine(git.data ?? null, {
    checking: look.checking,
    lookFailed: look.failed,
    mayGetLatest: may("POST /api/sites/:siteId/pull"),
    maySend: may("POST /api/sites/:siteId/send"),
    hosted,
  });
  const ahead = git.data?.ahead ?? 0;

  return (
    <div className="app-sync" role="status" aria-busy={line.checking ? "true" : undefined}>
      {line.checking ? (
        <Spinner label={/* i18n: Screen reader label of the spinner while the app looks at the site's repository for newer versions. */ intl.formatMessage({ id: "qsjnrfap", defaultMessage: "Checking the repository" })} />
      ) : (
        <ProofMark kind={line.tone === "success" ? "reg" : line.tone === "warning" ? "bang" : "stet"} className={`app-sync__mark app-sync__mark--${line.tone}`} />
      )}
      <span>{line.text}</span>
      {line.action === "send" ? (
        <Button
          size="sm"
          variant="secondary"
          busy={sending}
          busyLabel={/* i18n: The Send now button's label while it sends versions to the site's repository. Keep it short. */ intl.formatMessage({ id: "r3skg94p", defaultMessage: "Sending…" })}
          onClick={() => {
            setSending(true);
            void sendNowWithToast(siteId, ahead).finally(() => setSending(false));
          }}
        >
          {/* i18n: Button on Version history that sends the versions published here to the site's repository. Send now is a glossary term. Keep it short. */ intl.formatMessage({ id: "of6lbeu1", defaultMessage: "Send now" })}
        </Button>
      ) : null}
      {line.action === "get-latest" ? (
        <Button
          size="sm"
          variant="secondary"
          icon="download"
          busy={pulling}
          busyLabel={/* i18n: The Get latest button's label while it brings in newer versions. Keep it short. */ intl.formatMessage({ id: "lkhts7vj", defaultMessage: "Getting latest" })}
          onClick={() => void pull()}
        >
          {/* i18n: Button on Version history that brings in the newer versions waiting in the site's repository. Get latest is a glossary term. Keep it short. */ intl.formatMessage({ id: "g2hgvj3o", defaultMessage: "Get latest" })}
        </Button>
      ) : null}
      {line.action === "review" ? (
        <Button size="sm" variant="secondary" onClick={() => navigate(`/sites/${siteId}/proof`)}>
          {/* i18n: Button on Version history that opens Proof, where the change in the newer versions' way shows. Proof is a glossary term. Keep it short. */ intl.formatMessage({ id: "x3p5vz8w", defaultMessage: "Review in Proof" })}
        </Button>
      ) : null}
      {line.action === "retry" ? (
        <Button size="sm" variant="quiet" onClick={() => void check()}>
          {/* i18n: Button on Version history that looks at the site's repository again after a failed look. Keep it short. */ intl.formatMessage({ id: "pn7suel0", defaultMessage: "Try again" })}
        </Button>
      ) : null}
    </div>
  );
}

function VersionRow({ item, onUndo, latest, first }: { item: HistoryEntry; onUndo: (item: HistoryEntry) => void; latest: boolean; first: boolean }) {
  const intl = useIntl();
  const [open, setOpen] = useState(false);
  const note = versionNote(item.message);
  const may = useMay();
  return (
    <li className="app-version">
      <span className="app-version__rail" aria-hidden="true">
        <ProofMark kind={item.viaGalley ? "reg" : "stet"} />
      </span>
      <div className="app-version__main">
        <div className="app-version__head">
          <h2 className="app-version__message">{note.title}</h2>
          {latest ? <Badge tone="success">{/* i18n: Badge on the newest version in Version history. Keep it short. */ intl.formatMessage({ id: "h09o11rk", defaultMessage: "Latest" })}</Badge> : null}
        </div>
        <p className="app-version__meta">
          <span>{item.author}</span>
          <span aria-hidden="true"> · </span>
          <time dateTime={item.date} title={absoluteTime(item.date)}>
            {relativeTime(item.date)}
          </time>
          <span aria-hidden="true"> · </span>
          <button type="button" className="app-link-button" aria-expanded={open} onClick={() => setOpen(!open)}>
            {intl.formatMessage(
              // i18n: Link-style button in a version's row on Version history that shows or hides the files the version changed, counted.
              { id: "q5tejyow", defaultMessage: "{count, plural, one {# file} other {# files}}" },
              { count: item.files.length },
            )}
          </button>
        </p>
        {note.body ? <p className="app-version__body">{note.body}</p> : null}
        {note.technical.length ? (
          <details className="app-details app-version__tech">
            <summary>{/* i18n: Disclosure under a version's note, closed at first, with the version's id and lines version control wrote. Technical details is a glossary term. */ intl.formatMessage({ id: "uz0iak1m", defaultMessage: "Technical details" })}</summary>
            <pre className="app-error__detail">
              {[
                intl.formatMessage(
                  // i18n: First line inside Technical details of a version. {commit} is the version's id in version control (a commit hash, such as 3f2a9c1).
                  { id: "h2dgcy7l", defaultMessage: "Version {commit}" },
                  { commit: item.commit },
                ),
                ...note.technical,
              ].join("\n")}
            </pre>
          </details>
        ) : null}
        {open ? (
          <ul className="app-version__files">
            {item.files.map((file) => (
              <li key={file} className="g-mono" title={file}>
                {fileName(file)} <span className="g-faint">{file}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="app-version__actions">
        {latest ? <PutLiveButton /> : null}
        {/* The very first version is the site itself; undoing it would empty the site. */}
        {!first && may("POST /api/sites/:siteId/revert") ? (
          <Button size="sm" variant="quiet" icon="undo" onClick={() => onUndo(item)}>
            {/* i18n: Button in a version's row on Version history that undoes that publish (it adds a new version). Undo this publish is a glossary term. Keep it short. */ intl.formatMessage({ id: "q1i1y4jn", defaultMessage: "Undo this publish" })}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/** /sites/:siteId/history — published versions, undo a publish, get the latest from the host. */
export function HistoryScreen() {
  const intl = useIntl();
  const { siteId = "" } = useParams();
  /* i18n: Name of the screen listing the site's published versions, where a publish can be undone. Breadcrumb,
     window title and heading. Version history is a glossary term. */
  const title = intl.formatMessage({ id: "a6srlrc9", defaultMessage: "Version history" });
  useTopBar({ crumbs: [{ label: title }] });
  const history = useQuery(keys.history(siteId, PAGE), () => api("GET /api/sites/:siteId/history", { params: { siteId }, query: { limit: PAGE } }));
  const [undoing, setUndoing] = useState<HistoryEntry | null>(null);
  const mayUndo = useMay()("POST /api/sites/:siteId/revert");
  const items = history.data?.items ?? [];

  let body;
  if (history.loading) {
    body = (
      <ol className="app-versions" aria-busy="true">
        {[0, 1, 2, 3].map((index) => (
          <li key={index} className="app-version" aria-hidden="true">
            <span className="app-version__rail" />
            <div className="app-version__main">
              <Skeleton width={300 - index * 40} height={16} />
              <Skeleton width={180} height={12} style={{ marginBlockStart: 8 }} />
            </div>
          </li>
        ))}
      </ol>
    );
  } else if (history.status === "error" && !history.data) {
    body = (
      <ErrorState
        title={/* i18n: Error title when the list of published versions couldn't be loaded. */ intl.formatMessage({ id: "ph3iwfye", defaultMessage: "Couldn’t load the version history" })}
        error={history.error}
        onRetry={() => void history.refetch()}
      />
    );
  } else if (items.length === 0) {
    body = (
      <EmptyState
        title={/* i18n: Heading on Version history when the site has no published version yet. */ intl.formatMessage({ id: "vp9e8im8", defaultMessage: "Nothing published yet." })}
        body={
          mayUndo
            ? /* i18n: Text under “Nothing published yet.” for someone who may publish and undo. */ intl.formatMessage({ id: "rnw9fm81", defaultMessage: "Each time you publish, a version appears here — and you can undo it." })
            : /* i18n: Text under “Nothing published yet.” for a Contributor, who may not publish. Editor and owner are roles. */ intl.formatMessage({
                id: "htu8vxf7",
                defaultMessage: "Each time an editor or owner publishes, a version appears here.",
              })
        }
        mark="reg"
      />
    );
  } else {
    body = (
      <ol className="app-versions">
        {items.map((item, index) => (
          <VersionRow key={item.commit} item={item} latest={index === 0} first={index === items.length - 1 && items.length < PAGE} onUndo={setUndoing} />
        ))}
      </ol>
    );
  }

  return (
    <div className="app-screen">
      <div className="app-screen__inner">
        <PageHeader
          title={title}
          description={
            /* i18n: Text under the Version history heading. */ intl.formatMessage({
              id: "vcrb51ne",
              defaultMessage: "Every published version of this site, newest first. Undoing a publish adds a new version that reverses it; nothing here is ever erased.",
            })
          }
        />
        <SyncStatus siteId={siteId} />
        <ScheduledList siteId={siteId} compact />
        {body}
      </div>
      <UndoPublishDialog siteId={siteId} version={undoing} onClose={() => setUndoing(null)} />
    </div>
  );
}
