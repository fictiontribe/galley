/**
 * Which language the editor's own screens are shown in, decided in small
 * pure steps (no browser needed to test them):
 *
 *   local mode, the desktop app   the saved choice (the server's settings),
 *                                 else the browser's, else English
 *   a hosted install              the person's own choice (their account),
 *                                 else the install's default (the server's
 *                                 settings, set by an owner), else the
 *                                 browser's, else English
 *
 * Where a choice is saved follows the person: in local mode and the desktop
 * app it is the server's settings (one person per computer, App settings);
 * on a hosted install it is their account (Your account), and the install's
 * default is in the server's settings (App settings, for owners). This
 * browser keeps a copy of both only so the app opens in the right language
 * before the server answers.
 *
 * Not a site's content languages: those are features/i18n.
 */
import { APP_LANGUAGES, PSEUDO_LANGUAGE, isAppLanguage, type AppLanguage } from "@galley/core/app-language";
import type { MetaInfo } from "@galley/core/types";

export { APP_LANGUAGES, PSEUDO_LANGUAGE, isAppLanguage, type AppLanguage };

/** The source language: what the code is written in, and what anything untranslated falls back to. */
export const SOURCE_LANGUAGE = "en" satisfies AppLanguage;

/** Each language in its own words, as the Language setting lists it. Never translated. */
export const LANGUAGE_NAMES: Readonly<Record<AppLanguage, string>> = {
  en: "English",
  es: "Español",
  fr: "Français",
  "pt-BR": "Português (Brasil)",
  ru: "Русский",
  uk: "Українська",
  ja: "日本語",
  "zh-Hans": "简体中文",
  [PSEUDO_LANGUAGE]: "[Ƥšéûðö Éñĝļîšħ]",
};

/**
 * The languages whose words are all translated and reviewed. Only these are
 * picked from the browser; the others are previews, used only when chosen (by
 * the person, or by an owner as a hosted install's default) and marked
 * "(preview)" in the setting, so nobody lands in a half-translated app because
 * of their browser. A language joins this set once its catalog has every
 * message and no drafts (test/i18n/finished-languages.test.ts holds that).
 */
export const FINISHED_LANGUAGES: ReadonlySet<AppLanguage> = new Set<AppLanguage>([SOURCE_LANGUAGE]);

/** A listed language that isn't finished yet: used only when chosen (by the person or an owner's install default), never from the browser. */
export function isPreviewLanguage(language: AppLanguage, finished: ReadonlySet<AppLanguage> = FINISHED_LANGUAGES): boolean {
  return language !== PSEUDO_LANGUAGE && !finished.has(language);
}

/**
 * The first of the browser's languages (navigator.languages, most wanted
 * first) that the app has: the exact tag, or the same language in another
 * region ("es-MX" → es, "pt-PT" → pt-BR, "zh-CN" → zh-Hans). Chinese written
 * in Traditional characters ("zh-TW", "zh-Hant") is not Simplified Chinese,
 * so it matches nothing and the next language is tried. The pseudo-language
 * is never matched from the browser: it is only ever chosen. Nor is a preview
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
 * The locale numbers and dates are written in, for an app shown in
 * `language`: the first of the browser's languages (navigator.languages) that
 * is that language, in its regional form ("en-GB", "en-AU", "es-MX"), so a
 * reader keeps their region's way of writing them; else the language itself.
 * Brazilian Portuguese takes only pt-BR, as Portugal's conventions differ, and
 * Simplified Chinese only a Simplified tag ("zh-CN", not "zh-TW"). The
 * pseudo-language writes as English. The words stay the language's own, and
 * so do its plural rules: the base language is the same.
 */
export function formatLocale(language: AppLanguage, browser: readonly string[]): string {
  if (language === PSEUDO_LANGUAGE) return SOURCE_LANGUAGE;
  for (const tag of browser) {
    let locale: Intl.Locale;
    try {
      locale = new Intl.Locale(tag);
    } catch {
      continue;
    }
    if (locale.baseName !== PSEUDO_LANGUAGE && writesAs(locale, language)) return locale.baseName;
  }
  return language;
}

function writesAs(locale: Intl.Locale, language: AppLanguage): boolean {
  if (language === "pt-BR") return locale.language === "pt" && locale.region === "BR";
  if (language === "zh-Hans") return locale.language === "zh" && locale.maximize().script === "Hans";
  return locale.language === language;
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

/** What the app shows: the person's own choice, else the install's default, else the browser's (finished languages only), else English. */
export function resolveLanguage(saved: SavedLanguage, browser: readonly string[], finished: ReadonlySet<AppLanguage> = FINISHED_LANGUAGES): AppLanguage {
  return saved.own ?? saved.installDefault ?? matchBrowserLanguage(browser, finished) ?? SOURCE_LANGUAGE;
}

/** Right-to-left languages, for a browser that can't say (Firefox has no `Intl.Locale.prototype.getTextInfo`). */
const RIGHT_TO_LEFT: ReadonlySet<string> = new Set(["ar", "he", "fa", "ur"]);

/** Which way a language's text runs, for `<html dir>`. All of the app's languages today run left to right. */
export function textDirection(tag: string): "ltr" | "rtl" {
  const locale = new Intl.Locale(tag);
  const info = (locale as Intl.Locale & { getTextInfo?: () => { direction?: string } }).getTextInfo?.();
  if (info) return info.direction === "rtl" ? "rtl" : "ltr";
  return RIGHT_TO_LEFT.has(locale.language) ? "rtl" : "ltr";
}

/**
 * Where the person's choice is saved: the server's settings in local mode and
 * the desktop app (one person per computer, once the app has its session),
 * their account on a hosted install when signed in, otherwise only this
 * browser (signed out, or a hosted install from before accounts).
 */
export type LanguageKeeper = "settings" | "account" | "browser";

export function languageKeeper(meta: Pick<MetaInfo, "mode" | "authenticated" | "account"> | null | undefined): LanguageKeeper {
  if (meta?.mode === "local") return meta.authenticated ? "settings" : "browser";
  return meta?.account ? "account" : "browser";
}

/** The address flag that offers the pseudo-language in a production build: `?pseudo`. */
export const PSEUDO_FLAG = "pseudo";

/**
 * Whether the Language setting offers the pseudo-language: in development,
 * or when this tab was opened with `?pseudo` (remembered for the tab, so it
 * survives moving between screens). A saved choice of it is honoured either way.
 */
export function pseudoOffered(dev: boolean, search: string, rememberedForTab: boolean): boolean {
  return dev || rememberedForTab || new URLSearchParams(search).has(PSEUDO_FLAG);
}

/** The languages the setting lists, in order: English first, then the rest as APP_LANGUAGES has them, then the pseudo-language when offered. */
export function languageOptions(withPseudo: boolean): AppLanguage[] {
  return withPseudo ? [...APP_LANGUAGES, PSEUDO_LANGUAGE] : [...APP_LANGUAGES];
}
