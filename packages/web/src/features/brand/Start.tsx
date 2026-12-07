/**
 * No brand yet: what it is for, and the two ways in. "Read it from this
 * site" comes first when the site has pages; "Set it up from your material"
 * is a drop zone for as many files as needed, each with a note.
 */
import { useId, useRef, useState, type DragEvent } from "react";
import { useIntl } from "react-intl";
import type { BrandSource, SiteBrandState } from "@galley/core/sitebrand/types";
import { api, isApiFailure } from "@/lib/api";
import { useManagedAi } from "@/lib/credits";
import { notify } from "@/lib/stores/toasts";
import { ConnectAssistant } from "@/features/forms/file/AskBox";
import { Button, Icon, Input, Tag } from "@/ui";
import { guessKind, uploadSource } from "./upload";
import { bytes, plan, TYPE_WORDS, whereKept } from "./words";

interface Pending {
  key: string;
  file: File;
  note: string;
  progress: number | null;
  error: string | null;
}

export function SourceDrop({ siteId, onAdded, compact }: { siteId: string; onAdded: (source: BrandSource) => void; compact?: boolean }) {
  const [pending, setPending] = useState<Pending[]>([]);
  const [over, setOver] = useState(false);
  const intl = useIntl();
  const input = useRef<HTMLInputElement>(null);
  const hint = useId();
  const add = (files: FileList | File[]) => {
    const list = [...files].map((file) => ({
      key: `${file.name}-${file.size}-${Math.random()}`,
      file,
      note: "",
      progress: null,
      error: guessKind(file) ? null : /* i18n: Brand screen, under a file someone dropped that isn't a PDF, picture, SVG or text file. */ intl.formatMessage({ id: "jgn7e75b", defaultMessage: "This kind of file can't be read here." }),
    }));

    setPending((current) => [...current, ...list]);
  };
  const update = (key: string, patch: Partial<Pending>) => setPending((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  const send = async () => {
    for (const item of pending) {
      if (item.error || item.progress === 1) continue;
      update(item.key, { progress: 0 });
      try {
        const source = await uploadSource(siteId, item.file, item.note, (fraction) => update(item.key, { progress: fraction }));

        onAdded(source);
        setPending((current) => current.filter((p) => p.key !== item.key));
      } catch (error) {
        update(item.key, { progress: null, error: isApiFailure(error) ? error.shape.message : /* i18n: Brand screen, under a file whose upload failed for no known reason. */ intl.formatMessage({ id: "r3nrs371", defaultMessage: "That file couldn't be added. Try again." }) });
      }
    }
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    if (event.dataTransfer.files.length) add(event.dataTransfer.files);
  };
  const ready = pending.filter((p) => !p.error && p.progress === null).length;

  return (
    <div className="brand-drop-wrap">
      <div
        className={`brand-drop${over ? " brand-drop--over" : ""}${compact ? " brand-drop--compact" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <Icon name="upload" />
        <p className="brand-drop__text" id={hint}>
          {/* i18n: Brand screen drop zone for adding brand material (files that say what the brand is). */ intl.formatMessage({ id: "segld1bs", defaultMessage: "Drop guidelines, logos, screenshots, photos or notes here — as many as you like." })}
        </p>
        <Button size="sm" variant="secondary" onClick={() => input.current?.click()} aria-describedby={hint}>
          {/* i18n: Button in the Brand screen's drop zone that opens the file picker. */ intl.formatMessage({ id: "ky1jwipm", defaultMessage: "Choose files…" })}
        </Button>
        <input ref={input} type="file" multiple hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.svg,.md,.txt,application/pdf,image/*,text/plain,text/markdown" onChange={(event) => event.target.files && add(event.target.files)} />
      </div>
      {pending.length ? (
        <ul className="brand-pending" aria-label={/* i18n: Screen reader label of the list of files chosen on the Brand screen, before they are added. */ intl.formatMessage({ id: "ykm4x82h", defaultMessage: "Files to add" })}>
          {pending.map((item) => {
            const kind = guessKind(item.file);

            return (
              <li key={item.key} className="brand-pending__item">
                <div className="brand-pending__head">
                  <Tag variant="outline">{kind ? intl.formatMessage(TYPE_WORDS[kind]) : /* i18n: Brand screen chip on a chosen file whose kind can't be read. Short. */ intl.formatMessage({ id: "v2noxe31", defaultMessage: "Unknown" })}</Tag>
                  <span className="brand-pending__name">{item.file.name}</span>
                  <span className="brand-pending__size">{bytes(item.file.size)}</span>
                  <button
                    type="button"
                    className="app-link-button brand-pending__remove"
                    onClick={() => setPending((current) => current.filter((p) => p.key !== item.key))}
                    // i18n: Screen reader label of the button that takes a chosen file off the Brand screen's list before it is added. {name} is the file's name.
                    aria-label={intl.formatMessage({ id: "q951tpm8", defaultMessage: "Remove {name}" }, { name: item.file.name })}
                  >
                    {/* i18n: Link-style button that takes a chosen file off the list before it is added. Short. */ intl.formatMessage({ id: "wyb9n6pc", defaultMessage: "Remove" })}
                  </button>
                </div>
                <p className={`brand-pending__plan${item.error ? " brand-pending__plan--error" : ""}`}>{item.error ?? (kind ? plan({ type: kind }) : "")}</p>
                {!item.error ? (
                  <Input
                    size="sm"
                    value={item.note}
                    onChange={(event) => update(item.key, { note: event.target.value })}
                    // i18n: Placeholder of the note field beside a file being added to the brand, with a sample note in quotes (translate it too).
                    placeholder={intl.formatMessage({ id: "z754usjf", defaultMessage: "A note, such as “old logo, do not use”" })}
                    // i18n: Screen reader label of the note field beside a file being added to the brand. {name} is the file's name.
                    aria-label={intl.formatMessage({ id: "pevu7wb8", defaultMessage: "Note about {name}" }, { name: item.file.name })}
                    maxLength={300}
                    disabled={item.progress !== null}
                  />
                ) : null}
                {item.progress !== null ? (
                  <progress
                    className="brand-progress"
                    value={item.progress}
                    max={1}
                    // i18n: Screen reader label of the progress bar while a file is added to the brand. {name} is the file's name.
                    aria-label={intl.formatMessage({ id: "krsffpai", defaultMessage: "Adding {name}" }, { name: item.file.name })}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {ready ? (
        <div className="brand-pending__actions">
          <Button variant="secondary" onClick={() => void send()}>
            {intl.formatMessage(
              // i18n: Brand screen button that uploads the chosen files as brand material. {count} is how many.
              { id: "n9ekfwpe", defaultMessage: "{count, plural, one {Add # file} other {Add # files}}" },
              { count: ready },
            )}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function WebsiteField({ siteId, onAdded }: { siteId: string; onAdded: (source: BrandSource) => void }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const intl = useIntl();
  const id = useId();

  return (
    <form
      className="brand-website"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!url.trim()) return;
        setBusy(true);
        setError(null);
        try {
          onAdded(await api("POST /api/sites/:siteId/brand/website", { params: { siteId }, body: { url: url.trim() } }));
          setUrl("");
        } catch (caught) {
          setError(isApiFailure(caught) ? caught.shape.message : /* i18n: Brand screen, under the website field when the address someone gave couldn't be read. */ intl.formatMessage({ id: "tfzz7jrz", defaultMessage: "That address couldn't be read." }));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor={id} className="brand-website__label">
        {/* i18n: Label of the Brand screen field for a website to read for the brand, under the drop zone for files. */ intl.formatMessage({ id: "fiaf8fol", defaultMessage: "And an existing website, if there is one" })}
      </label>
      <div className="brand-website__row">
        <Input id={id} size="sm" type="url" inputMode="url" /* i18n-ignore: the start of a web address. */ placeholder="https://" value={url} onChange={(event) => setUrl(event.target.value)} aria-invalid={Boolean(error)} />
        <Button
          size="sm"
          variant="secondary"
          type="submit"
          busy={busy}
          // i18n: Label of the website field's Add button while the website is read. Short.
          busyLabel={intl.formatMessage({ id: "k9mrngan", defaultMessage: "Reading…" })}
        >
          {/* i18n: Button beside the Brand screen's website field: add that website as brand material. Short. */ intl.formatMessage({ id: "bjsx9fr0", defaultMessage: "Add" })}
        </Button>
      </div>
      {error ? <p className="g-error-text">{error}</p> : null}
    </form>
  );
}

export function SourceList({ siteId, sources, staged, settings, onChange }: { siteId: string; sources: BrandSource[]; staged: readonly string[]; settings: { dir: string; largeFileBytes: number }; onChange: () => void }) {
  const intl = useIntl();

  if (!sources.length) return null;
  return (
    <ul className="brand-sources" aria-label={/* i18n: Screen reader label of the list of files and websites added to the brand. */ intl.formatMessage({ id: "j6bm806s", defaultMessage: "Material" })}>
      {sources.map((source) => (
        <li key={source.id} className={`brand-source${source.ignored ? " brand-source--ignored" : ""}`}>
          {source.type === "image" || source.type === "svg" ? (
            <img className="brand-source__thumb" alt="" src={`/api/sites/${encodeURIComponent(siteId)}/brand/sources/${source.id}/file?kind=${source.type === "image" ? "picture" : "original"}`} />
          ) : (
            <span className="brand-source__thumb brand-source__thumb--type" aria-hidden="true">
              {source.type === "pdf"
                ? /* i18n-ignore: a format's abbreviation drawn as the file's thumbnail. */ "PDF"
                : source.type === "website"
                  ? /* i18n-ignore: a format's abbreviation drawn as the file's thumbnail. */ "WWW"
                  : /* i18n-ignore: a format's abbreviation drawn as the file's thumbnail. */ "TXT"}
            </span>
          )}
          <div className="brand-source__main">
            <div className="brand-source__head">
              <span className="brand-source__name">{source.name}</span>
              <span className="brand-source__meta">
                {intl.formatMessage(TYPE_WORDS[source.type])} · {bytes(source.bytes)}
                {` · ${whereKept(source, staged.includes(source.id), settings)}`}
              </span>
            </div>
            {source.note ? (
              <p className="brand-source__note">
                {intl.formatMessage(
                  // i18n: The note someone wrote about a file they added to the brand, in quotation marks. {note} is the note. Use your language's quotation marks.
                  { id: "xaezglt0", defaultMessage: "“{note}”" },
                  { note: source.note },
                )}
              </p>
            ) : null}
            <ul className="brand-source__learned">
              {(source.learned.length ? source.learned : [plan(source)]).slice(0, 4).map((line) => (
                <li key={line}>{line}</li>
              ))}
              {source.limited ? <li className="brand-source__limited">{source.limited}</li> : null}
            </ul>
          </div>
          <div className="brand-source__actions">
            <Button
              size="sm"
              variant="quiet"
              onClick={async () => {
                await api("PATCH /api/sites/:siteId/brand/sources/:sourceId", { params: { siteId, sourceId: source.id }, body: { ignored: !source.ignored } });
                onChange();
              }}
            >
              {source.ignored
                ? /* i18n: Brand screen button on a file left out of the brand: use it again. Short. */ intl.formatMessage({ id: "fp9b20uu", defaultMessage: "Use it" })
                : /* i18n: Brand screen button on a file added to the brand: don't read it for the brand, but keep it. Short. */ intl.formatMessage({ id: "mqdthf2f", defaultMessage: "Leave out" })}
            </Button>
            <Button
              size="sm"
              variant="danger-quiet"
              onClick={async () => {
                await api("DELETE /api/sites/:siteId/brand/sources/:sourceId", { params: { siteId, sourceId: source.id } });
                notify({ tone: "neutral", title: /* i18n: Toast title after a file or website was removed from the brand's material. {name} is its name. */ intl.formatMessage({ id: "hfxh55dn", defaultMessage: "{name} removed" }, { name: source.name }) });
                onChange();
              }}
            >
              {/* i18n: Brand screen button that removes a file or website from the brand's material. Short. */ intl.formatMessage({ id: "ozvnueri", defaultMessage: "Remove" })}
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Start({ siteId, state, onReadSite, onReadMaterial, onChange }: { siteId: string; state: SiteBrandState; onReadSite: () => void; onReadMaterial: () => void; onChange: () => void }) {
  const { managed, disabled: aiDisabled, manageUrl } = useManagedAi();
  const intl = useIntl();
  const fromSite = (
    <section className="brand-way brand-way--site" aria-labelledby="brand-way-site">
      <h2 id="brand-way-site" className="app-section__title">
        {/* i18n: Heading of one of the two ways to set up a site's brand: read it from the site's own pages and code. */ intl.formatMessage({ id: "vaayd247", defaultMessage: "Read it from this site" })}
      </h2>
      <p className="brand-way__body">{/* i18n: Under "Read it from this site" on the Brand screen. */ intl.formatMessage({ id: "te8z3zrm", defaultMessage: "The colors, fonts and sizes the pages really use, the sections they are built from, and a voice guide written from the site’s own words." })}</p>
      <ul className="brand-way__list">
        <li>{/* i18n: Point under "Read it from this site". The preview is the site running with its changes. */ intl.formatMessage({ id: "x7xcx40b", defaultMessage: "Measured in the preview, page by page" })}</li>
        <li>{/* i18n: Point under "Read it from this site". */ intl.formatMessage({ id: "a1ypvfdd", defaultMessage: "Read from the site’s styles and sections" })}</li>
        <li>{/* i18n: Point under "Read it from this site": reading the brand doesn't edit the site. */ intl.formatMessage({ id: "js2lr0qe", defaultMessage: "Nothing about the site changes" })}</li>
      </ul>
      <Button variant="secondary" size="lg" onClick={onReadSite} disabled={!state.hasPages}>
        {/* i18n: Button on the Brand screen that reads the brand from the site's own pages and code. */ intl.formatMessage({ id: "vyajt8d7", defaultMessage: "Read it from this site" })}
      </Button>
      {!state.hasPages ? <p className="brand-way__hint">{/* i18n: Under the disabled "Read it from this site" button when the site has no pages. */ intl.formatMessage({ id: "zgeg2nz5", defaultMessage: "This site has no pages yet, so there is nothing to read from it." })}</p> : null}
    </section>
  );
  const fromMaterial = (
    <section className="brand-way brand-way--material" aria-labelledby="brand-way-material">
      <h2 id="brand-way-material" className="app-section__title">
        {/* i18n: Heading of one of the two ways to set up a site's brand: from files someone adds (guidelines, logos, notes). */ intl.formatMessage({ id: "nla2mv31", defaultMessage: "Set it up from your material" })}
      </h2>
      <p className="brand-way__body">{/* i18n: Under "Set it up from your material" on the Brand screen. */ intl.formatMessage({ id: "swhlztj1", defaultMessage: "Brand guidelines, logos, screenshots, photos, notes. Each is read for what it says about the look and the voice." })}</p>
      <SourceDrop siteId={siteId} onAdded={onChange} />
      <WebsiteField siteId={siteId} onAdded={onChange} />
      <SourceList siteId={siteId} sources={state.sources} staged={state.staged} settings={state.settings} onChange={onChange} />
      {state.sources.some((s) => !s.ignored) ? (
        <Button variant="secondary" size="lg" onClick={onReadMaterial}>
          {state.sources.length === 1
            ? /* i18n: Brand screen button that reads the one file someone added for the brand. */ intl.formatMessage({ id: "y23zh0t1", defaultMessage: "Set it up from 1 file" })
            : intl.formatMessage(
                // i18n: Brand screen button that reads the files someone added for the brand. {count} is how many are used (not left out). Shown when more than one file was added.
                { id: "j5nkfjg0", defaultMessage: "{count, plural, other {Set it up from # files}}" },
                { count: state.sources.filter((s) => !s.ignored).length },
              )}
        </Button>
      ) : null}
    </section>
  );

  return (
    <div className="brand-start">
      {!state.assistant || (managed && aiDisabled) ? (
        managed ? (
          <p className="brand-start__note">
            {intl.formatMessage(
              /* i18n: Brand screen on a Galley Cloud site whose AI is off. A workspace manager is a Galley Cloud
                 workspace owner or admin. <link> is a link to Galley Cloud's dashboard; Galley Cloud stays in English. */
              { id: "pivtcxb0", defaultMessage: "AI is switched off for this site. Colors, fonts and sizes can still be read, and a workspace manager can turn AI on in <link>Galley Cloud</link>." },
              {
                link: (chunks) =>
                  manageUrl ? (
                    <a className="g-link" href={manageUrl} target="_blank" rel="noopener noreferrer">
                      {chunks}
                    </a>
                  ) : (
                    <>{chunks}</>
                  ),
              },
            )}
          </p>
        ) : (
          <ConnectAssistant lead={/* i18n: Brand screen when no AI provider is connected: the assistant (the AI you chat with) writes the voice guide. */ intl.formatMessage({ id: "glhfck76", defaultMessage: "The assistant isn’t connected, so the voice guide can’t be written yet." })} />
        )
      ) : null}
      <div className="brand-ways">
        {state.hasPages ? (
          <>
            {fromSite}
            {fromMaterial}
          </>
        ) : (
          <>
            {fromMaterial}
            {fromSite}
          </>
        )}
      </div>
    </div>
  );
}
