/**
 * Where the redirects take effect, for this site's host: the file the host
 * reads (kept in step by the app, with a link to see it), how full it is
 * against the host's documented limits, a file edited by hand (shown, never
 * overwritten without asking), and for hosts the app can't write for, the
 * downloads. When the host isn't known yet, the one question: where is this
 * site hosted?
 */
import { useId, useState, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { CloudflareRecord, RedirectHostId, RedirectsOverview } from "@galley/core/redirects-info";
import { HOST_INFO } from "@galley/core/redirects-info";
import { api, errorShape, rawFileUrl } from "@/lib/api";
import { relativeTime } from "@/lib/format";
import { message, type Descriptor } from "@/lib/intl";
import { notify } from "@/lib/stores/toasts";
import { Badge, Button, ConfirmDialog, Dialog, Icon, ProofMark, buttonClass, cx } from "@/ui";
import { chooseHost, exportUrl, setOverview } from "./data";
import { hostLine, share } from "./words";
import { useMay, useMayBuild, useMaySiteSettings } from "@/lib/may";

/* i18n: Redirects: where the host would be chosen, for someone whose role doesn't include the site's settings
   (the choice is saved there). Owner is a role; “this editor” is this app, not the Editor role. */
export const HOST_BY_OTHERS = message({ id: "jdqtzuzp", defaultMessage: "An owner of this editor chooses where the site is hosted." });
/* i18n: Redirects: in place of the Remove it button for a host's redirect file the site no longer needs, for a
   Contributor (whose role doesn't include the site's code). Editor and owner are roles. */
export const LEFTOVER_BY_OTHERS = message({ id: "rq4ltcjm", defaultMessage: "An editor or owner can remove it." });

// The rule lib/format's saidAsDate (#151) has; use that once it lands.
function saidAsDate(value: string | number | Date): boolean {
  const diff = Date.now() - new Date(value).getTime();
  return diff < 0 || diff >= 7 * 86_400_000;
}

const HOSTS: Array<{ id: RedirectHostId; blurb: Descriptor }> = [
  { id: "cloudflare", blurb: /* i18n: Redirects, Where is this site hosted?: under Cloudflare. _redirects is a file name. */ message({ id: "g7rsd4mh", defaultMessage: "A _redirects file travels with the site." }) },
  { id: "netlify", blurb: /* i18n: Redirects, Where is this site hosted?: under Netlify. _redirects is a file name. */ message({ id: "ssrlew30", defaultMessage: "A _redirects file travels with the site." }) },
  { id: "vercel", blurb: /* i18n: Redirects, Where is this site hosted?: under Vercel. vercel.json is a file name. */ message({ id: "ewhkd93v", defaultMessage: "The redirects go in vercel.json." }) },
  { id: "other", blurb: /* i18n: Redirects, Where is this site hosted?: under Another host, for which the redirects are downloaded. */ message({ id: "wn6wug2t", defaultMessage: "Download them in the host’s format." }) },
];

const EXPORTS: Array<{ format: "csv" | "redirects-file" | "vercel-json" | "cloudflare-csv" | "nginx" | "apache"; label: Descriptor | string }> = [
  { format: "csv", label: /* i18n: Redirects: a download button for a host this app can't write for: the list as a spreadsheet. CSV is a file format. Short. */ message({ id: "ae0a9ftk", defaultMessage: "Spreadsheet (CSV)" }) },
  { format: "redirects-file", label: /* i18n: Redirects: a download button: the list as a _redirects file (a file name: keep it as it is). Short. */ message({ id: "s9lc4gxa", defaultMessage: "_redirects file" }) },
  // i18n-ignore: a product name
  { format: "vercel-json", label: "Vercel" },
  { format: "cloudflare-csv", label: /* i18n: Redirects: a download button: the list in the format Cloudflare imports. Short. */ message({ id: "g158j2sp", defaultMessage: "Cloudflare list" }) },
  // i18n-ignore: a product name
  { format: "nginx", label: "nginx" },
  // i18n-ignore: a product name and its file name
  { format: "apache", label: "Apache (.htaccess)" },
];

const code = (chunks: ReactNode) => <span className="g-mono">{chunks}</span>;

export function HostChooser({ siteId, overview, detected, onDone }: { siteId: string; overview: RedirectsOverview; detected: RedirectHostId | null; onDone?: () => void }) {
  const intl = useIntl();
  const suggested = overview.host.suggestion?.id ?? null;
  const current = overview.host.id ?? detected;
  const [busy, setBusy] = useState<RedirectHostId | null>(null);
  // A named group with a heading, not a fieldset and legend: some browsers size a legend
  // to its longest word inside a narrow panel, which broke the question one word per line.
  const titleId = useId();

  return (
    <div className="redir-hosts" role="group" aria-labelledby={titleId}>
      <h2 id={titleId} className="app-section__title">
        {/* i18n: Redirects: heading of the choice of the site's host (Cloudflare, Netlify, Vercel, another). */ intl.formatMessage({ id: "gfi2iulm", defaultMessage: "Where is this site hosted?" })}
      </h2>
      {overview.host.suggestion ? (
        <p className="g-hint">{overview.host.suggestion.reason}</p>
      ) : (
        <p className="g-hint">{/* i18n: Redirects: under “Where is this site hosted?” */ intl.formatMessage({ id: "q8e64qht", defaultMessage: "Redirects take effect through the host’s own file. Choose once; it’s saved with the site." })}</p>
      )}
      <div className="redir-hosts__options">
        {HOSTS.map((host) => (
          <button
            key={host.id}
            type="button"
            className={cx("redir-host", suggested === host.id && "redir-host--suggested", current === host.id && "redir-host--on")}
            aria-pressed={current === host.id}
            disabled={busy !== null}
            onClick={() => {
              setBusy(host.id);
              void chooseHost(siteId, host.id).finally(() => {
                setBusy(null);
                onDone?.();
              });
            }}
          >
            <span className="redir-host__name">
              {HOST_INFO[host.id].name}
              {suggested === host.id ? (
                <Badge tone="accent" mark={null}>
                  {/* i18n: Redirects: badge on the host the site's own files point to (a netlify.toml, a vercel.json). Short. */ intl.formatMessage({ id: "qbu179ns", defaultMessage: "Looks like it" })}
                </Badge>
              ) : null}
            </span>
            <span className="redir-host__blurb">{intl.formatMessage(host.blurb)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const intl = useIntl();
  const part = share(used, limit);

  return (
    <div className={cx("redir-meter", part !== null && part >= 1 && used > (limit ?? 0) && "redir-meter--over")}>
      <span className="redir-meter__label">
        {label}
        <span className="g-faint">
          {" "}
          {limit !== null
            ? /* i18n: Redirects: beside a meter of how full the host's file is (Exact addresses, Wildcards, Redirects). {used} of the {limit} the host takes. */ intl.formatMessage(
                { id: "mc19erj2", defaultMessage: "{used, number} of {limit, number}" },
                { used, limit },
              )
            : intl.formatNumber(used)}
        </span>
      </span>
      {part !== null ? (
        <span className="redir-meter__bar" aria-hidden="true">
          <span style={{ inlineSize: `${Math.max(part * 100, used ? 2 : 0)}%` }} />
        </span>
      ) : null}
    </div>
  );
}

function DerivedState({ siteId, overview, onImport }: { siteId: string; overview: RedirectsOverview; onImport: (path: string) => void }) {
  const intl = useIntl();
  const derived = overview.derived!;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const replace = async () => {
    setBusy(true);
    try {
      setOverview(siteId, await api("POST /api/sites/:siteId/redirects/derived/replace", { params: { siteId } }));
      setOpen(false);
      notify({
        tone: "success",
        // i18n: Redirects: toast title after the host's file was rewritten from the list.
        title: intl.formatMessage({ id: "uqdun8dl", defaultMessage: "Replaced from the list" }),
        // i18n: Redirects: toast body after the host's file was rewritten. Proof is the screen of changes waiting to be published.
        body: intl.formatMessage({ id: "tr1kwak3", defaultMessage: "The change is waiting in Proof." }),
      });
    } catch (error) {
      const shape = errorShape(error);

      notify({
        tone: "danger",
        // i18n: Redirects: toast title when rewriting the host's file from the list failed. The server's reason follows.
        title: intl.formatMessage({ id: "ky7eb3zr", defaultMessage: "Couldn’t replace the file" }),
        body: shape.message,
        detail: shape.detail,
      });
    } finally {
      setBusy(false);
    }
  };
  const words: Record<typeof derived.state, { tone: "success" | "warning" | "neutral"; text: string }> = {
    "in-step": { tone: "success", text: /* i18n: Redirects: the state of the host's redirect file: it has exactly the list's redirects. */ intl.formatMessage({ id: "ffcr28st", defaultMessage: "In step with the list" }) },
    stale: { tone: "warning", text: /* i18n: Redirects: the state of the host's redirect file: the list changed without the file following. */ intl.formatMessage({ id: "vk9ayz5m", defaultMessage: "Behind the list — changed outside the app" }) },
    "hand-edited": { tone: "warning", text: /* i18n: Redirects: the state of the host's redirect file: someone edited it by hand since the app wrote it. */ intl.formatMessage({ id: "j0lccof0", defaultMessage: "Changed by hand" }) },
    foreign: { tone: "warning", text: /* i18n: Redirects: the state of the host's redirect file: the site had it before this app, which left it as it is. */ intl.formatMessage({ id: "t37rv5dy", defaultMessage: "The site’s own file" }) },
    missing: { tone: "neutral", text: /* i18n: Redirects: the state of the host's redirect file before there are redirects: it doesn't exist yet. */ intl.formatMessage({ id: "ml8hcgkk", defaultMessage: "Written when the first redirect is added" }) },
  };
  const word = words[derived.state];

  return (
    <div className="redir-derived">
      <p className="redir-derived__file">
        <span className="g-mono">{derived.path}</span>
        {derived.state !== "missing" ? (
          <a className="app-link-button" href={rawFileUrl(siteId, derived.path)} target="_blank" rel="noopener noreferrer">
            {/* i18n: Redirects: link that opens the host's redirect file in a new tab. Short. */ intl.formatMessage({ id: "td02z3ci", defaultMessage: "View it" })} <Icon name="external" />
          </a>
        ) : null}
      </p>
      <p className={`redir-derived__state redir-derived__state--${word.tone}`}>
        <ProofMark kind={word.tone === "success" ? "reg" : word.tone === "warning" ? "bang" : "stet"} /> {word.text}
      </p>
      {derived.state === "stale" ? (
        <Button
          size="sm"
          variant="secondary"
          busy={busy}
          // i18n: Redirects: the Bring it up to date button while it rewrites the host's file. Short.
          busyLabel={intl.formatMessage({ id: "a80d8tyk", defaultMessage: "Updating…" })}
          onClick={() => void replace()}
        >
          {/* i18n: Redirects: button that rewrites the host's redirect file from the list. */ intl.formatMessage({ id: "lx5i3rgg", defaultMessage: "Bring it up to date" })}
        </Button>
      ) : null}
      {derived.state === "hand-edited" || derived.state === "foreign" ? (
        <>
          <p className="g-hint">
            {derived.state === "foreign"
              ? /* i18n: Redirects: under a host's redirect file the site had before this app. */ intl.formatMessage({ id: "xz35bzu8", defaultMessage: "The site already had this file, so it was left as it is. The list isn’t in it yet." })
              : /* i18n: Redirects: under a host's redirect file someone edited by hand. */ intl.formatMessage({ id: "v562wy9y", defaultMessage: "Someone edited this file by hand since the app wrote it, so it wasn’t replaced." })}
          </p>
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            {/* i18n: Redirects: button that opens the host's redirect file beside what the list would make it. */ intl.formatMessage({ id: "ucm0heq1", defaultMessage: "Review the difference…" })}
          </Button>
          <Dialog
            open={open}
            onClose={() => setOpen(false)}
            size="xl"
            title={
              derived.state === "foreign"
                ? /* i18n: Redirects: title of the dialog comparing a host's redirect file the site had before this app with the list. {path} is the file's path, such as public/_redirects. */ intl.formatMessage(
                    { id: "tjnurmyy", defaultMessage: "{path} isn’t from the list yet" },
                    { path: derived.path },
                  )
                : /* i18n: Redirects: title of the dialog comparing a host's redirect file someone edited by hand with the list. {path} is the file's path, such as public/_redirects. */ intl.formatMessage(
                    { id: "jwr0vbum", defaultMessage: "{path} was changed by hand" },
                    { path: derived.path },
                  )
            }
            // i18n: Redirects: under the title of the dialog comparing the host's redirect file with the list.
            description={intl.formatMessage({ id: "ez8nw1ez", defaultMessage: "The left is the file now; the right is what the list would make it. Bring its redirects into the list first if any of them should stay." })}
            footer={
              <>
                <Button variant="secondary" onClick={() => (setOpen(false), onImport(derived.path))}>
                  {/* i18n: Redirects: button that opens Add many on the host's file, to add its redirects to the list. */ intl.formatMessage({ id: "wom68w75", defaultMessage: "Bring its redirects into the list…" })}
                </Button>
                <Button
                  variant="primary"
                  busy={busy}
                  // i18n: Redirects: the Replace it with the list button while it rewrites the file. Short.
                  busyLabel={intl.formatMessage({ id: "mq6zmduo", defaultMessage: "Replacing…" })}
                  onClick={() => void replace()}
                >
                  {/* i18n: Redirects: button that rewrites the host's redirect file from the list. */ intl.formatMessage({ id: "c42aezdv", defaultMessage: "Replace it with the list" })}
                </Button>
              </>
            }
          >
            <div className="redir-compare">
              <div>
                <p className="g-eyebrow">{/* i18n: Redirects: heading over the host's redirect file as it is now. Short. */ intl.formatMessage({ id: "i4fcy8wk", defaultMessage: "Now" })}</p>
                <pre className="redir-compare__text g-mono">{derived.current}</pre>
              </div>
              <div>
                <p className="g-eyebrow">{/* i18n: Redirects: heading over the host's redirect file as the list would write it. Short. */ intl.formatMessage({ id: "txpo639k", defaultMessage: "From the list" })}</p>
                <pre className="redir-compare__text g-mono">{derived.proposed}</pre>
              </div>
            </div>
          </Dialog>
        </>
      ) : null}
    </div>
  );
}

/** When the redirects were last set on Cloudflare, by whom, how many and for which domains: a time just past or a date. */
function CloudflareLast({ last }: { last: CloudflareRecord }) {
  const intl = useIntl();
  const time = relativeTime(last.appliedAt);
  const values = { count: last.items, hostnames: last.hostnames.join(", ") };

  if (saidAsDate(last.appliedAt)) {
    return last.who
      ? /* i18n: Redirects: when the redirects were last set on Cloudflare. {date} is a date and time (“12 Mar, 14:05”); {who} a person's name; {count} how many redirects; {hostnames} the site's domains, separated by commas. */ intl.formatMessage(
          { id: "u27rvar6", defaultMessage: "Set on Cloudflare {date} by {who} · {count, plural, one {# redirect} other {# redirects}} for {hostnames}." },
          { ...values, date: time, who: last.who },
        )
      : /* i18n: Redirects: when the redirects were last set on Cloudflare. {date} is a date and time (“12 Mar, 14:05”); {count} how many redirects; {hostnames} the site's domains, separated by commas. */ intl.formatMessage(
          { id: "vhzi3hof", defaultMessage: "Set on Cloudflare {date} · {count, plural, one {# redirect} other {# redirects}} for {hostnames}." },
          { ...values, date: time },
        );
  }
  return last.who
    ? /* i18n: Redirects: when the redirects were last set on Cloudflare. {when} is a time just past (“2 min ago”, “yesterday”); {who} a person's name; {count} how many redirects; {hostnames} the site's domains, separated by commas. */ intl.formatMessage(
        { id: "zudme17t", defaultMessage: "Set on Cloudflare {when} by {who} · {count, plural, one {# redirect} other {# redirects}} for {hostnames}." },
        { ...values, when: time, who: last.who },
      )
    : /* i18n: Redirects: when the redirects were last set on Cloudflare. {when} is a time just past (“2 min ago”, “yesterday”); {count} how many redirects; {hostnames} the site's domains, separated by commas. */ intl.formatMessage(
        { id: "bqheeb0g", defaultMessage: "Set on Cloudflare {when} · {count, plural, one {# redirect} other {# redirects}} for {hostnames}." },
        { ...values, when: time },
      );
}

export function WhereCard({ siteId, overview, detected, onImport, onCloudflare }: { siteId: string; overview: RedirectsOverview; detected: RedirectHostId | null; onImport: (path: string) => void; onCloudflare: () => void }) {
  const intl = useIntl();
  const [changing, setChanging] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const mayPublish = useMay()("POST /api/sites/:siteId/redirects/cloudflare/apply");
  // The host is saved in the site's settings file; removing a leftover file changes the site's code.
  const maySettings = useMaySiteSettings();
  const mayBuild = useMayBuild();
  const host = overview.host.id;
  const info = overview.hostInfo;
  const shown = host ?? detected;
  // Before the first redirect there is nothing to measure or fix yet: one line, unless the host's file needs a look.
  const firstLine =
    overview.redirects.length === 0 && overview.leftovers.length === 0 && !overview.cloudflare?.last && (!overview.derived || overview.derived.state === "missing" || overview.derived.state === "in-step");

  if (!shown && !maySettings) {
    return (
      <section className="app-card app-card--pad redir-panel">
        <h2 className="app-section__title">{/* i18n: Redirects: heading of the card about the site's host, before it is chosen. */ intl.formatMessage({ id: "dhx8vm22", defaultMessage: "Where is this site hosted?" })}</h2>
        <p className="g-hint">
          {/* i18n: Redirects: the first sentence of the hint where the host would be chosen, for someone who may not choose it; the next sentence says who does. */ intl.formatMessage({ id: "i56w8ifz", defaultMessage: "Redirects take effect through the host’s own file." })}{" "}
          {intl.formatMessage(HOST_BY_OTHERS)}
        </p>
      </section>
    );
  }
  if (!shown || changing || (!host && !firstLine)) {
    return (
      <section className="app-card app-card--pad redir-panel">
        <HostChooser siteId={siteId} overview={overview} detected={detected} onDone={() => setChanging(false)} />
        {changing && shown ? (
          <Button size="sm" variant="quiet" onClick={() => setChanging(false)}>
            {/* i18n: Redirects: button that closes the choice of host without changing it. {host} is the host's name (Netlify, Vercel, Cloudflare). Short. */ intl.formatMessage(
              { id: "rn8f576e", defaultMessage: "Keep {host}" },
              { host: HOST_INFO[shown].name },
            )}
          </Button>
        ) : null}
      </section>
    );
  }
  if (firstLine) {
    return (
      <section className="app-card app-card--pad redir-panel">
        <p className="redir-where__host redir-where__host--line">
          {hostLine(shown)}{" "}
          {overview.host.from === "deploy" ? (
            <Link className="g-link" to={`/sites/${siteId}/online`}>
              {/* i18n: Redirects: link to the Online screen, where the host is set when the site is put online there. Online is a screen name. */ intl.formatMessage({ id: "k55pdfzx", defaultMessage: "Change in Online" })}
            </Link>
          ) : maySettings ? (
            <button type="button" className="app-link-button" onClick={() => setChanging(true)}>
              {/* i18n: Redirects: link-style button that opens the choice of the site's host. Short. */ intl.formatMessage({ id: "jzhhktp0", defaultMessage: "Change" })}
            </button>
          ) : null}
        </p>
      </section>
    );
  }
  const usage = overview.usage;
  const cloudflare = overview.cloudflare;

  return (
    <section className="app-card app-card--pad redir-panel" aria-labelledby="redir-where-title">
      <h2 id="redir-where-title" className="app-section__title">
        {/* i18n: Redirects: heading of the card about where the redirects take effect (the site's host). */ intl.formatMessage({ id: "i9pavkpb", defaultMessage: "Where they take effect" })}
      </h2>
      <p className="redir-where__host">
        <strong>{info!.name}</strong>
        {overview.host.from === "deploy" ? (
          <span className="g-faint">
            {" · "}
            {/* i18n: Redirects: after the host's name, when the host comes from the Online screen; <link> opens it. Online is a screen name. */ intl.formatMessage(
              { id: "ajvl51qr", defaultMessage: "from the <link>Online settings</link>" },
              { link: (chunks: ReactNode) => <Link to={`/sites/${siteId}/online`}>{chunks}</Link> },
            )}
          </span>
        ) : maySettings ? (
          <button type="button" className="app-link-button" onClick={() => setChanging(true)}>
            {/* i18n: Redirects: link-style button that opens the choice of the site's host. Short. */ intl.formatMessage({ id: "g4045c9v", defaultMessage: "Change" })}
          </button>
        ) : null}
      </p>
      <p className="redir-where__how">{info!.howItWorks}</p>
      {overview.derived ? <DerivedState siteId={siteId} overview={overview} onImport={onImport} /> : null}
      {usage && (info!.limits.static !== null || info!.limits.total !== null) ? (
        <div className="redir-meters">
          {info!.limits.static !== null ? (
            <Meter
              // i18n: Redirects: a meter of how many redirects from one exact address the host's file holds, against the host's limit. Short.
              label={intl.formatMessage({ id: "q6v3qr5c", defaultMessage: "Exact addresses" })}
              used={usage.static}
              limit={info!.limits.static}
            />
          ) : null}
          {info!.limits.dynamic !== null ? (
            <Meter
              // i18n: Redirects: a meter of how many wildcard redirects (an old address covering everything under it) the host's file holds, against the host's limit. Short.
              label={intl.formatMessage({ id: "z5g095xa", defaultMessage: "Wildcards" })}
              used={usage.dynamic}
              limit={info!.limits.dynamic}
            />
          ) : null}
          {info!.limits.static === null && info!.limits.total !== null ? (
            <Meter
              // i18n: Redirects: a meter of how many redirects the host's file holds, against the host's limit. Short.
              label={intl.formatMessage({ id: "mwe2zis2", defaultMessage: "Redirects" })}
              used={usage.total}
              limit={info!.limits.total}
            />
          ) : null}
        </div>
      ) : null}
      {usage?.leftOut.length ? (
        <p className="g-hint">
          {/* i18n: Redirects: some redirects can't be written in the host's file. {count} is how many; {host} the host's name (Netlify, Vercel); {reason} the first one's reason, a sentence. */ intl.formatMessage(
            { id: "fn7uwz8o", defaultMessage: "{count, plural, one {# can’t go in {host}’s file: {reason}} other {# can’t go in {host}’s file: {reason}}}" },
            { count: usage.leftOut.length, host: info!.name, reason: usage.leftOut[0]!.reason },
          )}
        </p>
      ) : null}
      {usage?.over ? (
        <p className="redir-where__over" role="status">
          <ProofMark kind="bang" />{" "}
          {/* i18n: Redirects: the list has more redirects than the host's file takes. {host} is the host's name (Netlify, Vercel, Cloudflare). A second sentence follows. */ intl.formatMessage(
            { id: "juyy6as3", defaultMessage: "More than {host}’s file takes." },
            { host: info!.name },
          )}{" "}
          {host === "cloudflare"
            ? /* i18n: Redirects: after “More than Cloudflare’s file takes.”: setting the redirects on Cloudflare itself (Bulk Redirects) takes far more. */ intl.formatMessage({ id: "hqccq3ui", defaultMessage: "Set them on Cloudflare to cover the whole list." })
            : /* i18n: Redirects: after “More than {host}’s file takes.”, for a host other than Cloudflare. */ intl.formatMessage({ id: "gxv4jtqc", defaultMessage: "Some won’t work until the list is shorter." })}
        </p>
      ) : null}
      {overview.leftovers.map((leftover) => (
        <p key={leftover.path} className="redir-where__leftover">
          <span>
            {/* i18n: Redirects: a redirect file this app wrote for a host the site no longer uses. {host} is that host's name (Netlify, Vercel); {path} the file's path, in code type. */ intl.formatMessage(
              { id: "dvyvp1i2", defaultMessage: "The redirect file for {host}, <code>{path}</code>, is still in the site." },
              { host: HOST_INFO[leftover.host].name, path: leftover.path, code },
            )}
          </span>
          {mayBuild ? (
            <Button size="sm" variant="quiet" onClick={() => setRemoving(leftover.path)}>
              {/* i18n: Redirects: button that removes a host's redirect file the site no longer needs. Short. */ intl.formatMessage({ id: "gjyr3qss", defaultMessage: "Remove it" })}
            </Button>
          ) : (
            <span className="g-hint">{intl.formatMessage(LEFTOVER_BY_OTHERS)}</span>
          )}
        </p>
      ))}
      {host === "other" ? (
        <div className="redir-exports">
          <p className="g-hint">
            {/* i18n: Redirects: over the download buttons, for a host this app can't write a redirect file for. */ intl.formatMessage({
              id: "f1h6wwub",
              defaultMessage: "This app can’t write redirects for this host. Download them in its format and add them where its documentation says.",
            })}
          </p>
          <ul>
            {EXPORTS.map((item) => (
              <li key={item.format}>
                <a className={buttonClass("secondary", "sm")} href={exportUrl(siteId, item.format)} download>
                  <Icon name="download" /> {typeof item.label === "string" ? item.label : intl.formatMessage(item.label)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <details className="redir-where__docs">
        <summary>
          {/* i18n: Redirects: opens notes on how the host treats redirects (query strings, trailing slashes, capitals). {host} is the host's name (Netlify, Vercel, Cloudflare). */ intl.formatMessage(
            { id: "a1adlxyu", defaultMessage: "What {host} does with them" },
            { host: info!.name },
          )}
        </summary>
        <ul>
          <li>{info!.queryStrings}</li>
          <li>{info!.trailingSlash}</li>
          <li>{info!.caseSensitivity}</li>
          {info!.docs.map((doc) => (
            <li key={doc.url}>
              <a href={doc.url} target="_blank" rel="noopener noreferrer">
                {doc.title}
              </a>
            </li>
          ))}
        </ul>
      </details>
      {cloudflare ? (
        <div className="redir-cf">
          <h3 className="redir-cf__title">{/* i18n: Redirects: heading of the part about setting the redirects on Cloudflare itself (Bulk Redirects), in front of the site. */ intl.formatMessage({ id: "oocglbeo", defaultMessage: "Also set them on Cloudflare" })}</h3>
          <p className="redir-cf__text">{cloudflare.reason}</p>
          {cloudflare.last ? (
            <p className={cx("redir-cf__last", cloudflare.outOfDate && "redir-cf__last--behind")}>
              <ProofMark kind={cloudflare.outOfDate ? "bang" : "reg"} /> <CloudflareLast last={cloudflare.last} />
              {cloudflare.outOfDate ? ` ${/* i18n: Redirects: after the line saying when the redirects were last set on Cloudflare, when the list changed after that. */ intl.formatMessage({ id: "fcbp8r20", defaultMessage: "The list has changed since." })}` : null}
            </p>
          ) : null}
          {/* Setting them on Cloudflare changes the live site: a publish. */}
          {mayPublish ? (
            <Button size="sm" variant="secondary" icon="globe" onClick={onCloudflare}>
              {cloudflare.last
                ? /* i18n: Redirects: button that opens the dialog to set the redirects on Cloudflare again. */ intl.formatMessage({ id: "voo6a3bs", defaultMessage: "Update on Cloudflare…" })
                : /* i18n: Redirects: button that opens the dialog to set the redirects on Cloudflare. */ intl.formatMessage({ id: "b4w49dut", defaultMessage: "Set them on Cloudflare…" })}
            </Button>
          ) : null}
        </div>
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        // i18n: Redirects: title of the dialog that asks before removing a host's redirect file the site no longer needs. {path} is the file's path, such as public/_redirects.
        title={intl.formatMessage({ id: "sp7wacw7", defaultMessage: "Remove {path}?" }, { path: removing ?? "" })}
        // i18n: Redirects: in the dialog that asks before removing a host's redirect file. Proof is the screen of changes waiting to be published.
        body={intl.formatMessage({ id: "dg0nt6mi", defaultMessage: "This app wrote it for a host the site no longer uses. Removing it is a pending change you can discard in Proof." })}
        // i18n: Redirects: confirms removing a host's redirect file. Short.
        confirmLabel={intl.formatMessage({ id: "dswuk11i", defaultMessage: "Remove it" })}
        // i18n: Redirects: keeps a host's redirect file. Short.
        cancelLabel={intl.formatMessage({ id: "oo6mhudg", defaultMessage: "Keep it" })}
        onConfirm={async () => {
          if (!removing) return;
          setOverview(siteId, await api("POST /api/sites/:siteId/redirects/leftover/remove", { params: { siteId }, body: { path: removing } }));
        }}
      />
    </section>
  );
}
