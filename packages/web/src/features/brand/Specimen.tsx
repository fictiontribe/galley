/**
 * The brand sheet: set like a designer's specimen, not a settings form.
 * Every value is editable in place and says where it came from and how sure
 * it is. Colours are shown big with their role and value; contrast pairs in
 * their own colours with a plain verdict; the type scale in the real fonts
 * with the site's real words; logos on light and dark; sections with their
 * pictures; the voice with its quotes and before/after.
 */
import { useMemo, useState } from "react";
import { useIntl } from "react-intl";
import type { EntrySummary } from "@galley/core/types";
import type { BrandColor, BrandFont, SiteBrandFile, SiteBrandState, TypeRole, TypeStyle } from "@galley/core/sitebrand/types";
import { api, rawFileUrl } from "@/lib/api";
import { message } from "@/lib/intl";
import { useQuery } from "@/lib/query";
import { Badge, Icon, Tag, Tooltip } from "@/ui";
import { useFontViews } from "./fonts";
import { BY_HAND, COLOR_ROLE_ORDER, CONFIDENCE_HINT, CONFIDENCE_LABEL, contrastWords, inkFor, pairWords, quotePlace, ROLE_LABEL, roleKey, whereFrom } from "./words";

interface SheetProps {
  siteId: string;
  state: SiteBrandState;
  brand: SiteBrandFile;
  onChange: (brand: SiteBrandFile) => void;
  editable: boolean;
}

function Band({ number, title, children, aside }: { number: string; title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  const id = `brand-band-${number}`;

  return (
    <section className="brand-band" aria-labelledby={id}>
      <header className="brand-band__label">
        <span className="brand-band__number" aria-hidden="true">
          {number}
        </span>
        <h2 id={id} className="app-section__title">
          {title}
        </h2>
        {aside ? <div className="brand-band__aside">{aside}</div> : null}
      </header>
      <div className="brand-band__body">{children}</div>
    </section>
  );
}

function Source({ confidence, evidence }: { confidence: BrandColor["confidence"]; evidence: BrandColor["evidence"] }) {
  const where = whereFrom(evidence);
  const intl = useIntl();

  return (
    <p className="brand-source-line">
      <Tooltip content={intl.formatMessage(CONFIDENCE_HINT[confidence])}>
        <span className={`brand-confidence brand-confidence--${confidence}`} tabIndex={0}>
          {intl.formatMessage(CONFIDENCE_LABEL[confidence])}
        </span>
      </Tooltip>
      {where ? <span className="brand-source-line__where">{where}</span> : null}
    </p>
  );
}

/** Text that edits in place: looks like the sheet until focused. */
function Inline({ value, onCommit, label, className, disabled, mono }: { value: string; onCommit: (value: string) => void; label: string; className?: string; disabled?: boolean; mono?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <input
      className={`brand-inline${mono ? " brand-inline--mono" : ""}${className ? ` ${className}` : ""}`}
      value={draft ?? value}
      aria-label={label}
      disabled={disabled}
      spellCheck={!mono}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== null && draft.trim() && draft !== value) onCommit(draft.trim());
        setDraft(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setDraft(null);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function Swatch({ color, onChange, editable }: { color: BrandColor; onChange: (color: BrandColor) => void; editable: boolean }) {
  const ink = inkFor(color.value);
  const [invalid, setInvalid] = useState(false);
  const intl = useIntl();

  return (
    <li className="brand-swatch">
      <div className="brand-swatch__chip" style={{ background: color.value, color: ink }}>
        <span className="brand-swatch__role">{intl.formatMessage(ROLE_LABEL[color.role])}</span>
        {editable ? (
          <label className="brand-swatch__pick" style={{ color: ink }}>
            <span className="g-sr">
              {intl.formatMessage(
                // i18n: Screen reader label of a brand color's color picker. {name} is the color's own name in the brand, such as "Harbour blue".
                { id: "ax4nis84", defaultMessage: "Change {name}" },
                { name: color.name },
              )}
            </span>
            <input type="color" value={color.value.slice(0, 7).toLowerCase()} onChange={(event) => onChange({ ...color, value: event.target.value.toUpperCase(), confidence: "inferred", evidence: [{ kind: "source", sourceName: BY_HAND }] })} />
            <Icon name="registration" size={14} />
          </label>
        ) : null}
        <Inline
          mono
          className={`brand-swatch__hex${invalid ? " brand-swatch__value--invalid" : ""}`}
          value={color.value}
          label={intl.formatMessage(
            // i18n: Screen reader label of the field holding a brand color's value (such as #2F5D50). {name} is the color's own name in the brand.
            { id: "tr84ghw4", defaultMessage: "Value of {name}" },
            { name: color.name },
          )}
          disabled={!editable}
          onCommit={(value) => {
            const hex = /^#?[0-9a-f]{6}$/i.test(value) ? `#${value.replace("#", "").toUpperCase()}` : null;

            setInvalid(!hex);
            if (hex) onChange({ ...color, value: hex, confidence: "inferred", evidence: [{ kind: "source", sourceName: BY_HAND }] });
          }}
        />
      </div>
      <div className="brand-swatch__text">
        <Inline
          className="brand-swatch__name"
          value={color.name}
          label={intl.formatMessage(
            // i18n: Screen reader label of the field holding a brand color's own name. {role} picks the color's role, in lower case, the same roles as the color labels (Background, Surface, Lines…).
            { id: "fwxydyyt", defaultMessage: "Name of the {role, select, background {background} surface {surface} surfaceMuted {muted surface} text {text} textMuted {muted text} accent {accent} accentText {text on accent} accentStrong {accent, pressed} border {lines} inverseBackground {dark ground} inverseText {text on dark} positive {positive} negative {negative} notice {notice} other {other}} color" },
            { role: roleKey(color.role) },
          )}
          onCommit={(name) => onChange({ ...color, name })}
          disabled={!editable}
        />
        <div className="brand-swatch__codes">
          {color.token ? <code className="brand-swatch__token">{color.token}</code> : null}
        </div>
        {color.usage ? <p className="brand-swatch__usage">{color.usage}</p> : null}
        <Source confidence={color.confidence} evidence={color.evidence} />
      </div>
    </li>
  );
}

const CORE_TEXT = new Set(["text", "text-muted", "accent", "accent-text", "inverse-text"]);

function Contrast({ brand }: { brand: SiteBrandFile }) {
  const [all, setAll] = useState(false);
  const intl = useIntl();
  const byId = new Map(brand.colors.map((c) => [c.id, c]));
  const known = brand.contrast.filter((p) => byId.has(p.text) && byId.has(p.background));
  // The pairs people set text in first, and every failing one; the rest on request.
  const core = known.filter((p) => p.result === "fail" || (CORE_TEXT.has(byId.get(p.text)!.role) && byId.get(p.background)!.role !== "other"));
  const pairs = all ? known : core.slice(0, 10);

  if (!pairs.length) return null;
  return (
    <div className="brand-contrast">
      <h3 className="brand-subhead">{/* i18n: Brand screen subheading over each text color on each ground color, with its contrast. */ intl.formatMessage({ id: "xkeekxsv", defaultMessage: "How text reads" })}</h3>
      <ul className="brand-contrast__list">
        {pairs.map((pair) => {
          const text = byId.get(pair.text)!;
          const ground = byId.get(pair.background)!;
          const tone = pair.result === "fail" ? "danger" : pair.result === "large" ? "warning" : "success";

          return (
            <li key={`${pair.text}-${pair.background}`} className="brand-contrast__row">
              <span className="brand-contrast__sample" style={{ background: ground.value, color: text.value }} aria-hidden="true">
                {/* i18n-ignore: a type sample, the same in every language. */ "Aa"}
              </span>
              <span className="brand-contrast__words">
                {pairWords(text.role, ground.role)}
                {pair.measuredOn?.length ? (
                  <span className="brand-contrast__seen">
                    {intl.formatMessage(
                      // i18n: Brand screen, after a contrast pair: the pages it was seen on. {pages} is a list of page addresses, such as "/, /pricing/". Lower case.
                      { id: "cy87yusr", defaultMessage: "seen on {pages}" },
                      { pages: intl.formatList(pair.measuredOn.slice(0, 3), { style: "narrow" }) },
                    )}
                  </span>
                ) : null}
              </span>
              <span className="brand-contrast__ratio">{intl.formatNumber(pair.ratio, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}:1</span>
              <Badge tone={tone}>{contrastWords(pair.result)}</Badge>
            </li>
          );
        })}
      </ul>
      {known.length > pairs.length || all ? (
        <button type="button" className="app-link-button brand-more" onClick={() => setAll(!all)}>
          {all
            ? /* i18n: Link-style button on the Brand screen that folds the list of contrast pairs back to the main ones. */ intl.formatMessage({ id: "knk87lr0", defaultMessage: "Show fewer" })
            : intl.formatMessage(
                // i18n: Link-style button on the Brand screen under the main contrast pairs. {count} is how many text and ground color pairs the site's pages use.
                { id: "wxyybqej", defaultMessage: "{count, plural, one {Show all # pairs the pages use} other {Show all # pairs the pages use}}" },
                { count: known.length },
              )}
        </button>
      ) : null}
    </div>
  );
}

const ROLE_SAMPLE = {
  // i18n: Brand screen type scale label: the first-level heading's text style. Short.
  h1: message({ id: "mp90tyzm", defaultMessage: "Heading 1" }),
  // i18n: Brand screen type scale label: the second-level heading's text style. Short.
  h2: message({ id: "qspdwc7b", defaultMessage: "Heading 2" }),
  // i18n: Brand screen type scale label: the third-level heading's text style. Short.
  h3: message({ id: "tkmkdzaq", defaultMessage: "Heading 3" }),
  // i18n: Brand screen type scale label: the fourth-level heading's text style. Short.
  h4: message({ id: "tqgll3y2", defaultMessage: "Heading 4" }),
  // i18n: Brand screen type scale label: the text style of running text. Short.
  body: message({ id: "nzost6ie", defaultMessage: "Body" }),
  // i18n: Brand screen type scale label: the text style of small print. Short.
  small: message({ id: "suy270y9", defaultMessage: "Small" }),
  // i18n: Brand screen type scale label: the text style of buttons. Short.
  button: message({ id: "rkmn9qgd", defaultMessage: "Button" }),
  // i18n: Brand screen type scale label: the text style of links. Short.
  link: message({ id: "vuno12wm", defaultMessage: "Link" }),
  // i18n: Brand screen type scale label: the text style of an introduction paragraph (a lead). Short.
  lead: message({ id: "qxc46ltn", defaultMessage: "Lead" }),
  // i18n: Brand screen type scale label: the text style of small labels. Short.
  label: message({ id: "ozopre7v", defaultMessage: "Label" }),
  // i18n: Brand screen type scale label: the fifth-level heading's text style. Short.
  h5: message({ id: "q6t0edfa", defaultMessage: "Heading 5" }),
  // i18n: Brand screen type scale label: the sixth-level heading's text style. Short.
  h6: message({ id: "pyzgmguz", defaultMessage: "Heading 6" }),
} satisfies Record<TypeRole, unknown>;

function TypeScale({ brand, state, copy, onChange, editable }: { brand: SiteBrandFile; state: SiteBrandState; copy: { heading: string; body: string; button: string }; onChange: (brand: SiteBrandFile) => void; editable: boolean }) {
  const fonts = brand.typography.fonts;
  const intl = useIntl();
  const views = useFontViews(
    fonts.map((f) => f.family),
    state.webFonts
  );
  const fontFor = (style: TypeStyle) => fonts.find((f) => f.id === style.font);
  // Without measured sizes (material only), show each font at a few plain sizes.
  const scale: Array<TypeStyle & { sample: string }> = brand.typography.scale.length
    ? brand.typography.scale.map((style) => ({ ...style, sample: style.role.startsWith("h") ? copy.heading : style.role === "button" || style.role === "link" ? copy.button : copy.body }))
    : fonts.flatMap((font): Array<TypeStyle & { sample: string }> =>
        font.role === "display"
          ? [{ id: `${font.id}-d`, role: "h1", font: font.id, size: "48px", px: 48, weight: 500, lineHeight: "1.05", confidence: "inferred", evidence: [], sample: copy.heading }]
          : font.role === "mono"
            ? [{ id: `${font.id}-m`, role: "label", font: font.id, size: "13px", px: 13, weight: 400, lineHeight: "1.4", confidence: "inferred", evidence: [], /* i18n-ignore: a file name and digits, the sample of a code font. */ sample: "galley/brand/brand.json · 0123456789" }]
            : [{ id: `${font.id}-b`, role: "body", font: font.id, size: "17px", px: 17, weight: 400, lineHeight: "1.55", confidence: "inferred", evidence: [], sample: copy.body }]
      );
  const changeFont = (font: BrandFont, family: string) => onChange({ ...brand, typography: { ...brand.typography, fonts: fonts.map((f) => (f.id === font.id ? { ...f, family, confidence: "inferred" } : f)) } });

  return (
    <>
      <ul className="brand-fonts">
        {fonts.map((font) => {
          const view = views[font.family];

          return (
            <li key={font.id} className="brand-font">
              <span className="brand-font__aa" style={{ fontFamily: view?.css }} aria-hidden="true">
                {/* i18n-ignore: a type sample, the same in every language. */ "Aa"}
              </span>
              <div className="brand-font__text">
                <span className="g-eyebrow">
                  {intl.formatMessage(
                    // i18n: Brand screen label over one of the brand's fonts: what it is used for. "display" is the headings' font, "body" running text's, "mono" code's and labels'. Short.
                    { id: "hh74vszi", defaultMessage: "{role, select, display {Headings} body {Body} mono {Code and labels} other {Other}}" },
                    { role: font.role },
                  )}
                </span>
                <Inline
                  className="brand-font__family"
                  value={font.family}
                  label={intl.formatMessage(
                    // i18n: Screen reader label of the field holding a brand font's name. "display" is the headings' font, "mono" the code font. Lower case.
                    { id: "qsud6zs6", defaultMessage: "{role, select, display {display font} body {body font} mono {mono font} other {other font}}" },
                    { role: font.role },
                  )}
                  onCommit={(family) => changeFont(font, family)}
                  disabled={!editable}
                />
                <p className="brand-font__state">
                  {view === undefined
                    ? /* i18n: Brand screen, under a font's name while the font loads. */ intl.formatMessage({ id: "t8f6i9xb", defaultMessage: "Loading the font…" })
                    : view.real
                      ? /* i18n: Brand screen, under a font's name: the samples are set in the font itself. */ intl.formatMessage({ id: "qwueg2ii", defaultMessage: "Shown in the real font." })
                      : /* i18n: Brand screen, under a font's name: the font isn't on this computer, so the samples use another font. */ intl.formatMessage({ id: "qldyqlj8", defaultMessage: "This computer doesn't have it, so it's named here and shown in a stand-in." })}
                  {font.source.kind === "package" && font.source.ref ? (
                    <>
                      {" "}
                      <code>{font.source.ref}</code>
                    </>
                  ) : font.source.kind === "embedded" ? (
                    ` ${
                      font.source.ref !== undefined
                        ? intl.formatMessage(
                            // i18n: Brand screen, after what a font is shown in: the font came inside a file someone added. {file} is its name, such as Guidelines.pdf.
                            { id: "iblfegmg", defaultMessage: "Found inside {file}." },
                            { file: font.source.ref },
                          )
                        : /* i18n: Brand screen, after what a font is shown in: the font came inside a PDF someone added. */ intl.formatMessage({ id: "a9neg7dt", defaultMessage: "Found inside a PDF." })
                    }`
                  ) : (
                    ""
                  )}
                </p>
                <Source confidence={font.confidence} evidence={font.evidence} />
              </div>
            </li>
          );
        })}
      </ul>
      {scale.length ? (
        <ol className="brand-scale">
          {scale.map((style) => {
            const font = fontFor(style);
            const view = font ? views[font.family] : undefined;
            const px = style.px ?? (parseFloat(style.size) || 16);

            return (
              <li key={style.id} className="brand-scale__row">
                <div className="brand-scale__meta">
                  <span className="g-eyebrow">{style.role in ROLE_SAMPLE ? intl.formatMessage(ROLE_SAMPLE[style.role]) : style.role}</span>
                  <span className="brand-scale__spec">
                    {font?.family ?? "—"} · {Math.round(px)}/{Math.round(px * (parseFloat(style.lineHeight) || 1.2))} · {style.weight}
                  </span>
                </div>
                <p className="brand-scale__sample" style={{ fontFamily: view?.css, fontSize: `min(${px}px, 9vw)`, fontWeight: style.weight, lineHeight: style.lineHeight, letterSpacing: style.letterSpacing }}>
                  {style.sample}
                </p>
              </li>
            );
          })}
        </ol>
      ) : null}
      {!brand.typography.scale.length && fonts.length ? <p className="brand-note">{/* i18n: Brand screen, under the fonts, when the brand was read from added files that don't give text sizes. */ intl.formatMessage({ id: "cvn0zvm7", defaultMessage: "The material doesn’t set sizes, so each font is shown at a typical size. Read the site once it has pages to measure the real ones." })}</p> : null}
    </>
  );
}

function logoSrc(siteId: string, file: string): string | null {
  const source = /^source:(.+)$/.exec(file)?.[1];

  if (source) return `/api/sites/${encodeURIComponent(siteId)}/brand/sources/${source}/file`;
  if (/^(https?:|inline )/.test(file)) return null;
  if (file.startsWith("/")) return rawFileUrl(siteId, `public${file}`);
  return rawFileUrl(siteId, file);
}

function Logos({ siteId, brand }: { siteId: string; brand: SiteBrandFile }) {
  const intl = useIntl();
  const light = brand.colors.find((c) => c.role === "background")?.value ?? "#FFFFFF";
  const dark = brand.colors.find((c) => c.role === "inverse-background")?.value ?? brand.colors.find((c) => c.role === "text")?.value ?? "#141210";

  return (
    <ul className="brand-logos">
      {brand.logos.map((logo) => {
        const src = logoSrc(siteId, logo.file);
        const grounds = logo.background === "dark" ? [dark] : logo.background === "light" ? [light] : [light, dark];

        return (
          <li key={logo.id} className={`brand-logo${logo.doNotUse ? " brand-logo--retired" : ""}`}>
            <div className="brand-logo__grounds">
              {grounds.map((ground) => (
                <div key={ground} className="brand-logo__ground" style={{ background: ground }}>
                  {src ? (
                    <img
                      src={src}
                      alt={intl.formatMessage(
                        // i18n: Alt text of a logo on the Brand screen. {variant} is the brand's own name for this version of the logo, such as "primary" or "wordmark".
                        { id: "ip02e4n2", defaultMessage: "{variant} logo" },
                        { variant: logo.variant },
                      )}
                    />
                  ) : (
                    <span className="brand-logo__none" style={{ color: inkFor(ground) }}>
                      {/* i18n: Brand screen, where a logo's picture would be: the site draws it in code. Material is the files someone added to the brand. */ intl.formatMessage({ id: "t7a3cz8o", defaultMessage: "Drawn straight into the page’s header, so there’s no file to show. Add the logo file as material to keep it with the brand." })}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <div className="brand-logo__text">
              <span className="brand-logo__variant">{logo.variant}</span>
              {logo.doNotUse ? <Badge tone="danger">{/* i18n: Badge on a logo the brand says not to use any more. Short. */ intl.formatMessage({ id: "v2lk0wv4", defaultMessage: "Don’t use" })}</Badge> : null}
              {logo.clearSpace ? (
                <span>
                  {intl.formatMessage(
                    // i18n: Brand screen, under a logo: the empty space to keep around it. {space} is the brand's own rule, such as "the height of the B".
                    { id: "hymx4qos", defaultMessage: "Clear space: {space}" },
                    { space: logo.clearSpace },
                  )}
                </span>
              ) : null}
              {logo.minSize ? (
                <span>
                  {intl.formatMessage(
                    // i18n: Brand screen, under a logo: the smallest size to show it at. {size} is the brand's own rule, such as "24px tall".
                    { id: "u53s799h", defaultMessage: "Smallest: {size}" },
                    { size: logo.minSize },
                  )}
                </span>
              ) : null}
              {logo.notes ? <span className="brand-logo__notes">{logo.notes}</span> : null}
              {logo.colors.length ? (
                <span
                  className="brand-logo__colors"
                  aria-label={intl.formatMessage(
                    // i18n: Screen reader label of a logo's color chips on the Brand screen. {colors} is a list of color values, such as "#2F5D50, #FFFFFF".
                    { id: "e0ksl3lb", defaultMessage: "Colors: {colors}" },
                    { colors: intl.formatList(logo.colors, { style: "narrow" }) },
                  )}
                >
                  {logo.colors.map((c) => (
                    <i key={c} style={{ background: c }} title={c} />
                  ))}
                </span>
              ) : null}
              <Source confidence={logo.confidence} evidence={logo.evidence} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Components({ siteId, brand }: { siteId: string; brand: SiteBrandFile }) {
  const intl = useIntl();

  return (
    <ul className="brand-components">
      {brand.components.map((component) => (
        <li key={component.type} className="brand-component">
          <div className="brand-component__thumb">{component.thumbnail ? <img src={rawFileUrl(siteId, component.thumbnail)} alt="" loading="lazy" /> : <span className="g-eyebrow">{component.type}</span>}</div>
          <div className="brand-component__text">
            <span className="brand-component__label">{component.label}</span>
            {component.whenToUse ? <span className="brand-component__when">{component.whenToUse}</span> : null}
            <span className="brand-component__used">
              {component.usedOn.length
                ? intl.formatMessage(
                    // i18n: Brand screen, under one of the site's section types: how many pages use it.
                    { id: "qwpnu5gb", defaultMessage: "{count, plural, one {On # page} other {On # pages}}" },
                    { count: component.usedOn.length },
                  )
                : component.count
                  ? intl.formatMessage(
                      // i18n: Brand screen, under one of the site's section types: how many times the site's content uses it.
                      { id: "zp545m3q", defaultMessage: "{count, plural, one {# in the content} other {# in the content}}" },
                      { count: component.count },
                    )
                  : /* i18n: Brand screen, under one of the site's section types that no page uses yet. */ intl.formatMessage({ id: "pmsu16bs", defaultMessage: "Not used yet" })}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The site's entries at the addresses voice quotes come from, to name the pages. */
function useQuotedPages(siteId: string, brand: SiteBrandFile): ReadonlyMap<string, EntrySummary> {
  const addresses = useMemo(() => [...new Set((brand.voice?.rules ?? []).map((rule) => rule.quote?.where.trim() ?? "").filter((where) => where.startsWith("/")))].sort(), [brand.voice]);
  const found = useQuery(
    ["site", siteId, "brand", "quoted-pages", addresses.join(" ")],
    async () => new Map((await Promise.all(addresses.map(async (url) => [url, (await api("GET /api/sites/:siteId/route", { params: { siteId }, query: { url } })).entry] as const))).filter((pair): pair is readonly [string, EntrySummary] => pair[1] !== null)),
    { enabled: addresses.length > 0 },
  );
  return found.data ?? NO_PAGES;
}

const NO_PAGES: ReadonlyMap<string, EntrySummary> = new Map();

function Voice({ siteId, brand, onChange, editable }: { siteId: string; brand: SiteBrandFile; onChange: (brand: SiteBrandFile) => void; editable: boolean }) {
  const voice = brand.voice;
  const pages = useQuotedPages(siteId, brand);
  const intl = useIntl();

  if (!voice) return <p className="brand-note">{/* i18n: Brand screen's Voice section before there is a voice guide (how the site writes). */ intl.formatMessage({ id: "clyyu77z", defaultMessage: "No voice guide yet. It is written by the assistant from the site’s own words or your guidelines." })}</p>;
  return (
    <div className="brand-voice">
      <textarea
        className="brand-voice__summary"
        defaultValue={voice.summary}
        // i18n: Screen reader label of the field summing up how the site writes (its voice), on the Brand screen.
        aria-label={intl.formatMessage({ id: "nrddvd5t", defaultMessage: "The voice in a few sentences" })}
        disabled={!editable}
        rows={3}
        onBlur={(event) => {
          if (event.target.value.trim() && event.target.value !== voice.summary) onChange({ ...brand, voice: { ...voice, summary: event.target.value.trim() } });
        }}
      />
      {voice.tone.length ? (
        <p className="brand-voice__tone">
          {voice.tone.map((word) => (
            <Tag key={word}>{word}</Tag>
          ))}
        </p>
      ) : null}
      <ol className="brand-rules">
        {voice.rules.map((rule) => (
          <li key={rule.rule} className="brand-rule">
            <p className="brand-rule__rule">{rule.rule}</p>
            {rule.quote ? (
              <blockquote className="brand-rule__quote">
                <p>
                  {intl.formatMessage(
                    // i18n: A line quoted from the site's own words on the Brand screen, in quotation marks. {quote} is the line. Use your language's quotation marks.
                    { id: "co8hffow", defaultMessage: "“{quote}”" },
                    { quote: rule.quote.text },
                  )}
                </p>
                <cite>{quotePlace(rule.quote.where, pages.get(rule.quote.where.trim()))}</cite>
              </blockquote>
            ) : null}
            {rule.before && rule.after ? (
              <p className="brand-rule__edit">
                <del className="g-del">{rule.before}</del> <ins className="g-ins">{rule.after}</ins>
              </p>
            ) : rule.after ? (
              <p className="brand-rule__edit">
                <ins className="g-ins">{rule.after}</ins>
              </p>
            ) : null}
          </li>
        ))}
      </ol>
      {voice.vocabulary.length ? (
        <table className="brand-words">
          <caption className="brand-subhead">{/* i18n: Brand screen table caption over the words the site prefers and the words it avoids. */ intl.formatMessage({ id: "ldjhfaeb", defaultMessage: "Words" })}</caption>
          <thead>
            <tr>
              <th scope="col">{/* i18n: Column heading on the Brand screen's word list: the word the site uses. Short. */ intl.formatMessage({ id: "rmh49jyj", defaultMessage: "Say" })}</th>
              <th scope="col">{/* i18n: Column heading on the Brand screen's word list: the words the site avoids instead. Short. */ intl.formatMessage({ id: "u0rcv8ga", defaultMessage: "Not" })}</th>
            </tr>
          </thead>
          <tbody>
            {voice.vocabulary.map((word) => (
              <tr key={word.say}>
                <td>{word.say}</td>
                <td>
                  {intl.formatList(word.insteadOf, { style: "narrow" })}
                  {word.why ? <span className="brand-words__why"> — {word.why}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <dl className="brand-format">
        <dt>{/* i18n: Brand screen, voice: label for how headlines are capitalised. Short. */ intl.formatMessage({ id: "efn4uiif", defaultMessage: "Headlines" })}</dt>
        <dd>
          {intl.formatMessage(
            /* i18n: Brand screen, voice: how the site capitalises headlines. "sentence": only the first word;
               "title": Every Main Word (written that way on purpose); "upper": all capitals; otherwise mixed. Short. */
            { id: "fhfz32yx", defaultMessage: "{case, select, sentence {Sentence case} title {Title Case} upper {Upper case} other {Mixed}}" },
            { case: voice.formatting.headlineCase },
          )}
        </dd>
        {voice.formatting.punctuation ? (
          <>
            <dt>{/* i18n: Brand screen, voice: label for the site's punctuation rules. Short. */ intl.formatMessage({ id: "i9d2auq5", defaultMessage: "Punctuation" })}</dt>
            <dd>{voice.formatting.punctuation}</dd>
          </>
        ) : null}
        {voice.formatting.numbers ? (
          <>
            <dt>{/* i18n: Brand screen, voice: label for how the site writes numbers. Short. */ intl.formatMessage({ id: "k6dm672t", defaultMessage: "Numbers" })}</dt>
            <dd>{voice.formatting.numbers}</dd>
          </>
        ) : null}
        {voice.formatting.cta ? (
          <>
            <dt>{/* i18n: Brand screen, voice: label for how the site words its buttons. Short. */ intl.formatMessage({ id: "znmr3034", defaultMessage: "Buttons" })}</dt>
            <dd>{voice.formatting.cta}</dd>
          </>
        ) : null}
      </dl>
    </div>
  );
}

/** A small section drawn with the brand's own values: does it hang together? */
function Sample({ brand, copy, views }: { brand: SiteBrandFile; copy: { heading: string; body: string; button: string }; views: Record<string, { css: string }> }) {
  const intl = useIntl();
  const color = (role: string, fallback: string) => brand.colors.find((c) => c.role === role)?.value ?? fallback;
  const display = brand.typography.fonts.find((f) => f.role === "display");
  const body = brand.typography.fonts.find((f) => f.role === "body") ?? display;
  const radius = brand.radius.find((r) => /button|pill|full/.test(r.name))?.value ?? "999px";
  const ground = color("background", "#FFFFFF");
  const accent = color("accent", color("text", "#141210"));

  return (
    <div className="brand-sample" style={{ background: ground, color: color("text", inkFor(ground)), fontFamily: body ? views[body.family]?.css : undefined }} aria-label={/* i18n: Screen reader label of a small sample section drawn in the brand's colors and fonts. */ intl.formatMessage({ id: "jr6sx8v9", defaultMessage: "A sample section in the brand" })}>
      <p className="brand-sample__eyebrow" style={{ color: accent }}>
        {/* i18n: Small label over a sample section drawn in the brand's colors and fonts. Sample text, set in the site's fonts. Short. */ intl.formatMessage({ id: "r7xzg5vg", defaultMessage: "Sample section" })}
      </p>
      <p className="brand-sample__heading" style={{ fontFamily: display ? views[display.family]?.css : undefined }}>
        {copy.heading}
      </p>
      <p className="brand-sample__body" style={{ color: color("text-muted", color("text", inkFor(ground))) }}>
        {copy.body}
      </p>
      <span className="brand-sample__actions">
        <span className="brand-sample__button" style={{ background: accent, color: color("accent-text", inkFor(accent)), borderRadius: radius }}>
          {copy.button}
        </span>
        <span className="brand-sample__link" style={{ color: accent }}>
          {/* i18n: Sample link in a section drawn in the brand's colors and fonts. Sample text, set in the site's fonts. Short. */ intl.formatMessage({ id: "esyeiet1", defaultMessage: "Learn more" })}
        </span>
      </span>
    </div>
  );
}

export function Specimen({ siteId, state, brand, onChange, editable }: SheetProps) {
  const intl = useIntl();
  const copy = useMemo(() => {
    const quotes = brand.voice?.rules.map((r) => r.quote?.text).filter((t): t is string => Boolean(t)) ?? [];

    return {
      heading:
        quotes.find((q) => q.split(" ").length <= 10) ??
        intl.formatMessage(
          // i18n: Sample heading set in the brand's heading font, when the site has no short line of its own. {name} is the brand's name, such as "Caddow".
          { id: "erahbwfk", defaultMessage: "{name}, set in its own type" },
          { name: brand.name },
        ),
      body:
        quotes.find((q) => q.split(" ").length > 10) ??
        brand.voice?.summary ??
        /* i18n: Sample paragraph set in the brand's body font, when the site has no long line of its own. */ intl.formatMessage({ id: "eg440scf", defaultMessage: "Body text runs here at the size people read the site in, on its own ground." }),
      // i18n: Sample button text set in the brand's button style. Short.
      button: intl.formatMessage({ id: "vopc5pgf", defaultMessage: "Get started" }),
    };
  }, [brand, intl]);
  const views = useFontViews(
    brand.typography.fonts.map((f) => f.family),
    state.webFonts
  );
  const colors = [...brand.colors].sort((a, b) => COLOR_ROLE_ORDER.indexOf(a.role) - COLOR_ROLE_ORDER.indexOf(b.role));
  const setColor = (next: BrandColor) => onChange({ ...brand, colors: brand.colors.map((c) => (c.id === next.id ? next : c)) });
  let n = 0;
  const number = () => String(++n).padStart(2, "0");

  return (
    <div className="brand-sheet">
      <Band number={number()} title={/* i18n: Brand screen section heading: the brand's colors. Short. */ intl.formatMessage({ id: "bji7nekp", defaultMessage: "Color" })}>
        {colors.length ? (
          <ul className="brand-swatches">
            {colors.map((color) => (
              <Swatch key={color.id} color={color} onChange={setColor} editable={editable} />
            ))}
          </ul>
        ) : (
          <p className="brand-note">{/* i18n: Brand screen's Color section when reading found no colors. */ intl.formatMessage({ id: "wlln153c", defaultMessage: "No colors were found." })}</p>
        )}
        <Contrast brand={brand} />
      </Band>
      <Band number={number()} title={/* i18n: Brand screen section heading: the brand's fonts and text sizes (typography). Short. */ intl.formatMessage({ id: "d0p5cdcn", defaultMessage: "Type" })}>
        <TypeScale brand={brand} state={state} copy={copy} onChange={onChange} editable={editable} />
      </Band>
      {brand.colors.length ? (
        <Band number={number()} title={/* i18n: Brand screen section heading over a sample section drawn in the brand. Short. */ intl.formatMessage({ id: "ifd69r7p", defaultMessage: "In use" })}>
          <Sample brand={brand} copy={copy} views={views} />
        </Band>
      ) : null}
      {brand.logos.length ? (
        <Band number={number()} title={/* i18n: Brand screen section heading: the brand's logos. Short. */ intl.formatMessage({ id: "p7y0g7gr", defaultMessage: "Logo" })}>
          <Logos siteId={siteId} brand={brand} />
        </Band>
      ) : null}
      {brand.spacing.length || brand.radius.length || brand.shadows.length ? (
        <Band number={number()} title={/* i18n: Brand screen section heading: the brand's spacing, corner rounding and shadows. Short. */ intl.formatMessage({ id: "zswn8vjo", defaultMessage: "Space and shape" })}>
          <div className="brand-scales">
            {brand.spacing.length ? (
              <div>
                <h3 className="brand-subhead">{/* i18n: Brand screen subheading: the brand's spacing steps. Short. */ intl.formatMessage({ id: "x2qtvf8y", defaultMessage: "Space" })}</h3>
                <ul className="brand-space">
                  {brand.spacing.slice(0, 10).map((step) => (
                    <li key={step.id}>
                      <span className="brand-space__bar" style={{ inlineSize: /^[\d.]+(px|rem)$/.test(step.value) ? `min(${step.value}, 100%)` : 0 }} />
                      <code>{step.name}</code> <span>{step.value}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {brand.radius.length ? (
              <div>
                <h3 className="brand-subhead">{/* i18n: Brand screen subheading: the brand's corner roundings. Short. */ intl.formatMessage({ id: "hrnz9d91", defaultMessage: "Corners" })}</h3>
                <ul className="brand-radii">
                  {brand.radius.slice(0, 8).map((step) => (
                    <li key={step.id}>
                      <span className="brand-radii__box" style={{ borderRadius: step.value }} />
                      <code>{step.name}</code> <span>{step.value}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {brand.shadows.length ? (
              <div>
                <h3 className="brand-subhead">{/* i18n: Brand screen subheading: the brand's shadows. Short. */ intl.formatMessage({ id: "o6zf4sq4", defaultMessage: "Shadows" })}</h3>
                <ul className="brand-radii">
                  {brand.shadows.slice(0, 4).map((step) => (
                    <li key={step.id}>
                      <span className="brand-radii__box brand-radii__box--shadow" style={{ boxShadow: step.value }} />
                      <code>{step.name}</code>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </Band>
      ) : null}
      {brand.components.length ? (
        <Band number={number()} title={/* i18n: Brand screen section heading: the kinds of section the site's pages are built from (glossary: Section). Short. */ intl.formatMessage({ id: "rfoidqbn", defaultMessage: "Sections" })}>
          <Components siteId={siteId} brand={brand} />
        </Band>
      ) : null}
      <Band number={number()} title={/* i18n: Brand screen section heading: how the site writes (its tone, rules and words). Short. */ intl.formatMessage({ id: "r7rhy3r2", defaultMessage: "Voice" })}>
        <Voice siteId={siteId} brand={brand} onChange={onChange} editable={editable} />
      </Band>
      {brand.imagery || brand.layout.do.length || brand.layout.dont.length ? (
        <Band number={number()} title={/* i18n: Brand screen section heading: the brand's direction for pictures, and its layout dos and don'ts. Short. */ intl.formatMessage({ id: "q2ru1b20", defaultMessage: "Pictures and layout" })}>
          {brand.imagery ? (
            <div className="brand-imagery">
              <p className="brand-imagery__direction">{brand.imagery.direction}</p>
              <dl className="brand-format">
                {brand.imagery.subjects.length ? (
                  <>
                    <dt>{/* i18n: Brand screen, pictures: label for what the brand's pictures show. Short. */ intl.formatMessage({ id: "u4tdqcu7", defaultMessage: "Subjects" })}</dt>
                    <dd>{brand.imagery.subjects.join("; ")}</dd>
                  </>
                ) : null}
                {brand.imagery.light ? (
                  <>
                    <dt>{/* i18n: Brand screen, pictures: label for the light in the brand's pictures (e.g. "soft daylight"). Short. */ intl.formatMessage({ id: "le0nyal6", defaultMessage: "Light" })}</dt>
                    <dd>{brand.imagery.light}</dd>
                  </>
                ) : null}
                {brand.imagery.palette.length ? (
                  <>
                    <dt>{/* i18n: Brand screen, pictures: label for the colors of the brand's pictures. Short. */ intl.formatMessage({ id: "zitpug7m", defaultMessage: "Palette" })}</dt>
                    <dd className="brand-logo__colors">
                      {brand.imagery.palette.map((c) => (
                        <i key={c} style={{ background: c }} title={c} />
                      ))}
                    </dd>
                  </>
                ) : null}
              </dl>
            </div>
          ) : null}
          <div className="brand-dodont">
            <div>
              <h3 className="brand-subhead">{/* i18n: Brand screen subheading over the brand's layout rules to follow. Short. */ intl.formatMessage({ id: "zslv8lig", defaultMessage: "Do" })}</h3>
              <ul>
                {brand.layout.do.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="brand-subhead">{/* i18n: Brand screen subheading over the brand's layout and picture rules to avoid. Short. */ intl.formatMessage({ id: "hfusi8nb", defaultMessage: "Don’t" })}</h3>
              <ul>
                {[
                  ...brand.layout.dont,
                  ...(brand.imagery?.avoid ?? []).map((item) =>
                    intl.formatMessage(
                      // i18n: Brand screen, under "Don’t": something to avoid in the brand's pictures. {item} is the brand's own rule, such as "stock photos of handshakes".
                      { id: "dxugf38i", defaultMessage: "Pictures: {item}" },
                      { item },
                    ),
                  ),
                ].map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </Band>
      ) : null}
    </div>
  );
}
