/** Plain words for the Brand screen (brand/voice.md): roles, contrast, evidence, confidence. */
import type { BrandSource, ColorRole, Confidence, ContrastResult, Evidence, SourceType } from "@galley/core/sitebrand/types";
import { currentIntl, message } from "@/lib/intl";
import { entryName } from "@/lib/format";

export const ROLE_LABEL = {
  // i18n: Brand screen, color role label: the color pages sit on.
  background: message({ id: "ssmuw1rp", defaultMessage: "Background" }),
  // i18n: Brand screen, color role label: cards and panels on the background.
  surface: message({ id: "nxwsc0f9", defaultMessage: "Surface" }),
  // i18n: Brand screen, color role label: a quieter surface.
  "surface-muted": message({ id: "bkfngno7", defaultMessage: "Muted surface" }),
  // i18n: Brand screen, color role label: the main text color.
  text: message({ id: "vmf68n4x", defaultMessage: "Text" }),
  // i18n: Brand screen, color role label: quieter text (hints, captions).
  "text-muted": message({ id: "pivxje5q", defaultMessage: "Muted text" }),
  // i18n: Brand screen, color role label: the brand's highlight color (buttons, links).
  accent: message({ id: "hhnc39mb", defaultMessage: "Accent" }),
  // i18n: Brand screen, color role label: the text color used on the accent color.
  "accent-text": message({ id: "u7kbdgzg", defaultMessage: "Text on accent" }),
  // i18n: Brand screen, color role label: the accent color when a button is pressed.
  "accent-strong": message({ id: "wyebf1hb", defaultMessage: "Accent, pressed" }),
  // i18n: Brand screen, color role label: the color of borders and rules.
  border: message({ id: "h2otqrxv", defaultMessage: "Lines" }),
  // i18n: Brand screen, color role label: a dark background (a dark band or footer).
  "inverse-background": message({ id: "gi1rpjgh", defaultMessage: "Dark ground" }),
  // i18n: Brand screen, color role label: the text color used on the dark ground.
  "inverse-text": message({ id: "iptbzjq0", defaultMessage: "Text on dark" }),
  // i18n: Brand screen, color role label: the color for success.
  positive: message({ id: "gotcvbf4", defaultMessage: "Positive" }),
  // i18n: Brand screen, color role label: the color for errors.
  negative: message({ id: "gd2fvfd5", defaultMessage: "Negative" }),
  // i18n: Brand screen, color role label: the color for notices and warnings.
  notice: message({ id: "me9q6311", defaultMessage: "Notice" }),
  // i18n: Brand screen, color role label: a color with no other role.
  other: message({ id: "rhrfrqtx", defaultMessage: "Other" }),
} satisfies Record<ColorRole, unknown>;

/**
 * The same roles in running text, in lower case: "Text on {ground}", "Name of
 * the {role} color". Their own words, so each language can give the form a
 * sentence needs.
 */
export const ROLE_IN_TEXT = {
  // i18n: A color role in running text, lower case, as in "Text on background". Same role as the "Background" label.
  background: message({ id: "vn980ax7", defaultMessage: "background" }),
  // i18n: A color role in running text, lower case, as in "Text on surface". Same role as the "Surface" label.
  surface: message({ id: "o2npxcgn", defaultMessage: "surface" }),
  // i18n: A color role in running text, lower case, as in "Text on muted surface". Same role as the "Muted surface" label.
  "surface-muted": message({ id: "lu1d8971", defaultMessage: "muted surface" }),
  // i18n: A color role in running text, lower case, as in "Name of the text color". Same role as the "Text" label.
  text: message({ id: "vc316i4q", defaultMessage: "text" }),
  // i18n: A color role in running text, lower case, as in "Name of the muted text color". Same role as the "Muted text" label.
  "text-muted": message({ id: "kwsmxjrd", defaultMessage: "muted text" }),
  // i18n: A color role in running text, lower case, as in "Text on accent". Same role as the "Accent" label.
  accent: message({ id: "v7zl4ld8", defaultMessage: "accent" }),
  // i18n: A color role in running text, lower case, as in "Name of the text on accent color". Same role as the "Text on accent" label.
  "accent-text": message({ id: "qnccudp3", defaultMessage: "text on accent" }),
  // i18n: A color role in running text, lower case, as in "Text on accent, pressed". Same role as the "Accent, pressed" label.
  "accent-strong": message({ id: "k1wh0k7i", defaultMessage: "accent, pressed" }),
  // i18n: A color role in running text, lower case, as in "Text on lines". Same role as the "Lines" label (borders and rules).
  border: message({ id: "aeopygzv", defaultMessage: "lines" }),
  // i18n: A color role in running text, lower case, as in "Text on dark ground". Same role as the "Dark ground" label.
  "inverse-background": message({ id: "oojwjdzg", defaultMessage: "dark ground" }),
  // i18n: A color role in running text, lower case, as in "Name of the text on dark color". Same role as the "Text on dark" label.
  "inverse-text": message({ id: "wczvq07e", defaultMessage: "text on dark" }),
  // i18n: A color role in running text, lower case, as in "Text on positive". Same role as the "Positive" label (success).
  positive: message({ id: "rzaiys1r", defaultMessage: "positive" }),
  // i18n: A color role in running text, lower case, as in "Text on negative". Same role as the "Negative" label (errors).
  negative: message({ id: "flcyt4jr", defaultMessage: "negative" }),
  // i18n: A color role in running text, lower case, as in "Text on notice". Same role as the "Notice" label (warnings).
  notice: message({ id: "lfexrvgf", defaultMessage: "notice" }),
  // i18n: A color role in running text, lower case, as in "Text on other". Same role as the "Other" label.
  other: message({ id: "cwz3qe49", defaultMessage: "other" }),
} satisfies Record<ColorRole, unknown>;

/** A text colour's partner ground: the role its own name already says it sits on. */
const PARTNER: Partial<Record<ColorRole, ColorRole>> = { "accent-text": "accent", "inverse-text": "inverse-background" };
/** Those text colours as a noun when they sit on some other ground. */
const TEXT_NOUN = {
  // i18n: Brand screen, start of a contrast pair, as in "The accent’s text color on background": the color made for text on the accent, used on another color.
  "accent-text": message({ id: "dq2efwix", defaultMessage: "The accent’s text color" }),
  // i18n: Brand screen, start of a contrast pair, as in "The dark ground’s text color on surface": the color made for text on the dark ground, used on another color.
  "inverse-text": message({ id: "d1psjiyd", defaultMessage: "The dark ground’s text color" }),
} satisfies Partial<Record<ColorRole, unknown>>;

/** A contrast pair in words: "Text on background", "Text on accent" — never "Text on accent on accent". */
export function pairWords(text: ColorRole, ground: ColorRole): string {
  const intl = currentIntl();
  if (PARTNER[text] === ground) return intl.formatMessage(ROLE_LABEL[text]);
  const noun = text === "accent-text" || text === "inverse-text" ? TEXT_NOUN[text] : ROLE_LABEL[text];
  return intl.formatMessage(
    /* i18n: Brand screen, how text reads: one text color on one ground color. {text} is the text color's role as a
       label (e.g. "Text", "Muted text"); {ground} the role of the color under it, in lower case (e.g. "background"). */
    { id: "tev5wyij", defaultMessage: "{text} on {ground}" },
    { text: intl.formatMessage(noun), ground: intl.formatMessage(ROLE_IN_TEXT[ground]) },
  );
}

export const COLOR_ROLE_ORDER: ColorRole[] = ["background", "surface", "surface-muted", "text", "text-muted", "accent", "accent-text", "accent-strong", "border", "inverse-background", "inverse-text", "positive", "negative", "notice", "other"];

/** "Easy to read" / "Only for large text" / "Hard to read". */
export function contrastWords(result: ContrastResult): string {
  const intl = currentIntl();
  if (result === "aaa" || result === "aa") return /* i18n: Brand screen badge on a text and ground color pair with enough contrast. Short. */ intl.formatMessage({ id: "v7eqman8", defaultMessage: "Easy to read" });
  if (result === "large") return /* i18n: Brand screen badge on a color pair with enough contrast only for big headings. Short. */ intl.formatMessage({ id: "oszor502", defaultMessage: "Large text only" });
  return /* i18n: Brand screen badge on a color pair without enough contrast. Short. */ intl.formatMessage({ id: "z9fcoa43", defaultMessage: "Hard to read" });
}

export const CONFIDENCE_LABEL = {
  // i18n: Brand screen chip under a value: how sure it is. Measured means seen in use on the site's pages or in a file's pixels. Short.
  measured: message({ id: "k982tct9", defaultMessage: "Measured" }),
  // i18n: Brand screen chip under a value: how sure it is. Declared means written down in the site's styles or in material. Short.
  declared: message({ id: "lt9prlv6", defaultMessage: "Declared" }),
  // i18n: Brand screen chip under a value: how sure it is. Inferred means worked out, not seen. Short.
  inferred: message({ id: "ode30ybo", defaultMessage: "Inferred" }),
} satisfies Record<Confidence, unknown>;
export const CONFIDENCE_HINT = {
  // i18n: Tooltip on the Brand screen's "Measured" chip. Material is the files someone added (guidelines, logos).
  measured: message({ id: "vek07xct", defaultMessage: "Seen in use: on the site's pages, or in the pixels of a file you added." }),
  // i18n: Tooltip on the Brand screen's "Declared" chip. Material is the files someone added (guidelines, logos).
  declared: message({ id: "k3k872ek", defaultMessage: "Written down: in the site's styles, or stated in material you added." }),
  // i18n: Tooltip on the Brand screen's "Inferred" chip.
  inferred: message({ id: "zkhoc74k", defaultMessage: "Worked out — check it." }),
} satisfies Record<Confidence, unknown>;

/**
 * The source name a color gets when someone changes it on the sheet. It is saved in the site's brand
 * file and read by the engine, so it stays one stable value; `evidenceWords` says it in the language
 * showing.
 */
// i18n-ignore: a value stored in the site's brand file, shown through a message
export const BY_HAND = "Changed by hand";

/** "page 14 of Guidelines.pdf", "measured on /pricing/", "tokens.css:12". */
export function evidenceWords(evidence: Evidence): string {
  const intl = currentIntl();
  switch (evidence.kind) {
    case "file": {
      const name = evidence.file?.split("/").pop() ?? /* i18n: Brand screen: where a value came from, when the file's name isn't known. Lower case, in running text. */ intl.formatMessage({ id: "rojf3ul9", defaultMessage: "a file" });
      return evidence.line ? `${name}:${evidence.line}` : name;
    }
    case "page":
      return intl.formatMessage(
        /* i18n: Brand screen: where a value came from, in lower case after a chip ("Measured"). {page} is a
           page's address on the site, such as /pricing/. "home" and "unknown" are the site's home page and a
           page whose address isn't known. */
        { id: "pesa6wjm", defaultMessage: "{place, select, home {measured on the home page} unknown {measured on a page} other {measured on {page}}}" },
        { place: evidence.page === "/" ? "home" : evidence.page === undefined ? "unknown" : "page", page: evidence.page ?? "" },
      );
    case "website":
      return evidence.url
        ? /* i18n: Brand screen: where a value came from. {host} is a website's address, such as www.example.com. Lower case. */ intl.formatMessage({ id: "qmdg84c7", defaultMessage: "on {host}" }, { host: new URL(evidence.url).hostname })
        : /* i18n: Brand screen: where a value came from, a website someone added whose address isn't known. Lower case. */ intl.formatMessage({ id: "u88h8i7c", defaultMessage: "on the website" });
    case "source":
      if (evidence.sourceName === BY_HAND) {
        // i18n: Brand screen: where a color came from when someone changed it on the sheet.
        return intl.formatMessage({ id: "mfdh02ra", defaultMessage: "Changed by hand" });
      }
      if (evidence.sourcePage)
        return evidence.sourceName
          ? intl.formatMessage(
              // i18n: Brand screen: where a value came from. {page} is a page number in {name}, a file someone added (Guidelines.pdf). Lower case.
              { id: "j3z77xb9", defaultMessage: "page {page} of {name}" },
              { page: evidence.sourcePage, name: evidence.sourceName },
            )
          : intl.formatMessage(
              // i18n: Brand screen: where a value came from. {page} is a page number in the files someone added (guidelines, logos), when it isn't known which. Lower case. Same words as “your material”.
              { id: "vwfcneis", defaultMessage: "page {page} of your material" },
              { page: evidence.sourcePage },
            );
      return evidence.sourceName ?? /* i18n: Brand screen: where a value came from, the files someone added (guidelines, logos), when it isn't known which. Lower case. */ intl.formatMessage({ id: "e1x86t6a", defaultMessage: "your material" });
  }
}

/** The first two places, joined: "measured on the home page and tokens.css:12". */
export function whereFrom(evidence: Evidence[]): string {
  const words = [...new Set(evidence.map(evidenceWords))];
  const intl = currentIntl();

  if (words.length === 0) return "";
  if (words.length === 1) return words[0]!;
  if (words.length === 2)
    return intl.formatMessage(
      // i18n: Brand screen: two places a value came from, such as "measured on the home page" and "tokens.css:12". Lower case.
      { id: "x3822s4b", defaultMessage: "{first} and {second}" },
      { first: words[0], second: words[1] },
    );
  return intl.formatMessage(
    // i18n: Brand screen: where a value came from, the first place (such as "measured on the home page") and how many others.
    { id: "fto1tqah", defaultMessage: "{first} and {count, plural, one {# more} other {# more}}" },
    { first: words[0], count: words.length - 1 },
  );
}

export const TYPE_WORDS = {
  // i18n: Brand screen chip naming the kind of a file someone added. PDF is the format's name: keep it unless your language adds a noun. Short.
  pdf: message({ id: "cn0ro46v", defaultMessage: "PDF" }),
  // i18n: Brand screen chip naming the kind of a file someone added: a photo or picture. Short.
  image: message({ id: "zl2um72r", defaultMessage: "Picture" }),
  // i18n: Brand screen chip naming the kind of a file someone added: a vector drawing. SVG is the format's name. Short.
  svg: message({ id: "ozvt1ufm", defaultMessage: "Drawing (SVG)" }),
  // i18n: Brand screen chip naming the kind of a file someone added: a text file of notes. Short.
  text: message({ id: "dw3mw0po", defaultMessage: "Note" }),
  // i18n: Brand screen chip naming the kind of material: a website whose address someone added. Short.
  website: message({ id: "q2am0zih", defaultMessage: "Website" }),
} satisfies Record<SourceType, unknown>;

/** What will be done with a file, before it is read. */
export function plan(source: Pick<BrandSource, "type" | "pages" | "limited">): string {
  if (source.limited) return source.limited;
  const intl = currentIntl();
  switch (source.type) {
    case "pdf":
      return source.pages
        ? intl.formatMessage(
            // i18n: Brand screen, under a PDF someone added: what reading it will do. {pages} is how many pages it has.
            { id: "k6p02ocq", defaultMessage: "Read page by page ({pages, plural, one {# page} other {# pages}}): colors, fonts and the rules it gives." },
            { pages: source.pages },
          )
        : /* i18n: Brand screen, under a PDF someone added: what reading it will do. */ intl.formatMessage({ id: "jabreo5w", defaultMessage: "Read page by page: colors, fonts and the rules it gives." });
    case "image":
      return /* i18n: Brand screen, under a picture someone added: what reading it will do. */ intl.formatMessage({ id: "w6cfypuq", defaultMessage: "Colors measured from its pixels; the picture read for logo, type and mood." });
    case "svg":
      return /* i18n: Brand screen, under an SVG drawing someone added: what reading it will do. "Never run" means its code is never executed. */ intl.formatMessage({ id: "kyqwfpgg", defaultMessage: "Read as a drawing: its colors and shape. Never run." });
    case "text":
      return /* i18n: Brand screen, under a text file someone added: what reading it will do. */ intl.formatMessage({ id: "wnzdut9l", defaultMessage: "Read as notes about the brand." });
    case "website":
      return /* i18n: Brand screen, under a website someone added: what reading it will do. */ intl.formatMessage({ id: "qn2xy6gc", defaultMessage: "Its styles and words read as material." });
  }
}

export function bytes(size: number): string {
  const intl = currentIntl();
  const number = (value: number, digits: number) => intl.formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });
  if (size < 1024) return intl.formatMessage(/* i18n: A file's size in bytes, on the Brand screen. {size} is a number such as 512. Write the unit as your language shortens it. */ { id: "vyna1k9l", defaultMessage: "{size} B" }, { size: number(size, 0) });
  if (size < 1024 * 1024) return intl.formatMessage(/* i18n: A file's size in kilobytes, on the Brand screen. {size} is a number such as 214. Write the unit as your language shortens it. */ { id: "q1pqz6mq", defaultMessage: "{size} KB" }, { size: number(Math.round(size / 1024), 0) });
  // i18n: A file's size in megabytes, on the Brand screen. {size} is a number such as 1.6 or 60. Write the unit as your language shortens it.
  return intl.formatMessage({ id: "nflc1pwp", defaultMessage: "{size} MB" }, { size: number(size / (1024 * 1024), size < 10 * 1024 * 1024 ? 1 : 0) });
}

/** Text colour (ink or paper) that reads on a swatch. */
export function inkFor(hex: string): string {
  // Whichever of the two inks reads better on the colour, by WCAG contrast — not a fixed lightness cut-off,
  // which left mid-dark colours (a brand's text colour) with dark ink on them.
  const luminance = (value: string) => {
    const clean = value.replace("#", "");
    const channel = (i: number) => {
      const c = parseInt(clean.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  };
  const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const ground = luminance(hex);
  const dark = "#141210";
  const light = "#FAF7F0";

  if (!Number.isFinite(ground)) return dark;
  return ratio(ground, luminance(dark)) >= ratio(ground, luminance(light)) ? dark : light;
}

/**
 * Where a piece of material is, true at each moment. A file small enough is
 * copied into the site's brand folder when the brand is saved; until then
 * it waits in this app's own folder. Large files and web pages read for
 * their styles always stay outside the site.
 */
export function whereKept(source: Pick<BrandSource, "type" | "bytes" | "stored" | "file">, staged: boolean, settings: { dir: string; largeFileBytes: number }): string {
  const intl = currentIntl();
  if (source.stored === "site" && source.file) return intl.formatMessage(/* i18n: Brand screen, after a file's kind and size: where the file is kept. {file} is its path in the site, such as galley/brand/sources/logo.svg. Lower case. */ { id: "y84a4a4g", defaultMessage: "in the site, {file}" }, { file: source.file });
  if (staged && source.type !== "website" && source.bytes <= settings.largeFileBytes)
    return intl.formatMessage(
      // i18n: Brand screen, after a file's kind and size: where it will be kept. {folder} is a folder in the site, such as galley/brand/sources/. Lower case.
      { id: "nujlkjj5", defaultMessage: "goes into the site ({folder}) when you save" },
      { folder: `${settings.dir}/sources/` },
    );
  return /* i18n: Brand screen, after a file's kind and size: where it is kept (in this app, not in the site). Lower case. */ intl.formatMessage({ id: "c9iklh4h", defaultMessage: "kept outside the site" });
}

/**
 * Where a quoted line of the site's copy is, named the way the rest of the
 * app names pages: the analysis records the page's address ("/",
 * "/atelier/"), which says little on its own. With the entry at that address
 * it is the page's name ("Home page", "Atelier"); without one the home page
 * is still the home page, and anything else (a source's name, another
 * site's address) reads as it was written.
 */
export function quotePlace(where: string, entry?: { path: string; title?: string } | null): string {
  if (entry) return entryName(entry.path, entry.title);
  if (where.trim() === "/") return currentIntl().formatMessage(/* i18n: Brand screen, under a quoted line of the site's own words: the page it was taken from, the site's home page. */ { id: "zfhlha2v", defaultMessage: "Home page" });
  return where;
}
