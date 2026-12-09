/**
 * Formatting for people: times, sizes, counts and paths, per voice.md
 * ("2 min ago", "yesterday", "12 Mar, 14:05"; digits; correct plurals).
 *
 * Numbers and dates are written in the format locale (lib/language.ts
 * `formatLocale`, the IntlShape's `locale`): the browser's regional form of
 * the app's language ("en-GB", "es-MX") when it has one, else the app's
 * language itself; the pseudo-language writes as English. Times use that
 * locale's clock. In English the words keep the voice guide's own wording; in
 * any other language Intl says them that language's way.
 */
import { PRODUCT } from "@galley/core/brand";
import { formatList } from "@galley/core/lists";
import type { Collection, ModelListPrice } from "@galley/core/types";
import { currentIntl, currentLanguage, message } from "./intl";
import { PSEUDO_LANGUAGE, SOURCE_LANGUAGE } from "./language";

/** The app is showing English words (the pseudo-language included): the voice guide's wording applies. */
/** Whether the app writes English now (the pseudo-language writes as English too): helpers keep their own English forms then, and use Intl in every other language. */
export function inEnglish(): boolean {
  const language = currentLanguage();
  return language === SOURCE_LANGUAGE || language === PSEUDO_LANGUAGE;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function toMs(value: number | string | Date): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") return new Date(value).getTime();
  return value;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/**
 * A day and a time in the format locale, or in `locale` when given: "12 Mar,
 * 14:05" (en-GB), "Mar 12, 2:05 PM" (en), "12 мар., 14:05", "3月12日 14:05".
 * The year is added when it isn't this year. A 24-hour clock writes the hour
 * in two digits; a 12-hour one doesn't ("2:05 PM", never "02:05 PM").
 */
export function absoluteTime(value: number | string | Date, locale?: string, now: number = Date.now()): string {
  const date = new Date(toMs(value));
  const writing = locale ?? currentIntl().locale;
  const thisYear = date.getFullYear() === new Date(now).getFullYear();
  const twelveHour = /^h1[12]$/.test(new Intl.DateTimeFormat(writing, { hour: "numeric" }).resolvedOptions().hourCycle ?? "");
  const options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", ...(thisYear ? {} : { year: "numeric" }), hour: twelveHour ? "numeric" : "2-digit", minute: "2-digit" };
  return locale ? new Intl.DateTimeFormat(locale, options).format(date) : currentIntl().formatDate(date, options);
}

/** "1,234" (en), "1 234" (ru): in the format locale. */
export function numberText(value: number): string {
  return currentIntl().formatNumber(value);
}

/** A day without a time ("7 December 2026" in en-GB with `options`), in the format locale. */
export function dateText(value: number | string | Date, options: Intl.DateTimeFormatOptions): string {
  return currentIntl().formatDate(new Date(toMs(value)), options);
}

/** "2 мин. назад", "вчера": the app's language's own short words for a time just past. */
function pastIn(value: number, unit: Intl.RelativeTimeFormatUnit): string {
  return currentIntl().formatRelativeTime(-value, unit, { numeric: "auto", style: "short" });
}

/**
 * Whether relativeTime says `value` as a date ("12 Mar, 14:05": a time ahead,
 * or a week ago and more) rather than as a time just past ("2 min ago",
 * "yesterday"). Some languages need a word before a date only (French "le",
 * Portuguese "em"), so a sentence around it takes one message for each.
 */
export function saidAsDate(value: number | string | Date, now: number = Date.now()): boolean {
  const diff = now - toMs(value);
  return diff < 0 || diff >= 7 * DAY;
}

/** "just now", "2 min ago", "3 h ago", "yesterday", "4 days ago", then absolute after a week. */
export function relativeTime(value: number | string | Date, now: number = Date.now(), locale?: string): string {
  const ms = toMs(value);
  if (Number.isNaN(ms)) return "";
  if (saidAsDate(ms, now)) return absoluteTime(ms, locale, now);
  const diff = now - ms;
  const english = inEnglish();
  if (diff < 45_000) return english ? "just now" : pastIn(0, "second");
  if (diff < HOUR) {
    const minutes = Math.max(1, Math.round(diff / MINUTE));
    return english ? `${minutes} min ago` : pastIn(minutes, "minute");
  }
  const date = new Date(ms);
  const today = new Date(now);
  if (diff < DAY && sameDay(date, today)) {
    const hours = Math.round(diff / HOUR);
    return english ? `${hours} h ago` : pastIn(hours, "hour");
  }
  const yesterday = new Date(now - DAY);
  if (sameDay(date, yesterday)) return english ? "yesterday" : pastIn(1, "day");
  const days = Math.max(2, Math.round(diff / DAY));
  return english ? `${days} days ago` : pastIn(days, "day");
}

/** Intl's unit identifiers beside the English symbols: in another language Intl writes its own symbol. */
const SIZE_UNITS = [
  { symbol: "KB", /* i18n-ignore: an Intl unit identifier */ unit: "kilobyte" },
  { symbol: "MB", /* i18n-ignore: an Intl unit identifier */ unit: "megabyte" },
  { symbol: "GB", /* i18n-ignore: an Intl unit identifier */ unit: "gigabyte" },
  { symbol: "TB", /* i18n-ignore: an Intl unit identifier */ unit: "terabyte" },
] as const;

/** "214 KB", "1.6 MB" ("214 КБ" in Russian). Uses 1024 steps, like file browsers. */
export function bytes(size: number): string {
  if (!Number.isFinite(size) || size < 0) return "";
  const english = inEnglish();
  if (size < 1024) return english ? `${size} B` : currentIntl().formatNumber(size, { style: "unit", /* i18n-ignore: an Intl unit identifier */ unit: "byte", unitDisplay: "short" });
  let value = size / 1024;
  let step = 0;
  while (value >= 1024 && step < SIZE_UNITS.length - 1) {
    value /= 1024;
    step++;
  }
  const rounded = value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  const { symbol, unit } = SIZE_UNITS[step] ?? SIZE_UNITS[0];
  return english ? `${rounded} ${symbol}` : currentIntl().formatNumber(rounded, { style: "unit", unit, unitDisplay: "short", maximumFractionDigits: 1 });
}

/** Image facts as the specimen shows them: "1600 × 900 · 214 KB" (size alone when dimensions are unknown). */
export function mediaFacts(media: { size: number; width?: number; height?: number } | undefined | null): string {
  if (!media) return "";
  const parts: string[] = [];
  if (media.width && media.height) parts.push(`${media.width} × ${media.height}`);
  const size = bytes(media.size);
  if (size) parts.push(size);
  return parts.join(" · ");
}

/** Plurals English doesn't make by rule, for the last word of a noun. */
const IRREGULAR: Record<string, string> = {
  person: "people",
  child: "children",
  man: "men",
  woman: "women",
  foot: "feet",
  tooth: "teeth",
  mouse: "mice",
  goose: "geese",
  leaf: "leaves",
  life: "lives",
  half: "halves",
  shelf: "shelves",
  analysis: "analyses",
  criterion: "criteria",
  datum: "data",
};
/** Words that are the same in the plural, or are plural already. */
const SAME = new Set(["news", "series", "species", "sheep", "fish", "data", "media", "settings", "people", "equipment", "information", "feedback", "staff"]);

/**
 * The plural of a noun by English rules — "story" → "stories", "box" →
 * "boxes", "person" → "people" — changing only its last word ("team member"
 * → "team members") and keeping that word's capital.
 *
 * @deprecated English only. Write the count into the sentence as an ICU
 * plural message instead (`{count, plural, one {# story} other {# stories}}`),
 * so each language can say it its own way.
 */
export function plural(noun: string): string {
  const match = /^(.*?)([A-Za-z]+)([^A-Za-z]*)$/.exec(noun);
  if (!match) return noun;
  const [, lead = "", word = "", tail = ""] = match;
  // An abbreviation takes a lowercase "s": "FAQs", "URLs".
  if (word.length > 1 && word === word.toUpperCase()) return `${lead}${word}s${tail}`;
  const lower = word.toLowerCase();
  const capital = (text: string) => (word[0] === word[0]?.toUpperCase() ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : text);
  let out: string;
  if (SAME.has(lower)) out = lower;
  else if (IRREGULAR[lower]) out = IRREGULAR[lower]!;
  else if (/[^aeiou]y$/.test(lower)) out = `${lower.slice(0, -1)}ies`;
  else if (/(s|x|z|ch|sh)$/.test(lower)) out = `${lower}es`;
  else out = `${lower}s`;
  return `${lead}${capital(out)}${tail}`;
}

/**
 * "1 change", "3 changes", "4 stories", "0 changes". Pass the plural when English rules can't know it.
 *
 * @deprecated English nouns only. Write the count into the whole sentence as
 * an ICU plural message instead (`{count, plural, one {# change} other {# changes}}`),
 * as each area's text moves into the catalogs.
 */
export function count(n: number, singular: string, pluralForm: string = plural(singular)): string {
  return `${numberText(n)} ${n === 1 ? singular : pluralForm}`;
}

/**
 * What one and many of a collection's entries are called. The collection's
 * own label is its plural when it is one ("Stories" for "story", "People"
 * for "person"); a label that names the collection otherwise ("Journal" for
 * "post") leaves the plural to English rules.
 */
export function collectionNouns(collection: { label: string; singular: string }): { one: string; many: string } {
  const one = collection.singular;
  const label = collection.label.trim().toLowerCase();
  const ruled = plural(one).toLowerCase();
  const last = (text: string) => text.split(/\s+/).at(-1) ?? text;
  const labelIsPlural = label === ruled || (label !== one.toLowerCase() && last(label) === last(ruled)) || (IRREGULAR[last(one.toLowerCase())] === last(label));
  return { one, many: labelIsPlural ? label : plural(one) };
}

/** "Home page, About page and one image" — a list joined the way people say it, in the app's language ("A, B и C"). */
export function joinWords(items: string[], conjunction: "and" | "or" = "and"): string {
  if (!inEnglish()) return formatList(currentIntl().locale, items, { type: conjunction === "or" ? "disjunction" : "conjunction" });
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} ${conjunction} ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, ${conjunction} ${items[items.length - 1]}`;
}

/** What goes between a sentence and the next: a space, or nothing after a full stop that takes none (Japanese and Chinese "。"). */
export function spaceAfter(sentence: string): string {
  return /[。！？]$/.test(sentence) ? "" : " ";
}

/** Sentences one after another: "Saved. Publish when ready." but "保存しました。公開できます。" */
export function sentences(parts: readonly string[]): string {
  return parts.reduce((text, part) => (text ? `${text}${spaceAfter(text)}${part}` : part), "");
}

/**
 * A list with no "and", as English always wrote it in code ("a, b, c"), and as another language writes such a list
 * ("a、b、c"). English keeps its plain commas under every regional form (Intl's en-IN would add "and").
 */
export function commaList(items: string[]): string {
  return inEnglish() ? items.join(", ") : currentIntl().formatList(items, { style: "narrow" });
}

/**
 * Items that may hold commas of their own, such as files with their reasons: English parts them with semicolons
 * ("a.png (too large, over 25 MB); b.png (not found)"), another language as it writes a list ("a.png（…）、b.png（…）").
 */
export function joinClauses(items: string[]): string {
  return inEnglish() ? items.join("; ") : currentIntl().formatList(items, { style: "narrow" });
}

/** A name or what someone typed, in quotation marks: “email” («email» in Russian, 「email」 in Japanese). */
export function quoted(text: string): string {
  // i18n: A name or a piece of text quoted inside a sentence or a list, such as a field's name (“email”) or what someone typed. Use your language's quotation marks.
  return currentIntl().formatMessage({ id: "yva59wop", defaultMessage: "“{text}”" }, { text });
}

/**
 * An amount of money in the format locale: "$0.42", "€4.50" ("0,42 $" in Russian). English keeps its "$" and "€" under
 * every regional form (en-GB alone would write "US$0.42").
 */
export function currencyText(value: number, currency: "USD" | "EUR", digits: Pick<Intl.NumberFormatOptions, "minimumFractionDigits" | "maximumFractionDigits"> = {}): string {
  return currentIntl().formatNumber(value, { style: "currency", currency, ...(inEnglish() ? { currencyDisplay: "narrowSymbol" } : {}), ...digits });
}

/** US dollars for usage: "$0.42", "$12.30", "<$0.01" ("12,30 $" in Russian). */
export function money(value: number | null): string {
  if (value === null) return "—";
  return value > 0 && value < 0.01 ? `<${currencyText(0.01, "USD")}` : currencyText(value, "USD");
}

/** What a model's list price is for, as the message below selects on it. */
const PER: Record<ModelListPrice["per"], string> = { image: "image", megapixel: "megapixel", request: "request", second: "second", video: "video", "million-output-tokens": "tokens" };

/** A service's own name for what one video price buys, in a shape the app can say: "per clip 720p", "per generation". */
export const VIDEO_UNIT_NAME = /^per\s+(video|clip|generation)(?:\s+(.+))?$/i;

/**
 * `amount` (a price in dollars, or in credits on a managed plan) for each `per` of a model's list price: "$0.04 per
 * image", "12–32 credits per second"; with the service's own name for the unit when it gives one: "$0.25 per clip
 * (720p)", or "$0.25 (per sku 720p)" for a name in another shape.
 */
export function pricePerUnit(amount: string, { per, perLabel }: Pick<ModelListPrice, "per" | "perLabel">): string {
  const named = perLabel ? VIDEO_UNIT_NAME.exec(perLabel.trim()) : null;
  if (named) {
    const kind = named[1]!.toLowerCase();
    const detail = named[2];
    if (detail === undefined) {
      return currentIntl().formatMessage(
        /* i18n: A model's price in the video model menu, when the service says what one price buys. {amount} is a price in
           US dollars or in Galley AI credits (“$0.25”, “100 credits”); {kind} is clip, generation (one run of the model) or
           else video. */
        { id: "hp6za8b1", defaultMessage: "{kind, select, clip {{amount} per clip} generation {{amount} per generation} other {{amount} per video}}" },
        { amount, kind },
      );
    }
    return currentIntl().formatMessage(
      /* i18n: A model's price in the video model menu, when the service says what one price buys and adds a detail about it.
         {amount} is a price in US dollars or in Galley AI credits (“$0.25”, “100 credits”); {kind} is clip, generation (one
         run of the model) or else video; {detail} is the service's detail as it sends it, usually a resolution (“720p”). */
      { id: "mqngtxv8", defaultMessage: "{kind, select, clip {{amount} per clip ({detail})} generation {{amount} per generation ({detail})} other {{amount} per video ({detail})}}" },
      { amount, kind, detail },
    );
  }
  if (perLabel) {
    return currentIntl().formatMessage(
      /* i18n: A model's price, in the video model menu and the video generator's cost line, when the service names what one
         price buys in its own words. {amount} is a price in US dollars or in Galley AI credits (“$0.25”, “100 credits”);
         {unit} is the service's own name for what it buys, in English as the service sends it (“per sku 720p”). */
      { id: "p98hjtcm", defaultMessage: "{amount} ({unit})" },
      { amount, unit: perLabel },
    );
  }
  return currentIntl().formatMessage(
    /* i18n: A model's price, in the image and video model menus and the video generator's cost line. {amount} is a price
       in US dollars or in Galley AI credits, or a range (“$0.04”, “16 credits”, “12–32 credits”); {unit} is what the
       price is for. */
    {
      id: "ym9kqll8",
      defaultMessage:
        "{unit, select, image {{amount} per image} megapixel {{amount} per megapixel} request {{amount} per request} second {{amount} per second} video {{amount} per video} tokens {{amount} per million output tokens} other {{amount}}}",
    },
    { amount, unit: PER[per] },
  );
}

/** A list price, such as a model's per million tokens: "$4", "$0.10", "$0.035" ("0,10 $" in Russian). Cents only when it has some. */
export function listPrice(value: number): string {
  return currencyText(value, "USD", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 4 });
}

/**
 * A model's price for one unit, as `listPrice` says it but with every digit it has: "$0.30", "$0.035", "$0.00012",
 * "$40" ("0,30 $" in Russian). Read to twelve significant digits first, so a price scaled from a per-token one
 * (0.000123 × 1,000,000 is 123.00000000000001) says "$123".
 */
export function unitPrice(value: number): string {
  const price = Number(value.toPrecision(12));
  return currencyText(price, "USD", { minimumFractionDigits: Number.isInteger(price) ? 0 : 2, maximumFractionDigits: 20 });
}

/** "12,400" or "1.2 M" for token counts ("46,2 тыс.", "4.6万"). */
export function compactNumber(value: number): string {
  if (!inEnglish()) return currentIntl().formatNumber(value, value < 10_000 ? {} : { notation: "compact", maximumFractionDigits: 1 });
  if (value < 10_000) return numberText(value);
  if (value < 1_000_000) return `${Math.round(value / 100) / 10} k`;
  return `${Math.round(value / 100_000) / 10} M`;
}

/** The last segment of a path: "src/content/pages/index.md" → "index.md". */
export function fileName(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  return trimmed.slice(trimmed.lastIndexOf("/") + 1);
}

/** Everything before the last segment, with its trailing slash: "src/content/pages/". */
export function dirName(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  const at = trimmed.lastIndexOf("/");
  return at === -1 ? "" : trimmed.slice(0, at + 1);
}

/* i18n: What the site's own settings file (galley.config.json) is called wherever a person reads
   it: in Proof, a publish note, the editor. The same words as the Site settings screen. */
const SITE_SETTINGS_NAME = message({ id: "dqg64kde", defaultMessage: "Site settings" });
// i18n: The name of a site's front page wherever the app lists pages (Proof, Site home, the editor).
const HOME_PAGE = message({ id: "a6q0ayvd", defaultMessage: "Home page" });

/**
 * What the site's own settings file (galley.config.json, at the site's root) is called wherever a person reads it.
 *
 * @deprecated English only. `friendlyLabel(PRODUCT.configFile)` says it in the language showing.
 */
export const SITE_SETTINGS_LABEL = "Site settings";

/**
 * A human label from a path or slug: "src/content/blog/living-through-a-renovation.md"
 * → "Living through a renovation"; "index" → "Home"; the site's settings
 * file → "Site settings" (never "Galley.config").
 */
export function friendlyLabel(path: string): string {
  if (path === PRODUCT.configFile) return currentIntl().formatMessage(SITE_SETTINGS_NAME);
  const name = fileName(path).replace(/\.[^.]+$/, "");
  if (name === "index" || name === "") {
    // i18n: The name of a page whose file is the index of its folder (the front page of the site or of a section), when it has no title of its own.
    return currentIntl().formatMessage({ id: "b34tde9r", defaultMessage: "Home" });
  }
  const words = name.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What a person calls the entry: "Home page" for a site's front page, else its title, shortened at a dash. */
export function entryName(path: string, title: string | null | undefined): string {
  if (/(^|\/)index\.[a-z0-9]+$/i.test(path) && /\/pages\/index\.|^src\/content\/index\.|^content\/_?index\./i.test(path)) return currentIntl().formatMessage(HOME_PAGE);
  // A summary with no title of its own carries its path as one ("src/data/stockists.json"): that isn't a name.
  if (!title || title === path) return friendlyLabel(path);
  const short = title.split(/ [—–|·] /)[0] ?? title;
  return short.length >= 3 ? short : title;
}

/** Where a page or file is named to a person: in a list, a finding, a choice of page. */
export interface NamedThing {
  path?: string | null;
  title?: string | null;
  url?: string | null;
}

/**
 * The one name for a page or a data file wherever the app lists it, as Proof
 * and the editor name it: "Site settings" for the site's settings file, a
 * data file's own name ("Stockists", "Navigation"), "Home page" for the
 * front page, otherwise the page's title up to any " — " strapline. Never a
 * file path when there is anything better.
 */
export function nameOf(thing: NamedThing, collections: readonly Pick<Collection, "kind" | "path" | "label">[] = []): string {
  const { path, title, url } = thing;
  if (path === PRODUCT.configFile) return currentIntl().formatMessage(SITE_SETTINGS_NAME);
  const data = path ? collections.find((collection) => collection.kind === "data" && collection.path === path) : undefined;
  if (data) return data.label;
  if (url === "/") return currentIntl().formatMessage(HOME_PAGE);
  if (path) return entryName(path, title);
  if (title) return entryName("", title);
  return url ?? "";
}
