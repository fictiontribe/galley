/**
 * What the redirects' sentences share: a list of addresses or domains put in
 * the language of the work in progress, so a translated sentence never gets
 * an English " and " or ", " glued into it; and the notes on a line adjusted
 * while it was read, said on the line and as the review's group title.
 */
import { PSEUDO_LANGUAGE, SOURCE_LANGUAGE } from "../app-language";
import { currentLanguage } from "../messages/language";
import { say, type Said } from "../messages/said";
import type { ReadNote } from "./types";

/**
 * `items` as one list: "a and b" (`and`), or "a, b" (`comma`). English (and the pseudo-language) joins as it always
 * did, "and" between every item ("a and b and c"); another language in its own form, a list with no "and" as the
 * web's `commaList` writes it ("a、b、c").
 */
export function listed(items: readonly string[], kind: "and" | "comma"): string {
  const language = currentLanguage();
  if (language === SOURCE_LANGUAGE || language === PSEUDO_LANGUAGE) return items.join(kind === "and" ? " and " : ", ");
  return new Intl.ListFormat(language, kind === "and" ? { type: "conjunction" } : { type: "conjunction", style: "narrow" }).format(items);
}

/** Each adjustment: the sentence said on its lines, and the title of their group in Add many's review ({count} lines). */
export const READ_NOTES: Record<ReadNote, { says: Said; title: (count: number) => Said }> = {
  "leading-slash": {
    // i18n: Redirects, Add many: a change made to an address while reading a pasted line.
    says: say({ id: "lkrloz4k", defaultMessage: "Added the leading slash." }),
    // i18n: Redirects, Add many: the title of a group of pasted lines whose address got a “/” at the start. {count} is how many lines.
    title: (count) => say({ id: "ua4zckd6", defaultMessage: "{count, plural, one {# line} other {# lines}}: added the leading slash" }, { count }),
  },
  "doubled-slashes": {
    // i18n: Redirects, Add many: a change made to an address while reading a pasted line (“//” became “/”).
    says: say({ id: "p7vgzctl", defaultMessage: "Joined doubled slashes." }),
    // i18n: Redirects, Add many: the title of a group of pasted lines whose address had “//” made “/”. {count} is how many lines.
    title: (count) => say({ id: "bst5eakn", defaultMessage: "{count, plural, one {# line} other {# lines}}: joined doubled slashes" }, { count }),
  },
  decoded: {
    // i18n: Redirects, Add many: a change made to an address while reading a pasted line (“%C3%A9” became “é”).
    says: say({ id: "rf83dtpk", defaultMessage: "Wrote encoded characters as plain letters." }),
    // i18n: Redirects, Add many: the title of a group of pasted lines whose address had encoded characters (“%C3%A9”) written as letters. {count} is how many lines.
    title: (count) => say({ id: "kmhuuony", defaultMessage: "{count, plural, one {# line} other {# lines}}: wrote encoded characters as plain letters" }, { count }),
  },
  "own-host-removed": {
    // i18n: Redirects, Add many: a change made to an old address written in full (https://www.example.com/page/) while reading a pasted line.
    says: say({ id: "k6j4e7qr", defaultMessage: "Removed the site's own address from the start." }),
    // i18n: Redirects, Add many: the title of a group of pasted lines whose old address was written in full, with the site's own domain. {count} is how many lines.
    title: (count) => say({ id: "vxetyaoo", defaultMessage: "{count, plural, one {# line} other {# lines}}: removed the site's own address from the start" }, { count }),
  },
  "fragment-dropped": {
    // i18n: Redirects, Add many: a change made to an old address while reading a pasted line.
    says: say({ id: "f5hntzip", defaultMessage: "Dropped the part after “#”: browsers never send it, so no host can match it." }),
    // i18n: Redirects, Add many: the title of a group of pasted lines whose old address had a part after “#”. {count} is how many lines.
    title: (count) => say({ id: "debzzczf", defaultMessage: "{count, plural, one {# line} other {# lines}}: dropped the part after “#”: browsers never send it, so no host can match it" }, { count }),
  },
  "own-host-shortened": {
    // i18n: Redirects, Add many: a change made to a new address written in full (https://www.example.com/page/) while reading a pasted line.
    says: say({ id: "ozxai38e", defaultMessage: "Shortened the site's own address to its path." }),
    // i18n: Redirects, Add many: the title of a group of pasted lines whose new address was written in full, with the site's own domain. {count} is how many lines.
    title: (count) => say({ id: "zvqfdzd3", defaultMessage: "{count, plural, one {# line} other {# lines}}: shortened the site's own address to its path" }, { count }),
  },
  "slash-added": {
    // i18n: Redirects, Add many: a change made to a new address while reading a pasted line.
    says: say({ id: "k7l2jedj", defaultMessage: "Added a trailing slash, as this site's addresses have one." }),
    // i18n: Redirects, Add many: the title of a group of pasted lines whose new address got a “/” at the end. {count} is how many lines.
    title: (count) => say({ id: "il2hr7xw", defaultMessage: "{count, plural, one {# line} other {# lines}}: added a trailing slash, as this site's addresses have one" }, { count }),
  },
  "slash-removed": {
    // i18n: Redirects, Add many: a change made to a new address while reading a pasted line.
    says: say({ id: "nymv5x1d", defaultMessage: "Removed the trailing slash, as this site's addresses have none." }),
    // i18n: Redirects, Add many: the title of a group of pasted lines whose new address lost its “/” at the end. {count} is how many lines.
    title: (count) => say({ id: "nnggzhjk", defaultMessage: "{count, plural, one {# line} other {# lines}}: removed the trailing slash, as this site's addresses have none" }, { count }),
  },
  subpath: {
    // i18n: Redirects, Add many: how a line of a Cloudflare Bulk Redirects list was read. “subpath matching” is Cloudflare's name for the setting: use the name Cloudflare shows in your language.
    says: say({ id: "nr1ajw6c", defaultMessage: "Read “subpath matching” as everything under the old address." }),
    // i18n: Redirects, Add many: the title of a group of lines of a Cloudflare Bulk Redirects list read as wildcards. {count} is how many lines; “subpath matching” is Cloudflare's name for the setting.
    title: (count) => say({ id: "civcg5s8", defaultMessage: "{count, plural, one {# line} other {# lines}}: read “subpath matching” as everything under the old address" }, { count }),
  },
  "query-dropped": {
    // i18n: Redirects, Add many: about a line of a Cloudflare Bulk Redirects list set not to keep the visitor's query string (the part after “?”).
    says: say({ id: "oqu124m0", defaultMessage: "Cloudflare was set to drop the query string; hosts differ on this, see the docs." }),
    // i18n: Redirects, Add many: the title of a group of lines of a Cloudflare Bulk Redirects list set not to keep the query string. {count} is how many lines.
    title: (count) => say({ id: "yetheyx1", defaultMessage: "{count, plural, one {# line} other {# lines}}: Cloudflare was set to drop the query string; hosts differ on this, see the docs" }, { count }),
  },
  "force-dropped": {
    // i18n: Redirects, Add many: about a line of a _redirects file whose status ended in “!” (Netlify's “force”).
    says: say({ id: "k4nhttc4", defaultMessage: "Dropped the “!” (force): redirects here always apply." }),
    // i18n: Redirects, Add many: the title of a group of lines of a _redirects file whose status ended in “!”. {count} is how many lines.
    title: (count) => say({ id: "ibpjna76", defaultMessage: "{count, plural, one {# line} other {# lines}}: dropped the “!” (force): redirects here always apply" }, { count }),
  },
  "apache-exact": {
    // i18n: Redirects, Add many: about a line of an Apache configuration. Redirect is Apache's directive: keep it as it is.
    says: say({ id: "j0pchgj6", defaultMessage: "Apache's Redirect also sends every address below the old one; only the exact address was kept." }),
    // i18n: Redirects, Add many: the title of a group of Apache Redirect lines. {count} is how many lines; Redirect is Apache's directive.
    title: (count) => say({ id: "jyvfkst0", defaultMessage: "{count, plural, one {# line} other {# lines}}: Apache's Redirect also sends every address below the old one; only the exact address was kept" }, { count }),
  },
  "apache-temporary": {
    // i18n: Redirects, Add many: about a line of an Apache configuration. Redirect is Apache's directive: keep it as it is.
    says: say({ id: "gtwpfl57", defaultMessage: "Apache treats a Redirect without a status as temporary." }),
    // i18n: Redirects, Add many: the title of a group of Apache Redirect lines without a status. {count} is how many lines; Redirect is Apache's directive.
    title: (count) => say({ id: "grrjpa4j", defaultMessage: "{count, plural, one {# line} other {# lines}}: Apache treats a Redirect without a status as temporary" }, { count }),
  },
  "optional-slash": {
    // i18n: Redirects, Add many: about a line of an Apache or nginx configuration whose pattern matched the address with or without a “/” at the end.
    says: say({ id: "dm7w61sm", defaultMessage: "The pattern allowed the address with or without a trailing slash; one form was kept." }),
    // i18n: Redirects, Add many: the title of a group of Apache or nginx lines whose pattern matched the address with or without a “/” at the end. {count} is how many lines.
    title: (count) => say({ id: "ccabl62j", defaultMessage: "{count, plural, one {# line} other {# lines}}: the pattern allowed the address with or without a trailing slash; one form was kept" }, { count }),
  },
  "rewrite-temporary": {
    // i18n: Redirects, Add many: about a line of an Apache configuration. RewriteRule and its R flag are Apache's: keep them as they are.
    says: say({ id: "i9fifom0", defaultMessage: "A RewriteRule with R and no number is temporary." }),
    // i18n: Redirects, Add many: the title of a group of Apache RewriteRule lines with R and no status number. {count} is how many lines.
    title: (count) => say({ id: "zlvucydx", defaultMessage: "{count, plural, one {# line} other {# lines}}: a RewriteRule with R and no number is temporary" }, { count }),
  },
};
