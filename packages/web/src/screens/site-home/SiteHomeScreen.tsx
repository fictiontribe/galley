import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ListRowAdditions, useHasListRowAdditions } from "@/additions/places";
import { useTopBar } from "@/app/chrome";
import { FileChangeRow } from "@/components/FileChangeRow";
import { pendingSummary } from "@/features/proof/changes";
import { api } from "@/lib/api";
import { count } from "@/lib/format";
import { useQuery } from "@/lib/query";
import { useChanges } from "@/lib/stores/changes";
import { useSite } from "@/lib/stores/site";
import { keys } from "@/lib/sync";
import { Button, EmptyState, ErrorState, Kbd, Skeleton, buttonClass } from "@/ui";
import { useDeployStatus, useDeployUi } from "@/features/deploy/useDeploy";
import { useMay, useWhoPublishes } from "@/lib/may";
import { useManagedAi } from "@/lib/credits";
import { SettingsLink } from "@/features/accounts/SettingsLink";
import { useAssistantReady } from "@/features/forms/file/assistant";

/** Without the assistant, one line where the ask box would be: asking would only lead to a locked chat. */
function AskOff() {
  const { managed, disabled } = useManagedAi();
  if (managed) return <p className="app-home__lede">{disabled ? "AI is switched off for this site." : "The assistant isn’t connected for this site yet. A workspace manager can connect it in Galley Cloud."}</p>;
  return (
    <p className="app-home__lede">
      The assistant isn’t connected.{" "}
      <SettingsLink route="PUT /api/secrets/:name" to="/settings#assistant" className="g-link" fallback="Ask an owner to connect it.">
        Connect it
      </SettingsLink>
    </p>
  );
}

function AskBox({ siteId }: { siteId: string }) {
  const navigate = useNavigate();
  const publishes = useWhoPublishes();
  const [text, setText] = useState("");
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const request = text.trim();
    navigate(`/sites/${siteId}/edit${request ? `?ask=${encodeURIComponent(request)}` : ""}`);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) submit();
  };
  return (
    <form className="app-ask" onSubmit={submit}>
      <label className="app-ask__label" htmlFor="home-ask">
        What would you like to change?
      </label>
      <div className="g-composer">
        <textarea id="home-ask" rows={2} placeholder="Ask for a change… “Add a team member called Sam”, “Shorten the home page heading”" value={text} onChange={(event) => setText(event.target.value)} onKeyDown={onKeyDown} />
        <button className="g-btn g-btn--secondary g-btn--icon g-btn--sm" type="submit" aria-label="Ask the assistant">
          <span className="g-mark g-mark--send" aria-hidden="true" />
        </button>
        <div className="g-composer__foot">
          <Kbd keys={["enter"]} /> opens the editor with your request · nothing changes until {publishes}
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
  const { changes, status, error, refresh } = useChanges();
  const navigate = useNavigate();
  const publishes = useWhoPublishes();
  const hasRowAdditions = useHasListRowAdditions();
  const files = changes?.files ?? [];
  return (
    <Section
      id="home-pending"
      title="Waiting to publish"
      action={
        files.length > 0 ? (
          <Button size="sm" variant="secondary" icon="proof" onClick={() => navigate(`/sites/${siteId}/proof`)}>
            Review changes
          </Button>
        ) : null
      }
    >
      {status === "error" && !changes ? (
        <ErrorState compact title="Couldn’t check for changes" error={error} onRetry={() => void refresh()} />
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
          <EmptyState compact mark="reg" title="Nothing to publish." body={`Everything here already matches the live site. Changes you make wait here until ${publishes}.`} />
        </div>
      ) : (
        <>
          <p className="app-section__lede">
            {count(files.length, "page or image", "pages and images")} changed since the last publish
            {pendingSummary(files) ? ` — ${pendingSummary(files)}` : ""}.
          </p>
          <div className="app-card" role="list">
            {files.slice(0, 5).map((file) => {
              const canOpen = file.kind === "content" && file.status !== "deleted";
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
                            Open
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
              And {count(files.length - 5, "more change")} in Proof
            </Link>
          ) : null}
        </>
      )}
      {/* When the site was last published is the status bar's, just below. */}
      <p className="app-section__foot">
        <Link className="g-link" to={`/sites/${siteId}/history`}>
          Version history
        </Link>
      </p>
    </Section>
  );
}

/** What's left to set up, each for whoever can do it; nothing at all once it's done. */
function SetUpSection({ siteId }: { siteId: string }) {
  const may = useMay();
  const deploy = useDeployStatus(siteId);
  const history = useQuery(keys.history(siteId, 2), () => api("GET /api/sites/:siteId/history", { params: { siteId }, query: { limit: 2 } }));
  const steps: Array<{ id: string; title: string; body: string; action: ReactNode }> = [];
  if (deploy.data && !deploy.data.config && may("PUT /api/sites/:siteId/deploy")) {
    steps.push({
      id: "online",
      title: "Put it online",
      body: "A real address for the site, with Cloudflare or Vercel.",
      action: (
        <Button size="sm" variant="secondary" onClick={() => useDeployUi.getState().openSetup()}>
          Put this site online
        </Button>
      ),
    });
  }
  // Only its first version: a new site, where an old site's content is what usually comes next.
  if (history.data && history.data.items.length <= 1 && may("POST /api/sites/:siteId/import/run")) {
    steps.push({
      id: "wordpress",
      title: "Moving from WordPress?",
      body: "Its posts, pages and images arrive as changes you check.",
      action: (
        <Link className={buttonClass("secondary", "sm")} to={`/sites/${siteId}/import`}>
          Bring your WordPress site
        </Link>
      ),
    });
  }
  if (steps.length === 0) return null;
  return (
    <Section id="home-setup" title="Set up">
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
  const { siteId = "" } = useParams();
  const detail = useSite((s) => s.detail);
  const ready = useAssistantReady();
  const { disabled } = useManagedAi();
  // Without the assistant, its one line goes under the title instead of an ask box.
  const askOff = ready === false || disabled;
  useTopBar({ crumbs: [{ label: "Site home" }] });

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
