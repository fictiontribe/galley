/**
 * The list: old address → new address, permanent or temporary, a note,
 * where it came from. Virtualised by fixed row height, so ten thousand rows
 * scroll like ten. Edit in place (Enter saves, Escape cancels), add one at
 * the top, delete with Undo. There is no reordering: every host needs the
 * same order (exact addresses first, then wildcards from the most specific)
 * and the list keeps it by itself.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useIntl } from "react-intl";
import type { Redirect, RedirectIssue, RedirectStatus } from "@galley/core/redirects-info";
import { Button, IconButton, Input, ProofMark, Select, Tooltip, cx } from "@/ui";
import { KIND_OPTIONS, issuesByRow, kindOf, kindWord, newAddressParts, oldAddressParts, sourceLabel, visibleWindow } from "./words";

const ROW = 52;

export interface Row {
  redirect: Redirect;
  /** Position in the full list (what issues and saves refer to). */
  index: number;
}

/** An address that may be cut short by its column: the whole of it on hover, and on keyboard focus. */
function FullAddress({ full, children }: { full: string; children: ReactNode }) {
  return (
    <Tooltip content={<span className="g-mono redir-full">{full}</span>}>
      <span className="redir-address" tabIndex={0} aria-label={full}>
        {children}
      </span>
    </Tooltip>
  );
}

const lead = (chunks: ReactNode) => <span className="redir-address__lead">{chunks}</span>;
const code = (chunks: ReactNode) => <span className="g-mono redir-address__path">{chunks}</span>;

/** An old address as an editor reads it: "Everything under /blog/" for a wildcard. Also the Add many preview's. */
export function OldAddressText({ from }: { from: string }) {
  const intl = useIntl();
  const { wildcard, path } = oldAddressParts(from);

  if (!wildcard) return code(path);
  return (
    <>
      {intl.formatMessage(
        /* i18n: Redirects: an old address that is a wildcard, in the list and the Add many preview. {path} is the
           start of the addresses it covers, such as /blog/, shown in code type (<code>); <lead> is lighter. Not
           “rule” or “splat”. */
        { id: "osc6y0if", defaultMessage: "<lead>Everything under</lead> <code>{path}</code>" },
        { path, lead, code },
      )}
    </>
  );
}

/** A new address as an editor reads it: "/journal/ + the rest of the address" when it carries what the wildcard matched. */
export function NewAddressText({ to }: { to: string }) {
  const intl = useIntl();
  const { path, rest } = newAddressParts(to);

  if (!rest) return code(path);
  return (
    <>
      {intl.formatMessage(
        /* i18n: Redirects: a new address that takes the rest of the old one (/blog/2019/post → /journal/2019/post),
           in the list and the Add many preview. {path} is its start, such as /journal/, shown in code type
           (<code>); <lead> is lighter. Never say splat. */
        { id: "bz0rl6qv", defaultMessage: "<code>{path}</code> <lead>+ the rest of the address</lead>" },
        { path, lead, code },
      )}
    </>
  );
}

function OldAddress({ from }: { from: string }) {
  return (
    <FullAddress full={from}>
      <OldAddressText from={from} />
    </FullAddress>
  );
}

function NewAddress({ to }: { to: string }) {
  return (
    <FullAddress full={to}>
      <NewAddressText to={to} />
    </FullAddress>
  );
}

function Kind({ status }: { status: RedirectStatus }) {
  return (
    <span className="redir-kind">
      {kindWord(status)} <span className="redir-kind__code g-mono">{status}</span>
    </span>
  );
}

function ProblemMark({ issues }: { issues: RedirectIssue[] | undefined }) {
  if (!issues?.length) return <span className="redir-row__mark" aria-hidden="true" />;
  const worst = issues.some((issue) => issue.severity === "error") ? "error" : issues.some((issue) => issue.severity === "warning") ? "warning" : "info";
  const text = issues.map((issue) => issue.message).join(" ");

  return (
    <Tooltip content={text}>
      <span className={`redir-row__mark redir-row__mark--${worst}`} tabIndex={0} role="img" aria-label={text}>
        <ProofMark kind={worst === "info" ? "stet" : "bang"} />
      </span>
    </Tooltip>
  );
}

interface EditorProps {
  initial: Redirect;
  onSave: (redirect: Redirect) => Promise<boolean>;
  onCancel: () => void;
  saveLabel: string;
}

/** One row's inputs. Enter saves, Escape cancels; focus starts in the old address. */
export function RedirectEditor({ initial, onSave, onCancel, saveLabel }: EditorProps) {
  const intl = useIntl();
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [status, setStatus] = useState<RedirectStatus>(initial.status);
  const [note, setNote] = useState(initial.note ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => first.current?.focus(), []);

  const save = async () => {
    const cleanFrom = from.trim();
    const cleanTo = to.trim();

    if (!cleanFrom.startsWith("/")) {
      return setProblem(
        // i18n: Redirects: under a redirect being edited, when the old address doesn't start with a slash. /old-page/ is a sample address.
        intl.formatMessage({ id: "baf9zj3p", defaultMessage: "The old address starts with “/”, like /old-page/." }),
      );
    }
    if (!cleanTo.startsWith("/") && !/^https?:\/\//i.test(cleanTo)) {
      return setProblem(
        // i18n: Redirects: under a redirect being edited, when the new address starts with neither a slash nor https://.
        intl.formatMessage({ id: "wove9vdc", defaultMessage: "The new address starts with “/” or “https://”." }),
      );
    }
    setProblem(null);
    setBusy(true);
    const saved = await onSave({ ...initial, from: cleanFrom, to: cleanTo, status, ...(note.trim() ? { note: note.trim() } : { note: undefined }), source: initial.source ?? "manual" });

    setBusy(false);
    if (!saved) {
      setProblem(
        // i18n: Redirects: under a redirect being edited, when saving failed; a toast above says why.
        intl.formatMessage({ id: "kff9fdjm", defaultMessage: "It wasn’t saved. See the message above." }),
      );
    }
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void save();
    }
  };

  return (
    <div
      className="redir-edit"
      role="group"
      aria-label={
        initial.from
          ? /* i18n: Redirects: screen reader label of the inputs of a redirect being edited. {from} is its old address, such as /old-page/. */ intl.formatMessage(
              { id: "f0sbzt98", defaultMessage: "Edit the redirect from {from}" },
              { from: initial.from },
            )
          : /* i18n: Redirects: screen reader label of the inputs of a redirect being added. */ intl.formatMessage({ id: "w30velwl", defaultMessage: "New redirect" })
      }
      onKeyDown={onKey}
    >
      <Input
        ref={first}
        size="sm"
        mono
        value={from}
        placeholder={/* i18n-ignore: a sample page address */ "/old-page/"}
        // i18n: Redirects: screen reader label of the old address input of a redirect being edited.
        aria-label={intl.formatMessage({ id: "i48ysy6n", defaultMessage: "Old address" })}
        onChange={(event) => setFrom(event.target.value)}
      />
      <span className="redir-arrow" aria-hidden="true">→</span>
      <Input
        size="sm"
        mono
        value={to}
        placeholder={/* i18n-ignore: a sample page address */ "/new-page/"}
        // i18n: Redirects: screen reader label of the new address input of a redirect being edited.
        aria-label={intl.formatMessage({ id: "h6yxkdvp", defaultMessage: "New address" })}
        onChange={(event) => setTo(event.target.value)}
      />
      <Select
        value={String(status)}
        onChange={(value) => setStatus(Number(value) as RedirectStatus)}
        options={KIND_OPTIONS.map((option) => ({ value: option.value, label: intl.formatMessage(option.label) }))}
        // i18n: Redirects: screen reader label of the menu of a redirect's kind (permanent or temporary) when editing it.
        aria-label={intl.formatMessage({ id: "mbs6nor1", defaultMessage: "Kind" })}
      />
      <Input
        size="sm"
        value={note}
        // i18n: Redirects: placeholder of the note input of a redirect being edited.
        placeholder={intl.formatMessage({ id: "vxwzbdpn", defaultMessage: "Note (optional)" })}
        // i18n: Redirects: screen reader label of the note input of a redirect being edited.
        aria-label={intl.formatMessage({ id: "r5uw15pu", defaultMessage: "Note" })}
        onChange={(event) => setNote(event.target.value)}
      />
      <span className="redir-edit__actions">
        <Button
          size="sm"
          variant="secondary"
          busy={busy}
          // i18n: Redirects: the save button of a redirect being edited, while it saves. Short.
          busyLabel={intl.formatMessage({ id: "ruio2nbz", defaultMessage: "Saving…" })}
          onClick={() => void save()}
        >
          {saveLabel}
        </Button>
        <Button size="sm" variant="quiet" onClick={onCancel}>
          {/* i18n: Redirects: button that stops editing a redirect without saving. Short. */ intl.formatMessage({ id: "ntkoxf9r", defaultMessage: "Cancel" })}
        </Button>
      </span>
      {problem ? <p className="redir-edit__problem" role="alert">{problem}</p> : null}
    </div>
  );
}

export interface RedirectTableProps {
  rows: Row[];
  issues: RedirectIssue[];
  total: number;
  editing: number | null;
  onEdit: (index: number | null) => void;
  onSave: (index: number, redirect: Redirect) => Promise<boolean>;
  onDelete: (index: number) => void;
}

export function RedirectTable({ rows, issues, total, editing, onEdit, onSave, onDelete }: RedirectTableProps) {
  const intl = useIntl();
  const body = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ top: 0, height: 640 });
  const byRow = useMemo(() => issuesByRow(issues), [issues]);
  const window = visibleWindow(scroll.top, scroll.height, ROW, rows.length);
  const height = Math.min(rows.length * ROW, 14 * ROW);

  useEffect(() => {
    const element = body.current;

    if (!element) return;
    const observer = new ResizeObserver(() => setScroll((current) => ({ ...current, height: element.clientHeight || 640 })));

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className="redir-table"
      role="table"
      // i18n: Redirects: screen reader label of the table of redirects.
      aria-label={intl.formatMessage({ id: "y4wcrbnm", defaultMessage: "Redirects" })}
      aria-rowcount={rows.length + 1}
    >
      <div className="redir-table__head" role="row" aria-rowindex={1}>
        <span role="columnheader" className="redir-col--mark">
          <span className="g-sr">{/* i18n: Redirects: screen reader name of the table's first column, which marks a redirect's problems. */ intl.formatMessage({ id: "nxlc4gp1", defaultMessage: "Problems" })}</span>
        </span>
        <span role="columnheader">{/* i18n: Redirects: column heading: the address visitors come from. Short. */ intl.formatMessage({ id: "zmbyunat", defaultMessage: "Old address" })}</span>
        <span role="columnheader" aria-hidden="true" />
        <span role="columnheader">{/* i18n: Redirects: column heading: the address visitors are sent to. Short. */ intl.formatMessage({ id: "yo88s01b", defaultMessage: "New address" })}</span>
        <span role="columnheader">{/* i18n: Redirects: column heading: permanent or temporary. Short. */ intl.formatMessage({ id: "kq775khm", defaultMessage: "Kind" })}</span>
        <span role="columnheader" className="redir-col--source">
          {/* i18n: Redirects: column heading: where a redirect came from (added here, an import, a pasted list). Short. */ intl.formatMessage({ id: "gxbxeex7", defaultMessage: "Came from" })}
        </span>
        <span role="columnheader">
          <span className="g-sr">{/* i18n: Redirects: screen reader name of the table's last column, with each row's edit and delete buttons. */ intl.formatMessage({ id: "bkny4ms8", defaultMessage: "Actions" })}</span>
        </span>
      </div>
      <div ref={body} className="redir-table__body" style={{ blockSize: Math.max(height, ROW) }} onScroll={(event) => setScroll({ top: event.currentTarget.scrollTop, height: event.currentTarget.clientHeight })} tabIndex={-1}>
        <div style={{ blockSize: rows.length * ROW, position: "relative" }}>
          {rows.slice(window.start, window.end).map((row, offset) => {
            const position = window.start + offset;
            const { redirect, index } = row;

            return (
              <div key={`${index}:${redirect.from}`} role="row" aria-rowindex={position + 2} className={cx("redir-row", editing === index && "redir-row--editing")} style={{ transform: `translateY(${position * ROW}px)` }}>
                {editing === index ? (
                  <RedirectEditor
                    initial={redirect}
                    // i18n: Redirects: the button that saves a redirect being edited in the list. Short.
                    saveLabel={intl.formatMessage({ id: "hdrw7a6s", defaultMessage: "Save" })}
                    onCancel={() => onEdit(null)}
                    onSave={(next) => onSave(index, next)}
                  />
                ) : (
                  <>
                    <span role="cell" className="redir-col--mark">
                      <ProblemMark issues={byRow.get(index)} />
                    </span>
                    <span role="cell" className="redir-cell">
                      <OldAddress from={redirect.from} />
                    </span>
                    <span role="cell" className="redir-arrow" aria-label={/* i18n: Redirects: screen reader words for the arrow between an old address and its new one. */ intl.formatMessage({ id: "w3m75l9i", defaultMessage: "goes to" })}>
                      →
                    </span>
                    <span role="cell" className="redir-cell redir-cell--stack">
                      <NewAddress to={redirect.to} />
                      {redirect.note ? (
                        <span className="redir-note" title={redirect.note}>
                          {redirect.note}
                        </span>
                      ) : null}
                    </span>
                    <span
                      role="cell"
                      className="redir-cell"
                      // i18n: Redirects: tooltip of a redirect's kind in the list. {status} is its status code (301, 302, 307, 308).
                      title={intl.formatMessage({ id: "ikew8apw", defaultMessage: "{kind, select, permanent {Permanent} other {Temporary}} ({status})" }, { kind: kindOf(redirect.status), status: redirect.status })}
                    >
                      <Kind status={redirect.status} />
                    </span>
                    <span role="cell" className="redir-col--source redir-cell g-faint" title={sourceLabel(redirect.source)}>
                      {sourceLabel(redirect.source)}
                    </span>
                    <span role="cell" className="redir-row__actions">
                      <IconButton
                        icon="settings"
                        // i18n: Redirects: icon button on a row that edits it, and its tooltip. {from} is the redirect's old address, such as /old-page/.
                        label={intl.formatMessage({ id: "gafwlsxr", defaultMessage: "Edit the redirect from {from}" }, { from: redirect.from })}
                        onClick={() => onEdit(index)}
                      />
                      <IconButton
                        icon="trash"
                        // i18n: Redirects: icon button on a row that deletes it, and its tooltip. {from} is the redirect's old address, such as /old-page/.
                        label={intl.formatMessage({ id: "ttyqya7s", defaultMessage: "Delete the redirect from {from}" }, { from: redirect.from })}
                        onClick={() => onDelete(index)}
                      />
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {rows.length < total ? (
        <p className="redir-table__foot g-hint">
          {/* i18n: Redirects: under the list when a search or filter hides some. {shown} redirects are in the list out of {total}. */ intl.formatMessage(
            { id: "oyy4o7hy", defaultMessage: "Showing {shown, number} of {total, number}." },
            { shown: rows.length, total },
          )}
        </p>
      ) : null}
    </div>
  );
}
