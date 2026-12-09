/**
 * "Add many": paste a list or drop a file, and see straight away what was
 * understood — the format, how many, a preview — with the problems in
 * groups and one choice each. Nothing is added until the person confirms;
 * then it lands as one pending change. Every choice re-asks the server, so
 * what is confirmed is exactly what was reviewed.
 */
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { useIntl } from "react-intl";
import type { ImportProblem, ImportResolutions, ImportReview, RedirectHostId, RedirectImportSource, RedirectsOverview } from "@galley/core/redirects-info";
import { api, errorShape } from "@/lib/api";
import { notify } from "@/lib/stores/toasts";
import { Badge, Button, Dialog, ErrorState, Icon, ProofMark, SegmentedControl, Spinner, Textarea, cx } from "@/ui";
import { chooseHost, setOverview } from "./data";
import { NewAddressText, OldAddressText } from "./RedirectTable";
import { importName, kindWord } from "./words";

// i18n-ignore: sample lines of redirects (page addresses), the same in every language.
const EXAMPLE = "/old-page/, /new-page/\n/2019/05/notes/  /blog/notes/  301\nhttps://www.example.com/team/  /about/";

const code = (chunks: ReactNode) => <span className="g-mono">{chunks}</span>;

interface Input {
  text?: string;
  path?: string;
  filename?: string;
  label?: string;
}

function ProblemGroup({ problem, onResolve }: { problem: ImportProblem; onResolve: (key: keyof ImportResolutions, value: string) => void }) {
  const intl = useIntl();
  const [open, setOpen] = useState(problem.severity === "error");
  const tone = problem.severity === "error" ? "danger" : problem.severity === "warning" ? "warning" : "info";

  return (
    <li className={`redir-problem redir-problem--${tone}`}>
      <div className="redir-problem__head">
        <ProofMark kind={problem.severity === "info" ? "stet" : "bang"} className="redir-problem__mark" />
        <div className="redir-problem__text">
          <p className="redir-problem__title">{problem.title}</p>
          <p className="redir-problem__body">{problem.body}</p>
        </div>
      </div>
      <div className="redir-problem__resolve">
        {problem.resolution && problem.resolution.options.length > 1 ? (
          <SegmentedControl label={problem.title} value={problem.resolution.value} options={problem.resolution.options} onChange={(value) => onResolve(problem.resolution!.key, value)} />
        ) : problem.resolution?.options.length === 1 && problem.resolution.value !== problem.resolution.options[0]!.value ? (
          <Button size="sm" variant={problem.severity === "error" ? "primary" : "secondary"} onClick={() => onResolve(problem.resolution!.key, problem.resolution!.options[0]!.value)}>
            {problem.resolution.options[0]!.label}
          </Button>
        ) : problem.resolution?.options.length === 1 ? (
          <Badge tone="neutral" mark={null}>
            {problem.resolution.options[0]!.label}
          </Badge>
        ) : null}
      </div>
      {problem.examples.length ? (
        <>
          <button type="button" className="app-link-button redir-problem__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open
              ? /* i18n: Add many: link-style button that hides the sample lines under a problem. Short. */ intl.formatMessage({ id: "tixib6ht", defaultMessage: "Hide them" })
              : problem.count > problem.examples.length
                ? /* i18n: Add many: link-style button that shows sample lines under a problem when there are more than it shows. {count} is how many it shows. Short. */ intl.formatMessage(
                    { id: "fyl8pbnk", defaultMessage: "{count, plural, one {Show the first #} other {Show the first #}}" },
                    { count: problem.examples.length },
                  )
                : /* i18n: Add many: link-style button that shows the lines a problem is about. Short. */ intl.formatMessage({ id: "lhx8j6ik", defaultMessage: "Show them" })}
          </button>
          {open ? (
            <ul className="redir-problem__examples">
              {problem.examples.map((example, index) => (
                <li key={`${example.line ?? index}:${example.from}`}>
                  {example.line !== undefined ? (
                    <span className="redir-problem__line g-mono">
                      {/* i18n: Add many: the line number of a sample line under a problem. {line} is the number. Short. */ intl.formatMessage({ id: "jvd2gqdu", defaultMessage: "Line {line}" }, { line: example.line })}
                    </span>
                  ) : null}
                  <span className="g-mono redir-problem__from">{example.from}</span>
                  {example.to ? <span className="g-mono g-faint">{` → ${example.to}`}</span> : null}
                  {example.detail ? <span className="redir-problem__detail">{example.detail}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </li>
  );
}

function Preview({ review }: { review: ImportReview }) {
  const intl = useIntl();
  const rows = review.preview.filter((row) => row.state !== "same").slice(0, 200);

  if (!rows.length) return null;
  return (
    <div className="redir-preview">
      <p className="g-eyebrow">{/* i18n: Add many: heading over the preview of the redirects the list would add or change. */ intl.formatMessage({ id: "v163l4k3", defaultMessage: "What will be added" })}</p>
      <div
        className="redir-preview__table"
        role="table"
        // i18n: Add many: screen reader label of the preview table.
        aria-label={intl.formatMessage({ id: "fhpaopjt", defaultMessage: "Redirects to be added" })}
      >
        {rows.map((row) => (
          <div key={row.from} role="row" className="redir-preview__row">
            <span role="cell">
              {row.state === "new" ? (
                <Badge tone="insert">{/* i18n: Add many: badge on a preview row that adds a redirect. Short. */ intl.formatMessage({ id: "od6hr8dl", defaultMessage: "New" })}</Badge>
              ) : (
                <Badge tone="change">{/* i18n: Add many: badge on a preview row that changes a redirect already in the list. Short. */ intl.formatMessage({ id: "n6bdtpxn", defaultMessage: "Changed" })}</Badge>
              )}
            </span>
            <span role="cell" className="redir-cell" title={row.from}>
              <OldAddressText from={row.from} />
            </span>
            <span role="cell" className="redir-arrow" aria-label={/* i18n: Add many: screen reader words for the arrow between an old address and its new one. */ intl.formatMessage({ id: "dyz04dlr", defaultMessage: "goes to" })}>
              →
            </span>
            <span role="cell" className="redir-cell" title={row.to}>
              <NewAddressText to={row.to} />
            </span>
            <span role="cell" className="redir-kind">
              {kindWord(row.status)} <span className="redir-kind__code g-mono">{row.status}</span>
            </span>
          </div>
        ))}
      </div>
      {review.counts.add + review.counts.change > rows.length ? (
        <p className="g-hint">
          {/* i18n: Add many: under the preview, which shows the first 200: how many more redirects the list adds or changes. */ intl.formatMessage(
            { id: "h61lba1o", defaultMessage: "{count, plural, one {And # more.} other {And # more.}}" },
            { count: review.counts.add + review.counts.change - rows.length },
          )}
        </p>
      ) : null}
    </div>
  );
}

export interface AddManyDialogProps {
  siteId: string;
  open: boolean;
  onClose: () => void;
  overview: RedirectsOverview;
  /** Open straight on a file in the site (the WordPress import's list). */
  start?: RedirectImportSource | null;
  /** The host shown as chosen but not saved yet (before the first redirect): saved with these. */
  detected?: RedirectHostId | null;
}

export function AddManyDialog({ siteId, open, onClose, overview, start, detected = null }: AddManyDialogProps) {
  const intl = useIntl();
  const [input, setInput] = useState<Input>({ text: "" });
  const [mode, setMode] = useState<"add" | "replace">("add");
  const [resolutions, setResolutions] = useState<ImportResolutions>({});
  const [siteHosts, setSiteHosts] = useState<string[]>([]);
  const [review, setReview] = useState<ImportReview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [checking, setChecking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const asked = useRef(0);

  useEffect(() => {
    if (!open) return;
    setInput(start ? { path: start.path, label: importName(start) } : { text: "" });
    setMode("add");
    setResolutions({});
    setSiteHosts([]);
    setReview(null);
    setError(null);
  }, [open, start]);

  const body = () => ({ ...(input.path ? { path: input.path } : { text: input.text ?? "" }), ...(input.filename ? { filename: input.filename } : {}), mode, resolutions, ...(siteHosts.length ? { siteHosts } : {}) });

  // Ask again whenever the input or a choice changes; only the newest answer counts.
  useEffect(() => {
    if (!open) return;
    if (!input.path && !(input.text ?? "").trim()) {
      setReview(null);
      return;
    }
    const ticket = ++asked.current;
    const timer = setTimeout(
      () => {
        setChecking(true);
        api("POST /api/sites/:siteId/redirects/review", { params: { siteId }, body: body() })
          .then((result) => {
            if (ticket !== asked.current) return;
            setReview(result);
            setError(null);
          })
          .catch((caught: unknown) => {
            if (ticket === asked.current) setError(caught);
          })
          .finally(() => {
            if (ticket === asked.current) setChecking(false);
          });
      },
      input.path ? 0 : 350
    );

    return () => clearTimeout(timer);
    // body() reads exactly these.
  }, [open, input, mode, resolutions, siteHosts, siteId]);

  const readFile = async (file: File) => {
    if (file.size > 20 * 1024 * 1024) {
      // i18n: Add many: when the chosen or dropped file is too big to read.
      const tooBig = intl.formatMessage({ id: "mqgnhr2r", defaultMessage: "That file is larger than 20 MB. Split it into smaller files." });
      setError(new Error(tooBig));
      return;
    }
    setInput({ text: await file.text(), filename: file.name, label: file.name });
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];

    if (file) void readFile(file);
  };
  const confirm = async () => {
    if (!review) return;
    setAdding(true);
    try {
      if (detected) await chooseHost(siteId, detected);
      const result = await api("POST /api/sites/:siteId/redirects/import", { params: { siteId }, body: { ...body(), baseHash: overview.hash } });

      setOverview(siteId, result.overview);
      const added = result.review.counts.add + result.review.counts.change;

      notify({
        tone: "success",
        // i18n: Add many: toast title once the list's redirects are added. {count} is how many.
        title: intl.formatMessage({ id: "l4nwrxkg", defaultMessage: "{count, plural, one {# redirect added} other {# redirects added}}" }, { count: added }),
        // i18n: Add many: toast body once the list's redirects are added. Proof is the screen of changes waiting to be published.
        body: intl.formatMessage({ id: "tju77jhv", defaultMessage: "They’re one change in Proof, with the host’s file updated beside them." }),
      });
      onClose();
    } catch (caught) {
      const shape = errorShape(caught);

      notify({
        tone: "danger",
        // i18n: Add many: toast title when adding the list's redirects failed. The server's reason follows.
        title: intl.formatMessage({ id: "pzsckk3w", defaultMessage: "Couldn’t add the redirects" }),
        body: shape.message,
        detail: shape.detail,
      });
    } finally {
      setAdding(false);
    }
  };

  const adds = review ? review.counts.add + review.counts.change : 0;
  const blocked = Boolean(review && review.blocking > 0);
  const empty = !input.path && !(input.text ?? "").trim();

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      // i18n: Title of the Add many dialog on Redirects.
      title={intl.formatMessage({ id: "rxlqfpus", defaultMessage: "Add many redirects" })}
      // i18n: Under the title of the Add many dialog. _redirects and .htaccess are file names; nginx is a product name.
      description={intl.formatMessage({ id: "mujpbo3g", defaultMessage: "Paste a list, or drop a file: a spreadsheet, a _redirects file, .htaccess or nginx lines, a Cloudflare list. Nothing is added until you confirm." })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {/* i18n: Add many: closes the dialog without adding anything. */ intl.formatMessage({ id: "ss20jils", defaultMessage: "Not now" })}
          </Button>
          <Button
            variant="primary"
            busy={adding}
            // i18n: Add many: the add button while the redirects are being added. Short.
            busyLabel={intl.formatMessage({ id: "j7sqemkv", defaultMessage: "Adding…" })}
            disabled={!review || adds === 0 || blocked || checking}
            onClick={() => void confirm()}
          >
            {review && adds > 0
              ? /* i18n: Add many: the button that adds the list's redirects. {count} is how many it adds or changes. */ intl.formatMessage(
                  { id: "ory38k67", defaultMessage: "{count, plural, one {Add # redirect} other {Add # redirects}}" },
                  { count: adds },
                )
              : /* i18n: Add many: the add button before a list has been read. */ intl.formatMessage({ id: "wijj14tm", defaultMessage: "Add redirects" })}
          </Button>
        </>
      }
    >
      <div className="redir-many">
        <div className="redir-many__source">
          {input.path || input.filename ? (
            <div className="redir-many__file">
              <Icon name="page" />
              <span>{input.label ?? input.filename ?? input.path}</span>
              <Button size="sm" variant="quiet" onClick={() => setInput({ text: "" })}>
                {/* i18n: Add many: drops the chosen file and goes back to the box for pasting a list. */ intl.formatMessage({ id: "i3ug4y35", defaultMessage: "Paste instead" })}
              </Button>
            </div>
          ) : (
            <div className={cx("redir-many__drop", dragging && "redir-many__drop--on")} onDragOver={(event) => (event.preventDefault(), setDragging(true))} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
              <Textarea
                mono
                rows={7}
                maxRows={14}
                value={input.text ?? ""}
                placeholder={EXAMPLE}
                // i18n: Add many: screen reader label of the box for pasting a list of redirects.
                aria-label={intl.formatMessage({ id: "mxf5gxrl", defaultMessage: "Redirects to add, one per line" })}
                onChange={(event) => setInput({ text: event.target.value })}
                data-autofocus
              />
              <div className="redir-many__actions">
                <Button size="sm" variant="secondary" icon="upload" onClick={() => fileInput.current?.click()}>
                  {/* i18n: Add many: button that opens a file picker for a list of redirects. */ intl.formatMessage({ id: "ekz4z8xg", defaultMessage: "Choose a file…" })}
                </Button>
                <span className="g-hint">{/* i18n: Add many: after the Choose a file… button: a file can be dropped on the box too. */ intl.formatMessage({ id: "fq1bk6cq", defaultMessage: "or drop it here" })}</span>
                <input ref={fileInput} type="file" hidden accept=".csv,.tsv,.txt,.json,.conf,.htaccess,.mjs,text/*" onChange={(event) => event.target.files?.[0] && void readFile(event.target.files[0])} />
              </div>
            </div>
          )}
          {overview.imports.length && !input.path ? (
            <div className="redir-many__offers">
              {overview.imports.map((source) => (
                <Button key={source.path} size="sm" variant="quiet" icon="download" onClick={() => setInput({ path: source.path, label: importName(source) })}>
                  {/* i18n: Add many: a button that reads a list of redirects already in the site. {source} names it (such as “The WordPress import's redirects”); {count} is how many it has. */ intl.formatMessage(
                    { id: "ibkk5xk3", defaultMessage: "{source} ({count, number})" },
                    { source: importName(source), count: source.count },
                  )}
                </Button>
              ))}
            </div>
          ) : null}
          <SegmentedControl
            // i18n: Add many: label of the choice between adding to the redirects already here and replacing them.
            label={intl.formatMessage({ id: "sivqrdz5", defaultMessage: "What to do with the list already here" })}
            value={mode}
            onChange={setMode}
            options={[
              { value: "add", label: /* i18n: Add many: keep the redirects already here and add the new ones. Short (a segmented control). */ intl.formatMessage({ id: "fj6hhwtw", defaultMessage: "Add to the list" }) },
              { value: "replace", label: /* i18n: Add many: the new list takes the place of the redirects already here. Short (a segmented control). */ intl.formatMessage({ id: "vz3fkj9n", defaultMessage: "Replace the list" }) },
            ]}
          />
        </div>

        <div className="redir-many__review" aria-live="polite" aria-busy={checking}>
          {empty ? (
            <p className="redir-many__idle">
              {/* i18n: Add many: beside the empty box, how to write the list. */ intl.formatMessage({
                id: "ru9dh89i",
                defaultMessage: "One redirect per line: the old address, then the new one. Full addresses of this site are shortened to their path.",
              })}
            </p>
          ) : error && !review ? (
            <ErrorState
              compact
              // i18n: Add many: error title when the pasted list or file couldn't be read. The reason follows.
              title={intl.formatMessage({ id: "z3dzo7or", defaultMessage: "Couldn’t read the list" })}
              error={error}
            />
          ) : !review ? (
            <Spinner label={/* i18n: Add many: screen reader label of the spinner while the list is first read. */ intl.formatMessage({ id: "ryd0bo62", defaultMessage: "Reading the list" })} />
          ) : (
            <>
              <p className="redir-many__summary">
                <strong>
                  {/* i18n: Add many: how many lines of the pasted list or file were read as redirects. The format's name follows. */ intl.formatMessage(
                    { id: "ifb8t2lb", defaultMessage: "Understood {count, plural, one {# line} other {# lines}}" },
                    { count: review.understood },
                  )}
                </strong>
                <span className="g-faint">{` · ${review.formatLabel}`}</span>
                {checking ? <Spinner label={/* i18n: Add many: screen reader label of the spinner while a changed list or choice is read again. */ intl.formatMessage({ id: "ayte4dhk", defaultMessage: "Checking" })} /> : null}
              </p>
              <dl className="redir-tally">
                <div>
                  <dt>{/* i18n: Add many: a tally over a number: redirects the list adds. Short. */ intl.formatMessage({ id: "am6c7xn8", defaultMessage: "New" })}</dt>
                  <dd>{review.counts.add.toLocaleString()}</dd>
                </div>
                <div>
                  <dt>{/* i18n: Add many: a tally over a number: redirects in the list already, which it changes. Short. */ intl.formatMessage({ id: "rikhz832", defaultMessage: "Changed" })}</dt>
                  <dd>{review.counts.change.toLocaleString()}</dd>
                </div>
                <div>
                  <dt>{/* i18n: Add many: a tally over a number: redirects in the list already, exactly the same. Short. */ intl.formatMessage({ id: "qfqy3tul", defaultMessage: "Already there" })}</dt>
                  <dd>{review.counts.same.toLocaleString()}</dd>
                </div>
                <div>
                  <dt>{/* i18n: Add many: a tally over a number: lines that won't be added. Short. */ intl.formatMessage({ id: "o8lsrw73", defaultMessage: "Left out" })}</dt>
                  <dd>{review.counts.leftOut.toLocaleString()}</dd>
                </div>
              </dl>
              {review.unknownHosts.length ? (
                <div className="redir-many__hosts">
                  {review.unknownHosts.slice(0, 3).map((host) => (
                    <p key={host.host}>
                      <span>
                        {/* i18n: Add many: full addresses in the list are on a domain this app doesn't know as the site's. {count} is how many; {host} the domain, in code type. */ intl.formatMessage(
                          { id: "wkbensi6", defaultMessage: "{count, plural, one {# old address is} other {# old addresses are}} on <code>{host}</code>. Is that this site?" },
                          { count: host.count, host: host.host, code },
                        )}
                      </span>{" "}
                      <Button size="sm" variant="secondary" onClick={() => setSiteHosts([...siteHosts, host.host])}>
                        {/* i18n: Add many: answers yes to “Is that this site?”: addresses on that domain are read as this site's own. */ intl.formatMessage({ id: "dzw4l126", defaultMessage: "Yes, read them as this site’s" })}
                      </Button>
                    </p>
                  ))}
                </div>
              ) : null}
              {review.problems.length ? (
                <ul className="redir-problems">
                  {review.problems.map((problem) => (
                    <ProblemGroup key={`${problem.code}:${problem.title}`} problem={problem} onResolve={(key, value) => setResolutions({ ...resolutions, [key]: key === "missingStatus" ? Number(value) : value })} />
                  ))}
                </ul>
              ) : (
                <p className="redir-many__clean">
                  <ProofMark kind="reg" /> {/* i18n: Add many: when the list has no problems. */ intl.formatMessage({ id: "eq9yuz9x", defaultMessage: "Every line reads cleanly." })}
                </p>
              )}
              {blocked ? (
                <p className="redir-many__blocked" role="status">
                  {/* i18n: Add many: when the list has redirects that lead back to where they started; the problem above offers to leave them out. */ intl.formatMessage({ id: "du0vmgpi", defaultMessage: "Loops can’t be added. Leave them out to continue." })}
                </p>
              ) : null}
              <Preview review={review} />
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
