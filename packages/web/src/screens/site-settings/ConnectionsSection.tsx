import { useState, type FormEvent, type ReactNode } from "react";
import { useIntl, type IntlShape } from "react-intl";
import type { SecretName, SiteConnections, SiteSecretConnection, UsageTotals } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { formatUsdAsCredits, useManagedAi } from "@/lib/credits";
import { money } from "@/lib/format";
import { message, type Descriptor } from "@/lib/intl";
import { useAccount } from "@/lib/may";
import { setQueryData, useQuery } from "@/lib/query";
import { useHostedInstall, useMeta } from "@/lib/stores/meta";
import { useSite } from "@/lib/stores/site";
import { notify } from "@/lib/stores/toasts";
import { Button, ErrorState, Field, Input, Select, Skeleton } from "@/ui";

/** A key's words. A company's name and a sample key's first characters are shown as they are, so they stay strings. */
interface KeyWords {
  /** Its name: a row in the list, a choice in the For this site menu. */
  title: Descriptor | string;
  /** What it is for, under its field. */
  what: Descriptor;
  placeholder: Descriptor | string;
  /** Its field's name, for screen readers. */
  field: Descriptor;
  /** The toast once it is saved. */
  saved: Descriptor;
}

const LABELS: Record<SecretName, KeyWords> = {
  anthropic: {
    // i18n: Site settings › Connections: the name of the key the assistant uses, as a list row and a choice in the For this site menu. Keep it short.
    title: message({ id: "nxbyx6fb", defaultMessage: "Assistant" }),
    // i18n: Site settings › Connections: hint under the field for this site's own assistant key. Anthropic is a company name.
    what: message({ id: "zkb5h4du", defaultMessage: "The Anthropic API key the assistant uses for this site." }),
    placeholder: /* i18n-ignore: the start of a sample key */ "sk-ant-…",
    // i18n: Site settings › Connections: screen reader name of the field for this site's own assistant key.
    field: message({ id: "ebj79w61", defaultMessage: "This site’s own assistant key" }),
    // i18n: Site settings › Connections: toast title after this site's own assistant key is saved.
    saved: message({ id: "obb79hly", defaultMessage: "Saved this site’s own assistant key" }),
  },
  openai: {
    // i18n: Site settings › Connections: the name of the OpenAI key used to make images, as a list row and a menu choice. OpenAI is a company name. Keep it short.
    title: message({ id: "nvbh4jsm", defaultMessage: "Images (OpenAI)" }),
    // i18n: Site settings › Connections: hint under the field for this site's own OpenAI key. OpenAI is a company name.
    what: message({ id: "h8vuzvvc", defaultMessage: "The OpenAI key image generation uses for this site." }),
    placeholder: /* i18n-ignore: the start of a sample key */ "sk-…",
    // i18n: Site settings › Connections: screen reader name of the field for this site's own OpenAI key, used to make images. OpenAI is a company name: write it as the company does, whatever the case of the English.
    field: message({ id: "oyrowlff", defaultMessage: "This site’s own images (openai) key" }),
    // i18n: Site settings › Connections: toast title after this site's own OpenAI key, used to make images, is saved. OpenAI is a company name: write it as the company does, whatever the case of the English.
    saved: message({ id: "pq2fnubu", defaultMessage: "Saved this site’s own images (openai) key" }),
  },
  google: {
    // i18n: Site settings › Connections: the name of the Google key used to make images, as a list row and a menu choice. Google is a company name. Keep it short.
    title: message({ id: "pea2cjiy", defaultMessage: "Images (Google)" }),
    // i18n: Site settings › Connections: hint under the field for this site's own Google AI key. Google is a company name.
    what: message({ id: "aswkh03m", defaultMessage: "The Google AI key image generation uses for this site." }),
    placeholder: /* i18n-ignore: the start of a sample key */ "AIza…",
    // i18n: Site settings › Connections: screen reader name of the field for this site's own Google key, used to make images. Google is a company name: write it as the company does, whatever the case of the English.
    field: message({ id: "vxx61tiw", defaultMessage: "This site’s own images (google) key" }),
    // i18n: Site settings › Connections: toast title after this site's own Google key, used to make images, is saved. Google is a company name: write it as the company does, whatever the case of the English.
    saved: message({ id: "uq1hk6wz", defaultMessage: "Saved this site’s own images (google) key" }),
  },
  search_data: {
    // i18n: Site settings › Connections: the name of the search data key, as a list row and a menu choice. Search data (rankings, keywords, AI citations) is a glossary term. Keep it short.
    title: message({ id: "sjtngi8m", defaultMessage: "Search data" }),
    // i18n: Site settings › Connections: hint under the field for this site's own search data key. “login:password” and “base64” are the two forms the key can be written in.
    what: message({ id: "pdcvzbkm", defaultMessage: "API key (login:password or base64) for rankings, keyword research, competitor gaps, backlinks, and AI citations." }),
    // i18n: Site settings › Connections: placeholder of the empty search data key field. “login:password” and “base64” are the two forms the key can be written in.
    placeholder: message({ id: "o97bkuxh", defaultMessage: "login:password or base64" }),
    // i18n: Site settings › Connections: screen reader name of the field for this site's own search data key. Search data is a glossary term.
    field: message({ id: "ebm5waa4", defaultMessage: "This site’s own search data key" }),
    // i18n: Site settings › Connections: toast title after this site's own search data key is saved. Search data is a glossary term.
    saved: message({ id: "finml3o3", defaultMessage: "Saved this site’s own search data key" }),
  },
  cloudflare: {
    title: /* i18n-ignore: a company's name */ "Cloudflare",
    // i18n: Site settings › Connections: hint under the field for this site's own Cloudflare key. Cloudflare is a company name and a host; putting a site online is publishing it there.
    what: message({ id: "l87mir9m", defaultMessage: "The Cloudflare access key used to put this site online." }),
    // i18n: Site settings › Connections: placeholder of the empty Cloudflare key field. Cloudflare is a company name.
    placeholder: message({ id: "ovf2en7d", defaultMessage: "Cloudflare API token" }),
    // i18n: Site settings › Connections: screen reader name of the field for this site's own Cloudflare key. Cloudflare is a company name: write it as the company does, whatever the case of the English.
    field: message({ id: "hd15bic1", defaultMessage: "This site’s own cloudflare key" }),
    // i18n: Site settings › Connections: toast title after this site's own Cloudflare key is saved. Cloudflare is a company name: write it as the company does, whatever the case of the English.
    saved: message({ id: "lw1ckzcy", defaultMessage: "Saved this site’s own cloudflare key" }),
  },
  vercel: {
    title: /* i18n-ignore: a company's name */ "Vercel",
    // i18n: Site settings › Connections: hint under the field for this site's own Vercel key. Vercel is a company name and a host; putting a site online is publishing it there.
    what: message({ id: "flpjs664", defaultMessage: "The Vercel access key used to put this site online." }),
    // i18n: Site settings › Connections: placeholder of the empty Vercel key field. Vercel is a company name.
    placeholder: message({ id: "yfao93g7", defaultMessage: "Vercel access token" }),
    // i18n: Site settings › Connections: screen reader name of the field for this site's own Vercel key. Vercel is a company name: write it as the company does, whatever the case of the English.
    field: message({ id: "krbpl0e6", defaultMessage: "This site’s own vercel key" }),
    // i18n: Site settings › Connections: toast title after this site's own Vercel key is saved. Vercel is a company name: write it as the company does, whatever the case of the English.
    saved: message({ id: "ofbdn350", defaultMessage: "Saved this site’s own vercel key" }),
  },
  fly: {
    title: /* i18n-ignore: a company's name */ "Fly.io",
    // i18n: Site settings › Connections: hint under the field for this site's own Fly.io key. Fly.io is a company name.
    what: message({ id: "tn32io9e", defaultMessage: "A Fly.io access key." }),
    placeholder: /* i18n-ignore: the start of a sample key */ "FlyV1 …",
    // i18n: Site settings › Connections: screen reader name of the field for this site's own Fly.io key. Fly.io is a company name: write it as the company does, whatever the case of the English.
    field: message({ id: "d3wyt375", defaultMessage: "This site’s own fly.io key" }),
    // i18n: Site settings › Connections: toast title after this site's own Fly.io key is saved. Fly.io is a company name: write it as the company does, whatever the case of the English.
    saved: message({ id: "szip8k6e", defaultMessage: "Saved this site’s own fly.io key" }),
  },
  gcp: {
    title: /* i18n-ignore: a company's product name */ "Google Cloud",
    // i18n: Site settings › Connections: hint under the field for this site's own Google Cloud key file. Google Cloud is a product name.
    what: message({ id: "mds59zqu", defaultMessage: "A Google Cloud key file." }),
    placeholder: "{ … }",
    // i18n: Site settings › Connections: screen reader name of the field for this site's own Google Cloud key. Google Cloud is a product name: write it as the product does, whatever the case of the English.
    field: message({ id: "lto7jdc7", defaultMessage: "This site’s own google cloud key" }),
    // i18n: Site settings › Connections: toast title after this site's own Google Cloud key is saved. Google Cloud is a product name: write it as the product does, whatever the case of the English.
    saved: message({ id: "jeammfat", defaultMessage: "Saved this site’s own google cloud key" }),
  },
};

/** A key's name or placeholder in the language shown: words are formatted, a name or sample stays as it is. */
function say(intl: IntlShape, text: Descriptor | string): string {
  return typeof text === "string" ? text : intl.formatMessage(text);
}

/** The keys a site may have its own of, in the order they're offered. Fly.io and Google Cloud keys host the editor itself and are never read for one site. */
const OFFERED: readonly SecretName[] = ["anthropic", "openai", "google", "search_data", "cloudflare", "vercel"];

const connectionsKey = (siteId: string) => ["site", siteId, "connections"] as const;
const usageKey = (siteId: string) => ["site", siteId, "usage"] as const;

function inUseText(secret: SiteSecretConnection, intl: IntlShape): string {
  const hint = secret.hint ?? "…";
  switch (secret.inUse) {
    case "site":
      // i18n: Site settings › Connections: under a key's name, the key this site uses is its own. {hint} is the key's last four characters (or “…”).
      return intl.formatMessage({ id: "twcjmkmb", defaultMessage: "This site’s own key, ending {hint}" }, { hint });
    case "env":
      /* i18n: Site settings › Connections: the key this site uses now is the one every site shares, set where the app was
         started (its environment variables). {hint} is the key's last four characters (or “…”). */
      return intl.formatMessage({ id: "ajl8a7d4", defaultMessage: "Now: the shared key from the environment, ending {hint}" }, { hint });
    case "shared":
      // i18n: Site settings › Connections: the key this site uses now is the one every site shares (set in App settings). {hint} is the key's last four characters (or “…”).
      return intl.formatMessage({ id: "kv6hr44r", defaultMessage: "Now: the shared key, ending {hint}" }, { hint });
    default:
      // i18n: Site settings › Connections: no key of this kind is set, neither for this site nor in App settings.
      return intl.formatMessage({ id: "i4hlhkbk", defaultMessage: "Now: none, here or in App settings" });
  }
}

/** This site's own key: typed in, sent, never shown again. */
function KeyForm({ siteId, name, onChange, onDone }: { siteId: string; name: SecretName; onChange: (next: SiteConnections) => void; onDone: () => void }) {
  const intl = useIntl();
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
      notify({ tone: "success", title: intl.formatMessage(label.saved) });
      onDone();
    } catch (caught) {
      setError(errorShape(caught).message);
      setBusy(false);
    }
  };

  return (
    <form className="sites-conn__form" onSubmit={(event) => void submit(event)}>
      <Field label={intl.formatMessage(label.field)} hideLabel error={error ?? undefined} hint={intl.formatMessage(label.what)}>
        <Input type="password" mono size="sm" autoComplete="off" spellCheck={false} value={value} placeholder={say(intl, label.placeholder)} onChange={(event) => setValue(event.target.value)} autoFocus />
      </Field>
      <Button
        type="submit"
        size="sm"
        variant="secondary"
        disabled={!value.trim()}
        busy={busy}
        // i18n: Site settings › Connections: the Save key button while the key is being saved.
        busyLabel={intl.formatMessage({ id: "ep3itmvl", defaultMessage: "Saving" })}
      >
        {/* i18n: Site settings › Connections: button that saves the key typed for this site. Keep it short. */ intl.formatMessage({ id: "s8hfqruh", defaultMessage: "Save key" })}
      </Button>
      <Button type="button" size="sm" variant="quiet" onClick={onDone}>
        {/* i18n: Site settings › Connections: button that closes the form without changing anything. Keep it short. */ intl.formatMessage({ id: "zytpdxtp", defaultMessage: "Keep as it is" })}
      </Button>
    </form>
  );
}

/** This site's own publishing author. `forAccounts`: also the author of what signed-in people publish. */
function AuthorForm({ siteId, initial, forAccounts, onChange, onDone }: { siteId: string; initial: { name: string; email: string } | null; forAccounts?: boolean; onChange: (next: SiteConnections) => void; onDone: () => void }) {
  const intl = useIntl();
  const [name, setName] = useState(initial?.name ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onChange(await api("PUT /api/sites/:siteId/author", { params: { siteId }, body: { author: { name: name.trim(), email: email.trim(), ...(forAccounts ? { forAccounts } : {}) } } }));
      notify({
        tone: "success",
        // i18n: Site settings › Connections: toast title after this site's own publishing author is saved. Version is a glossary term.
        title: intl.formatMessage({ id: "qnmd4rs5", defaultMessage: "Versions of this site will be recorded under that name" }),
      });
      onDone();
    } catch (caught) {
      setError(errorShape(caught).message);
      setBusy(false);
    }
  };

  return (
    <form className="sites-conn__form sites-conn__form--author" onSubmit={(event) => void submit(event)}>
      <Field label={/* i18n: Site settings › Connections: field for the name versions of this site are published under. */ intl.formatMessage({ id: "b7cy8ox4", defaultMessage: "Name" })}>
        <Input size="sm" value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" autoFocus />
      </Field>
      <Field label={/* i18n: Site settings › Connections: field for the e-mail address versions of this site are published under. */ intl.formatMessage({ id: "twlpo7vh", defaultMessage: "Email" })}>
        <Input size="sm" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
      </Field>
      <Button
        type="submit"
        size="sm"
        variant="secondary"
        disabled={!name.trim() || !email.trim()}
        busy={busy}
        // i18n: Site settings › Connections: the Save author button while the author is being saved.
        busyLabel={intl.formatMessage({ id: "hcbe86eo", defaultMessage: "Saving" })}
      >
        {/* i18n: Site settings › Connections: button that saves the name and e-mail this site publishes under. Keep it short. */ intl.formatMessage({ id: "xmuexoq4", defaultMessage: "Save author" })}
      </Button>
      <Button type="button" size="sm" variant="quiet" onClick={onDone}>
        {/* i18n: Site settings › Connections: button that closes the form without changing anything. Keep it short. */ intl.formatMessage({ id: "ykampwgy", defaultMessage: "Keep as it is" })}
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
  const intl = useIntl();
  const [editing, setEditing] = useState(false);
  const { busy, error, clear } = useClear(onChange);

  return (
    <li className="sites-conn">
      <span className="sites-conn__title">{say(intl, LABELS[secret.name].title)}</span>
      <p className="sites-conn__text">{inUseText(secret, intl)}</p>
      {editing ? (
        <KeyForm siteId={siteId} name={secret.name} onChange={onChange} onDone={() => setEditing(false)} />
      ) : (
        <div className="sites-conn__actions">
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            {/* i18n: Site settings › Connections: button that opens a field to type a new key for this site. */ intl.formatMessage({ id: "itnas4ej", defaultMessage: "Replace this site’s key…" })}
          </Button>
          <Button
            size="sm"
            variant="quiet"
            busy={busy}
            // i18n: Site settings › Connections: the Use the shared key button while this site's own key is being removed.
            busyLabel={intl.formatMessage({ id: "awg99mav", defaultMessage: "Clearing" })}
            onClick={() =>
              void clear(
                () => api("PUT /api/sites/:siteId/secrets/:name", { params: { siteId, name: secret.name }, body: { value: null } }),
                // i18n: Site settings › Connections: toast title after this site's own key is removed, so it uses the key every site shares.
                intl.formatMessage({ id: "o0e4ot6h", defaultMessage: "This site uses the shared key again" }),
              )
            }
          >
            {/* i18n: Site settings › Connections: button that removes this site's own key, so it uses the key every site shares (set in App settings). */ intl.formatMessage({ id: "bjwz0ccm", defaultMessage: "Use the shared key" })}
          </Button>
          {error ? <span className="g-error-text">{error}</span> : null}
        </div>
      )}
    </li>
  );
}

/**
 * On a hosted install with accounts: one author for every version, instead of
 * each person's own name and e-mail. Saving an author turns it on.
 */
function EveryoneAuthor({ siteId }: { siteId: string }) {
  const intl = useIntl();
  const connections = useQuery(connectionsKey(siteId), () => api("GET /api/sites/:siteId/connections", { params: { siteId } }));
  const update = (next: SiteConnections) => {
    setQueryData(connectionsKey(siteId), next);
    // The Publish dialog says who the next version is recorded as.
    void useSite.getState().refresh();
  };
  const [editing, setEditing] = useState(false);
  const { busy, error, clear } = useClear(update);
  const author = connections.data?.author;
  const everyone = author?.site?.forAccounts ? author.site : null;

  return (
    <section className="app-settings__section" id="connections">
      <header className="app-settings__section-head">
        <h2 className="app-section__title">
          {/* i18n: Site settings section heading on a server install: the name and e-mail this site's versions are recorded under. */ intl.formatMessage({ id: "femb6226", defaultMessage: "Publishing author" })}
        </h2>
        <p className="app-settings__section-text">
          {/* i18n: Under the Publishing author heading in Site settings, on a server install where people sign in. The host is the service that puts the site online. Version history is a screen name; version is a glossary term. */ intl.formatMessage({
            id: "aq17hbpg",
            defaultMessage:
              "Each version is recorded with the name and email of the person who published it. Some hosts only put a version online when its author has an account with them. For those, record every version under one author they know. Version history still shows who published.",
          })}
        </p>
      </header>
      <div className="app-settings__section-body">
        {connections.loading ? (
          <Skeleton height={80} />
        ) : connections.status === "error" && !connections.data ? (
          <ErrorState
            compact
            // i18n: Error title in Site settings › Publishing author, on a server install, when the setting can't be loaded.
            title={intl.formatMessage({ id: "deyit7jc", defaultMessage: "Couldn’t load the publishing author" })}
            error={connections.error}
            onRetry={() => void connections.refetch()}
          />
        ) : author ? (
          <div className="sites-conn">
            <p className="sites-conn__text">
              {everyone
                ? intl.formatMessage(
                    /* i18n: Site settings › Publishing author, on a server install: one author is used for everyone's versions. {name} is
                       that author's name, in bold; {email} their e-mail address, in code type between angle brackets. */
                    { id: "j02y3q6f", defaultMessage: "Every version is recorded as <strong>{name}</strong><mono> '<'{email}></mono>." },
                    { name: everyone.name, email: everyone.email, strong: (chunks: ReactNode[]) => <strong>{chunks}</strong>, mono: (chunks: ReactNode[]) => <span className="g-mono">{chunks}</span> },
                  )
                : /* i18n: Site settings › Publishing author, on a server install: the usual setting, where each person's versions carry their own name. */ intl.formatMessage({
                    id: "p9rem1n5",
                    defaultMessage: "Now: each person’s own name and email",
                  })}
            </p>
            {editing ? (
              <AuthorForm siteId={siteId} initial={{ name: author.name, email: author.email }} forAccounts onChange={update} onDone={() => setEditing(false)} />
            ) : (
              <div className="sites-conn__actions">
                <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                  {everyone
                    ? /* i18n: Site settings › Publishing author: button that opens fields to change the one author used for every version. */ intl.formatMessage({ id: "jjb10x5m", defaultMessage: "Change the author…" })
                    : /* i18n: Site settings › Publishing author: button that opens fields for one name and e-mail to record every version under. */ intl.formatMessage({ id: "v0rvqucx", defaultMessage: "Use one author for every version…" })}
                </Button>
                {everyone ? (
                  <Button
                    size="sm"
                    variant="quiet"
                    busy={busy}
                    // i18n: Site settings › Publishing author: the Use each person’s own name button while the one author is being removed.
                    busyLabel={intl.formatMessage({ id: "ve1nxv5l", defaultMessage: "Clearing" })}
                    onClick={() =>
                      void clear(
                        () => api("PUT /api/sites/:siteId/author", { params: { siteId }, body: { author: null } }),
                        // i18n: Site settings › Publishing author: toast title after the one author for every version is removed.
                        intl.formatMessage({ id: "ilb5clf4", defaultMessage: "Versions are recorded under each person’s own name again" }),
                      )
                    }
                  >
                    {/* i18n: Site settings › Publishing author: button that removes the one author, so each person's versions carry their own name again. */ intl.formatMessage({ id: "m9nz6ai0", defaultMessage: "Use each person’s own name" })}
                  </Button>
                ) : null}
                {error ? <span className="g-error-text">{error}</span> : null}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** The publishing author this site has of its own. */
function AuthorRow({ siteId, connections, onChange }: { siteId: string; connections: SiteConnections; onChange: (next: SiteConnections) => void }) {
  const intl = useIntl();
  const [editing, setEditing] = useState(false);
  const { busy, error, clear } = useClear(onChange);
  const { name, email } = connections.author;
  const parts = { name, email, strong: (chunks: ReactNode[]) => <strong>{chunks}</strong>, mono: (chunks: ReactNode[]) => <span className="g-mono">{chunks}</span> };

  return (
    <li className="sites-conn">
      <span className="sites-conn__title">{/* i18n: Site settings › Connections: the name and e-mail this site's versions are published under, as a list row. Keep it short. */ intl.formatMessage({ id: "i56uetu1", defaultMessage: "Publishing author" })}</span>
      <p className="sites-conn__text">
        {name
          ? email
            ? intl.formatMessage(
                /* i18n: Site settings › Connections: who this site's versions are published as. {name} is a person's name, in bold; {email}
                   their e-mail address, in code type between angle brackets. Version is a glossary term. */
                { id: "apm0673j", defaultMessage: "Each version published from this site is recorded as <strong>{name}</strong><mono> '<'{email}></mono>." },
                parts,
              )
            : intl.formatMessage(
                // i18n: Site settings › Connections: who this site's versions are published as. {name} is a person's name, in bold. Version is a glossary term.
                { id: "df2429ey", defaultMessage: "Each version published from this site is recorded as <strong>{name}</strong>." },
                parts,
              )
          : email
            ? intl.formatMessage(
                /* i18n: Site settings › Connections: this site's versions are published under the name set on the computer itself (its git
                   settings). {email} is an e-mail address, in code type between angle brackets. Version is a glossary term. */
                { id: "k1bmc4zm", defaultMessage: "Each version published from this site is recorded as the computer’s own name<mono> '<'{email}></mono>." },
                parts,
              )
            : /* i18n: Site settings › Connections: this site's versions are published under the name set on the computer itself (its git settings). Version is a glossary term. */ intl.formatMessage(
                { id: "pxee2jtw", defaultMessage: "Each version published from this site is recorded as the computer’s own name." },
              )}
      </p>
      {editing ? (
        <AuthorForm siteId={siteId} initial={connections.author.site ?? null} onChange={onChange} onDone={() => setEditing(false)} />
      ) : (
        <div className="sites-conn__actions">
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            {/* i18n: Site settings › Connections: button that opens fields to change the name and e-mail this site publishes under. */ intl.formatMessage({ id: "lnlaae6a", defaultMessage: "Change this site’s author…" })}
          </Button>
          <Button
            size="sm"
            variant="quiet"
            busy={busy}
            // i18n: Site settings › Connections: the Use the shared author button while this site's own author is being removed.
            busyLabel={intl.formatMessage({ id: "zv8xlbnz", defaultMessage: "Clearing" })}
            onClick={() =>
              void clear(
                () => api("PUT /api/sites/:siteId/author", { params: { siteId }, body: { author: null } }),
                // i18n: Site settings › Connections: toast title after this site's own publishing author is removed, so it uses the one every site shares.
                intl.formatMessage({ id: "ptitetz0", defaultMessage: "This site uses the shared author again" }),
              )
            }
          >
            {/* i18n: Site settings › Connections: button that removes this site's own publishing author, so it uses the one every site shares (set in App settings). */ intl.formatMessage({ id: "vp6dfejn", defaultMessage: "Use the shared author" })}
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
  const intl = useIntl();
  const [choice, setChoice] = useState<string | null>(null);
  const options = [
    ...offered.filter((secret) => !secret.site.configured).map((secret) => ({ value: secret.name as string, label: say(intl, LABELS[secret.name].title) })),
    ...(connections.author.site
      ? []
      : [
          {
            value: AUTHOR,
            // i18n: Site settings › Connections: choice in the For this site menu: the name and e-mail this site's versions are published under. Keep it short.
            label: intl.formatMessage({ id: "vspdoj64", defaultMessage: "Publishing author" }),
          },
        ]),
  ];
  const chosen = options.some((option) => option.value === choice) ? choice : null;
  const secret = offered.find((item) => item.name === chosen);
  if (!options.length) return null;
  if (!chosen) {
    return (
      <div className="sites-conn__actions">
        <Button size="sm" variant="secondary" onClick={() => setChoice(options[0]!.value)}>
          {/* i18n: Site settings › Connections: button that opens a menu to give this site a key or publishing author of its own. */ intl.formatMessage({ id: "m2gmxyvu", defaultMessage: "Use a different key for this site…" })}
        </Button>
      </div>
    );
  }
  return (
    <div className="sites-conn">
      <Field label={/* i18n: Site settings › Connections: menu of the keys (and the publishing author) this site can have its own of. */ intl.formatMessage({ id: "yu4dgpoj", defaultMessage: "For this site" })}>
        <Select value={chosen} onChange={setChoice} options={options} />
      </Field>
      <p className="sites-conn__text">
        {secret
          ? inUseText(secret, intl)
          : connections.author.name
            ? intl.formatMessage(
                // i18n: Site settings › Connections: the publishing author this site uses now is the one every site shares. {name} is that person's name.
                { id: "m8z7f8on", defaultMessage: "Now: {name}, the shared author" },
                { name: connections.author.name },
              )
            : /* i18n: Site settings › Connections: this site's versions are published now under the name set on the computer itself (its git settings). */ intl.formatMessage(
                { id: "auxz3vmd", defaultMessage: "Now: the computer’s own name" },
              )}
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
  const intl = useIntl();
  return (
    <div className="sites-usage__cell">
      <span className="g-eyebrow">{label}</span>
      <span className="sites-usage__cost">{managed ? formatUsdAsCredits(totals.cost, creditMillicents) : money(totals.cost)}</span>
      <span className="g-hint">
        {intl.formatMessage(
          // i18n: Site settings › Assistant use: how many requests were made of the assistant in the period above it. Keep it short.
          { id: "bdw4yci5", defaultMessage: "{count, plural, one {# request} other {# requests}}" },
          { count: totals.turns },
        )}
        {totals.images
          ? ` · ${intl.formatMessage(
              // i18n: Site settings › Assistant use: how many images were made in the period, after the count of requests. Keep it short.
              { id: "p33j7yi2", defaultMessage: "{count, plural, one {# image} other {# images}}" },
              { count: totals.images },
            )}`
          : ""}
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
  const intl = useIntl();
  // A hosted install has one site: its keys and author are the editor's own
  // (App settings, the Install page), so there is no shared one to override.
  // Except that people who sign in publish under their own names, which an owner may turn into one author for everyone.
  const hosted = useHostedInstall();
  const account = useAccount();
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
      {hosted ? (account ? <EveryoneAuthor siteId={siteId} /> : null) : (
      <section className="app-settings__section" id="connections">
        <header className="app-settings__section-head">
          <h2 className="app-section__title">
            {/* i18n: Site settings section heading: keys and a publishing author this site has of its own. */ intl.formatMessage({ id: "x52cc2zr", defaultMessage: "Connections" })}
          </h2>
          <p className="app-settings__section-text">
            {/* i18n: Under the Connections heading in Site settings. App settings is a screen name. */ intl.formatMessage({
              id: "ttl5vvyw",
              defaultMessage: "Keys and a publishing author for this site alone, used instead of the shared ones in App settings. Keys are kept on this computer only.",
            })}
          </p>
        </header>
        <div className="app-settings__section-body">
          {connections.loading ? (
            <Skeleton height={80} />
          ) : connections.status === "error" && !connections.data ? (
            <ErrorState
              compact
              // i18n: Error title in Site settings › Connections when the site's keys and author can't be loaded.
              title={intl.formatMessage({ id: "p1j5ruhv", defaultMessage: "Couldn’t load this site’s connections" })}
              error={connections.error}
              onRetry={() => void connections.refetch()}
            />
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
                <p className="sites-conn__text">
                  {/* i18n: Site settings › Connections, when this site has no key or publishing author of its own. */ intl.formatMessage({ id: "cqr5xkiz", defaultMessage: "This site uses the shared keys and author." })}
                </p>
              )}
              <OverridePicker siteId={siteId} offered={offered} connections={connections.data} onChange={update} />
            </>
          ) : null}
        </div>
      </section>
      )}
      <section className="app-settings__section" id="site-usage">
        <header className="app-settings__section-head">
          <h2 className="app-section__title">
            {/* i18n: Site settings section heading: what the assistant has used or cost on this site. */ intl.formatMessage({ id: "mfbq5u49", defaultMessage: "Assistant use" })}
          </h2>
          <p className="app-settings__section-text">
            {managed
              ? /* i18n: Under the Assistant use heading in Site settings, when AI is paid for with credits. Galley AI credits is a product name: keep “Galley”. */ intl.formatMessage({
                  id: "fkwpmji0",
                  defaultMessage: "What the assistant has used on this site, in Galley AI credits.",
                })
              : /* i18n: Under the Assistant use heading in Site settings, when people use their own AI keys. List prices are the AI services' published prices. */ intl.formatMessage({
                  id: "iux8k7qh",
                  defaultMessage: "What the assistant has cost on this site at list prices, whichever key paid for it.",
                })}
          </p>
        </header>
        <div className="app-settings__section-body">
          {usage.loading ? (
            <Skeleton height={80} />
          ) : usage.data && !usage.data.allTime.turns && !usage.data.allTime.images && !usage.data.allTime.cost ? (
            <p className="sites-conn__text">{/* i18n: Site settings › Assistant use, before the assistant has been used on this site. */ intl.formatMessage({ id: "xngqgvgv", defaultMessage: "No assistant use yet." })}</p>
          ) : usage.data ? (
            <div className="sites-usage">
              <UsageLine
                // i18n: Site settings › Assistant use: label over what was used in the last 30 days. Keep it short.
                label={intl.formatMessage({ id: "pjkmdtsa", defaultMessage: "30 days" })}
                totals={usage.data.last30}
                managed={managed}
                creditMillicents={creditMillicents}
              />
              <UsageLine
                // i18n: Site settings › Assistant use: label over what was used in the last 7 days. Keep it short.
                label={intl.formatMessage({ id: "hj79uxjy", defaultMessage: "7 days" })}
                totals={usage.data.last7}
                managed={managed}
                creditMillicents={creditMillicents}
              />
              <UsageLine
                // i18n: Site settings › Assistant use: label over everything used so far. Keep it short.
                label={intl.formatMessage({ id: "qoh3hofk", defaultMessage: "All time" })}
                totals={usage.data.allTime}
                managed={managed}
                creditMillicents={creditMillicents}
              />
            </div>
          ) : (
            <ErrorState
              compact
              // i18n: Error title in Site settings › Assistant use when what the assistant used on this site can't be loaded.
              title={intl.formatMessage({ id: "y18n3v86", defaultMessage: "Couldn’t load this site’s use" })}
              error={usage.error}
              onRetry={() => void usage.refetch()}
            />
          )}
        </div>
      </section>
    </div>
  );
}
