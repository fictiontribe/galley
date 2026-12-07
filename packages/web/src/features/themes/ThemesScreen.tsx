import { useCallback, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { useNavigate, useSearchParams } from "react-router-dom";
import { THEME_AUTHOR_MAX, THEME_DESCRIPTION_MAX, THEME_MAX_BYTES, THEME_NAME_MAX, SEED_NAMES, communityShareUrl, parseTheme, themeFileText, type SeedName, type SwitchName, type ThemeCheck, type ThemeFile, type ThemeMode } from "@galley/core/themes";
import { useTopBar } from "@/app/chrome";
import { chooseLook, refreshThemes, useCurrentLookId, useServerThemes, useThemeList } from "@/app/look";
import { useSystemDark } from "@/app/theme";
import { api, errorShape } from "@/lib/api";
import { download } from "@/lib/download";
import { currentIntl, message } from "@/lib/intl";
import { setLeaveGuard } from "@/lib/leaveGuard";
import { useMay } from "@/lib/may";
import { useMeta } from "@/lib/stores/meta";
import { useMyThemes, useThemeEdit } from "@/lib/stores/themes";
import { notify } from "@/lib/stores/toasts";
import { useUi } from "@/lib/stores/ui";
import { shownTheme, themeKeeper } from "@/lib/theme";
import { ORIGIN_WORDS, type ListedTheme } from "@/lib/themes/catalog";
import { Badge, Button, Checkbox, ConfirmDialog, Dialog, Icon, Menu, PageHeader, buttonClass, cx, type MenuItem } from "@/ui";
import { SEED_WORDS, SWITCH_ORDER, SWITCH_WORDS, freeId, freeName, readColour, sameTheme, themeFrom, withOwnDark, withSeed, withSwitch } from "./model";
import { ThemeSwatch, checked } from "./ThemeSwatch";
import "./themes.css";

type Origin = "new" | "saved" | "mine";

// i18n: Themes editor, under the heading of a new theme started from another. {name} is that theme's name.
const MADE_FROM = message({ id: "vx6qh3ee", defaultMessage: "Made from {name}." });

interface Session {
  draft: ThemeFile;
  /** What was last saved (null: never saved): unsaved edits are a draft that differs from it. */
  saved: ThemeFile | null;
  origin: Origin;
  /** Earlier drafts, for "Undo last change". */
  history: ThemeFile[];
  /** Where it came from, said once at the top ("From harbour.json"). */
  note?: string;
}

const MODE_WORDS = {
  // i18n: Themes screen, Technical details table: a theme's light mode. Short.
  light: message({ id: "psh43b9d", defaultMessage: "Light" }),
  // i18n: Themes screen, Technical details table: a theme's dark mode. Short.
  dark: message({ id: "dri9uc28", defaultMessage: "Dark" }),
} satisfies Record<ThemeMode, unknown>;

/** Text a person reads about the check: how many colours moved, warnings, or why it can't be used. */
function reportSummary(check: ThemeCheck): string {
  const intl = currentIntl();
  if (!check.ok) return /* i18n: Themes screen, readability check: the theme being edited has problems that stop it being used. */ intl.formatMessage({ id: "wzv2oiu3", defaultMessage: "This theme can’t be used yet." });
  return intl.formatMessage(
    /* i18n: Themes screen, readability check of the theme being edited. {moved} is how many of its colors the
       check changed so text stays readable; {warned} how many warnings it has (nothing when 0). */
    { id: "hmjvxnkt", defaultMessage: "{moved, plural, =0 {Every color reads as it is} one {# color was adjusted so everything stays readable} other {# colors were adjusted so everything stays readable}}{warned, plural, =0 {} one {; # thing to know} other {; # things to know}}." },
    { moved: check.adjusted.length, warned: check.warnings.length },
  );
}

// ── one colour ─────────────────────────────────────────────────────────

function ColourRow({ mode, seed, value, notes, onChange }: { mode: ThemeMode; seed: SeedName; value: string; notes: string[]; onChange: (value: string, typed: boolean) => void }) {
  const id = useId();
  const [text, setText] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const intl = useIntl();
  useEffect(() => {
    setText(value);
    setError(null);
  }, [value]);
  const words = SEED_WORDS[seed];
  const label = intl.formatMessage(mode === "dark" ? words.dark : words.label);
  const commit = () => {
    if (text.trim().toUpperCase() === value) return;
    const hex = readColour(text);
    if (!hex) {
      setError(
        intl.formatMessage(
          // i18n: Themes screen, under a color's value field when what was typed isn't a color. {example} is the color's current value, such as #2F5D50.
          { id: "ff3wibza", defaultMessage: "That isn’t a color. Write it like {example}, or pick one." },
          { example: value },
        ),
      );
      return;
    }
    setError(null);
    onChange(hex, true);
  };
  return (
    <div className="theme-colour">
      <input
        id={`${id}-pick`}
        className="theme-colour__swatch"
        type="color"
        value={value.toLowerCase()}
        aria-describedby={`${id}-what`}
        onChange={(event) => onChange(event.target.value.toUpperCase(), false)}
      />
      <span className="theme-colour__text">
        <label className="theme-colour__label" htmlFor={`${id}-pick`}>
          {label}
        </label>
        <span className="theme-colour__what" id={`${id}-what`}>
          {intl.formatMessage(words.what)}
        </span>
      </span>
      <input
        className="g-input g-input--sm theme-colour__value"
        // i18n: Screen reader label of a theme color's value field. {label} is the color's name, such as "Paper" or "Dark ink".
        aria-label={intl.formatMessage({ id: "zqri5pj2", defaultMessage: "{label}, as a color value" }, { label })}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        value={text}
        spellCheck={false}
        autoComplete="off"
        maxLength={64}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
          if (event.key === "Escape") setText(value);
        }}
      />
      {error ? (
        <p className="theme-colour__note" id={`${id}-error`} role="alert">
          {error}
        </p>
      ) : null}
      {notes.map((note) => (
        <p key={note} className="theme-colour__note">
          {note}
        </p>
      ))}
    </div>
  );
}

// ── the specimen ───────────────────────────────────────────────────────

const STAMPS = [
  { tone: "insert", label: /* i18n: Sample stamp on the Themes screen: text added in a change. Short. */ message({ id: "magc84wr", defaultMessage: "Inserted" }) },
  { tone: "delete", label: /* i18n: Sample stamp on the Themes screen: text taken out in a change. Short. */ message({ id: "ty56iyo6", defaultMessage: "Deleted" }) },
  { tone: "change", label: /* i18n: Sample stamp on the Themes screen: something changed. Short. */ message({ id: "tm4lfxz1", defaultMessage: "Changed" }) },
  { tone: "success", label: /* i18n: Sample stamp on the Themes screen: a success. Short. */ message({ id: "akbp0jm3", defaultMessage: "Done" }) },
  { tone: "warning", label: /* i18n: Sample stamp on the Themes screen: a warning, something needs the person. Short. */ message({ id: "rf4lytut", defaultMessage: "Needs you" }) },
  { tone: "danger", label: /* i18n: Sample stamp on the Themes screen: an error. Short. */ message({ id: "q1l10uxg", defaultMessage: "Failed" }) },
  { tone: "info", label: /* i18n: Sample stamp on the Themes screen: information. Short. */ message({ id: "yfgw19ed", defaultMessage: "Note" }) },
] as const;
const INITIALS = ["AB", "CD", "EF", "GH", "IJ", "KL", "MN", "OP", "QR", "ST", "UV", "WX"];

/**
 * What a theme must get right, at a glance, in the app's own components (so
 * it shows the theme the whole app is showing): text on the paper and on a
 * sheet, the one button, the current place in the sidebar, the assistant's
 * field, a stamp in each proof and status color, people, focus, the table.
 */
function Specimen() {
  const intl = useIntl();

  return (
    <figure className="theme-specimen" aria-label={/* i18n: Screen reader label of the Themes screen's sample of this app drawn in the theme being edited. */ intl.formatMessage({ id: "vqpxm1zr", defaultMessage: "A sample of the app in this theme" })}>
      <figcaption className="g-sr">
        {/* i18n: Screen reader description of the Themes screen's sample. Paper, sheet and table are theme colors and surfaces; proof stamps are the small badges on Proof. */ intl.formatMessage({ id: "ud9rsgyl", defaultMessage: "Text on the paper and on a sheet, a button, the current place in the sidebar, the assistant’s field, proof stamps, people, focus and the table, all drawn in this theme." })}
      </figcaption>
      <div aria-hidden="true" className="theme-specimen__inner">
        <p className="theme-specimen__text">{/* i18n: Sample text on the Themes screen, set on the Paper color (a theme color). */ intl.formatMessage({ id: "dxhnxa1g", defaultMessage: "Text on the paper" })}</p>
        <p className="theme-specimen__text theme-specimen__text--quiet">{/* i18n: Sample text on the Themes screen, in the quieter text color. */ intl.formatMessage({ id: "bs9l4jl4", defaultMessage: "Hints and labels" })}</p>
        <div className="app-sidebar theme-specimen__nav">
          <span className="g-nav__item" aria-current="page">
            {/* i18n: Sample sidebar item on the Themes screen, shown as the current place. Short. */ intl.formatMessage({ id: "ur48a7wd", defaultMessage: "Where you are" })}
          </span>
          <span className="g-nav__item">{/* i18n: Sample sidebar item on the Themes screen. Short. */ intl.formatMessage({ id: "k2md1q79", defaultMessage: "Another place" })}</span>
        </div>
        <div className="theme-specimen__sheet">
          <p className="theme-specimen__text">{/* i18n: Sample text on the Themes screen, set on a sheet (a raised panel). */ intl.formatMessage({ id: "ycnmuw84", defaultMessage: "Text on a sheet" })}</p>
          <p className="theme-specimen__text theme-specimen__text--quiet">{/* i18n: Sample text on the Themes screen, in the quieter text color. */ intl.formatMessage({ id: "e4qdj0pd", defaultMessage: "A quieter line" })}</p>
          <span className="theme-specimen__ask">{/* i18n: Sample of the assistant's field on the Themes screen, its placeholder. */ intl.formatMessage({ id: "majybdyb", defaultMessage: "Ask for a change…" })}</span>
          <span className="theme-specimen__row">
            <span className="g-btn g-btn--primary g-btn--sm">{/* i18n: Sample primary button on the Themes screen. Publish is a glossary term (the button that puts changes live). Short. */ intl.formatMessage({ id: "srm9p91w", defaultMessage: "Publish" })}</span>
            <span className="g-btn g-btn--secondary g-btn--sm theme-specimen__focus">{/* i18n: Sample button on the Themes screen, drawn with keyboard focus. Short. */ intl.formatMessage({ id: "ftnsclmz", defaultMessage: "Focused" })}</span>
          </span>
        </div>
        <span className="theme-specimen__row">
          {STAMPS.map((stamp) => (
            <Badge key={stamp.tone} tone={stamp.tone}>
              {intl.formatMessage(stamp.label)}
            </Badge>
          ))}
        </span>
        <ul className="theme-specimen__people">
          {INITIALS.map((initials, index) => (
            <li key={initials} className="theme-specimen__person" style={{ background: `var(--person-${index + 1})`, color: `var(--person-${index + 1}-on)` }}>
              {initials}
            </li>
          ))}
        </ul>
        <span className="theme-specimen__table">{/* i18n: Sample text on the Themes screen, set on the Table color: the ground under a page shown on Proof. */ intl.formatMessage({ id: "hk25uocn", defaultMessage: "Text on the table, under a page you proof" })}</span>
      </div>
    </figure>
  );
}

// ── the report ─────────────────────────────────────────────────────────

function Report({ check }: { check: ThemeCheck }) {
  const items: Array<{ kind: "refused" | "warning" | "adjusted"; text: string }> = [
    ...check.refused.map((text) => ({ kind: "refused" as const, text })),
    ...check.warnings.map((warning) => ({ kind: "warning" as const, text: warning.message })),
    ...check.adjusted.map((adjustment) => ({ kind: "adjusted" as const, text: adjustment.reason })),
  ];
  const intl = useIntl();
  const sr = (chunks: React.ReactNode[]) => <span className="g-sr">{chunks}</span>;
  return (
    <section className="theme-editor__group" aria-labelledby="theme-report-title">
      <h2 className="app-section__title" id="theme-report-title">
        {/* i18n: Themes screen heading over the check that a theme's text stays readable (contrast). Short. */ intl.formatMessage({ id: "jjr0d59y", defaultMessage: "Readability" })}
      </h2>
      <p className="theme-editor__group-note">
        {reportSummary(check)} {/* i18n: Themes screen, after the readability check's summary. */ intl.formatMessage({ id: "ik7xtpg0", defaultMessage: "The app checks every theme before it is shown or saved; a saved theme keeps the adjusted colors." })}
      </p>
      {items.length ? (
        <ul className="theme-report">
          {items.map((item) => (
            <li key={`${item.kind}:${item.text}`} className={cx("theme-report__item", item.kind !== "adjusted" && `theme-report__item--${item.kind}`)}>
              <span className="theme-report__mark" aria-hidden="true" />
              <span>
                {item.kind === "refused"
                  ? intl.formatMessage(
                      // i18n: Themes screen, one problem that stops a theme being used. <sr> is read only by screen readers. {text} is the check's own words.
                      { id: "qwyjfdpt", defaultMessage: "<sr>Can’t be used: </sr>{text}" },
                      { sr, text: item.text },
                    )
                  : item.kind === "warning"
                    ? intl.formatMessage(
                        // i18n: Themes screen, one warning about a theme. <sr> is read only by screen readers. {text} is the check's own words.
                        { id: "ldlc8obl", defaultMessage: "<sr>Note: </sr>{text}" },
                        { sr, text: item.text },
                      )
                    : intl.formatMessage(
                        // i18n: Themes screen, one color the check changed so text stays readable. <sr> is read only by screen readers. {text} is the check's own words.
                        { id: "j783jy7n", defaultMessage: "<sr>Adjusted: </sr>{text}" },
                        { sr, text: item.text },
                      )}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {check.measures.length ? (
        <details className="app-details">
          <summary>{/* i18n: Disclosure under the Themes screen's readability check. Technical details is a glossary term. */ intl.formatMessage({ id: "dm3k3isi", defaultMessage: "Technical details" })}</summary>
          <table className="app-table">
            <caption className="g-sr">{/* i18n: Screen reader caption of the Themes screen's contrast table. */ intl.formatMessage({ id: "u8g20b8a", defaultMessage: "Contrast of each pair the check measures" })}</caption>
            <thead>
              <tr>
                <th scope="col">{/* i18n: Column heading in the Themes screen's contrast table: a text and ground color pair. Short. */ intl.formatMessage({ id: "x5q58q0b", defaultMessage: "Pair" })}</th>
                <th scope="col">{/* i18n: Column heading in the Themes screen's contrast table: light or dark. Short. */ intl.formatMessage({ id: "xhzxauvk", defaultMessage: "Mode" })}</th>
                <th scope="col">{/* i18n: Column heading in the Themes screen's contrast table: the measured contrast ratio. Short. */ intl.formatMessage({ id: "k8dhihwq", defaultMessage: "Contrast" })}</th>
                <th scope="col">{/* i18n: Column heading in the Themes screen's contrast table: the lowest contrast ratio allowed. Short. */ intl.formatMessage({ id: "z8fdq8b5", defaultMessage: "At least" })}</th>
              </tr>
            </thead>
            <tbody>
              {check.measures.map((measure) => (
                <tr key={`${measure.mode}:${measure.label}`}>
                  <th scope="row">{measure.label}</th>
                  <td>{intl.formatMessage(MODE_WORDS[measure.mode])}</td>
                  <td className="g-mono">{intl.formatNumber(measure.ratio, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}:1</td>
                  <td className="g-mono">{measure.min}:1</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : null}
    </section>
  );
}

// ── the editor ─────────────────────────────────────────────────────────

interface EditorProps {
  session: Session;
  check: ThemeCheck;
  mode: ThemeMode;
  onChange: (next: ThemeFile, key: string) => void;
  onUndo: () => void;
  actions: ReactNode;
}

function Editor({ session, check, mode, onChange, onUndo, actions }: EditorProps) {
  const draft = session.draft;
  const ownDark = Boolean(draft.dark);
  const derivedDark = check.applied?.dark;
  const notesFor = (m: ThemeMode, seed: SeedName) => check.adjusted.filter((a) => a.mode === m && a.colour === seed && !(m === "dark" && !ownDark)).map((a) => a.reason);
  const heading = useRef<HTMLHeadingElement>(null);
  const intl = useIntl();
  useEffect(() => heading.current?.focus(), []);

  return (
    <div className="theme-editor">
      <div className="theme-editor__controls">
        <header className="theme-editor__group">
          <h2 className="app-section__title" ref={heading} tabIndex={-1}>
            {session.origin === "new"
              ? /* i18n: Themes screen heading while making a theme not yet saved. */ intl.formatMessage({ id: "mf7e7vd6", defaultMessage: "A new theme" })
              : intl.formatMessage(
                  // i18n: Themes screen heading while changing a saved theme. {name} is the theme's name, such as Harbour.
                  { id: "qd89l5jy", defaultMessage: "Editing {name}" },
                  { name: session.saved?.name ?? draft.name },
                )}
          </h2>
          {session.note ? <p className="theme-editor__group-note">{session.note}</p> : null}
          <p className="theme-editor__group-note">{/* i18n: Themes screen, under the editor's heading. */ intl.formatMessage({ id: "p9vethmc", defaultMessage: "The whole app shows your changes as you make them, in this browser only, until you save." })}</p>
        </header>

        <fieldset className="theme-editor__group">
          <legend>{/* i18n: Themes screen group heading over a theme's name, description and author. Short. */ intl.formatMessage({ id: "bl4s5wom", defaultMessage: "About it" })}</legend>
          <label className="g-label" htmlFor="theme-name">
            {/* i18n: Label of a theme's name field on the Themes screen. Short. */ intl.formatMessage({ id: "sp067i5k", defaultMessage: "Name" })}
          </label>
          <input id="theme-name" className="g-input" value={draft.name} maxLength={THEME_NAME_MAX} onChange={(event) => onChange({ ...draft, name: event.target.value }, "name")} aria-describedby="theme-id" />
          <p className="g-hint" id="theme-id">
            {intl.formatMessage(
              // i18n: Under a theme's name field: the file it is saved as. {file} is a file name such as harbour.json; <mono> sets it in code type.
              { id: "w43zn4g9", defaultMessage: "Saved as <mono>{file}</mono>" },
              { file: `${draft.id}.json`, mono: (chunks) => <span className="g-mono">{chunks}</span> },
            )}
          </p>
          <label className="g-label" htmlFor="theme-description">
            {/* i18n: Label of a theme's description field on the Themes screen. */ intl.formatMessage({ id: "a52r54ol", defaultMessage: "One sentence about it (optional)" })}
          </label>
          <input
            id="theme-description"
            className="g-input"
            value={draft.description ?? ""}
            maxLength={THEME_DESCRIPTION_MAX}
            onChange={(event) => onChange(event.target.value ? { ...draft, description: event.target.value } : (({ description: _d, ...rest }) => rest)(draft), "description")}
          />
          <label className="g-label" htmlFor="theme-author">
            {/* i18n: Label of a theme's author field on the Themes screen. Sharing sends the theme to the community's themes. */ intl.formatMessage({ id: "i6qzmdsc", defaultMessage: "Your name, shown with it if you share it (optional)" })}
          </label>
          <input
            id="theme-author"
            className="g-input"
            value={draft.author ?? ""}
            maxLength={THEME_AUTHOR_MAX}
            onChange={(event) => onChange(event.target.value ? { ...draft, author: event.target.value } : (({ author: _a, ...rest }) => rest)(draft), "author")}
          />
        </fieldset>

        <fieldset className="theme-editor__group">
          <legend>{/* i18n: Themes screen group heading over a theme's colors (Paper, Ink, Pencil…). Short. */ intl.formatMessage({ id: "meysc113", defaultMessage: "Colors" })}</legend>
          {SEED_NAMES.map((seed) => (
            <ColourRow key={seed} mode="light" seed={seed} value={draft.light[seed]} notes={notesFor("light", seed)} onChange={(value, typed) => onChange(withSeed(draft, "light", seed, value), typed ? `typed:${seed}` : `light.${seed}`)} />
          ))}
        </fieldset>

        <fieldset className="theme-editor__group">
          <legend>{/* i18n: Themes screen group heading over a theme's colors in dark mode. Short. */ intl.formatMessage({ id: "mtdoa588", defaultMessage: "Dark colors" })}</legend>
          <Checkbox
            checked={ownDark}
            onChange={(own) => onChange(withOwnDark(draft, own), "own-dark")}
            // i18n: Themes screen checkbox: choose the dark mode colors by hand instead of having them made from the light ones.
            label={intl.formatMessage({ id: "nkf4m31h", defaultMessage: "Set dark colors myself" })}
          />
          {ownDark && draft.dark ? (
            SEED_NAMES.map((seed) => (
              <ColourRow key={seed} mode="dark" seed={seed} value={draft.dark![seed]} notes={notesFor("dark", seed)} onChange={(value, typed) => onChange(withSeed(draft, "dark", seed, value), typed ? `typed:dark.${seed}` : `dark.${seed}`)} />
            ))
          ) : (
            <>
              <p className="theme-editor__group-note">{/* i18n: Themes screen, under "Dark colors" when they are made from the light ones. "Switch to dark" means turning on dark mode. */ intl.formatMessage({ id: "pa36nt2h", defaultMessage: "Made from your colors above. Switch to dark to see them." })}</p>
              {derivedDark
                ? SEED_NAMES.map((seed) => (
                    <div key={seed} className="theme-colour theme-colour--derived">
                      <span className="theme-colour__chip" style={{ background: derivedDark[seed] }} aria-hidden="true" />
                      <span className="theme-colour__text">
                        <span className="theme-colour__label">{intl.formatMessage(SEED_WORDS[seed].dark)}</span>
                        <span className="theme-colour__what">{intl.formatMessage(SEED_WORDS[seed].what)}</span>
                      </span>
                      <span className="theme-colour__value">{derivedDark[seed]}</span>
                    </div>
                  ))
                : null}
            </>
          )}
        </fieldset>

        {SWITCH_ORDER.map((name: SwitchName) => {
          const words = SWITCH_WORDS[name];
          const value = draft.switches[name] ?? Object.keys(words.choices)[0];
          return (
            <fieldset key={name} className="theme-editor__group">
              <legend>{intl.formatMessage(words.label)}</legend>
              <div className="theme-switch-choices">
                {Object.entries(words.choices).map(([choice, choiceWords]) => (
                  <label key={choice} className="theme-switch-choice">
                    <input type="radio" name={`switch-${name}`} value={choice} checked={value === choice} onChange={() => onChange(withSwitch(draft, name, choice), `switch.${name}`)} />
                    <ThemeSwatch theme={draft} check={check} switches={{ [name]: choice }} mode={mode} />
                    <span>{intl.formatMessage(choiceWords.label)}</span>
                    <span className="theme-switch-choice__hint">{intl.formatMessage(choiceWords.hint)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}

        <Report check={check} />
      </div>
      <aside className="theme-editor__aside" aria-label={/* i18n: Screen reader label of the Themes editor's side column: the sample and the save buttons. */ intl.formatMessage({ id: "voh3rjde", defaultMessage: "Preview and saving" })}>
        <Specimen />
        <div className="theme-editor__bar">
          <Button variant="quiet" size="sm" icon="undo" disabled={!session.history.length} onClick={onUndo}>
            {/* i18n: Themes editor button that undoes the last edit to the theme. Short. */ intl.formatMessage({ id: "x17m4xnd", defaultMessage: "Undo last change" })}
          </Button>
        </div>
        {actions}
      </aside>
    </div>
  );
}

// ── the screen ─────────────────────────────────────────────────────────

/**
 * Settings › Themes: every theme this app has, and the editor. Anyone signed
 * in may make a theme; saving one for everyone here (and choosing the
 * default) needs someone who can manage.
 */
export function ThemesScreen() {
  const may = useMay();
  const canManage = may("PUT /api/themes/:themeId");
  const canDefault = may("PATCH /api/settings");
  const intl = useIntl();
  // i18n: Breadcrumb and window title of the Themes screen: the colors of this app's own screens (not a site's look). Glossary term.
  const themesCrumb = intl.formatMessage({ id: "le4vkfb2", defaultMessage: "Themes" });
  useTopBar({ crumbs: canDefault ? [{ label: /* i18n: Breadcrumb on the Themes screen that opens App settings. Glossary term. */ intl.formatMessage({ id: "fv72ymmr", defaultMessage: "App settings" }), to: "/settings" }, { label: themesCrumb }] : [{ label: themesCrumb }] });
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const themes = useThemeList();
  const server = useServerThemes();
  const currentId = useCurrentLookId();
  const keeper = useMeta((s) => themeKeeper(s.meta));
  const hosted = keeper === "browser";
  const mode = shownTheme(useUi((s) => s.theme), useSystemDark());
  const saveMine = useMyThemes((s) => s.saveMine);
  const removeMine = useMyThemes((s) => s.removeMine);
  const setPreview = useThemeEdit((s) => s.setPreview);
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState<"everyone" | "me" | null>(null);
  const [deleting, setDeleting] = useState<ListedTheme | null>(null);
  const [leaving, setLeaving] = useState<null | (() => void)>(null);
  const [sharing, setSharing] = useState<ThemeFile | null>(null);
  const [refusedImport, setRefusedImport] = useState<{ name: string; problems: string[] } | null>(null);
  const [said, setSaid] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const lastChange = useRef<{ key: string; at: number } | null>(null);

  const check = useMemo(() => (session ? checked(session.draft) : null), [session]);
  const dirty = session !== null && !sameTheme(session.draft, session.saved);
  const taken = useMemo(() => ({ ids: themes.map((entry) => entry.theme.id), names: themes.map((entry) => entry.theme.name) }), [themes]);

  // The whole app shows the edit, in this browser only; leaving the editor puts the saved theme back.
  useEffect(() => {
    setPreview(check?.ok ? check.applied : null);
  }, [check, setPreview]);
  useEffect(() => () => setPreview(null), [setPreview]);

  // Say what changed, once the person pauses.
  useEffect(() => {
    if (!check || !session) return;
    const timer = setTimeout(() => setSaid(`${/* i18n: Read out by screen readers on the Themes screen after an edit, before the readability summary. The preview is this app shown in the theme. */ intl.formatMessage({ id: "p1qxbdaj", defaultMessage: "Preview updated." })} ${reportSummary(check)}`), 700);
    return () => clearTimeout(timer);
  }, [check, session, intl]);

  // Start from ?from= (make a theme from this one) or ?edit= (change a saved one).
  const fromId = params.get("from");
  const editId = params.get("edit");
  // The address names what to open once: after "Done" (or a save) it isn't opened again from the same address.
  const opened = useRef<string | null>(null);
  const paramsKey = `${fromId ?? ""}|${editId ?? ""}`;
  useEffect(() => {
    if (paramsKey === "|") opened.current = null;
    if (session || (!fromId && !editId) || opened.current === paramsKey) return;
    const entry = themes.find((candidate) => candidate.theme.id === (editId ?? fromId));
    if (!entry) {
      if (!server.loading) setParams({}, { replace: true });
      return;
    }
    opened.current = paramsKey;
    if (editId && (entry.origin === "saved" || entry.origin === "mine")) setSession({ draft: entry.theme, saved: entry.theme, origin: entry.origin, history: [] });
    else setSession({ draft: themeFrom(entry.theme, taken), saved: null, origin: "new", history: [], note: intl.formatMessage(MADE_FROM, { name: entry.theme.name }) });
  }, [fromId, editId, paramsKey, themes, session, taken, server.loading, setParams, intl]);

  // Leaving with unsaved edits asks first: closing the tab, every link in the app, the command palette, and Back.
  const leavingNow = useRef(false);
  useEffect(() => {
    if (!dirty) return;
    leavingNow.current = false;
    const onUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || link.getAttribute("target") === "_blank") return;
      const href = link.getAttribute("href") ?? "";
      if (!href.startsWith("/") || href.startsWith("/settings/themes")) return;
      event.preventDefault();
      event.stopPropagation();
      setLeaving(() => () => navigate(href));
    };
    // Back and Forward can't be stopped, so the editor keeps one extra entry of its own address in history: going back lands on
    // the editor itself, which then asks. Leaving goes back once more; keeping on editing puts the extra entry back.
    const here = window.location.href;
    const guarded = { ...(window.history.state as object | null), themeEditor: true };
    if (!(window.history.state as { themeEditor?: boolean } | null)?.themeEditor) window.history.pushState(guarded, "", here);
    const onPop = () => {
      if (leavingNow.current) return;
      if ((window.history.state as { themeEditor?: boolean } | null)?.themeEditor) return;
      window.history.pushState(guarded, "", here);
      setLeaving(() => () => {
        leavingNow.current = true;
        window.history.go(-2);
      });
    };
    const offGuard = setLeaveGuard((proceed) => setLeaving(() => proceed));
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("popstate", onPop);
    document.addEventListener("click", onClick, true);
    return () => {
      offGuard();
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, navigate]);

  const change = useCallback((next: ThemeFile, key: string) => {
    setSession((current) => {
      if (!current) return current;
      const now = Date.now();
      // A colour dragged or a name typed is one change for Undo, not one per step.
      const same = lastChange.current && lastChange.current.key === key && now - lastChange.current.at < 1200 && key !== "own-dark" && !key.startsWith("switch.") && !key.startsWith("typed:");
      lastChange.current = { key, at: now };
      const history = same ? current.history : [...current.history, current.draft].slice(-100);
      // The id follows the name until the theme is first saved; after that it stays, so a rename keeps the file.
      const draft = current.origin === "new" && key === "name" ? { ...next, id: freeId(next.name || "theme", taken.ids.filter((id) => id !== current.draft.id)) } : next;
      return { ...current, draft, history };
    });
  }, [taken]);

  const undo = () => {
    lastChange.current = null;
    setSession((current) => (current && current.history.length ? { ...current, draft: current.history.at(-1)!, history: current.history.slice(0, -1) } : current));
  };

  const stopEditing = () => {
    opened.current = paramsKey;
    setSession(null);
    setParams({}, { replace: true });
  };
  const leave = (then: () => void) => (dirty ? setLeaving(() => then) : then());

  const start = (entry: ListedTheme, edit: boolean) =>
    leave(() => {
      setSession(
        edit
          ? { draft: entry.theme, saved: entry.theme, origin: entry.origin as Origin, history: [] }
          : {
              draft: themeFrom(entry.theme, taken),
              saved: null,
              origin: "new",
              history: [],
              note: intl.formatMessage(MADE_FROM, { name: entry.theme.name }),
            },
      );
      opened.current = edit ? `|${entry.theme.id}` : `${entry.theme.id}|`;
      setParams(edit ? { edit: entry.theme.id } : { from: entry.theme.id }, { replace: true });
    });

  const exportTheme = (theme: ThemeFile) => {
    const out = checked(theme);
    if (!out.ok || !out.theme) return;
    const url = URL.createObjectURL(new Blob([themeFileText(out.theme)], { type: "application/json" }));
    download(url, `${out.theme.id}.json`);
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const save = async (where: "everyone" | "me") => {
    if (!session || !check?.ok || !check.theme) return;
    // Saving for me a theme that is saved for everyone (or comes with the app): a copy of my own, or the saved one would hide it.
    const heldElsewhere = where === "me" && themes.some((entry) => entry.theme.id === check.theme!.id && entry.origin !== "mine");
    const copyName = heldElsewhere ? freeName(check.theme.name, taken.names) : check.theme.name;
    const theme = heldElsewhere ? { ...check.theme, name: copyName, id: freeId(copyName, taken.ids) } : check.theme;
    setBusy(where);
    try {
      // What the person made, against what is saved: the check's adjustments of their draft (the server's own check of the adjusted theme changes nothing more).
      const adjustedCount = check.adjusted.filter((a) => a.kind !== "tuned" && !(a.mode === "dark" && check.derivedDark)).length;
      if (where === "everyone") {
        await api("PUT /api/themes/:themeId", { params: { themeId: theme.id }, body: { theme } });
        refreshThemes();
        await server.refetch();
        if (session.origin === "mine") removeMine(theme.id);
      } else saveMine(theme);
      chooseLook(theme.id);
      setSession({
        ...session,
        draft: theme,
        saved: theme,
        origin: where === "everyone" ? "saved" : "mine",
        history: [],
        note: heldElsewhere
          ? intl.formatMessage(
              // i18n: Themes editor note after saving for oneself a copy of a theme saved for everyone. {name} is the copy's name, such as "Harbour copy".
              { id: "chci4kl5", defaultMessage: "Saved for you as {name}: the one saved for everyone stays as it was." },
              { name: theme.name },
            )
          : undefined,
      });
      opened.current = `|${theme.id}`;
      setParams({ edit: theme.id }, { replace: true });
      notify({
        tone: "success",
        title:
          where === "everyone"
            ? hosted
              ? /* i18n: Toast title after saving a theme for everyone who signs in to this hosted editor. */ intl.formatMessage({ id: "r0miss23", defaultMessage: "Saved for everyone here" })
              : /* i18n: Toast title after saving a theme with this app's settings. */ intl.formatMessage({ id: "jqm2cjcg", defaultMessage: "Theme saved" })
            : /* i18n: Toast title after saving a theme for oneself, kept in this browser. */ intl.formatMessage({ id: "mx0nzoqt", defaultMessage: "Saved for you, in this browser" }),
        body: adjustedCount
          ? intl.formatMessage(
              // i18n: Toast after saving a theme. {count} is how many of its colors the check changed so text stays readable.
              { id: "u7n79x44", defaultMessage: "{count, plural, one {Saved with # color adjusted so everything stays readable. You’re using it now.} other {Saved with # colors adjusted so everything stays readable. You’re using it now.}}" },
              { count: adjustedCount },
            )
          : /* i18n: Toast after saving a theme: the app now shows it. */ intl.formatMessage({ id: "b0qqt2dw", defaultMessage: "You’re using it now." }),
      });
    } catch (caught) {
      notify({ tone: "danger", title: /* i18n: Toast title when saving a theme failed; the server's reason shows under it. */ intl.formatMessage({ id: "qd4jk1hx", defaultMessage: "Couldn’t save the theme" }), body: errorShape(caught).message });
    } finally {
      setBusy(null);
    }
  };

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    try {
      await importChosen(chosen);
    } catch {
      // Whatever the file held, the person hears about it: nothing is added.
      setRefusedImport({ name: chosen.name, problems: [/* i18n: Themes screen, why a chosen file can't be imported: it isn't readable as a theme file. */ intl.formatMessage({ id: "dckh5f7i", defaultMessage: "This file isn’t a theme: it can’t be read." })] });
    }
  };

  const importChosen = async (chosen: File) => {
    if (chosen.size > THEME_MAX_BYTES) {
      setRefusedImport({
        name: chosen.name,
        problems: [
          intl.formatMessage(
            // i18n: Themes screen, why a chosen file can't be imported: it is far too big. {size} is its size in kilobytes, such as 240.
            { id: "u9i3i36v", defaultMessage: "A theme file is a few hundred bytes; this one is {size} KB, so it isn’t a theme." },
            { size: intl.formatNumber(Math.ceil(chosen.size / 1024), { useGrouping: false }) },
          ),
        ],
      });
      return;
    }
    const parsed = parseTheme(await chosen.text());
    if (!parsed.ok) {
      setRefusedImport({ name: chosen.name, problems: parsed.problems });
      return;
    }
    leave(() => {
      const clash = taken.ids.includes(parsed.theme.id);
      const theme = clash ? { ...parsed.theme, id: freeId(parsed.theme.name, taken.ids) } : parsed.theme;
      setSession({
        draft: theme,
        saved: null,
        origin: "new",
        history: [],
        note: clash
          ? intl.formatMessage(
              /* i18n: Themes editor, under the heading of an imported theme whose id another theme already has.
                 {file} is the imported file's name (harbour.json); {id} the id taken (harbour); {newId} the one it
                 gets instead (harbour-2). */
              { id: "yhvk8lxk", defaultMessage: "From {file}. Check it, then save it: this app already has a theme called {id}, so this one is saved as {newId}." },
              { file: chosen.name, id: parsed.theme.id, newId: theme.id },
            )
          : intl.formatMessage(
              // i18n: Themes editor, under the heading of an imported theme. {file} is the imported file's name, such as harbour.json.
              { id: "eueer8ja", defaultMessage: "From {file}. Check it, then save it." },
              { file: chosen.name },
            ),
      });
      setParams({}, { replace: true });
    });
  };

  const setDefault = async (entry: ListedTheme) => {
    try {
      await api("PATCH /api/settings", { body: { appearance: { look: entry.theme.id } } });
      refreshThemes();
      notify({
        tone: "success",
        // i18n: Toast title after making a theme the default on a hosted editor. {name} is the theme's name.
        title: intl.formatMessage({ id: "rxfi159w", defaultMessage: "{name} is the theme for someone new" }, { name: entry.theme.name }),
        // i18n: Toast after making a theme the default on a hosted editor.
        body: intl.formatMessage({ id: "lc9nr7to", defaultMessage: "People who haven’t chosen their own see it now." }),
      });
    } catch (caught) {
      notify({ tone: "danger", title: /* i18n: Toast title when making a theme the default failed; the server's reason shows under it. */ intl.formatMessage({ id: "mk5fn024", defaultMessage: "Couldn’t change the default theme" }), body: errorShape(caught).message });
    }
  };

  // i18n: Label of a Themes editor save button while it saves. Short.
  const savingLabel = intl.formatMessage({ id: "dtkik7rb", defaultMessage: "Saving" });
  const editingActions = session && check ? (
    <div className="theme-share">
      {check.ok ? null : <p className="g-hint">{/* i18n: Themes editor, above the save buttons, when the readability check refuses the theme. */ intl.formatMessage({ id: "b4uz48z7", defaultMessage: "Fix what the report says before saving." })}</p>}
      <div className="theme-editor__bar">
        {hosted ? (
          <Button variant="secondary" disabled={!check.ok || busy !== null || (!dirty && session.origin === "mine")} busy={busy === "me"} busyLabel={savingLabel} onClick={() => void save("me")}>
            {/* i18n: Themes editor button on a hosted editor: save the theme for oneself, in this browser. Short. */ intl.formatMessage({ id: "d9r799sg", defaultMessage: "Save for me" })}
          </Button>
        ) : null}
        {canManage ? (
          <Button variant="secondary" disabled={!check.ok || busy !== null || (!dirty && session.origin === "saved")} busy={busy === "everyone"} busyLabel={savingLabel} onClick={() => void save("everyone")}>
            {hosted
              ? /* i18n: Themes editor button on a hosted editor: save the theme for everyone who signs in to it. Short. */ intl.formatMessage({ id: "l8tlcpl2", defaultMessage: "Save for everyone here" })
              : /* i18n: Themes editor button that saves the theme with this app's settings. Short. */ intl.formatMessage({ id: "i1xms2q2", defaultMessage: "Save" })}
          </Button>
        ) : null}
      </div>
      <p className="g-hint">
        {hosted
          ? canManage
            ? /* i18n: Themes editor, under the save buttons on a hosted editor, for someone who can manage it. Editor here is this app, not a role. */ intl.formatMessage({ id: "pjfchc0e", defaultMessage: "For me: kept in this browser. For everyone here: kept with this editor, never in the site." })
            : /* i18n: Themes editor, under the save button on a hosted editor, for someone who can't manage it. Editor here is this app, not a role. */ intl.formatMessage({ id: "f27gd70w", defaultMessage: "Kept in this browser. Someone who can manage this editor can save themes for everyone." })
          : /* i18n: Themes editor, under the save button: where a saved theme is kept. */ intl.formatMessage({ id: "lcwntl14", defaultMessage: "Kept with this app’s settings, never in a site." })}
      </p>
      <div className="theme-editor__bar">
        <Button variant="quiet" size="sm" icon="download" disabled={!check.ok} onClick={() => exportTheme(session.draft)}>
          {/* i18n: Themes editor button that downloads the theme as a file. Short. */ intl.formatMessage({ id: "pkw5ugw6", defaultMessage: "Export" })}
        </Button>
        <Button variant="quiet" size="sm" icon="external" disabled={!check.ok} onClick={() => setSharing(check.theme)}>
          {/* i18n: Themes editor button that opens the dialog for proposing the theme to the community's themes. */ intl.formatMessage({ id: "eks4pkjc", defaultMessage: "Share with the community…" })}
        </Button>
        <Button variant="quiet" size="sm" onClick={() => leave(stopEditing)}>
          {dirty
            ? /* i18n: Themes editor button that closes the editor and throws away unsaved edits (after asking). Short. */ intl.formatMessage({ id: "p6g9ai5a", defaultMessage: "Discard changes" })
            : /* i18n: Themes editor button that closes the editor. Short. */ intl.formatMessage({ id: "uknji9tu", defaultMessage: "Done" })}
        </Button>
      </div>
    </div>
  ) : null;

  return (
    <div className="app-screen">
      <div className="app-screen__inner app-settings">
        <PageHeader
          // i18n: Heading of the Themes screen: the colors of this app's own screens (not a site's look). Glossary term.
          title={intl.formatMessage({ id: "mvwz1od0", defaultMessage: "Themes" })}
          // i18n: Under the Themes screen's heading. Paper, ink and pencil are theme color names (labels); light or dark mode is a separate switch.
          description={intl.formatMessage({ id: "ht5wbofu", defaultMessage: "A theme sets the app’s paper, ink and pencil colors and a few materials. Light or dark is separate: the switch beside the theme picker." })}
          actions={
            <>
              <input ref={file} type="file" accept=".json,application/json" hidden onChange={(event) => void importFile(event)} aria-hidden="true" tabIndex={-1} />
              <Button variant="secondary" icon="upload" onClick={() => file.current?.click()}>
                {/* i18n: Themes screen button that opens a file picker to import a theme file. Short. */ intl.formatMessage({ id: "b2t4432d", defaultMessage: "Import…" })}
              </Button>
            </>
          }
        />
        <span className="g-sr" role="status" aria-live="polite">
          {said}
        </span>
        {session && check ? (
          <Editor session={session} check={check} mode={mode} onChange={change} onUndo={undo} actions={editingActions} />
        ) : (
          <section className="app-settings__section" aria-labelledby="themes-list-title">
            <header className="app-settings__section-head">
              <h2 className="app-section__title" id="themes-list-title">
                {/* i18n: Themes screen heading over the list of every theme this app has. */ intl.formatMessage({ id: "de6ltg5i", defaultMessage: "Every theme" })}
              </h2>
              <p className="app-settings__section-text">
                {hosted
                  ? /* i18n: Under the Themes screen's list heading on a hosted editor, where each person picks their own theme. */ intl.formatMessage({ id: "u6sf4vbb", defaultMessage: "Choose yours: it’s kept in this browser. Make one from any of them." })
                  : /* i18n: Under the Themes screen's list heading. */ intl.formatMessage({ id: "nz05ric6", defaultMessage: "Choose the app’s theme, or make one from any of them." })}
              </p>
              {canManage && server.data.skipped?.length ? (
                <ul className="theme-report">
                  {server.data.skipped.map((skip) => (
                    <li key={skip.file} className="theme-report__item theme-report__item--warning">
                      <span className="theme-report__mark" aria-hidden="true" />
                      <span>
                        {intl.formatMessage(
                          // i18n: Themes screen warning about a theme file the server couldn't use. {file} is its file name (harbour.json); {reason} the server's own words.
                          { id: "rjpl1ecz", defaultMessage: "{file} in this editor’s themes folder was left out: {reason}" },
                          { file: skip.file, reason: skip.reason },
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </header>
            <div className="app-settings__section-body">
              <ul className="theme-list">
                {themes.map((entry) => {
                  const own = entry.origin === "mine" || (entry.origin === "saved" && canManage);
                  const isDefault = hosted && entry.theme.id === server.data.defaultId;
                  // The community's themes are bundled when the app is built: they come with it, like the built-ins.
                  const note = [
                    entry.origin === "community" && entry.theme.author
                      ? /* i18n: Themes screen, under a community theme's name: who made it. {author} is their name. */ intl.formatMessage({ id: "ad21zh69", defaultMessage: "By {author}" }, { author: entry.theme.author })
                      : ORIGIN_WORDS[entry.origin],
                    isDefault ? /* i18n: Themes screen, under the default theme's name on a hosted editor: the theme a person sees until they choose one. Lower case, after " · ". */ intl.formatMessage({ id: "agz5f8is", defaultMessage: "the theme for someone new" }) : "",
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  const more: MenuItem[] = [
                    ...(hosted && canDefault && !isDefault && entry.origin !== "community" && entry.origin !== "mine" ? [{ id: "default", label: /* i18n: Theme menu item on a hosted editor: make this theme the one people see until they choose their own. */ intl.formatMessage({ id: "grac7qvd", defaultMessage: "Make it the default" }), onSelect: () => void setDefault(entry) }] : []),
                    ...(own ? [{ id: "edit", label: /* i18n: Theme menu item: open this theme in the editor. Short. */ intl.formatMessage({ id: "bl2sh6xd", defaultMessage: "Edit" }), onSelect: () => start(entry, true) }] : []),
                    {
                      id: "from",
                      label: own
                        ? /* i18n: Theme menu item: start a new theme as a copy of one's own. Short. */ intl.formatMessage({ id: "e7z6b27m", defaultMessage: "Duplicate" })
                        : /* i18n: Theme menu item: start a new theme as a copy of this one (built-in or shared). */ intl.formatMessage({ id: "l92nhj1k", defaultMessage: "Make a theme from this one" }),
                      onSelect: () => start(entry, false),
                    },
                    { id: "export", label: /* i18n: Theme menu item that downloads the theme as a file. Short. */ intl.formatMessage({ id: "mhzb1dev", defaultMessage: "Export" }), onSelect: () => exportTheme(entry.theme) },
                    ...(own ? ([{ kind: "separator", id: "delete-rule" }, { id: "delete", label: /* i18n: Theme menu item that deletes the theme (after asking). Short. */ intl.formatMessage({ id: "ppw1xr8k", defaultMessage: "Delete…" }), tone: "danger", onSelect: () => setDeleting(entry) }] satisfies MenuItem[]) : []),
                  ];
                  return (
                    <li key={entry.theme.id} className="theme-list__row" aria-current={entry.theme.id === currentId ? "true" : undefined}>
                      <ThemeSwatch theme={entry.theme} mode={mode} />
                      <span className="theme-list__text">
                        <span className="theme-list__name">{entry.theme.name}</span>
                        <span className="theme-list__note">
                          {entry.theme.id === currentId
                            ? intl.formatMessage(
                                // i18n: Themes screen, under the name of the theme this app shows now. {note} is where the theme comes from, such as "Comes with the app".
                                { id: "qqxaxn2k", defaultMessage: "In use · {note}" },
                                { note },
                              )
                            : note}
                        </span>
                      </span>
                      <span className="theme-list__actions">
                        {entry.theme.id !== currentId ? (
                          <Button size="sm" variant="secondary" onClick={() => chooseLook(entry.theme.id, entry.origin === "community" && !hosted ? entry.theme : undefined)}>
                            {/* i18n: Button beside a theme in the Themes list: show the app in this theme. Short. */ intl.formatMessage({ id: "xdloiyuz", defaultMessage: "Use" })}
                          </Button>
                        ) : null}
                        <Menu
                          // i18n: Screen reader name of a theme's menu in the Themes list. {name} is the theme's name.
                          label={intl.formatMessage({ id: "vm649ktq", defaultMessage: "{name} options" }, { name: entry.theme.name })}
                          items={more}
                          placement="bottom-end"
                          trigger={(props) => (
                            <button
                              {...props}
                              type="button"
                              className={buttonClass("quiet", "sm", "g-btn--icon")}
                              // i18n: Screen reader label of the button that opens a theme's menu in the Themes list. {name} is the theme's name.
                              aria-label={intl.formatMessage({ id: "yn4u45gu", defaultMessage: "More for {name}" }, { name: entry.theme.name })}
                            >
                              <Icon name="more" />
                            </button>
                          )}
                        />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>
        )}
      </div>

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={
          deleting
            ? /* i18n: Title of the dialog confirming a theme's deletion. {name} is the theme's name. */ intl.formatMessage({ id: "g24d5v9f", defaultMessage: "Delete {name}?" }, { name: deleting.theme.name })
            : /* i18n: Title of the dialog confirming a theme's deletion, while it closes. */ intl.formatMessage({ id: "he454v2o", defaultMessage: "Delete this theme?" })
        }
        body={
          deleting?.origin === "mine"
            ? /* i18n: Dialog confirming the deletion of a theme kept in this browser. Sites aren't affected: themes only color this app. */ intl.formatMessage({ id: "pnpru9sn", defaultMessage: "It goes from this browser. If you’re using it, the app goes back to the default theme. Sites aren’t affected." })
            : /* i18n: Dialog confirming the deletion of a theme saved for everyone on this editor (this app). Sites aren't affected: themes only color this app. */ intl.formatMessage({ id: "ngpcr4rl", defaultMessage: "It goes from this editor for everyone here. Anyone using it goes back to the default theme. Sites aren’t affected." })
        }
        // i18n: Button that deletes the theme, in the confirmation dialog. Short.
        confirmLabel={intl.formatMessage({ id: "yg4toml4", defaultMessage: "Delete theme" })}
        // i18n: Label of the delete button while the theme is deleted. Short.
        busyLabel={intl.formatMessage({ id: "e6p2wmzg", defaultMessage: "Deleting…" })}
        // i18n: Button that closes the delete dialog and keeps the theme. Short.
        cancelLabel={intl.formatMessage({ id: "o0j53y0h", defaultMessage: "Keep it" })}
        // i18n: Error title in the delete dialog when deleting the theme failed.
        errorTitle={intl.formatMessage({ id: "pi288kck", defaultMessage: "Couldn’t delete the theme" })}
        onConfirm={async () => {
          if (!deleting) return;
          if (deleting.origin === "mine") removeMine(deleting.theme.id);
          else {
            await api("DELETE /api/themes/:themeId", { params: { themeId: deleting.theme.id } });
            refreshThemes();
            await server.refetch();
          }
          if (useUi.getState().look === deleting.theme.id) useUi.getState().setLook(null);
          if (session?.draft.id === deleting.theme.id) stopEditing();
          notify({ tone: "neutral", title: /* i18n: Toast title after a theme was deleted. {name} is the theme's name. */ intl.formatMessage({ id: "r82djfmy", defaultMessage: "{name} deleted" }, { name: deleting.theme.name }) });
        }}
      />

      <ConfirmDialog
        open={leaving !== null}
        onClose={() => setLeaving(null)}
        // i18n: Title of the dialog when someone leaves the Themes editor with unsaved edits.
        title={intl.formatMessage({ id: "jhxced2p", defaultMessage: "Leave without saving your theme?" })}
        body={
          session
            ? intl.formatMessage(
                // i18n: Dialog when someone leaves the Themes editor with unsaved edits. {name} is the theme's name.
                { id: "pa6fdkme", defaultMessage: "Your changes to {name} aren’t saved. The app goes back to the theme you had." },
                { name: session.draft.name },
              )
            : /* i18n: Dialog when someone leaves the Themes editor with unsaved edits, while it closes. */ intl.formatMessage({ id: "fykokwps", defaultMessage: "Your changes to this theme aren’t saved. The app goes back to the theme you had." })
        }
        // i18n: Button that leaves the Themes editor and throws away unsaved edits.
        confirmLabel={intl.formatMessage({ id: "pmswexyx", defaultMessage: "Leave without saving" })}
        // i18n: Button that closes the dialog and goes back to editing the theme.
        cancelLabel={intl.formatMessage({ id: "xo0mimhw", defaultMessage: "Keep editing" })}
        onConfirm={() => {
          const then = leaving;
          setSession(null);
          setPreview(null);
          then?.();
        }}
      />

      <Dialog
        open={refusedImport !== null}
        onClose={() => setRefusedImport(null)}
        title={
          refusedImport
            ? /* i18n: Title of the dialog when a chosen file can't be imported as a theme. {name} is the file's name. */ intl.formatMessage({ id: "g1u0r6ey", defaultMessage: "{name} can’t be added" }, { name: refusedImport.name })
            : /* i18n: Title of the dialog when a chosen file can't be imported as a theme, while it closes. */ intl.formatMessage({ id: "zpp5dyn5", defaultMessage: "That file can’t be added" })
        }
        // i18n: Under the title of the dialog when a file can't be imported as a theme; the list of problems follows.
        description={intl.formatMessage({ id: "ey5y388i", defaultMessage: "Nothing was added. A theme file says what it is in a few lines; this one has problems:" })}
        footer={
          <Button variant="primary" onClick={() => setRefusedImport(null)}>
            {/* i18n: Button that closes the dialog about a file that can't be imported. Short. */ intl.formatMessage({ id: "etbgkva1", defaultMessage: "OK" })}
          </Button>
        }
      >
        <ul className="theme-report">
          {refusedImport?.problems.map((problem) => (
            <li key={problem} className="theme-report__item theme-report__item--refused">
              <span className="theme-report__mark" aria-hidden="true" />
              <span>{problem}</span>
            </li>
          ))}
        </ul>
      </Dialog>

      <Dialog
        open={sharing !== null}
        onClose={() => setSharing(null)}
        // i18n: Title of the dialog for proposing a theme to the community's shared themes.
        title={intl.formatMessage({ id: "es5zy1lf", defaultMessage: "Share with the community" })}
        // i18n: Dialog for sharing a theme. GitHub stays in English. "The public themes folder" is the folder of community themes in Galley's public code.
        description={intl.formatMessage({ id: "eco8icbx", defaultMessage: "This opens GitHub in a new tab with your theme filled in as a new file in the public themes folder, where you propose it with your own GitHub account. Once it is accepted, it comes with the next version of the app for everyone." })}
        footer={
          <>
            <Button variant="secondary" onClick={() => setSharing(null)}>
              {/* i18n: Button that closes the share dialog without sharing. */ intl.formatMessage({ id: "j5iro8l3", defaultMessage: "Not now" })}
            </Button>
            {sharing ? (
              <a className={cx("g-btn g-btn--primary")} href={communityShareUrl(sharing)} target="_blank" rel="noopener noreferrer" onClick={() => setSharing(null)}>
                {/* i18n: Button in the share dialog that opens GitHub in a new tab. GitHub stays in English. Short. */ intl.formatMessage({ id: "rmhqg5q8", defaultMessage: "Open GitHub" })}
              </a>
            ) : null}
          </>
        }
      >
        <p className="g-hint">{/* i18n: Share dialog, under the buttons. */ intl.formatMessage({ id: "y97je4is", defaultMessage: "This app sends nothing itself and needs no account of its own: it only opens that page, and you choose there whether to propose it." })}</p>
      </Dialog>
    </div>
  );
}
