/**
 * Step 1 — where is it? The address, checked as it is typed (is it
 * WordPress, can its content be read, how much is there), or an export file
 * dropped in. A problem comes with its way forward: an application password
 * for a site that hides its content, the export file for anything else.
 */
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { useIntl } from "react-intl";
import type { ImportInspection, ImportSource, ImportUpload } from "@galley/core/types";
import { api, errorShape } from "@/lib/api";
import { bytes } from "@/lib/format";
import { message } from "@/lib/intl";
import { Button, Field, Icon, Input, ProofMark, Spinner, cx } from "@/ui";
import { uploadExport } from "./data";
import { WP_ALL_CONTENT, WP_TOOLS_EXPORT, addressReady, exportFileProblem, inspectionFacts, shortAddress } from "./logic";

// i18n: The button on WordPress's export screen that saves the export file, quoted in Bring your WordPress site. Use the label WordPress shows in your language.
const WP_DOWNLOAD_EXPORT_FILE = message({ id: "k87ti7sd", defaultMessage: "Download Export File" });
/* i18n: WordPress's menu path to where application passwords are made, quoted in Bring your WordPress site. Use the
   labels WordPress shows in your language (Users, then Profile, then its Application passwords section); › joins them. */
const WP_APPLICATION_PASSWORDS = message({ id: "ubb7tlmd", defaultMessage: "Users › Profile › Application passwords" });

interface SourceStepProps {
  siteId: string;
  /** The look that passed, with its source, or null while there is none. */
  onReady: (ready: { source: ImportSource; look: ImportInspection } | null) => void;
  initial: { source: ImportSource; look: ImportInspection } | null;
}

type Check = { state: "idle" } | { state: "checking"; address: string } | { state: "done"; look: ImportInspection; source: ImportSource } | { state: "failed"; message: string };

function Facts({ look }: { look: ImportInspection }) {
  const intl = useIntl();
  return (
    <ul className="imp-facts" aria-label={/* i18n: Screen reader name of the counts of what a WordPress site has (posts, pages, images), in Bring your WordPress site. */ intl.formatMessage({ id: "cdfd7k0l", defaultMessage: "What the site has" })}>
      {inspectionFacts(look).map((fact) => (
        <li key={fact.label} className={cx("imp-fact", fact.muted && "imp-fact--muted")}>
          <span className="imp-fact__value">{fact.value}</span>
          <span className="imp-fact__label">{fact.label}</span>
        </li>
      ))}
    </ul>
  );
}

function Found({ look }: { look: ImportInspection }) {
  const intl = useIntl();
  return (
    <div className="imp-found" role="status">
      <div className="imp-found__head">
        <span className="imp-found__mark" aria-hidden="true">
          <Icon name="check" />
        </span>
        <div>
          <p className="imp-found__title">{look.title || shortAddress(look.siteUrl)}</p>
          <p className="imp-found__meta">
            {intl.formatMessage(
              /* i18n: Under the name of the WordPress site found, in Bring your WordPress site. {kind} is file for an export
                 file, else a site at {address} (for example “www.example.com”). {signedIn} is yes when an application
                 password was given, which brings drafts and private pages too. WordPress stays as it is. */
              { id: "ah6ybe6p", defaultMessage: "{kind, select, file {A WordPress export file} other {A WordPress site at {address}}}{signedIn, select, yes { · signed in, so drafts and private pages come too} other {}}" },
              { kind: look.kind === "file" ? "file" : "address", address: shortAddress(look.siteUrl), signedIn: look.signedIn ? "yes" : "no" },
            )}
          </p>
        </div>
      </div>
      <Facts look={look} />
      {look.builderPages ? (
        <p className="imp-found__note">
          {intl.formatMessage(
            // i18n: Under what a WordPress site has, in Bring your WordPress site. {count} is how many pages were made with a page builder (a WordPress layout plugin); the next step explains.
            { id: "h94gaxg7", defaultMessage: "{count, plural, one {# page was made with a page builder — you’ll see what that means next.} other {# pages were made with a page builder — you’ll see what that means next.}}" },
            { count: look.builderPages },
          )}
        </p>
      ) : null}
      {look.notes.map((note) => (
        <p key={note} className="imp-found__note">
          <Icon name="warning" />
          <span>{note}</span>
        </p>
      ))}
    </div>
  );
}

function ExportHowTo() {
  const intl = useIntl();
  const strong = (chunks: ReactNode[]) => <strong>{chunks}</strong>;
  return (
    <ol className="imp-howto">
      <li>
        {intl.formatMessage(
          // i18n: Step 1 of how to export a WordPress site. {menu} is WordPress's “Tools › Export”, as WordPress shows it in your language; <strong> is bold.
          { id: "tcbsaeuu", defaultMessage: "In WordPress, open <strong>{menu}</strong>." },
          { menu: intl.formatMessage(WP_TOOLS_EXPORT), strong },
        )}
      </li>
      <li>
        {intl.formatMessage(
          /* i18n: Step 2 of how to export a WordPress site. {option} is WordPress's “All content” and {button} its “Download
             Export File”, each as WordPress shows them in your language; <strong> is bold. */
          { id: "jy72mq31", defaultMessage: "Choose <strong>{option}</strong> and press <strong>{button}</strong>." },
          { option: intl.formatMessage(WP_ALL_CONTENT), button: intl.formatMessage(WP_DOWNLOAD_EXPORT_FILE), strong },
        )}
      </li>
      <li>{/* i18n: Step 3 of how to export a WordPress site. Keep “.xml”. */ intl.formatMessage({ id: "v9pyedcq", defaultMessage: "Drop the file it saves (it ends in .xml) here." })}</li>
    </ol>
  );
}

export function SourceStep({ siteId, onReady, initial }: SourceStepProps) {
  const intl = useIntl();
  const [mode, setMode] = useState<"address" | "file">(initial?.source.kind === "file" ? "file" : "address");
  const [address, setAddress] = useState(initial?.source.kind === "address" ? initial.source.address : "");
  const [signIn, setSignIn] = useState(Boolean(initial?.source.kind === "address" && initial.source.user));
  const [user, setUser] = useState(initial?.source.kind === "address" ? (initial.source.user ?? "") : "");
  const [password, setPassword] = useState(initial?.source.kind === "address" ? (initial.source.password ?? "") : "");
  const [check, setCheck] = useState<Check>(initial ? { state: "done", look: initial.look, source: initial.source } : { state: "idle" });
  const [upload, setUpload] = useState<{ name: string; size: number; fraction: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const ticket = useRef(0);

  const look = async (source: ImportSource, label: string) => {
    const mine = ++ticket.current;
    setCheck({ state: "checking", address: label });
    onReady(null);
    try {
      const answer = await api("POST /api/sites/:siteId/import/inspect", { params: { siteId }, body: { source } });
      if (mine !== ticket.current) return;
      setCheck({ state: "done", look: answer, source });
      onReady(answer.ok ? { source, look: answer } : null);
    } catch (error) {
      if (mine !== ticket.current) return;
      setCheck({ state: "failed", message: errorShape(error).message });
    }
  };

  const addressSource = (): ImportSource => ({ kind: "address", address: address.trim(), ...(signIn && user.trim() && password ? { user: user.trim(), password } : {}) });

  // The address is looked at a moment after typing stops — never per keystroke.
  useEffect(() => {
    if (mode !== "address") return;
    if (initial && check.state === "done" && initial.source.kind === "address" && initial.source.address === address) return;
    if (!addressReady(address)) {
      ticket.current += 1;
      setCheck({ state: "idle" });
      onReady(null);
      return;
    }
    // Half-filled sign-in waits for the other half; both empty is an ordinary look.
    if (signIn && Boolean(user.trim()) !== Boolean(password)) return;
    const timer = setTimeout(() => void look(addressSource(), shortAddress(address)), 650);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, mode, signIn, user, password]);

  const takeFile = async (file: File) => {
    const problem = exportFileProblem(file);
    setMode("file");
    if (problem) {
      setUpload(null);
      setCheck({ state: "failed", message: problem });
      onReady(null);
      return;
    }
    setUpload({ name: file.name, size: file.size, fraction: 0 });
    setCheck({ state: "checking", address: file.name });
    onReady(null);
    try {
      const done: ImportUpload = await uploadExport(siteId, file, (fraction) => setUpload((current) => (current ? { ...current, fraction } : current)));
      await look({ kind: "file", uploadId: done.id }, file.name);
    } catch (error) {
      setCheck({ state: "failed", message: errorShape(error).message });
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) void takeFile(file);
  };

  const problem = check.state === "done" && !check.look.ok ? check.look.problem : undefined;

  return (
    <div className="imp-source" onDragOver={(event) => (event.preventDefault(), setDragging(true))} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
      {mode === "address" ? (
        <>
          <Field label={/* i18n: Hidden label of Bring your WordPress site's address box: the old WordPress site's address. */ intl.formatMessage({ id: "dsotpva9", defaultMessage: "The site’s address" })} hideLabel>
            <Input
              className="imp-address"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && addressReady(address)) {
                  event.preventDefault();
                  void look(addressSource(), shortAddress(address));
                }
              }}
              placeholder={/* i18n-ignore: a sample address */ "example.com"}
              inputMode="url"
              autoComplete="url"
              spellCheck={false}
              // i18n: Screen reader name of Bring your WordPress site's address box: the old WordPress site's address.
              aria-label={intl.formatMessage({ id: "zp1fq9iv", defaultMessage: "The site’s address" })}
              data-autofocus
            />
          </Field>
          {signIn ? (
            <div className="imp-signin">
              <div className="imp-signin__head">
                <p className="imp-signin__lede">
                  {intl.formatMessage(
                    /* i18n: In Bring your WordPress site, to read a site that hides its content. “Application password” is a
                       WordPress feature: use the name WordPress shows in your language. {path} is WordPress's “Users › Profile ›
                       Application passwords”, as WordPress shows it in your language; <strong> is bold. */
                    { id: "qk6d4l2z", defaultMessage: "Make an <strong>application password</strong> in WordPress under <strong>{path}</strong>. It’s used for this import only and never saved." },
                    { path: intl.formatMessage(WP_APPLICATION_PASSWORDS), strong: (chunks) => <strong>{chunks}</strong> },
                  )}
                </p>
                <Button size="sm" variant="quiet" onClick={() => (setSignIn(false), setUser(""), setPassword(""))}>
                  {/* i18n: Button in Bring your WordPress site that hides the user name and application password fields. */ intl.formatMessage({ id: "godlb55r", defaultMessage: "Don’t sign in" })}
                </Button>
              </div>
              <div className="imp-signin__fields">
                <Field label={/* i18n: Label of the field for the user name on the old WordPress site. */ intl.formatMessage({ id: "glasdxuc", defaultMessage: "WordPress user name" })}>
                  <Input value={user} onChange={(event) => setUser(event.target.value)} autoComplete="username" spellCheck={false} />
                </Field>
                <Field label={/* i18n: Label of the field for a WordPress application password. “Application password” is a WordPress feature: use the name WordPress shows in your language. */ intl.formatMessage({ id: "eqy1xew5", defaultMessage: "Application password" })}>
                  <Input value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete="off" spellCheck={false} placeholder={/* i18n-ignore: a sample application password */ "abcd efgh ijkl mnop qrst uvwx"} />
                </Field>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      <div className="imp-check" aria-live="polite">
        {check.state === "checking" ? (
          <p className="imp-check__busy">
            <Spinner label={/* i18n: Screen reader text of the spinner while Bring your WordPress site checks an address or a file. */ intl.formatMessage({ id: "bvk7t5oy", defaultMessage: "Checking" })} />
            <span>
              {upload && upload.fraction < 1
                ? intl.formatMessage(
                    // i18n: While an export file uploads. {name} is the file's name; {percent} how much of it is sent, with its % sign (“42%”); {size} its size (for example “12 MB”).
                    { id: "rrjhl60x", defaultMessage: "Uploading {name} — {percent} of {size}" },
                    { name: upload.name, percent: intl.formatNumber(upload.fraction, { style: "percent" }), size: bytes(upload.size) },
                  )
                : intl.formatMessage(
                    // i18n: While Bring your WordPress site reads an address or an uploaded file. {address} is the site's address (for example “www.example.com”) or the file's name.
                    { id: "f3bfbz9r", defaultMessage: "Looking at {address}…" },
                    { address: check.address },
                  )}
            </span>
          </p>
        ) : check.state === "failed" ? (
          <div className="imp-problem" role="alert">
            <ProofMark kind="bang" />
            <p>{check.message}</p>
          </div>
        ) : check.state === "done" && check.look.ok ? (
          <Found look={check.look} />
        ) : problem ? (
          <div className="imp-problem" role="alert">
            <ProofMark kind="bang" />
            <div className="imp-problem__body">
              <p>{problem.message}</p>
              <div className="imp-problem__actions">
                {problem.offer.includes("password") && !signIn ? (
                  <Button size="sm" variant="secondary" icon="key" onClick={() => setSignIn(true)}>
                    {/* i18n: Button in Bring your WordPress site, when the site hides its content, that shows the sign-in fields. “Application password” is a WordPress feature: use the name WordPress shows in your language. */ intl.formatMessage({ id: "faklwbja", defaultMessage: "Add an application password" })}
                  </Button>
                ) : null}
                {problem.offer.includes("file") ? (
                  <Button size="sm" variant="quiet" icon="upload" onClick={() => setMode("file")}>
                    {/* i18n: Button in Bring your WordPress site, when the address can't be read, that switches to dropping an export file. */ intl.formatMessage({ id: "bmph9jpi", defaultMessage: "Use an export file instead" })}
                  </Button>
                ) : null}
              </div>
              {problem.detail ? (
                <details className="app-details">
                  <summary>{/* i18n: Disclosure under an error with the raw message, for developers. Glossary term. */ intl.formatMessage({ id: "wxzfefnf", defaultMessage: "Technical details" })}</summary>
                  <pre className="app-error__detail">{problem.detail}</pre>
                </details>
              ) : null}
            </div>
          </div>
        ) : mode === "address" ? (
          <p className="imp-check__idle">{/* i18n: Under Bring your WordPress site's address box before an address is typed. */ intl.formatMessage({ id: "sun0gv79", defaultMessage: "Paste the address of the site’s home page. It’s checked as you type." })}</p>
        ) : null}
      </div>

      <div className={cx("imp-drop", dragging && "imp-drop--over", mode === "file" && "imp-drop--open")}>
        {mode === "file" ? (
          <>
            <p className="imp-drop__title">{upload ? upload.name : /* i18n: Title of the drop area for a WordPress export file. */ intl.formatMessage({ id: "fbl8ciqw", defaultMessage: "Drop your WordPress export file here" })}</p>
            {upload ? <p className="imp-drop__meta">{bytes(upload.size)}</p> : <ExportHowTo />}
            <div className="imp-drop__actions">
              <Button size="sm" variant="secondary" icon="upload" onClick={() => fileInput.current?.click()}>
                {upload
                  ? /* i18n: Button in the export file drop area, once a file was chosen: pick a different one. */ intl.formatMessage({ id: "fzrcrkld", defaultMessage: "Choose another file" })
                  : /* i18n: Button in the export file drop area that opens the file picker. */ intl.formatMessage({ id: "m6vmqxd1", defaultMessage: "Choose a file" })}
              </Button>
              <Button size="sm" variant="quiet" onClick={() => (setMode("address"), setUpload(null), setCheck({ state: "idle" }), onReady(null))}>
                {/* i18n: Button in the export file drop area that switches back to typing the site's address. */ intl.formatMessage({ id: "grwe740f", defaultMessage: "Use the address instead" })}
              </Button>
            </div>
          </>
        ) : (
          <p className="imp-drop__line">
            <Icon name="upload" />
            <span>
              {intl.formatMessage(
                // i18n: Under Bring your WordPress site's address box. <link> is a link-style button that shows how to export a WordPress site.
                { id: "dicx3diu", defaultMessage: "Or drop an export file here — <link>here’s how to get one</link>" },
                {
                  link: (chunks) => (
                    <button type="button" className="g-link imp-drop__link" onClick={() => setMode("file")}>
                      {chunks}
                    </button>
                  ),
                },
              )}
            </span>
          </p>
        )}
        <input
          ref={fileInput}
          type="file"
          accept=".xml,.wxr,text/xml,application/xml"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void takeFile(file);
            event.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
