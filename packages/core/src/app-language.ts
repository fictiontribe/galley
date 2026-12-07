/** The languages the editor's own screens are shown in. Not a site's content locales (core/src/i18n). English is the source. */
export const APP_LANGUAGES = ["en", "es", "fr", "pt-BR", "ru", "uk", "ja", "zh-Hans"] as const;
/** Made from English for testing (accented, longer, bracketed); the app offers it only in development or with a query flag. */
export const PSEUDO_LANGUAGE = "en-XA";
export type AppLanguage = (typeof APP_LANGUAGES)[number] | typeof PSEUDO_LANGUAGE;

const KNOWN: ReadonlySet<unknown> = new Set<AppLanguage>([...APP_LANGUAGES, PSEUDO_LANGUAGE]);

export function isAppLanguage(value: unknown): value is AppLanguage {
  return KNOWN.has(value);
}
