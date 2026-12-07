/**
 * The site's online state where people look for it: the Online screen, with
 * where the site lives and every deployment made from here, "Put live"
 * beside the newest version in Version history, and the note in the Publish
 * dialog's result.
 */
import { useRef, useState } from "react";
import { useIntl } from "react-intl";
import { useParams } from "react-router-dom";
import type { Deployment } from "@galley/core/types";
import { useTopBar } from "@/app/chrome";
import { EditorOnlineSection } from "@/features/hosting/EditorOnline";
import { api, errorShape } from "@/lib/api";
import { absoluteTime, bytes, relativeTime, saidAsDate } from "@/lib/format";
import { useQuery } from "@/lib/query";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { Badge, Button, EmptyState, ErrorState, Icon, PageHeader, Skeleton, Toggle, buttonClass } from "@/ui";
import { putLive } from "./DeployStatusItem";
import { canPromoteDeployment, deploymentItems, hostOf, isCurrentLive, statusLine, targetName } from "./logic";
import { copyText, DeployProgress } from "./parts";
import { DomainSection } from "./Domain";
import { deployKeys, promoteDeployment, setAutoDeploy, useDeployStatus, useDeployTargets, useDeployUi, useLatestDeployJob } from "./useDeploy";
import { useMay } from "@/lib/may";
import "./deploy.css";

/** The label the engine gives a deploy that publishing started by itself. */
// i18n-server-text: the server's English label of the job that puts a publish live, compared below to find it.
const AUTO_LABEL = "Putting the published version live";

/** The Online screen's card: where the site lives, and the buttons that change it. */
export function OnlineCard({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const status = useDeployStatus(siteId);
  const targets = useDeployTargets();
  const data = status.data;
  const line = statusLine(data, status.job);
  const config = data?.config;
  /** The switch's new position while it is being saved. */
  const [saving, setSaving] = useState<boolean | null>(null);
  const may = useMay();
  // Choosing where the site is hosted is the install's business; putting it live is a publish.
  const maySetUp = may("PUT /api/sites/:siteId/deploy");
  const mayPutLive = may("POST /api/sites/:siteId/deploy");

  if (status.loading) return <Skeleton height={120} />;
  if (!data) {
    return (
      <ErrorState
        compact
        // i18n: Error on the Online screen when the site's host and live address couldn't be checked.
        title={intl.formatMessage({ id: "ym7g96k0", defaultMessage: "Couldn’t check whether the site is online" })}
        error={status.error}
        onRetry={() => void status.refetch()}
      />
    );
  }
  // No host yet, and setting one up isn't this person's to do: nothing to show them.
  if (!config && !maySetUp) return null;

  return (
    <div className="app-card app-card--pad deploy-card">
      {!config ? (
        <>
          <p className="deploy-card__text">{/* i18n: On the Online screen when the site has no host yet. */ intl.formatMessage({ id: "uywml4a4", defaultMessage: "Put the site at a real address with Cloudflare or Vercel. After that, publishing can put changes live by itself, and you can share a preview link before you publish." })}</p>
          <div className="deploy-card__actions">
            <Button variant="primary" size="sm" icon="globe" onClick={() => useDeployUi.getState().openSetup()}>
              {/* i18n: Button on the Online screen that opens the guided setup for choosing a host. */ intl.formatMessage({ id: "avs4z9ff", defaultMessage: "Put this site online" })}
            </Button>
          </div>
        </>
      ) : (
        <>
          {data.production ? (
            // The copy control sits beside the address it copies, with its name on it.
            <div className="deploy-card__address-row">
              <a className="deploy-card__address" href={data.production.url} target="_blank" rel="noopener noreferrer">
                {hostOf(data.production.url)}
                <Icon name="external" />
              </a>
              <Button
                variant="quiet"
                size="sm"
                icon="copy"
                // i18n: Screen reader name of the Copy button beside the site's live address on the Online screen.
                aria-label={intl.formatMessage({ id: "w65iv3lv", defaultMessage: "Copy the address" })}
                onClick={() => copyText(data.production!.url)}
              >
                {/* i18n: Button beside the site's live address on the Online screen: copies it. Short. */ intl.formatMessage({ id: "weiadn5c", defaultMessage: "Copy" })}
              </Button>
            </div>
          ) : null}
          <p className={`deploy-card__line deploy-card__line--${line.tone}`}>
            {line.tone === "success" && data.production
              ? saidAsDate(data.production.createdAt)
                ? /* i18n: On the Online screen under the live address, when the site is up to date. {when} is the date and time it was last put live. */ intl.formatMessage({ id: "iaxeedf3", defaultMessage: "Live · updated {when}" }, { when: relativeTime(data.production.createdAt) })
                : /* i18n: On the Online screen under the live address, when the site is up to date. {when} is how long ago it was last put live (“3 min ago”, “yesterday”). */ intl.formatMessage({ id: "zknr759l", defaultMessage: "Live · updated {when}" }, { when: relativeTime(data.production.createdAt) })
              : line.text}
          </p>
          {/* i18n-server-text: tells a preview-link job by its English label, which starts with "Making". */}
          {status.job?.state === "running" ? <DeployProgress job={status.job} intent={status.job.label.startsWith("Making") ? "preview" : "production"} /> : null}
          <p className="g-hint">
            {intl.formatMessage(
              /* i18n: On the Online screen: where the site is hosted. {host} is Cloudflare or Vercel; {project} is the
                 project's name on that host (lowfield-studio), shown in code type. */
              { id: "kjtmcag9", defaultMessage: "On {host} · project <code>{project}</code>" },
              { host: targetName(targets.data, config.target), project: config.project, code: (chunks) => <span className="g-mono">{chunks}</span> },
            )}
          </p>
          <div className="deploy-card__actions">
            {mayPutLive && (data.behind !== 0 || !data.production) ? (
              <Button variant="secondary" size="sm" disabled={status.job?.state === "running"} onClick={() => void putLive(siteId)}>
                {/* i18n: Button on the Online screen that puts the newest published version on the live site. Short. */ intl.formatMessage({ id: "iek86mrj", defaultMessage: "Put live" })}
              </Button>
            ) : null}
          </div>
          {maySetUp ? <DomainSection siteId={siteId} /> : null}
          {maySetUp ? (
            <div className="deploy-card__settings">
              <Toggle
                checked={saving ?? Boolean(config.autoDeploy)}
                onChange={(checked) => {
                  setSaving(checked);
                  void setAutoDeploy(siteId, checked)
                    .catch((caught: unknown) =>
                      notify({
                        tone: "danger",
                        // i18n: Toast title when the switch “Put changes live every time I publish” couldn't be saved.
                        title: intl.formatMessage({ id: "miq0hhai", defaultMessage: "Couldn’t change that" }),
                        body: errorShape(caught).message,
                      })
                    )
                    .finally(() => setSaving(null));
                }}
                // i18n: Switch on the Online screen: each publish also puts the new version on the live site.
                label={intl.formatMessage({ id: "v7pkyycu", defaultMessage: "Put changes live every time I publish" })}
                // i18n: Under the switch “Put changes live every time I publish” on the Online screen. Put live is a button.
                description={intl.formatMessage({ id: "xnlnyhvt", defaultMessage: "Off: published versions wait until you choose Put live." })}
              />
              <Button variant="quiet" size="sm" onClick={() => useDeployUi.getState().openSetup()}>
                {/* i18n: Button on the Online screen that opens the guided setup again, to choose another host or project. */ intl.formatMessage({ id: "gjttyzit", defaultMessage: "Change host or project…" })}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

/** Version history: beside the newest version, once the site has a host (putting it online is set up elsewhere). */
export function PutLiveButton() {
  const intl = useIntl();
  const { siteId = "" } = useParams();
  const status = useDeployStatus(siteId);
  const may = useMay();
  const data = status.data;
  if (!data?.config) return null;
  if (status.job?.state === "running") return <Badge tone="info">{/* i18n: Badge beside the newest version in Version history while it is being put on the live site. Short. */ intl.formatMessage({ id: "xx55obuy", defaultMessage: "Putting it live…" })}</Badge>;
  if (data.production && data.behind === 0) return <Badge tone="success">{/* i18n: Badge beside the newest version in Version history when it is on the live site. Short. */ intl.formatMessage({ id: "l1f5vg6v", defaultMessage: "Live" })}</Badge>;
  if (!may("POST /api/sites/:siteId/deploy")) return null;
  return (
    <Button size="sm" variant="secondary" icon="globe" onClick={() => void putLive(siteId)}>
      {/* i18n: Button beside the newest version in Version history: puts it on the live site. Short. */ intl.formatMessage({ id: "ni9umodz", defaultMessage: "Put live" })}
    </Button>
  );
}

/** The Publish dialog's result: "Published. Putting it live…" with the job's progress, or the offer to. */
export function PublishDeployNote({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const status = useDeployStatus(siteId);
  const latest = useLatestDeployJob(siteId);
  const since = useRef(Date.now());
  // The auto-deploy starts while the publish request is still answering, so it may predate this note by a few seconds.
  // i18n-server-text: finds the automatic put-live job by its English label (AUTO_LABEL).
  const job = latest && (latest.startedAt >= since.current || (latest.label === AUTO_LABEL && latest.startedAt >= since.current - 30_000)) ? latest : null;
  const config = status.data?.config;
  const [starting, setStarting] = useState(false);
  const may = useMay();

  if (!status.data) return null;
  if (!config) {
    if (!may("PUT /api/sites/:siteId/deploy")) return null;
    return (
      <p className="deploy-note">
        <span>{/* i18n: In the Publish dialog's result when the site has no host yet, before the button Put this site online. */ intl.formatMessage({ id: "glonlmcj", defaultMessage: "Want it at a real address?" })}</span>
        <button type="button" className="app-link-button" onClick={() => useDeployUi.getState().openSetup()}>
          {/* i18n: Link-style button in the Publish dialog's result that opens the guided setup for choosing a host. */ intl.formatMessage({ id: "f2i5oipw", defaultMessage: "Put this site online" })}
        </button>
      </p>
    );
  }
  if (job?.state === "running") {
    return (
      <div className="deploy-note deploy-note--stack" aria-live="polite">
        <p className="deploy-note__title">{/* i18n: In the Publish dialog's result while the published version is being put on the live site. */ intl.formatMessage({ id: "qarourv8", defaultMessage: "Putting it live…" })}</p>
        <DeployProgress job={job} intent="production" />
      </div>
    );
  }
  if (job?.state === "done" && job.url) {
    return (
      <p className="deploy-note" role="status">
        <Icon name="check" />
        <span>
          {intl.formatMessage(
            /* i18n: In the Publish dialog's result once the published version is on the live site. {host} is the live
               address (lowfield.pages.dev), a link. */
            { id: "i4komzmw", defaultMessage: "Live at <link>{host}</link>." },
            {
              host: hostOf(job.url),
              link: (chunks) => (
                <a className="g-link" href={job.url} target="_blank" rel="noopener noreferrer">
                  {chunks}
                </a>
              ),
            },
          )}
        </span>
      </p>
    );
  }
  if (job?.state === "error") {
    return (
      <p className="deploy-note deploy-note--danger" role="alert">
        <span>{/* i18n: In the Publish dialog's result when putting the published version live failed. {reason} is the host's or build's own sentence on why. */ intl.formatMessage({ id: "s4i46q0d", defaultMessage: "Published, but not live yet: {reason}" }, { reason: job.detail ?? "" })}</span>
      </p>
    );
  }
  if (config.autoDeploy) return null;
  return (
    <p className="deploy-note">
      <span>{/* i18n: In the Publish dialog's result when publishing doesn't put changes live by itself, before the button Put live. */ intl.formatMessage({ id: "dsncnpjj", defaultMessage: "Published here. The live site changes when you put it live." })}</span>
      <button
        type="button"
        className="app-link-button"
        disabled={starting}
        onClick={() => {
          setStarting(true);
          since.current = Date.now() - 1000;
          void putLive(siteId).finally(() => setStarting(false));
        }}
      >
        {starting
          ? /* i18n: The Put live button in the Publish dialog's result while it starts. Short. */ intl.formatMessage({ id: "elswkgp8", defaultMessage: "Starting…" })
          : /* i18n: Link-style button in the Publish dialog's result: puts the published version on the live site. Short. */ intl.formatMessage({ id: "plfsnsgl", defaultMessage: "Put live" })}
      </button>
    </p>
  );
}

function DeploymentRow({
  item,
  versions,
  currentLive,
  canPromote,
  promoting,
  anyPromoting,
  onPromote,
}: {
  item: Deployment;
  versions: Map<string, string>;
  currentLive: boolean;
  canPromote: boolean;
  promoting: boolean;
  anyPromoting: boolean;
  onPromote: () => void;
}) {
  const intl = useIntl();
  const version = item.commit ? versions.get(item.commit) : undefined;
  const badgeTone = currentLive ? "success" : item.kind === "production" ? "neutral" : "info";
  const badgeLabel = currentLive
    ? /* i18n: Badge on the Online screen's history: this upload is what the live site shows. Short. */ intl.formatMessage({ id: "op2d6llf", defaultMessage: "Live" })
    : item.kind === "production"
      ? /* i18n: Badge on the Online screen's history: this upload was live before. Short. */ intl.formatMessage({ id: "vvire6ik", defaultMessage: "Previous" })
      : /* i18n: Badge on the Online screen's history: this upload is a preview link. Short. */ intl.formatMessage({ id: "n2lcs31y", defaultMessage: "Preview" });

  return (
    <li className="deploy-row">
      <Badge tone={badgeTone} mark={null}>
        {badgeLabel}
      </Badge>
      <div className="deploy-row__main">
        <a className="deploy-row__address" href={item.url} target="_blank" rel="noopener noreferrer">
          {hostOf(item.url)}
        </a>
        <p className="deploy-row__meta">
          {item.label ??
            (item.kind === "production"
              ? version
                ? /* i18n: On the Online screen's history: the note of the published version that was put live, in quotation marks. */ intl.formatMessage({ id: "t9oynxzu", defaultMessage: "“{version}”" }, { version })
                : /* i18n: On the Online screen's history, for an upload of a published version with no note. */ intl.formatMessage({ id: "ck9qtyv5", defaultMessage: "A published version" })
              : /* i18n: On the Online screen's history, for a preview link: what it shows. */ intl.formatMessage({ id: "lffmors5", defaultMessage: "Unpublished changes" }))}
          <span aria-hidden="true"> · </span>
          <time dateTime={item.createdAt} title={absoluteTime(item.createdAt)}>
            {relativeTime(item.createdAt)}
          </time>
          {item.who ? ` · ${item.who}` : ""}
          {item.files > 0 || item.bytes > 0 ? (
            <>
              <span aria-hidden="true"> · </span>
              {/* i18n: On the Online screen's history: how many files an upload had, and their size ({size} is like “2.4 MB”). */ intl.formatMessage({ id: "utspqus6", defaultMessage: "{count, plural, one {# file} other {# files}}, {size}" }, { count: item.files, size: bytes(item.bytes) })}
            </>
          ) : null}
        </p>
      </div>
      <div className="deploy-row__actions">
        {canPromote ? (
          <Button
            variant="secondary"
            size="sm"
            busy={promoting}
            // i18n: The Make live button while it works. Short.
            busyLabel={intl.formatMessage({ id: "m00sk9g3", defaultMessage: "Making live…" })}
            disabled={anyPromoting && !promoting}
            onClick={onPromote}
          >
            {/* i18n: Button on an earlier upload in the Online screen's history: serves it on the live site again. Short. */ intl.formatMessage({ id: "yu3lj5dq", defaultMessage: "Make live" })}
          </Button>
        ) : null}
        <a className={buttonClass("quiet", "sm")} href={item.url} target="_blank" rel="noopener noreferrer">
          <Icon name="external" />
          {/* i18n: Button on an upload in the Online screen's history: opens its address in a new tab. Short. */ intl.formatMessage({ id: "vh0l880x", defaultMessage: "Open" })}
        </a>
        <Button
          variant="quiet"
          size="sm"
          icon="copy"
          // i18n: Screen reader name of the Copy button on an upload in the Online screen's history.
          aria-label={intl.formatMessage({ id: "m1r59how", defaultMessage: "Copy the address" })}
          onClick={() => copyText(item.url)}
        >
          {/* i18n: Button on an upload in the Online screen's history: copies its address. Short. */ intl.formatMessage({ id: "dckbzufa", defaultMessage: "Copy" })}
        </Button>
      </div>
    </li>
  );
}

/** /sites/:siteId/online — where the site lives, and every deployment made from here. */
export function OnlineScreen() {
  const intl = useIntl();
  const { siteId = "" } = useParams();
  useTopBar({ crumbs: [{ label: /* i18n: Breadcrumb and window title of the Online screen, where the site's host and live address are. Glossary term. */ intl.formatMessage({ id: "t8u4d8lr", defaultMessage: "Online" }) }] });
  const may = useMay();
  const mayPublish = may("POST /api/sites/:siteId/publish");
  const mayPromote = may("POST /api/sites/:siteId/deployments/:deploymentId/promote");
  const status = useDeployStatus(siteId);
  const list = useQuery(deployKeys.deployments(siteId), () => api("GET /api/sites/:siteId/deployments", { params: { siteId }, query: { limit: 50 } }));
  const history = useQuery(keys.history(siteId, 50), () => api("GET /api/sites/:siteId/history", { params: { siteId }, query: { limit: 50 } }));
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const versions = new Map((history.data?.items ?? []).map((item) => [item.commit, item.message]));
  const items = deploymentItems(status.data, list.data?.items);

  const makeLive = async (item: Deployment) => {
    setPromotingId(item.id);
    try {
      const promoted = await promoteDeployment(siteId, item.id);
      notify({
        tone: "success",
        // i18n: Toast title after Make live on an earlier upload.
        title: intl.formatMessage({ id: "afbw57w5", defaultMessage: "Live version updated" }),
        // i18n: Under “Live version updated”. {host} is the live address (lowfield.pages.dev).
        body: intl.formatMessage({ id: "t8irh492", defaultMessage: "Now serving at {host}." }, { host: hostOf(promoted.url) }),
      });
    } catch (caught: unknown) {
      notify({
        tone: "danger",
        // i18n: Toast title when Make live on an earlier upload failed; the reason follows.
        title: intl.formatMessage({ id: "h33b5ptp", defaultMessage: "Couldn’t make that version live" }),
        body: errorShape(caught).message,
      });
    } finally {
      setPromotingId(null);
    }
  };

  return (
    <div className="app-screen">
      <div className="app-screen__inner">
        <PageHeader
          // i18n: Heading of the Online screen. Glossary term.
          title={intl.formatMessage({ id: "x83rz83j", defaultMessage: "Online" })}
          description={
            mayPublish
              ? /* i18n: Under the Online screen's heading, for someone who may publish. */ intl.formatMessage({ id: "vx3ugfi0", defaultMessage: "Where the site lives on the internet. What’s live is what you’ve published; a preview link shows unpublished changes too." })
              : /* i18n: Under the Online screen's heading, for a Contributor (who may not publish). Editor and owner are roles. */ intl.formatMessage({ id: "p0hn6oav", defaultMessage: "Where the site lives on the internet. What’s live is what an editor or owner has published." })
          }
        />
        <h2 className="app-section__title deploy-list__title deploy-list__title--first">{/* i18n: Section heading on the Online screen, above the site's host and live address. */ intl.formatMessage({ id: "ze8e3xmn", defaultMessage: "The site" })}</h2>
        <OnlineCard siteId={siteId} />
        <EditorOnlineSection siteId={siteId} />
        <h2 className="app-section__title deploy-list__title">{/* i18n: Section heading on the Online screen, above every upload made from here (live versions and preview links). */ intl.formatMessage({ id: "ca9vtlow", defaultMessage: "History" })}</h2>
        {list.loading && items.length === 0 ? (
          <Skeleton lines={4} />
        ) : list.status === "error" && !list.data && items.length === 0 ? (
          <ErrorState
            compact
            // i18n: Error on the Online screen when its history of uploads couldn't be loaded.
            title={intl.formatMessage({ id: "fx42bydg", defaultMessage: "Couldn’t load the deployments" })}
            error={list.error}
            onRetry={() => void list.refetch()}
          />
        ) : items.length === 0 ? (
          <div className="app-card">
            <EmptyState
              compact
              // i18n: Empty history on the Online screen.
              title={intl.formatMessage({ id: "dr2qzafk", defaultMessage: "Nothing put online yet." })}
              // i18n: Under “Nothing put online yet.” on the Online screen.
              body={intl.formatMessage({ id: "abm7f0kl", defaultMessage: "Each time the site goes live or a preview link is made, it’s listed here." })}
              mark="reg"
            />
          </div>
        ) : (
          <ul className="app-card deploy-list">
            {items.map((item) => {
              const currentLive = isCurrentLive(item, status.data);
              const promotable = canPromoteDeployment(item, status.data, mayPromote);

              return (
                <DeploymentRow
                  key={`${item.kind}-${item.id}`}
                  item={item}
                  versions={versions}
                  currentLive={currentLive}
                  canPromote={promotable}
                  promoting={promotingId === item.id}
                  anyPromoting={promotingId !== null}
                  onPromote={() => void makeLive(item)}
                />
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
