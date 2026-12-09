/**
 * /sites/:siteId/inbox — submissions sent to this app's capture address:
 * forms on the left, the selected form's submissions, and one submission in
 * full. New ones slide in live; deleting offers Undo.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { Link, useParams, useSearchParams } from "react-router-dom";
import type { CaptureSettings, InboxFilter, InboxFormSummary } from "@galley/core/api";
import type { FormSubmission } from "@galley/core/kit";
import { useTopBar } from "@/app/chrome";
import { api, buildUrl, errorShape } from "@/lib/api";
import { absoluteTime, relativeTime } from "@/lib/format";
import { currentIntl } from "@/lib/intl";
import { invalidate, useQuery } from "@/lib/query";
import { notify } from "@/lib/stores/toasts";
import { Badge, Button, buttonClass, EmptyState, ErrorState, Icon, Input, PageHeader, SegmentedControl, Skeleton, cx } from "@/ui";
import { CaptureSettingsDialog } from "./CaptureSettingsDialog";
import { inboxKeys, sendTestSubmission, useCaptureSettings, useFreshIds, useInboxForms, type TestOutcome } from "./data";
import { ReachText } from "./ReachNote";
import { arrival, labelledAnswers, rowSummary } from "./summary";
import "./inbox.css";
import { useMay } from "@/lib/may";

const PAGE = 50;

function providerName(provider: string): string {
  const intl = currentIntl();
  if (provider === "email") {
    // i18n: Inbox, Sent on: the destination that e-mails people when a submission arrives.
    return intl.formatMessage({ id: "pdfmadab", defaultMessage: "E-mail alert" });
  }
  if (provider === "webhook") {
    // i18n: Inbox, Sent on: the destination that posts each submission to an address of the team's choosing.
    return intl.formatMessage({ id: "bs42dji0", defaultMessage: "Webhook" });
  }
  return provider.charAt(0).toUpperCase() + provider.slice(1);
}

// ─────────────────────────────────────────────────────────── forms column

function FormList({ forms, current, onPick }: { forms: InboxFormSummary[]; current: string | null; onPick: (id: string) => void }) {
  const intl = useIntl();
  return (
    <nav className="app-inbox__forms" aria-label={/* i18n: Inbox: screen reader name of the column that lists the site's forms. */ intl.formatMessage({ id: "hn0wrhab", defaultMessage: "Forms" })}>
      <p className="g-eyebrow app-inbox__eyebrow">{/* i18n: Inbox: small heading over the list of the site's forms. Short. */ intl.formatMessage({ id: "nn9k2fob", defaultMessage: "Forms" })}</p>
      <ul>
        {forms.map((form) => (
          <li key={form.id}>
            <button type="button" className="app-inbox__form" aria-current={form.id === current ? "true" : undefined} onClick={() => onPick(form.id)}>
              <span className="app-inbox__form-name">{form.name}</span>
              <span className="app-inbox__form-meta">
                {form.unread > 0 ? (
                  <Badge tone="accent" mark={null}>
                    {/* i18n: Inbox: chip beside a form's name: how many of its submissions are unread. {count} is a number. Short. */ intl.formatMessage(
                      { id: "yxz23b80", defaultMessage: "{count, plural, one {# new} other {# new}}" },
                      { count: form.unread },
                    )}
                  </Badge>
                ) : null}
                <span
                  className="g-faint"
                  // i18n: Inbox: screen reader label of the number beside a form's name: how many submissions it has. {count} is a number.
                  aria-label={intl.formatMessage({ id: "kndqmjdn", defaultMessage: "{count, plural, one {# submission} other {# submissions}}" }, { count: form.total })}
                >
                  {form.total.toLocaleString()}
                </span>
              </span>
              {!form.capturing ? (
                <span className="app-inbox__form-note">
                  {form.problem ?? /* i18n: Inbox: under a form's name when its submissions go to other destinations, not the inbox. */ intl.formatMessage({ id: "f9mi6t20", defaultMessage: "Sends elsewhere, not here" })}
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// ─────────────────────────────────────────────────────────── empty states

function NoForms({ siteId, settings }: { siteId: string; settings: CaptureSettings | undefined }) {
  const intl = useIntl();
  return (
    <div className="app-screen__inner">
      <EmptyState
        // i18n: Inbox: title when the site has no forms.
        title={intl.formatMessage({ id: "c09ciwh5", defaultMessage: "No forms yet." })}
        // i18n: Inbox: text when the site has no forms.
        body={intl.formatMessage({ id: "nsm0yexq", defaultMessage: "Forms on the site send what visitors write here, with an e-mail alert if you like. Build one to start." })}
        actions={
          <Link to={`/sites/${siteId}/forms`} className={buttonClass("secondary", "md")}>
            {/* i18n: Inbox: link (a button) to Forms, when the site has no forms. */ intl.formatMessage({ id: "aag453cq", defaultMessage: "Build a form" })}
          </Link>
        }
        mark="pilcrow"
      />
      {settings ? (
        <div className="app-inbox__reach">
          <ReachText settings={settings} />
        </div>
      ) : null}
    </div>
  );
}

function FirstSubmission({ siteId, form, settings }: { siteId: string; form: InboxFormSummary; settings: CaptureSettings | undefined }) {
  const intl = useIntl();
  const openedAt = useRef(Date.now());
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<TestOutcome | null>(null);

  if (!form.capturing) {
    return (
      <EmptyState
        compact
        // i18n: Inbox: title when the chosen form's submissions go to other destinations, not the inbox.
        title={intl.formatMessage({ id: "nlclsnd1", defaultMessage: "This form sends elsewhere." })}
        body={
          form.problem ??
          /* i18n: Inbox: text when the chosen form's submissions go to other destinations. A destination is where a form sends its submissions. */ intl.formatMessage({
            id: "rlp6i5e6",
            defaultMessage: "Its submissions go to another service, so they don’t arrive here. Add the inbox as one of its destinations to keep a copy here too.",
          })
        }
        actions={
          <Link to={`/sites/${siteId}/forms`} className={buttonClass("secondary", "md")}>
            {/* i18n: Inbox: link (a button) to the form builder, the editing view of Forms. */ intl.formatMessage({ id: "m9ld3s9u", defaultMessage: "Open the form builder" })}
          </Link>
        }
      />
    );
  }
  const send = async () => {
    if (!settings || !form.definition) return;
    setSending(true);
    const result = await sendTestSubmission(settings, form.id, form.definition, openedAt.current);
    setSending(false);
    // A success replaces this empty state with the new row, so it is said in a toast that outlives it.
    if (result.ok) {
      notify({
        tone: "success",
        // i18n: Toast title after a test submission arrived in the inbox.
        title: intl.formatMessage({ id: "i41jmpua", defaultMessage: "Test submission received" }),
        // i18n: Toast after a test submission arrived. Test is the chip on test submissions; keep its wording.
        body: intl.formatMessage({ id: "ls7mc6ib", defaultMessage: "It’s at the top of the list, marked Test." }),
      });
    }
    else setOutcome(result);
    invalidate(inboxKeys.all(siteId));
  };
  return (
    <div className="app-inbox__first">
      <EmptyState
        compact
        // i18n: Inbox: title while the chosen form has no submissions yet.
        title={intl.formatMessage({ id: "h0cr0bjj", defaultMessage: "Nothing here yet." })}
        // i18n: Inbox: text while the chosen form has no submissions yet. {name} is the form's name.
        body={intl.formatMessage({ id: "ww1u8ety", defaultMessage: "When someone sends “{name}”, it arrives here first." }, { name: form.name })}
      />
      {settings ? (
        <>
          <ReachText settings={settings} />
          <div className="app-inbox__test">
            <Button
              variant="secondary"
              icon="play"
              busy={sending}
              // i18n: Inbox: the Send a test submission button while it sends.
              busyLabel={intl.formatMessage({ id: "wxy8w4r1", defaultMessage: "Sending…" })}
              onClick={() => void send()}
              disabled={!form.definition}
            >
              {/* i18n: Inbox: button that sends a sample submission through the form's capture address. */ intl.formatMessage({ id: "kafmfupe", defaultMessage: "Send a test submission" })}
            </Button>
            <span className="g-faint">
              {settings.turnstile.configured && form.definition?.spam?.turnstileSiteKey
                ? /* i18n: Inbox: beside Send a test submission, when the form uses Turnstile (Cloudflare's bot check, a product name). Spam is the inbox's list of caught submissions. */ intl.formatMessage({
                    id: "pt5zzkbz",
                    defaultMessage: "It goes through the same checks as a visitor’s and lands in Spam, because a test can’t pass the Turnstile check.",
                  })
                : /* i18n: Inbox: beside Send a test submission: a test is checked like a visitor's submission. */ intl.formatMessage({ id: "cpg0yncm", defaultMessage: "It goes through the same checks as a visitor’s." })}
            </span>
          </div>
          {outcome ? (
            <div className={cx("app-inbox__outcome", outcome.ok ? "app-inbox__outcome--ok" : "app-inbox__outcome--bad")} role="status">
              <p>{outcome.message}</p>
              {outcome.errors ? (
                <ul>
                  {Object.entries(outcome.errors).map(([field, message]) => (
                    <li key={field}>
                      <span className="g-mono">{field}</span> — {message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

// ─────────────────────────────────────────────────────────── list

function Row({
  item,
  form,
  selected,
  checked,
  fresh,
  onOpen,
  onCheck,
}: {
  item: FormSubmission;
  form: InboxFormSummary;
  selected: boolean;
  checked: boolean;
  fresh: boolean;
  onOpen: () => void;
  onCheck: (checked: boolean) => void;
}) {
  const intl = useIntl();
  const summary = rowSummary(form.definition, item);
  const [first, ...rest] = summary.length ? summary : [/* i18n: Inbox: a submission's row when it has no answers to show. */ intl.formatMessage({ id: "jf5qeyoo", defaultMessage: "(no answers)" })];
  return (
    <li className={cx("app-inbox__row", !item.read && !item.spam && "app-inbox__row--unread", fresh && "app-inbox__row--new")} aria-current={selected ? "true" : undefined}>
      <input
        type="checkbox"
        className="app-inbox__check"
        checked={checked}
        onChange={(event) => onCheck(event.target.checked)}
        // i18n: Inbox: screen reader label of a submission's checkbox. {summary} is its most telling answer, such as the sender's name.
        aria-label={intl.formatMessage({ id: "x2vwxbr4", defaultMessage: "Select {summary}" }, { summary: first })}
      />
      <button type="button" className="app-inbox__open" onClick={onOpen}>
        <span className="app-inbox__line">
          <span className="app-inbox__who">{first}</span>
          <time className="app-inbox__time" dateTime={item.at} title={absoluteTime(item.at)}>
            {relativeTime(item.at)}
          </time>
        </span>
        <span className="app-inbox__rest">
          {rest.join(" · ") || " "}
          {item.test ? <Badge mark={null}>{/* i18n: Inbox: chip on a test submission (one sent with Send a test submission). Short. */ intl.formatMessage({ id: "qng79cpf", defaultMessage: "Test" })}</Badge> : null}
          {item.delivery?.some((entry) => !entry.ok) ? (
            <Badge tone="warning">{/* i18n: Inbox: chip on a submission one of the form's other destinations didn't get. Short. */ intl.formatMessage({ id: "g983ivvm", defaultMessage: "Not sent on" })}</Badge>
          ) : null}
        </span>
      </button>
      {!item.read && !item.spam ? <span className="g-sr">{/* i18n: Inbox: screen reader text after an unread submission's row. */ intl.formatMessage({ id: "gbfi2q59", defaultMessage: "Unread" })}</span> : null}
    </li>
  );
}

// ─────────────────────────────────────────────────────────── detail

function Detail({
  siteId,
  form,
  submission,
  onChanged,
  onDelete,
}: {
  siteId: string;
  form: InboxFormSummary;
  submission: FormSubmission;
  onChanged: () => void;
  onDelete: (items: FormSubmission[]) => void;
}) {
  const intl = useIntl();
  const answers = labelledAnswers(form.definition, submission);
  const arrived = arrival(form.definition, submission);
  const [retrying, setRetrying] = useState<string | null>(null);
  const title = rowSummary(form.definition, submission, 1)[0] ?? /* i18n: Inbox: heading of an opened submission that has no answers to name it by. */ intl.formatMessage({ id: "crqjspbx", defaultMessage: "Submission" });

  const mark = async (flags: { read?: boolean; spam?: boolean }, done: string) => {
    try {
      await api("PATCH /api/sites/:siteId/inbox/:formId", { params: { siteId, formId: form.id }, body: { ids: [submission.id], ...flags } });
      notify({ tone: "success", title: done });
      onChanged();
    } catch (error) {
      const shape = errorShape(error);
      notify({
        tone: "danger",
        // i18n: Toast title when marking a submission read, unread, spam or not spam failed.
        title: intl.formatMessage({ id: "uzchkgb4", defaultMessage: "Couldn’t change that" }),
        body: shape.message,
        detail: shape.detail,
      });
    }
  };
  const retry = async (destination: number | "email") => {
    const key = String(destination);
    setRetrying(key);
    try {
      const next = await api("POST /api/sites/:siteId/inbox/:formId/:submissionId/retry", { params: { siteId, formId: form.id, submissionId: submission.id }, body: { destination } });
      const entry = next.delivery?.find((item) => (destination === "email" ? item.provider === "email" : item.destination === destination));
      notify(
        entry?.ok
          ? { tone: "success", title: /* i18n: Toast title after a submission was sent again to a destination and arrived. Short. */ intl.formatMessage({ id: "m3yg3728", defaultMessage: "Sent" }) }
          : { tone: "warning", title: /* i18n: Toast title when sending a submission to a destination again failed again. */ intl.formatMessage({ id: "widlbn3q", defaultMessage: "Still not sent" }), body: entry?.detail },
      );
      onChanged();
    } catch (error) {
      const shape = errorShape(error);
      notify({
        tone: "danger",
        // i18n: Toast title when the request to send a submission to a destination again failed.
        title: intl.formatMessage({ id: "wrz5qatf", defaultMessage: "Couldn’t send it again" }),
        body: shape.message,
        detail: shape.detail,
      });
    } finally {
      setRetrying(null);
    }
  };

  return (
    <article
      className="app-inbox__detail"
      // i18n: Inbox: screen reader name of an opened submission. {title} is its most telling answer, such as the sender's name.
      aria-label={intl.formatMessage({ id: "sdiwlvau", defaultMessage: "Submission from {title}" }, { title })}
    >
      <header className="app-inbox__detail-head">
        <div>
          <h2 className="app-inbox__detail-title">{title}</h2>
          <p className="app-inbox__detail-meta">
            <time dateTime={submission.at}>{absoluteTime(submission.at)}</time>
            {submission.test ? <Badge mark={null}>{/* i18n: Inbox: chip on an opened test submission (one sent with Send a test submission). Short. */ intl.formatMessage({ id: "humli9yf", defaultMessage: "Test" })}</Badge> : null}
            {submission.spam ? <Badge tone="danger">{/* i18n: Inbox: chip on an opened submission the spam checks caught or someone marked as spam. Short. */ intl.formatMessage({ id: "r8sjrh7x", defaultMessage: "Spam" })}</Badge> : null}
          </p>
        </div>
        <div className="app-inbox__detail-actions">
          <Button
            size="sm"
            variant="quiet"
            onClick={() =>
              void mark(
                { read: !submission.read },
                submission.read
                  ? /* i18n: Toast title after a submission was marked unread. */ intl.formatMessage({ id: "n0vxghqk", defaultMessage: "Marked unread" })
                  : /* i18n: Toast title after a submission was marked read. */ intl.formatMessage({ id: "e6plmyn0", defaultMessage: "Marked read" }),
              )
            }
          >
            {submission.read
              ? /* i18n: Inbox: button on an opened submission that marks it unread. Short. */ intl.formatMessage({ id: "w2numzjl", defaultMessage: "Mark unread" })
              : /* i18n: Inbox: button on an opened submission that marks it read. Short. */ intl.formatMessage({ id: "hvc0lj8g", defaultMessage: "Mark read" })}
          </Button>
          <Button
            size="sm"
            variant="quiet"
            onClick={() =>
              void mark(
                { spam: !submission.spam },
                submission.spam
                  ? /* i18n: Toast title after a submission was moved out of Spam, back to the inbox. */ intl.formatMessage({ id: "pizw3c49", defaultMessage: "Moved to the inbox" })
                  : /* i18n: Toast title after a submission was moved to Spam, the inbox's list of caught submissions. */ intl.formatMessage({ id: "lim6eo89", defaultMessage: "Moved to Spam" }),
              )
            }
          >
            {submission.spam
              ? /* i18n: Inbox: button on an opened spam submission that moves it back to the inbox. Short. */ intl.formatMessage({ id: "kdz8ofdm", defaultMessage: "Not spam" })
              : /* i18n: Inbox: button on an opened submission that moves it to Spam. Short. */ intl.formatMessage({ id: "hles8zze", defaultMessage: "Spam" })}
          </Button>
          <Button size="sm" variant="danger-quiet" icon="trash" onClick={() => onDelete([submission])}>
            {/* i18n: Inbox: button on an opened submission that deletes it (Undo is offered). Short. */ intl.formatMessage({ id: "bze6410c", defaultMessage: "Delete" })}
          </Button>
        </div>
      </header>
      {submission.spam && submission.spamReason ? (
        <p className="app-inbox__spam-note">
          {intl.formatMessage(
            /* i18n: Inbox: why an opened submission is in Spam. {reason} is honeypot (it filled in a hidden field only bots
               see), tooFast (it was sent sooner after the page opened than a person could), turnstile (it failed Turnstile,
               Cloudflare's bot check, a product name), marked (someone marked it as spam), or another check. “Not spam” is
               the button that moves it back; keep its wording. */
            {
              id: "vcvs3lbz",
              defaultMessage:
                "{reason, select, honeypot {Filled in the hidden field bots fill in} tooFast {Sent faster than a person could} turnstile {Didn’t pass the Turnstile check} marked {Marked as spam} other {Caught by the spam checks}}. Real ones can be moved back with “Not spam”.",
            },
            // i18n-ignore: a select key, not text; ICU keys can't hold the reason's hyphen.
            { reason: submission.spamReason === "too-fast" ? "tooFast" : submission.spamReason },
          )}
        </p>
      ) : null}

      <dl className="app-inbox__answers">
        {answers.map((row) => (
          <div key={row.id} className="app-inbox__answer">
            <dt>{row.label}</dt>
            <dd className={row.type === "textarea" ? "app-inbox__long" : undefined}>
              {row.type === "email" ? <a href={`mailto:${row.value}`}>{row.value}</a> : row.value}
            </dd>
          </div>
        ))}
        {answers.length === 0 ? <p className="g-faint">{/* i18n: Inbox: an opened submission that came with no answers. */ intl.formatMessage({ id: "xbqrrzfu", defaultMessage: "No answers were sent." })}</p> : null}
      </dl>

      {submission.page?.url || submission.page?.referrer ? (
        <section className="app-inbox__section">
          <h3 className="g-eyebrow">{/* i18n: Inbox: small heading over the page an opened submission was sent from. Short. */ intl.formatMessage({ id: "p70v9fmf", defaultMessage: "Sent from" })}</h3>
          {submission.page.url ? (
            <p>
              <a href={submission.page.url} target="_blank" rel="noreferrer noopener">
                {submission.page.title || submission.page.url}
              </a>
              {submission.page.title ? <span className="g-faint g-mono app-inbox__url">{submission.page.url}</span> : null}
            </p>
          ) : null}
          {submission.page.referrer ? (
            <p className="g-faint">
              {/* i18n: Inbox, Sent from: the page the visitor came from before the form's page. {address} is its web address. */ intl.formatMessage(
                { id: "lmw8zdqj", defaultMessage: "Came from {address}" },
                { address: submission.page.referrer },
              )}
            </p>
          ) : null}
        </section>
      ) : null}

      {arrived.length ? (
        <section className="app-inbox__section">
          <h3 className="g-eyebrow">{/* i18n: Inbox: small heading over an opened submission's campaign details (its utm_* values). Short. */ intl.formatMessage({ id: "oa19oalr", defaultMessage: "How they arrived" })}</h3>
          <dl className="app-inbox__utm">
            {arrived.map((item) => (
              <div key={item.label}>
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {submission.delivery?.length ? (
        <section className="app-inbox__section">
          <h3 className="g-eyebrow">{/* i18n: Inbox: small heading over the form's other destinations an opened submission was sent on to. Short. */ intl.formatMessage({ id: "fcxv5koz", defaultMessage: "Sent on" })}</h3>
          <ul className="app-inbox__delivery">
            {submission.delivery.map((entry) => {
              const key = entry.provider === "email" ? "email" : String(entry.destination ?? "");
              return (
                <li key={`${entry.provider}-${entry.destination ?? "x"}`}>
                  <span className="app-inbox__delivery-name">{providerName(entry.provider)}</span>
                  {entry.ok ? (
                    <Badge tone="success">{/* i18n: Inbox, Sent on: chip beside a destination that got the submission. Short. */ intl.formatMessage({ id: "p6hakron", defaultMessage: "Sent" })}</Badge>
                  ) : (
                    <Badge tone="danger">{/* i18n: Inbox, Sent on: chip beside a destination that didn't get the submission. Short. */ intl.formatMessage({ id: "o2g7wsuz", defaultMessage: "Not sent" })}</Badge>
                  )}
                  <span className="g-faint app-inbox__delivery-detail">
                    {entry.attempts && entry.attempts > 1
                      ? intl.formatMessage(
                          /* i18n: Inbox, Sent on: what a destination answered, then how many times sending was tried. {detail} is
                             the destination's answer, a sentence already in this language (a plugin's own words may be in
                             English; it can be empty); {attempts} is a number, always more than 1. */
                          { id: "rqi6fcb9", defaultMessage: "{detail} {attempts, plural, one {# try} other {# tries}}." },
                          { detail: entry.detail ?? "", attempts: entry.attempts },
                        )
                      : entry.detail}
                  </span>
                  <Button
                    size="sm"
                    variant="quiet"
                    icon="refresh"
                    busy={retrying === key}
                    // i18n: Inbox, Sent on: the Send again or Retry button while it sends.
                    busyLabel={intl.formatMessage({ id: "njqcuogc", defaultMessage: "Sending…" })}
                    onClick={() => void retry(entry.provider === "email" ? "email" : (entry.destination ?? 0))}
                  >
                    {entry.ok
                      ? /* i18n: Inbox, Sent on: button that sends the submission to a destination that already got it, once more. Short. */ intl.formatMessage({ id: "n2yiuf64", defaultMessage: "Send again" })
                      : /* i18n: Inbox, Sent on: button that tries again to send the submission to a destination that didn't get it. Short. */ intl.formatMessage({ id: "io457ob2", defaultMessage: "Retry" })}
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </article>
  );
}

// ─────────────────────────────────────────────────────────── screen

export function InboxScreen() {
  const intl = useIntl();
  const { siteId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  useTopBar({ crumbs: [{ label: /* i18n: Breadcrumb and window title of the Inbox, where form submissions arrive. */ intl.formatMessage({ id: "nfzylog3", defaultMessage: "Inbox" }) }] });
  const forms = useInboxForms(siteId);
  const capture = useCaptureSettings(siteId);
  const fresh = useFreshIds(siteId);
  const [filter, setFilter] = useState<InboxFilter>("inbox");
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  const [pages, setPages] = useState(1);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Who is told about submissions, and the keys behind that, are the install's settings: an owner's.
  const mayChangeCapture = useMay()("PATCH /api/sites/:siteId/capture");

  const list = forms.data?.forms ?? [];
  const formId = params.get("form") ?? list[0]?.id ?? null;
  const form = list.find((item) => item.id === formId) ?? null;
  const selectedId = params.get("id");

  useEffect(() => {
    const timer = window.setTimeout(() => setQ(query.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    setChecked(new Set());
    setPages(1);
  }, [formId, filter, q]);

  const submissions = useQuery(
    inboxKeys.list(siteId, formId ?? "", filter, q, pages),
    () => api("GET /api/sites/:siteId/inbox/:formId", { params: { siteId, formId: formId ?? "" }, query: { filter, ...(q ? { q } : {}), limit: PAGE * pages } }),
    { enabled: Boolean(formId) },
  );
  const items = submissions.data?.items ?? [];
  const selected = useMemo(() => items.find((item) => item.id === selectedId) ?? null, [items, selectedId]);
  // Only for a submission opened by link that isn't on the loaded page. A disabled query stays
  // subscribed, so when it isn't needed it sits under a key no inbox event invalidates.
  const needOne = Boolean(formId && selectedId && !selected && submissions.data);
  const single = useQuery(
    needOne ? ["site", siteId, "inbox", "one", formId ?? "", selectedId ?? ""] : ["inbox-one-idle"],
    () => (needOne ? api("GET /api/sites/:siteId/inbox/:formId/:submissionId", { params: { siteId, formId: formId ?? "", submissionId: selectedId ?? "" } }) : Promise.resolve(null)),
    { enabled: needOne },
  );
  const shown = selected ?? single.data ?? null;

  // Opening a submission marks it read, as a mail program does.
  useEffect(() => {
    if (!shown || shown.read || shown.spam || !formId) return;
    void api("PATCH /api/sites/:siteId/inbox/:formId", { params: { siteId, formId }, body: { ids: [shown.id], read: true } })
      .then(() => invalidate(inboxKeys.all(siteId)))
      .catch(() => undefined);
  }, [shown?.id, shown?.read, shown?.spam, formId, siteId]);

  const pick = (next: { form?: string; id?: string | null }) => {
    const search = new URLSearchParams(params);
    if (next.form !== undefined) {
      search.set("form", next.form);
      search.delete("id");
    }
    if (next.id === null) search.delete("id");
    else if (next.id) search.set("id", next.id);
    setParams(search, { replace: true });
  };

  const refresh = () => invalidate(inboxKeys.all(siteId));

  const remove = async (targets: FormSubmission[]) => {
    if (!formId || !targets.length) return;
    // Closed first: the live "deleted" event can refresh the list before the request returns.
    if (selectedId && targets.some((item) => item.id === selectedId)) pick({ id: null });
    try {
      const { deleted } = await api("POST /api/sites/:siteId/inbox/:formId/delete", { params: { siteId, formId }, body: { ids: targets.map((item) => item.id) } });
      setChecked(new Set());
      refresh();
      notify({
        tone: "neutral",
        // i18n: Toast title after submissions were deleted. {count} is a number.
        title: intl.formatMessage({ id: "tv8l42cz", defaultMessage: "Deleted {count, plural, one {# submission} other {# submissions}}" }, { count: deleted.length }),
        // i18n: Toast after submissions were deleted: this app kept them in its own files (Undo is offered).
        body: intl.formatMessage({ id: "llamx0gh", defaultMessage: "They’re gone from this app’s files." }),
        action: {
          // i18n: Button in the toast after submissions were deleted; brings them back. Short.
          label: intl.formatMessage({ id: "w9o2frva", defaultMessage: "Undo" }),
          onClick: () =>
            void api("POST /api/sites/:siteId/inbox/:formId/restore", { params: { siteId, formId }, body: { submissions: deleted } })
              .then(() => {
                refresh();
                notify({
                  tone: "success",
                  // i18n: Toast title after Undo brought deleted submissions back. {count} is a number.
                  title: intl.formatMessage({ id: "mgacql0c", defaultMessage: "Restored {count, plural, one {# submission} other {# submissions}}" }, { count: deleted.length }),
                });
              })
              .catch((error: unknown) =>
                notify({
                  tone: "danger",
                  // i18n: Toast title when Undo couldn't bring deleted submissions back.
                  title: intl.formatMessage({ id: "rj91yij1", defaultMessage: "Couldn’t restore them" }),
                  body: errorShape(error).message,
                }),
              ),
        },
      });
    } catch (error) {
      const shape = errorShape(error);
      notify({
        tone: "danger",
        // i18n: Toast title when deleting submissions failed.
        title: intl.formatMessage({ id: "imdlicm7", defaultMessage: "Couldn’t delete" }),
        // i18n: Toast when deleting submissions failed. {error} is the server's explanation, one or more sentences.
        body: intl.formatMessage({ id: "fjolb9zi", defaultMessage: "{error} Nothing was removed." }, { error: shape.message }),
        detail: shape.detail,
      });
    }
  };

  const bulk = async (flags: { read?: boolean; spam?: boolean }, done: string) => {
    if (!formId || !checked.size) return;
    try {
      await api("PATCH /api/sites/:siteId/inbox/:formId", { params: { siteId, formId }, body: { ids: [...checked], ...flags } });
      setChecked(new Set());
      refresh();
      notify({ tone: "success", title: done });
    } catch (error) {
      notify({
        tone: "danger",
        // i18n: Toast title when marking the selected submissions read, spam or not spam failed.
        title: intl.formatMessage({ id: "vu4ey3te", defaultMessage: "Couldn’t change them" }),
        body: errorShape(error).message,
      });
    }
  };

  const exportUrl = formId ? buildUrl("GET /api/sites/:siteId/inbox/:formId/export", { siteId, formId }, { filter }) : null;
  const header = (
    <PageHeader
      // i18n: Heading of the Inbox, where form submissions arrive.
      title={intl.formatMessage({ id: "a5h9w7rd", defaultMessage: "Inbox" })}
      // i18n: Under the Inbox heading.
      description={intl.formatMessage({ id: "iw5kbcpc", defaultMessage: "What visitors send through the site’s forms. Kept by this app, not published with the site." })}
      actions={
        <>
          {exportUrl && form && form.total + form.spam > 0 ? (
            <a href={exportUrl} download className={buttonClass("secondary", "md")}>
              <Icon name="download" />
              {/* i18n: Inbox: button that downloads the chosen form's submissions as a file. Short. */ intl.formatMessage({ id: "thtt8ajk", defaultMessage: "Export" })}
            </a>
          ) : null}
          {mayChangeCapture ? (
            <Button variant="secondary" icon="settings" disabled={!capture.data} onClick={() => setSettingsOpen(true)}>
              {/* i18n: Inbox: button that opens the Capture settings dialog. */ intl.formatMessage({ id: "wtlnd7n5", defaultMessage: "Capture settings…" })}
            </Button>
          ) : null}
        </>
      }
    />
  );

  if (forms.loading) {
    return (
      <div className="app-screen">
        <div className="app-screen__inner" aria-busy="true">
          <Skeleton width={160} height={28} />
          <Skeleton lines={6} style={{ marginBlockStart: 24 }} />
        </div>
      </div>
    );
  }
  if (forms.status === "error" && !forms.data) {
    return (
      <div className="app-screen">
        <ErrorState
          // i18n: Title of the error shown when the inbox can't be loaded.
          title={intl.formatMessage({ id: "owo3kehm", defaultMessage: "Couldn’t open the inbox" })}
          error={forms.error}
          onRetry={() => void forms.refetch()}
        />
      </div>
    );
  }
  if (!list.length) {
    return (
      <div className="app-screen">
        <div className="app-screen__inner">{header}</div>
        <NoForms siteId={siteId} settings={capture.data} />
      </div>
    );
  }

  const allChecked = items.length > 0 && items.every((item) => checked.has(item.id));
  const noneYet = form && form.total === 0 && form.spam === 0 && !q;
  let middle;
  if (!form) middle = null;
  else if (noneYet) middle = <FirstSubmission siteId={siteId} form={form} settings={capture.data} />;
  else if (submissions.loading) middle = <Skeleton lines={8} />;
  else if (submissions.status === "error" && !submissions.data) {
    middle = (
      <ErrorState
        compact
        // i18n: Inbox: title of the error shown when the chosen form's submissions can't be loaded.
        title={intl.formatMessage({ id: "si4k7hki", defaultMessage: "Couldn’t load the submissions" })}
        error={submissions.error}
        onRetry={() => void submissions.refetch()}
      />
    );
  } else if (!items.length) {
    middle = q ? (
      <EmptyState
        compact
        // i18n: Inbox: title when a search found no submissions. {query} is what was searched for.
        title={intl.formatMessage({ id: "s49fr2bp", defaultMessage: "Nothing mentions “{query}”." }, { query: q })}
        // i18n: Inbox: text when a search found no submissions. Spam is the inbox's list of caught submissions.
        body={intl.formatMessage({ id: "y0yl0yq5", defaultMessage: "Try a shorter word, or look in Spam." })}
      />
    ) : filter === "spam" ? (
      <EmptyState
        compact
        // i18n: Inbox: title of Spam (the list of caught submissions) when it is empty.
        title={intl.formatMessage({ id: "d5ynzq8r", defaultMessage: "No spam." })}
        // i18n: Inbox: text of Spam (the list of caught submissions) when it is empty.
        body={intl.formatMessage({ id: "k9qq3zz0", defaultMessage: "Submissions the spam checks catch land here, so you can rescue a real one." })}
      />
    ) : filter === "unread" ? (
      <EmptyState
        compact
        // i18n: Inbox: title of the Unread filter when every submission has been read.
        title={intl.formatMessage({ id: "kpkv9rsh", defaultMessage: "All read." })}
        // i18n: Inbox: text of the Unread filter when every submission has been read.
        body={intl.formatMessage({ id: "rs6rpmwp", defaultMessage: "New submissions show up here until you open them." })}
      />
    ) : (
      <EmptyState
        compact
        // i18n: Inbox: title when all of the chosen form's submissions are in Spam.
        title={intl.formatMessage({ id: "mvzeujsi", defaultMessage: "Nothing in the inbox." })}
        // i18n: Inbox: text when all of the chosen form's submissions are in Spam, the list of caught submissions.
        body={intl.formatMessage({ id: "u6tu0bkg", defaultMessage: "Everything for this form is in Spam." })}
      />
    );
  } else {
    middle = (
      <>
        <div className="app-inbox__bulk">
          <input
            type="checkbox"
            className="app-inbox__check"
            checked={allChecked}
            onChange={(event) => setChecked(event.target.checked ? new Set(items.map((item) => item.id)) : new Set())}
            // i18n: Inbox: screen reader label of the checkbox that selects every submission in the list.
            aria-label={intl.formatMessage({ id: "hu42tdg1", defaultMessage: "Select all shown" })}
          />
          {checked.size ? (
            <>
              <span className="app-inbox__bulk-count">
                {/* i18n: Inbox: how many submissions are selected, beside the buttons that act on them. {count} is a number. */ intl.formatMessage(
                  { id: "iivgf35r", defaultMessage: "{count, plural, one {# selected} other {# selected}}" },
                  { count: checked.size },
                )}
              </span>
              <Button
                size="sm"
                variant="quiet"
                onClick={() =>
                  void bulk(
                    { read: true },
                    // i18n: Toast title after the selected submissions were marked read.
                    intl.formatMessage({ id: "wdvyei5p", defaultMessage: "Marked read" }),
                  )
                }
              >
                {/* i18n: Inbox: button that marks the selected submissions read. Short. */ intl.formatMessage({ id: "j1ttgyxi", defaultMessage: "Mark read" })}
              </Button>
              <Button
                size="sm"
                variant="quiet"
                onClick={() =>
                  void bulk(
                    filter === "spam" ? { spam: false } : { spam: true },
                    filter === "spam"
                      ? /* i18n: Toast title after the selected submissions were moved out of Spam, back to the inbox. */ intl.formatMessage({ id: "fsh4ovsj", defaultMessage: "Moved to the inbox" })
                      : /* i18n: Toast title after the selected submissions were moved to Spam, the inbox's list of caught submissions. */ intl.formatMessage({ id: "trcqqso9", defaultMessage: "Moved to Spam" }),
                  )
                }
              >
                {filter === "spam"
                  ? /* i18n: Inbox: button that moves the selected spam submissions back to the inbox. Short. */ intl.formatMessage({ id: "d3r684em", defaultMessage: "Not spam" })
                  : /* i18n: Inbox: button that moves the selected submissions to Spam. Short. */ intl.formatMessage({ id: "kih5knpd", defaultMessage: "Spam" })}
              </Button>
              <Button size="sm" variant="danger-quiet" icon="trash" onClick={() => void remove(items.filter((item) => checked.has(item.id)))}>
                {/* i18n: Inbox: button that deletes the selected submissions (Undo is offered). {count} is how many are selected. Short. */ intl.formatMessage(
                  { id: "ij2bueok", defaultMessage: "{count, plural, one {Delete #} other {Delete #}}" },
                  { count: checked.size },
                )}
              </Button>
            </>
          ) : (
            <span className="g-faint">
              {filter === "spam"
                ? /* i18n: Inbox: how many submissions are in Spam, the list of caught submissions. {count} is a number. */ intl.formatMessage(
                    { id: "fagv0j5d", defaultMessage: "{count, plural, one {# spam submission} other {# spam submissions}}" },
                    { count: submissions.data?.total ?? 0 },
                  )
                : /* i18n: Inbox: how many submissions the chosen form has in the list shown (all or unread). {count} is a number. */ intl.formatMessage(
                    { id: "ut7min6r", defaultMessage: "{count, plural, one {# submission} other {# submissions}}" },
                    { count: submissions.data?.total ?? 0 },
                  )}
            </span>
          )}
        </div>
        <ul className="app-inbox__rows">
          {items.map((item) => (
            <Row
              key={item.id}
              item={item}
              form={form}
              selected={item.id === shown?.id}
              checked={checked.has(item.id)}
              fresh={fresh.has(item.id)}
              onOpen={() => pick({ id: item.id })}
              onCheck={(on) => setChecked((current) => (on ? new Set([...current, item.id]) : new Set([...current].filter((id) => id !== item.id))))}
            />
          ))}
        </ul>
        {(submissions.data?.total ?? 0) > items.length ? (
          <Button variant="quiet" block onClick={() => setPages(pages + 1)}>
            {/* i18n: Inbox: button under the list that loads more submissions. */ intl.formatMessage({ id: "ioxu53xy", defaultMessage: "Show more" })}
          </Button>
        ) : null}
      </>
    );
  }

  return (
    <div className="app-screen app-inbox-screen">
      <div className="app-screen__inner app-inbox-wrap">
        {header}
        {capture.data && !capture.data.captureReachable && !noneYet ? (
          <div className="app-inbox__reach">
            <ReachText settings={capture.data} compact />
          </div>
        ) : null}
        <div className="app-inbox">
          <FormList forms={list} current={formId} onPick={(id) => pick({ form: id })} />
          <section className="app-inbox__list" aria-labelledby="inbox-list-title">
            <h2 id="inbox-list-title" className="g-sr">
              {form
                ? /* i18n: Inbox: screen reader heading of the list of submissions. {name} is the form's name. */ intl.formatMessage({ id: "p1lnu6cd", defaultMessage: "Submissions to {name}" }, { name: form.name })
                : /* i18n: Inbox: screen reader heading of the list of submissions, when no form is chosen. */ intl.formatMessage({ id: "w22yn43f", defaultMessage: "Submissions" })}
            </h2>
            {noneYet ? null : (
              <div className="app-inbox__tools">
                <Input
                  size="sm"
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  // i18n: Inbox: placeholder of the box that searches the chosen form's submissions. Answers are what visitors filled in.
                  placeholder={intl.formatMessage({ id: "r2q3mjfm", defaultMessage: "Search answers…" })}
                  // i18n: Inbox: screen reader label of the box that searches the chosen form's submissions.
                  aria-label={intl.formatMessage({ id: "jlojdl1l", defaultMessage: "Search answers" })}
                />
                <SegmentedControl
                  // i18n: Inbox: screen reader name of the control that picks which submissions show (All, Unread, Spam). Short.
                  label={intl.formatMessage({ id: "f05c3gl7", defaultMessage: "Show" })}
                  value={filter}
                  onChange={(value) => setFilter(value)}
                  options={[
                    { value: "inbox", label: /* i18n: Inbox: a choice of which submissions show: every one not in Spam. Short. */ intl.formatMessage({ id: "h18bkhtp", defaultMessage: "All" }) },
                    {
                      value: "unread",
                      label: form?.unread
                        ? /* i18n: Inbox: a choice of which submissions show: the unread ones, and how many. {count} is a number. Short. */ intl.formatMessage(
                            { id: "ewcfcqw8", defaultMessage: "Unread {count, number}" },
                            { count: form.unread },
                          )
                        : /* i18n: Inbox: a choice of which submissions show: the unread ones. Short. */ intl.formatMessage({ id: "v6kqduis", defaultMessage: "Unread" }),
                    },
                    {
                      value: "spam",
                      label: form?.spam
                        ? /* i18n: Inbox: a choice of which submissions show: Spam, the caught ones, and how many. {count} is a number. Short. */ intl.formatMessage(
                            { id: "eunzp6pk", defaultMessage: "Spam {count, number}" },
                            { count: form.spam },
                          )
                        : /* i18n: Inbox: a choice of which submissions show: Spam, the caught ones. Short. */ intl.formatMessage({ id: "a0qwuox5", defaultMessage: "Spam" }),
                    },
                  ]}
                />
              </div>
            )}
            {middle}
          </section>
          <section className="app-inbox__pane" aria-label={/* i18n: Inbox: screen reader name of the pane that shows one submission in full. */ intl.formatMessage({ id: "tpl1pj19", defaultMessage: "Submission" })}>
            {form && shown ? (
              <Detail siteId={siteId} form={form} submission={shown} onChanged={refresh} onDelete={(targets) => void remove(targets)} />
            ) : (
              <div className="app-inbox__placeholder">
                <p className="g-faint">
                  {noneYet
                    ? /* i18n: Inbox: the empty pane beside a form that has no submissions yet. */ intl.formatMessage({ id: "h84mshmr", defaultMessage: "A submission opens here." })
                    : /* i18n: Inbox: the empty pane beside the list while no submission is open. */ intl.formatMessage({ id: "kf5zvhh5", defaultMessage: "Choose a submission to read it in full." })}
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
      {capture.data && mayChangeCapture ? <CaptureSettingsDialog siteId={siteId} open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={capture.data} forms={list} /> : null}
    </div>
  );
}
