/**
 * Which language the editor's own screens are shown in, decided in small
 * pure steps (no browser needed to test them): the person's saved choice,
 * else the first of the browser's languages the app has, else English.
 *
 * Where the choice is saved follows the person: in local mode and the
 * desktop app it is the server's settings (one person per computer, App
 * settings); on a hosted install it is their account (Your account). This
 * browser keeps a copy only so the app opens in the right language before
 * either answers.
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
 * The first of the browser's languages (navigator.languages, most wanted
 * first) that the app has: the exact tag, or the same language in another
 * region ("es-MX" → es, "pt-PT" → pt-BR, "zh-CN" → zh-Hans). Chinese written
 * in Traditional characters ("zh-TW", "zh-Hant") is not Simplified Chinese,
 * so it matches nothing and the next language is tried. The pseudo-language
 * is never matched from the browser: it is only ever chosen.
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

/** What the app shows: the person's saved choice, else the browser's, else English. */
export function resolveLanguage(saved: AppLanguage | null, browser: readonly string[]): AppLanguage {
  return saved ?? matchBrowserLanguage(browser) ?? SOURCE_LANGUAGE;
}

/** Which way the language's text runs, for `<html dir>`. All of today's run left to right; this is where one that doesn't would say so. */
export function textDirection(language: AppLanguage): "ltr" | "rtl" {
  const info = (new Intl.Locale(language) as Intl.Locale & { getTextInfo?: () => { direction?: string } }).getTextInfo?.();
  return info?.direction === "rtl" ? "rtl" : "ltr";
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
