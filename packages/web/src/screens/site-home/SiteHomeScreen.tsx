import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ListRowAdditions, useHasListRowAdditions } from "@/additions/places";
import { useTopBar } from "@/app/chrome";
import { FileChangeRow } from "@/components/FileChangeRow";
import { pendingSummary } from "@/features/proof/changes";
import { AttachButton, FileList, offerFiles, useFiles } from "@/features/chat/Files";
import { api } from "@/lib/api";
import { useQuery } from "@/lib/query";
import { useChanges } from "@/lib/stores/changes";
import { useSite } from "@/lib/stores/site";
import { keys } from "@/lib/sync";
import { Button, EmptyState, ErrorState, Kbd, Skeleton, buttonClass } from "@/ui";
import { useDeployStatus, useDeployUi } from "@/features/deploy/useDeploy";
import { useMay, useShows } from "@/lib/may";
import { useManagedAi } from "@/lib/credits";
import { SettingsLink } from "@/features/accounts/SettingsLink";
import { useAssistantReady } from "@/features/forms/file/assistant";

/** Without the assistant, one line where the ask box would be: asking would only lead to a locked chat. */
function AskOff() {
  const intl = useIntl();
  const { managed, disabled } = useManagedAi();
  if (managed) {
    return (
      <p className="app-home__lede">
        {disabled
          ? /* i18n: Site home, under the site's name, on a Galley Cloud editor whose workspace turned AI off for this site. */ intl.formatMessage({ id: "mhzl1xzq", defaultMessage: "AI is switched off for this site." })
          : /* i18n: Site home, under the site's name, on a Galley Cloud editor where the assistant has no AI yet. Galley Cloud is a product name; workspace manager is a glossary term. */ intl.formatMessage({
              id: "bnpztn0r",
              defaultMessage: "The assistant isn’t connected for this site yet. A workspace manager can connect it in Galley Cloud.",
            })}
      </p>
    );
  }
  return (
    <p className="app-home__lede">
      {intl.formatMessage(
        /* i18n: Site home, under the site's name, when no AI key is connected for the assistant. The text between
           <link> and </link> is a link to App settings where the key is added; “it” is the assistant. For someone
           whose role can't open App settings, the link is replaced by “Ask an owner to connect it.”. */
        { id: "e2161wb2", defaultMessage: "The assistant isn’t connected. <link>Connect it</link>" },
        {
          link: (chunks) => (
            <SettingsLink
              route="PUT /api/secrets/:name"
              to="/settings#assistant"
              className="g-link"
              fallback={
                /* i18n: Shown in place of the Connect it link, after “The assistant isn’t connected.”, for someone who can't connect it. “It” is the assistant; owner is a role. */ intl.formatMessage({
                  id: "org1en5z",
                  defaultMessage: "Ask an owner to connect it.",
                })
              }
            >
              {chunks}
            </SettingsLink>
          ),
        },
      )}
    </p>
  );
}

function AskBox({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const navigate = useNavigate();
  const mayPublish = useMay()("POST /api/sites/:siteId/publish");
  const [text, setText] = useState("");
  const settings = useQuery(keys.settings(), () => api("GET /api/settings"));
  const files = useFiles(settings.data?.ai.attachmentLimitMB);
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (files.reading) return;
    const request = text.trim();
    if (files.files.length) {
      navigate(`/sites/${siteId}/edit`, { state: { offer: offerFiles(siteId, request, files.files) } });
      return;
    }
    navigate(`/sites/${siteId}/edit${request ? `?ask=${encodeURIComponent(request)}` : ""}`);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit();
  };
  return (
    <form className="app-ask" onSubmit={submit}>
      <label className="app-ask__label" htmlFor="home-ask">
        {/* i18n: Site home: label of the box where a change is asked of the assistant. */ intl.formatMessage({ id: "rvknp6e7", defaultMessage: "What would you like to change?" })}
      </label>
      <div className="g-composer"
        onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
        onDrop={(event) => {
          event.preventDefault();
          void files.add(Array.from(event.dataTransfer.files));
        }}
        onPaste={(event) => {
          if (!event.clipboardData.files.length) return;
          event.preventDefault();
          void files.add(Array.from(event.clipboardData.files));
        }}
      >
        <FileList state={files} />
        <textarea
          id="home-ask"
          rows={2}
          placeholder={
            /* i18n: Placeholder of the box on Site home where a change is asked of the assistant, with two sample requests in quotes. */ intl.formatMessage({
              id: "ux9c95t1",
              defaultMessage: "Ask for a change… “Add a team member called Sam”, “Shorten the home page heading”",
            })
          }
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button
          className="g-btn g-btn--secondary g-btn--icon g-btn--sm"
          type="submit" disabled={files.reading}
          aria-label={/* i18n: Screen reader label of the send button (an icon) of the box on Site home where a change is asked. */ intl.formatMessage({ id: "xl5a4kwr", defaultMessage: "Ask the assistant" })}
        >
          <span className="g-mark g-mark--send" aria-hidden="true" />
        </button>
        <div className="g-composer__foot">
          <AttachButton state={files} />
          {mayPublish
            ? intl.formatMessage(
                /* i18n: Small print under the ask box on Site home, for someone who may publish. {key} is the Enter key,
                   shown as a key cap. Publish is a glossary term. */
                { id: "cnus0nqv", defaultMessage: "{key} opens the editor with your request · nothing changes until you publish" },
                { key: <Kbd keys={["enter"]} /> },
              )
            : intl.formatMessage(
                /* i18n: Small print under the ask box on Site home, for a Contributor (who may not publish). {key} is the
                   Enter key, shown as a key cap. Editor and owner are roles. */
                { id: "fxesepai", defaultMessage: "{key} opens the editor with your request · nothing changes until an editor or owner publishes" },
                { key: <Kbd keys={["enter"]} /> },
              )}
        </div>
      </div>
    </form>
  );
}

function Section({ title, action, children, id }: { title: string; action?: ReactNode; children: ReactNode; id: string }) {
  return (
    <section className="app-section" aria-labelledby={id}>
      <div className="app-section__head">
        <h2 className="app-section__title" id={id}>
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function PendingSection({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const showsHistory = useShows()("history");
  const { changes, status, error, refresh } = useChanges();
  const navigate = useNavigate();
  const mayPublish = useMay()("POST /api/sites/:siteId/publish");
  const hasRowAdditions = useHasListRowAdditions();
  const files = changes?.files ?? [];
  const summary = pendingSummary(files);
  return (
    <Section
      id="home-pending"
      title={/* i18n: Site home: heading of the section listing the changes waiting to be published. */ intl.formatMessage({ id: "wh79vboq", defaultMessage: "Waiting to publish" })}
      action={
        files.length > 0 ? (
          <Button size="sm" variant="secondary" icon="proof" onClick={() => navigate(`/sites/${siteId}/proof`)}>
            {/* i18n: Site home: button that opens Proof, where the waiting changes are checked. Keep it short. */ intl.formatMessage({ id: "pqkgye2i", defaultMessage: "Review changes" })}
          </Button>
        ) : null
      }
    >
      {status === "error" && !changes ? (
        <ErrorState
          compact
          title={/* i18n: Site home: error title when the changes waiting to be published couldn't be loaded. */ intl.formatMessage({ id: "wsv9fave", defaultMessage: "Couldn’t check for changes" })}
          error={error}
          onRetry={() => void refresh()}
        />
      ) : !changes ? (
        <div className="app-card" aria-busy="true">
          {[0, 1].map((index) => (
            <div key={index} className="g-file" aria-hidden="true">
              <Skeleton width={54} height={20} pill />
              <Skeleton width={180} height={12} />
              <Skeleton width={40} height={12} />
              <span />
            </div>
          ))}
        </div>
      ) : files.length === 0 ? (
        <div className="app-card app-card--quiet">
          <EmptyState
            compact
            mark="reg"
            title={/* i18n: Site home, in Waiting to publish, when no change is waiting. Nothing to publish is a glossary term. */ intl.formatMessage({ id: "nzyqgypq", defaultMessage: "Nothing to publish." })}
            body={
              mayPublish
                ? /* i18n: Text under “Nothing to publish.” on Site home, for someone who may publish. Live site is a glossary term. */ intl.formatMessage({
                    id: "xitwaqiw",
                    defaultMessage: "Everything here already matches the live site. Changes you make wait here until you publish.",
                  })
                : /* i18n: Text under “Nothing to publish.” on Site home, for a Contributor (who may not publish). Editor and owner are roles. */ intl.formatMessage({
                    id: "u4fl511f",
                    defaultMessage: "Everything here already matches the live site. Changes you make wait here until an editor or owner publishes.",
                  })
            }
          />
        </div>
      ) : (
        <>
          <p className="app-section__lede">
            {summary
              ? intl.formatMessage(
                  /* i18n: Site home, in Waiting to publish: how many pages and images have changes waiting. {summary} says
                     what changed, such as “2 fields edited, 1 new”. */
                  { id: "ykwg94ar", defaultMessage: "{count, plural, one {# page or image changed since the last publish — {summary}.} other {# pages and images changed since the last publish — {summary}.}}" },
                  { count: files.length, summary },
                )
              : intl.formatMessage(
                  // i18n: Site home, in Waiting to publish: how many pages and images have changes waiting.
                  { id: "umti1umb", defaultMessage: "{count, plural, one {# page or image changed since the last publish.} other {# pages and images changed since the last publish.}}" },
                  { count: files.length },
                )}
          </p>
          <div className="app-card" role="list">
            {files.slice(0, 5).map((file) => {
              // A deleted page opens too: its own screen shows what is live, to publish or discard the deletion.
              const canOpen = file.kind === "content";
              return (
                <FileChangeRow
                  key={file.path}
                  change={file}
                  actions={
                    hasRowAdditions || canOpen ? (
                      <>
                        {hasRowAdditions ? <ListRowAdditions siteId={siteId} path={file.path} /> : null}
                        {canOpen ? (
                          <Link className={buttonClass("quiet", "sm")} to={`/sites/${siteId}/edit?path=${encodeURIComponent(file.path)}`}>
                            {/* i18n: Site home: button on a waiting change's row that opens that page in the editor. Keep it short. */ intl.formatMessage({ id: "rnmbpbo2", defaultMessage: "Open" })}
                          </Link>
                        ) : null}
                      </>
                    ) : undefined
                  }
                />
              );
            })}
          </div>
          {files.length > 5 ? (
            <Link className="g-link app-section__more" to={`/sites/${siteId}/proof`}>
              {intl.formatMessage(
                // i18n: Site home: link to Proof under the first five waiting changes, counting the rest. Proof is a glossary term.
                { id: "cpbo5p74", defaultMessage: "{count, plural, one {And # more change in Proof} other {And # more changes in Proof}}" },
                { count: files.length - 5 },
              )}
            </Link>
          ) : null}
        </>
      )}
      {/* When the site was last published is the status bar's, just below. */}
      {showsHistory ? (
        <p className="app-section__foot">
          <Link className="g-link" to={`/sites/${siteId}/history`}>
            {/* i18n: Site home: link to Version history, the list of published versions. Version history is a glossary term. */ intl.formatMessage({ id: "mczy5imz", defaultMessage: "Version history" })}
          </Link>
        </p>
      ) : null}
    </Section>
  );
}

/** What's left to set up, each for whoever can do it; nothing at all once it's done. */
function SetUpSection({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const may = useMay();
  const deploy = useDeployStatus(siteId);
  // Online by other means: it publishes to a code host, and its address is known. The Online screen still offers the rest.
  const onlineAlready = useSite((s) => Boolean(s.detail?.model.urls.production && s.detail.git.hasRemote));
  const history = useQuery(keys.history(siteId, 2), () => api("GET /api/sites/:siteId/history", { params: { siteId }, query: { limit: 2 } }));
  const steps: Array<{ id: string; title: string; body: string; action: ReactNode }> = [];
  if (deploy.data && !deploy.data.config && !onlineAlready && may("PUT /api/sites/:siteId/deploy")) {
    steps.push({
      id: "online",
      // i18n: Site home, in Set up: title of the step that gets the site onto a host. Put online is a glossary term.
      title: intl.formatMessage({ id: "jux2s1le", defaultMessage: "Put it online" }),
      // i18n: Site home, in Set up: text under “Put it online”. Cloudflare and Vercel are hosts' names.
      body: intl.formatMessage({ id: "f301rv6u", defaultMessage: "A real address for the site, with Cloudflare or Vercel." }),
      action: (
        <Button size="sm" variant="secondary" onClick={() => useDeployUi.getState().openSetup()}>
          {/* i18n: Site home, in Set up: button that starts putting the site on a host. Put online is a glossary term. Keep it short. */ intl.formatMessage({ id: "yeve1gdj", defaultMessage: "Put this site online" })}
        </Button>
      ),
    });
  }
  // Only its first version: a new site, where an old site's content is what usually comes next.
  if (history.data && history.data.items.length <= 1 && may("POST /api/sites/:siteId/import/run")) {
    steps.push({
      id: "wordpress",
      // i18n: Site home, in Set up, on a new site: title of the step that brings over an old WordPress site's content.
      title: intl.formatMessage({ id: "kb0urtxp", defaultMessage: "Moving from WordPress?" }),
      // i18n: Site home, in Set up: text under “Moving from WordPress?”. The changes are checked in Proof before they are published.
      body: intl.formatMessage({ id: "f5k3uzoh", defaultMessage: "Its posts, pages and images arrive as changes you check." }),
      action: (
        <Link className={buttonClass("secondary", "sm")} to={`/sites/${siteId}/import`}>
          {/* i18n: Site home, in Set up: button that opens the WordPress import. Bring your WordPress site is a glossary term. Keep it short. */ intl.formatMessage({ id: "n6vthtiu", defaultMessage: "Bring your WordPress site" })}
        </Link>
      ),
    });
  }
  if (steps.length === 0) return null;
  return (
    <Section id="home-setup" title={/* i18n: Site home: heading of the section with what's left to set up for the site. */ intl.formatMessage({ id: "cbnlhm5m", defaultMessage: "Set up" })}>
      <ul className="app-card app-setup">
        {steps.map((step) => (
          <li key={step.id} className="app-setup__step">
            <span className="app-setup__text">
              <span className="app-setup__title">{step.title}</span>
              <span className="app-setup__body">{step.body}</span>
            </span>
            {step.action}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** /sites/:siteId — a place to ask, what's waiting to be published, and what's left to set up. */
export function SiteHomeScreen() {
  const intl = useIntl();
  const { siteId = "" } = useParams();
  const detail = useSite((s) => s.detail);
  const ready = useAssistantReady();
  const { disabled } = useManagedAi();
  // Without the assistant, its one line goes under the title instead of an ask box.
  const askOff = ready === false || disabled;
  useTopBar({
    crumbs: [
      {
        // i18n: Breadcrumb and window title of Site home, the site's start screen. Site home is a glossary term.
        label: intl.formatMessage({ id: "wlx3pxzk", defaultMessage: "Site home" }),
      },
    ],
  });

  if (!detail) {
    return (
      <div className="app-screen" aria-busy="true">
        <div className="app-screen__inner">
          <Skeleton width={260} height={30} style={{ marginBlock: "var(--space-3) var(--space-8)" }} />
          <Skeleton height={96} />
        </div>
      </div>
    );
  }

  return (
    <div className="app-screen">
      <div className="app-screen__inner app-home">
        <header className="app-home__head">
          <h1 className="app-home__title">{detail.name}</h1>
          {askOff ? <AskOff /> : null}
        </header>
        {askOff ? null : <AskBox siteId={siteId} />}
        <div className="app-home__grid">
          <div className="app-home__main">
            <PendingSection siteId={siteId} />
          </div>
          <div className="app-home__side">
            <SetUpSection siteId={siteId} />
          </div>
        </div>
      </div>
    </div>
  );
}
