/** The languages the editor's own screens are shown in. Not a site's content locales (core/src/i18n). English is the source. */
export const APP_LANGUAGES = ["en", "es", "fr", "pt-BR", "ru", "uk", "ja", "zh-Hans"] as const;
/** Made from English for testing (accented, longer, bracketed); the app offers it only in development or with a query flag. */
export const PSEUDO_LANGUAGE = "en-XA";
export type AppLanguage = (typeof APP_LANGUAGES)[number] | typeof PSEUDO_LANGUAGE;

/** The source language: what the code is written in, and what anything untranslated falls back to. */
export const SOURCE_LANGUAGE = "en" satisfies AppLanguage;

const KNOWN: ReadonlySet<unknown> = new Set<AppLanguage>([...APP_LANGUAGES, PSEUDO_LANGUAGE]);

export function isAppLanguage(value: unknown): value is AppLanguage {
  return KNOWN.has(value);
}

/**
 * The first of the browser's languages (most wanted first) that the app has:
 * the exact tag, or the same language in another region ("es-MX" → es,
 * "pt-PT" → pt-BR, "zh-CN" → zh-Hans). Chinese written in Traditional
 * characters ("zh-TW", "zh-Hant") is not Simplified Chinese, so it matches
 * nothing and the next language is tried. The pseudo-language is never
 * matched from the browser: it is only ever chosen.
 */
export function matchBrowserLanguage(wanted: readonly string[]): AppLanguage | null {
  for (const tag of wanted) {
    const match = matchOne(tag);
    if (match) return match;
  }
  return null;
}

function matchOne(tag: string): AppLanguage | null {
  let locale: Intl.Locale;
  try {
    locale = new Intl.Locale(tag);
  } catch {
    return null;
  }
  if (locale.baseName === PSEUDO_LANGUAGE) return null;
  if (locale.language === "zh") return locale.maximize().script === "Hans" ? "zh-Hans" : null;
  if (locale.language === "pt") return "pt-BR";
  return APP_LANGUAGES.find((language) => language === locale.language) ?? null;
}

/**
 * The tags an Accept-Language header asks for, most wanted first: by weight,
 * then in the header's order; "*", q=0 and malformed weights dropped.
 */
export function acceptedLanguages(header: string | null | undefined): string[] {
  if (!header) return [];
  return header
    .split(",")
    .slice(0, 32)
    .flatMap((part, index) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params.map((param) => /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(param)?.[1]).find((value) => value !== undefined);
      const weight = q === undefined ? 1 : Number(q);
      return tag.trim() && tag.trim() !== "*" && Number.isFinite(weight) && weight > 0 ? [{ tag: tag.trim(), weight, index }] : [];
    })
    .sort((a, b) => b.weight - a.weight || a.index - b.index)
    .map((entry) => entry.tag);
}

/**
 * What is saved, where the server keeps it. `own`: the person's choice (local
 * mode: the server's settings; hosted: their account). `installDefault`: on a
 * hosted install, the default an owner set for everyone who hasn't chosen
 * (the server's settings); always null in local mode, where those settings
 * are the person's own. Null: nothing chosen there.
 */
export interface SavedLanguage {
  own: AppLanguage | null;
  installDefault: AppLanguage | null;
}

/** The language shown, on both sides: the person's own choice, else the install's default, else the browser's, else English. */
export function resolveLanguage(saved: SavedLanguage, browser: readonly string[]): AppLanguage {
  return saved.own ?? saved.installDefault ?? matchBrowserLanguage(browser) ?? SOURCE_LANGUAGE;
}
