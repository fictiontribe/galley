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
 * The languages whose words are all translated and reviewed. Only these are
 * picked from the browser; the others are in beta, used only when chosen (by
 * the person, or by an owner as a hosted install's default) and marked
 * "(beta)" in the setting, so nobody lands in a half-translated app because
 * of their browser. A language joins this set once its catalog has every
 * message and no drafts (test/i18n/finished-languages.test.ts holds that).
 */
export const FINISHED_LANGUAGES: ReadonlySet<AppLanguage> = new Set<AppLanguage>([SOURCE_LANGUAGE]);

/** A listed language that isn't finished yet: used only when chosen (by the person or an owner's install default), never from the browser. */
export function isBetaLanguage(language: AppLanguage, finished: ReadonlySet<AppLanguage> = FINISHED_LANGUAGES): boolean {
  return language !== PSEUDO_LANGUAGE && !finished.has(language);
}

/**
 * The first of the browser's languages (navigator.languages or a request's
 * Accept-Language, most wanted first) that the app has: the exact tag, or the same language in another
 * region ("es-MX" → es, "pt-PT" → pt-BR, "zh-CN" → zh-Hans). Chinese written
 * in Traditional characters ("zh-TW", "zh-Hant") is not Simplified Chinese,
 * so it matches nothing and the next language is tried. The pseudo-language
 * is never matched from the browser: it is only ever chosen. Nor is a beta
 * language (one not in `finished`): the browser's next language is tried.
 */
export function matchBrowserLanguage(wanted: readonly string[], finished: ReadonlySet<AppLanguage> = FINISHED_LANGUAGES): AppLanguage | null {
  for (const tag of wanted) {
    const match = matchOne(tag);
    if (match && finished.has(match)) return match;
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
 * (the server's settings); in local mode the same settings as `own`, since
 * the one person's choice is also what shared work speaks. Null: nothing
 * chosen there.
 */
export interface SavedLanguage {
  own: AppLanguage | null;
  installDefault: AppLanguage | null;
}

/** What the app shows: the person's own choice, else the install's default, else the browser's (finished languages only), else English. */
export function resolveLanguage(saved: SavedLanguage, browser: readonly string[], finished: ReadonlySet<AppLanguage> = FINISHED_LANGUAGES): AppLanguage {
  return saved.own ?? saved.installDefault ?? matchBrowserLanguage(browser, finished) ?? SOURCE_LANGUAGE;
}
