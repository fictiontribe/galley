/**
 * What the redirects' sentences share: a list of addresses or domains put in
 * the language of the work in progress, so a translated sentence never gets
 * an English " and " or ", " glued into it.
 */
import { PSEUDO_LANGUAGE, SOURCE_LANGUAGE } from "../app-language";
import { currentLanguage } from "../messages/language";

/** `items` as one list: "a and b" (`and`), or "a, b" (`comma`), in the current language's own form. */
export function listed(items: readonly string[], kind: "and" | "comma"): string {
  const language = currentLanguage();
  const locale = language === PSEUDO_LANGUAGE ? SOURCE_LANGUAGE : language;

  return new Intl.ListFormat(locale, kind === "and" ? { type: "conjunction" } : { type: "unit", style: "short" }).format(items);
}
