import { useState, type FormEvent } from "react";
import type { SecretName, SiteConnections, SiteSecretConnection, UsageTotals } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { formatUsdAsCredits, useManagedAi } from "@/lib/credits";
import { count, money } from "@/lib/format";
import { setQueryData, useQuery } from "@/lib/query";
import { useHostedInstall, useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { Button, ErrorState, Field, Input, Select, Skeleton } from "@/ui";

const LABELS: Record<SecretName, { title: string; what: string; placeholder: string }> = {
  anthropic: { title: "Assistant", what: "The Anthropic API key the assistant uses for this site.", placeholder: "sk-ant-…" },
  openai: { title: "Images (OpenAI)", what: "The OpenAI key image generation uses for this site.", placeholder: "sk-…" },
  google: { title: "Images (Google)", what: "The Google AI key image generation uses for this site.", placeholder: "AIza…" },
  search_data: {
    title: "Search data",
    what: "API key (login:password or base64) for rankings, keyword research, competitor gaps, backlinks, and AI citations.",
    placeholder: "login:password or base64",
  },
  cloudflare: { title: "Cloudflare", what: "The Cloudflare access key used to put this site online.", placeholder: "Cloudflare API token" },
  vercel: { title: "Vercel", what: "The Vercel access key used to put this site online.", placeholder: "Vercel access token" },
  fly: { title: "Fly.io", what: "A Fly.io access key.", placeholder: "FlyV1 …" },
  gcp: { title: "Google Cloud", what: "A Google Cloud key file.", placeholder: "{ … }" },
};

/** The keys a site may have its own of, in the order they're offered. Fly.io and Google Cloud keys host the editor itself and are never read for one site. */
const OFFERED: readonly SecretName[] = ["anthropic", "openai", "google", "search_data", "cloudflare", "vercel"];

const connectionsKey = (siteId: string) => ["site", siteId, "connections"] as const;
const usageKey = (siteId: string) => ["site", siteId, "usage"] as const;

function inUseText(secret: SiteSecretConnection): string {
  if (secret.inUse === "site") return `This site’s own key, ending ${secret.hint ?? "…"}`;
  if (secret.inUse === "env") return `Now: the shared key from the environment, ending ${secret.hint ?? "…"}`;
  if (secret.inUse === "shared") return `Now: the shared key, ending ${secret.hint ?? "…"}`;
  return "Now: none, here or in App settings";
}

/** This site's own key: typed in, sent, never shown again. */
function KeyForm({ siteId, name, onChange, onDone }: { siteId: string; name: SecretName; onChange: (next: SiteConnections) => void; onDone: () => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = LABELS[name];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim()) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await api("PUT /api/sites/:siteId/secrets/:name", { params: { siteId, name }, body: { value: value.trim() } }));
      notify({ tone: "success", title: `Saved this site’s own ${label.title.toLowerCase()} key` });
      onDone();
    } catch (caught) {
      setError(errorShape(caught).message);
      setBusy(false);
    }
  };

  return (
    <form className="sites-conn__form" onSubmit={(event) => void submit(event)}>
      <Field label={`This site’s own ${label.title.toLowerCase()} key`} hideLabel error={error ?? undefined} hint={label.what}>
        <Input type="password" mono size="sm" autoComplete="off" spellCheck={false} value={value} placeholder={label.placeholder} onChange={(event) => setValue(event.target.value)} autoFocus />
      </Field>
      <Button type="submit" size="sm" variant="primary" disabled={!value.trim()} busy={busy} busyLabel="Saving">
        Save key
      </Button>
      <Button type="button" size="sm" variant="quiet" onClick={onDone}>
        Keep as it is
      </Button>
    </form>
  );
}

/** This site's own publishing author. */
function AuthorForm({ siteId, initial, onChange, onDone }: { siteId: string; initial: { name: string; email: string } | null; onChange: (next: SiteConnections) => void; onDone: () => void }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onChange(await api("PUT /api/sites/:siteId/author", { params: { siteId }, body: { author: { name: name.trim(), email: email.trim() } } }));
      notify({ tone: "success", title: "Versions of this site will be recorded under that name" });
      onDone();
    } catch (caught) {
      setError(errorShape(caught).message);
      setBusy(false);
    }
  };

  return (
    <form className="sites-conn__form sites-conn__form--author" onSubmit={(event) => void submit(event)}>
      <Field label="Name">
        <Input size="sm" value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" autoFocus />
      </Field>
      <Field label="Email">
        <Input size="sm" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
      </Field>
      <Button type="submit" size="sm" variant="primary" disabled={!name.trim() || !email.trim()} busy={busy} busyLabel="Saving">
        Save author
      </Button>
      <Button type="button" size="sm" variant="quiet" onClick={onDone}>
        Keep as it is
      </Button>
      {error ? <span className="g-error-text">{error}</span> : null}
    </form>
  );
}

/** Takes this site back to the shared key or author. */
function useClear(onChange: (next: SiteConnections) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clear = async (request: () => Promise<SiteConnections>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      onChange(await request());
      notify({ tone: "success", title: done });
    } catch (caught) {
      setError(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, clear };
}

/** A key this site has of its own. */
function SecretRow({ siteId, secret, onChange }: { siteId: string; secret: SiteSecretConnection; onChange: (next: SiteConnections) => void }) {
  const [editing, setEditing] = useState(false);
  const { busy, error, clear } = useClear(onChange);

  return (
    <li className="sites-conn">
      <span className="sites-conn__title">{LABELS[secret.name].title}</span>
      <p className="sites-conn__text">{inUseText(secret)}</p>
      {editing ? (
        <KeyForm siteId={siteId} name={secret.name} onChange={onChange} onDone={() => setEditing(false)} />
      ) : (
        <div className="sites-conn__actions">
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            Replace this site’s key…
          </Button>
          <Button size="sm" variant="quiet" busy={busy} busyLabel="Clearing" onClick={() => void clear(() => api("PUT /api/sites/:siteId/secrets/:name", { params: { siteId, name: secret.name }, body: { value: null } }), "This site uses the shared key again")}>
            Use the shared key
          </Button>
          {error ? <span className="g-error-text">{error}</span> : null}
        </div>
      )}
    </li>
  );
}

/** The publishing author this site has of its own. */
function AuthorRow({ siteId, connections, onChange }: { siteId: string; connections: SiteConnections; onChange: (next: SiteConnections) => void }) {
  const [editing, setEditing] = useState(false);
  const { busy, error, clear } = useClear(onChange);

  return (
    <li className="sites-conn">
      <span className="sites-conn__title">Publishing author</span>
      <p className="sites-conn__text">
        Each version published from this site is recorded as {connections.author.name ? <strong>{connections.author.name}</strong> : "the computer’s own name"}
        {connections.author.email ? <span className="g-mono"> &lt;{connections.author.email}&gt;</span> : null}.
      </p>
      {editing ? (
        <AuthorForm siteId={siteId} initial={connections.author.site ?? null} onChange={onChange} onDone={() => setEditing(false)} />
      ) : (
        <div className="sites-conn__actions">
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            Change this site’s author…
          </Button>
          <Button size="sm" variant="quiet" busy={busy} busyLabel="Clearing" onClick={() => void clear(() => api("PUT /api/sites/:siteId/author", { params: { siteId }, body: { author: null } }), "This site uses the shared author again")}>
            Use the shared author
          </Button>
          {error ? <span className="g-error-text">{error}</span> : null}
        </div>
      )}
    </li>
  );
}

const AUTHOR = "author";

/** One way to give this site a key or author of its own: pick which, then type it. */
function OverridePicker({ siteId, offered, connections, onChange }: { siteId: string; offered: SiteSecretConnection[]; connections: SiteConnections; onChange: (next: SiteConnections) => void }) {
  const [choice, setChoice] = useState<string | null>(null);
  const options = [
    ...offered.filter((secret) => !secret.site.configured).map((secret) => ({ value: secret.name as string, label: LABELS[secret.name].title })),
    ...(connections.author.site ? [] : [{ value: AUTHOR, label: "Publishing author" }]),
  ];
  const chosen = options.some((option) => option.value === choice) ? choice : null;
  const secret = offered.find((item) => item.name === chosen);
  if (!options.length) return null;
  if (!chosen) {
    return (
      <div className="sites-conn__actions">
        <Button size="sm" variant="secondary" onClick={() => setChoice(options[0]!.value)}>
          Use a different key for this site…
        </Button>
      </div>
    );
  }
  return (
    <div className="sites-conn">
      <Field label="For this site">
        <Select value={chosen} onChange={setChoice} options={options} />
      </Field>
      <p className="sites-conn__text">
        {secret ? inUseText(secret) : `Now: ${connections.author.name ? `${connections.author.name}, the shared author` : "the computer’s own name"}`}
      </p>
      {secret ? (
        <KeyForm key={secret.name} siteId={siteId} name={secret.name} onChange={onChange} onDone={() => setChoice(null)} />
      ) : (
        <AuthorForm siteId={siteId} initial={null} onChange={onChange} onDone={() => setChoice(null)} />
      )}
    </div>
  );
}

function UsageLine({ label, totals, managed, creditMillicents }: { label: string; totals: UsageTotals; managed: boolean; creditMillicents: number }) {
  return (
    <div className="sites-usage__cell">
      <span className="g-eyebrow">{label}</span>
      <span className="sites-usage__cost">{managed ? formatUsdAsCredits(totals.cost, creditMillicents) : money(totals.cost)}</span>
      <span className="g-hint">
        {count(totals.turns, "request")}
        {totals.images ? ` · ${count(totals.images, "image")}` : ""}
      </span>
    </div>
  );
}

const AI_SECRETS: ReadonlySet<SecretName> = new Set<SecretName>(["anthropic", "openai", "google"]);

/**
 * Site settings › Connections: for each key the site uses, which one is in
 * use ("This site’s own key" / "The shared key") with set and clear, the
 * publishing author, and what the assistant has cost on this site. Keys are
 * sent in and never come back — only whether one is set and its last four
 * characters.
 */
export function ConnectionsSection({ siteId }: { siteId: string }) {
  // A hosted install has one site: its keys and author are the editor's own
  // (App settings, the Install page), so there is no shared one to override.
  const hosted = useHostedInstall();
  const { managed, creditMillicents } = useManagedAi();
  const searchDataManaged = useMeta((s) => Boolean(s.meta?.searchData?.managed));
  const connections = useQuery(connectionsKey(siteId), () => api("GET /api/sites/:siteId/connections", { params: { siteId } }), { enabled: !hosted });
  const usage = useQuery(usageKey(siteId), () => api("GET /api/sites/:siteId/usage", { params: { siteId } }));
  const update = (next: SiteConnections) => setQueryData(connectionsKey(siteId), next);
  const offered = (connections.data?.secrets ?? [])
    .filter((secret) => OFFERED.includes(secret.name) && (!managed || !AI_SECRETS.has(secret.name)) && (!searchDataManaged || secret.name !== "search_data"))
    .sort((a, b) => OFFERED.indexOf(a.name) - OFFERED.indexOf(b.name));
  // Only what this site has of its own: a key it no longer offers (Fly.io, Google Cloud) is still listed, so it can be cleared.
  const own = (connections.data?.secrets ?? []).filter((secret) => secret.site.configured).sort((a, b) => OFFERED.indexOf(a.name) - OFFERED.indexOf(b.name));

  return (
    <div className="app-settings__sections">
      {hosted ? null : (
      <section className="app-settings__section" id="connections">
        <header className="app-settings__section-head">
          <h2 className="app-settings__section-title">Connections</h2>
          <p className="app-settings__section-text">
            Keys and a publishing author for this site alone, used instead of the shared ones from App settings: give a site its own when its client pays for their own use. Keys are kept on this computer only.
          </p>
        </header>
        <div className="app-settings__section-body">
          {connections.loading ? (
            <Skeleton height={80} />
          ) : connections.status === "error" && !connections.data ? (
            <ErrorState compact title="Couldn’t load this site’s connections" error={connections.error} onRetry={() => void connections.refetch()} />
          ) : connections.data ? (
            <>
              {own.length || connections.data.author.site ? (
                <ul className="sites-conns">
                  {own.map((secret) => (
                    <SecretRow key={secret.name} siteId={siteId} secret={secret} onChange={update} />
                  ))}
                  {connections.data.author.site ? <AuthorRow siteId={siteId} connections={connections.data} onChange={update} /> : null}
                </ul>
              ) : (
                <p className="sites-conn__text">This site uses the shared keys and author.</p>
              )}
              <OverridePicker siteId={siteId} offered={offered} connections={connections.data} onChange={update} />
            </>
          ) : null}
        </div>
      </section>
      )}
      <section className="app-settings__section" id="site-usage">
        <header className="app-settings__section-head">
          <h2 className="app-settings__section-title">Assistant use</h2>
          <p className="app-settings__section-text">
            {managed
              ? "What the assistant has used on this site, in Galley AI credits."
              : "What the assistant has cost on this site at list prices, whichever key paid for it."}
          </p>
        </header>
        <div className="app-settings__section-body">
          {usage.loading ? (
            <Skeleton height={80} />
          ) : usage.data && !usage.data.allTime.turns && !usage.data.allTime.images && !usage.data.allTime.cost ? (
            <p className="sites-conn__text">No assistant use yet.</p>
          ) : usage.data ? (
            <div className="sites-usage">
              <UsageLine label="30 days" totals={usage.data.last30} managed={managed} creditMillicents={creditMillicents} />
              <UsageLine label="7 days" totals={usage.data.last7} managed={managed} creditMillicents={creditMillicents} />
              <UsageLine label="All time" totals={usage.data.allTime} managed={managed} creditMillicents={creditMillicents} />
            </div>
          ) : (
            <ErrorState compact title="Couldn’t load this site’s use" error={usage.error} onRetry={() => void usage.refetch()} />
          )}
        </div>
      </section>
    </div>
  );
}
