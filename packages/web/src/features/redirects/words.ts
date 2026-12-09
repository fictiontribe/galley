/**
 * The words the redirects screens use, in one place: an address as an
 * editor reads it ("Everything under /blog/"), permanent or temporary, where
 * a redirect came from, and the problem filters. Pure, so it is tested
 * without a browser. Copy follows brand/voice.md: old address, new address,
 * permanent, temporary — never rule, regex or splat.
 */
import type { RedirectHostId, RedirectIssue, RedirectIssueCode, RedirectsOverview, RedirectStatus } from "@galley/core/redirects-info";
import {
  CLOUDFLARE_BULK_DOCS,
  CLOUDFLARE_PAGES_REDIRECTS_DOCS,
  CLOUDFLARE_REDIRECTS_DOCS,
  HOST_INFO,
  NETLIFY_REDIRECT_OPTIONS_DOCS,
  NETLIFY_REDIRECTS_DOCS,
  VERCEL_REDIRECT_LIMITS_DOCS,
  VERCEL_REDIRECTS_DOCS,
} from "@galley/core/redirects-info";
import { currentIntl, message, type Descriptor } from "@/lib/intl";

export function isWildcard(from: string): boolean {
  return from.endsWith("*");
}

/** An old address for display: a wildcard ("/blog/*") is said as everything under its path ("/blog/"). */
export function oldAddressParts(from: string): { wildcard: boolean; path: string } {
  return isWildcard(from) ? { wildcard: true, path: from.slice(0, -1) } : { wildcard: false, path: from };
}

/** A new address for display: "/journal/:splat" is "/journal/" with the rest of the old address after it. */
export function newAddressParts(to: string): { path: string; rest: boolean } {
  return to.endsWith(":splat") ? { path: to.slice(0, -":splat".length), rest: true } : { path: to, rest: false };
}

/** 301 and 308 are permanent, 302 and 307 temporary. */
export function kindOf(status: RedirectStatus): "permanent" | "temporary" {
  return status === 301 || status === 308 ? "permanent" : "temporary";
}

/** "Permanent" or "Temporary", as the list's Kind column says it. */
export function kindWord(status: RedirectStatus): string {
  return currentIntl().formatMessage(
    // i18n: Redirects: the kind of a redirect, beside its status code (301, 302…) in the list, the Add many preview and Try an address. Short.
    { id: "i5p9fyjx", defaultMessage: "{kind, select, permanent {Permanent} other {Temporary}}" },
    { kind: kindOf(status) },
  );
}

export const KIND_OPTIONS: Array<{ value: string; label: Descriptor }> = [
  { value: "301", label: /* i18n: Redirects: a choice in the Kind menu when editing a redirect. 301 is the status code. Short. */ message({ id: "q5bf7cty", defaultMessage: "Permanent (301)" }) },
  {
    value: "308",
    label: /* i18n: Redirects: a choice in the Kind menu when editing a redirect: permanent, and the browser repeats the request the same way (a form post stays a post). 308 is the status code. */ message({
      id: "r66m16sr",
      defaultMessage: "Permanent, keeps the method (308)",
    }),
  },
  { value: "302", label: /* i18n: Redirects: a choice in the Kind menu when editing a redirect. 302 is the status code. Short. */ message({ id: "l912qbln", defaultMessage: "Temporary (302)" }) },
  {
    value: "307",
    label: /* i18n: Redirects: a choice in the Kind menu when editing a redirect: temporary, and the browser repeats the request the same way (a form post stays a post). 307 is the status code. */ message({
      id: "jwvf1nrr",
      defaultMessage: "Temporary, keeps the method (307)",
    }),
  },
];

/** Where a redirect came from, by the import that brought it in. */
const SOURCE_NAMES: Record<string, Descriptor> = {
  // i18n: Redirects: the Came from column, for a redirect brought in by the WordPress import. Short.
  wordpress: message({ id: "wbtul7f2", defaultMessage: "WordPress import" }),
  // i18n: Redirects: the Came from column, for a redirect from a list pasted into Add many. Short.
  list: message({ id: "yuk33x4o", defaultMessage: "Pasted list" }),
  // i18n: Redirects: the Came from column, for a redirect read from an Apache (.htaccess) file. Short.
  apache: message({ id: "anq9wf88", defaultMessage: "Apache file" }),
  // i18n: Redirects: the Came from column, for a redirect read from an nginx configuration file. nginx is a product name. Short.
  nginx: message({ id: "kecqjmgp", defaultMessage: "nginx file" }),
  // i18n: Redirects: the Came from column, for a redirect read from a _redirects file (a file name: keep it as it is). Short.
  "redirects-file": message({ id: "pob8pyc0", defaultMessage: "_redirects file" }),
  // i18n: Redirects: the Came from column, for a redirect read from a list exported from Cloudflare. Short.
  "cloudflare-csv": message({ id: "rqu407m5", defaultMessage: "Cloudflare list" }),
  // i18n: Redirects: the Came from column, for a redirect read from Vercel's settings file (vercel.json). Short.
  "vercel-json": message({ id: "ll0n695k", defaultMessage: "Vercel settings" }),
};

/** "import:wordpress" → "WordPress import". */
export function sourceLabel(source: string | undefined): string {
  const intl = currentIntl();
  if (!source || source === "manual") return /* i18n: Redirects: the Came from column, for a redirect someone added on this screen. Short. */ intl.formatMessage({ id: "t20x53nv", defaultMessage: "Added here" });
  const kind = source.replace(/^import:/, "");
  const name = SOURCE_NAMES[kind];

  return name ? intl.formatMessage(name) : kind.charAt(0).toUpperCase() + kind.slice(1);
}

/** Problem filters, in the order they're offered, with the words for each. */
export const PROBLEM_LABELS: Partial<Record<RedirectIssueCode, Descriptor>> = {
  // i18n: Redirects: a filter in the Show menu, for redirects that lead back to where they started. A count in brackets follows.
  loop: message({ id: "yn17ej3v", defaultMessage: "Go round in a circle" }),
  // i18n: Redirects: a filter in the Show menu, for one old address sent to two different new ones. A count in brackets follows.
  conflict: message({ id: "nct2rdfm", defaultMessage: "Sent to two places" }),
  // i18n: Redirects: a filter in the Show menu, for redirects whose new address is their own old address. A count in brackets follows.
  self: message({ id: "n3k31glg", defaultMessage: "Point at themselves" }),
  // i18n: Redirects: a filter in the Show menu, for redirects whose old address is a page that still exists, so visitors never see it. A count in brackets follows.
  "live-page": message({ id: "sm2j7khd", defaultMessage: "Hide live pages" }),
  // i18n: Redirects: a filter in the Show menu, for redirects whose new address has nothing at it. A count in brackets follows.
  "broken-target": message({ id: "gyaj3kd4", defaultMessage: "Lead nowhere" }),
  // i18n: Redirects: a filter in the Show menu, for redirects that lead to another redirect. A count in brackets follows.
  chain: message({ id: "amfw8qs1", defaultMessage: "Take more than one step" }),
  // i18n: Redirects: a filter in the Show menu, for redirects that are in the list twice. A count in brackets follows.
  duplicate: message({ id: "i2oh3hsy", defaultMessage: "Listed twice" }),
  // i18n: Redirects: a filter in the Show menu, for old addresses with a query (?a=1). A count in brackets follows.
  "from-query": message({ id: "znhzzpe3", defaultMessage: "Old addresses with a query" }),
  // i18n: Redirects: a filter in the Show menu, for old addresses that differ from another only in capital letters. A count in brackets follows.
  "case-twin": message({ id: "uq7auycc", defaultMessage: "Differ only in capitals" }),
  // i18n: Redirects: a filter in the Show menu, for redirects written differently in the host's file because the host can't take them as they are. A count in brackets follows.
  "host-unsupported": message({ id: "bt1cuxzp", defaultMessage: "Changed for the host" }),
  // i18n: Redirects: a filter in the Show menu, for redirects longer than the host allows. A count in brackets follows.
  "host-limit": message({ id: "nr4nfocd", defaultMessage: "Too long for the host" }),
  // i18n: Redirects: a filter in the Show menu, for a new address that takes the rest of the old one when the old one isn't a wildcard. A count in brackets follows.
  "splat-without-wildcard": message({ id: "jckcar3q", defaultMessage: "Can't work as written" }),
};

/** Issues by the position they're about, for marking rows. The first index of each issue is its own row. */
export function issuesByRow(issues: RedirectIssue[]): Map<number, RedirectIssue[]> {
  const out = new Map<number, RedirectIssue[]>();

  for (const issue of issues) {
    if (issue.code === "shadowed") continue;
    const rows = issue.code === "loop" || issue.code === "conflict" || issue.code === "duplicate" ? issue.indices : issue.indices.slice(0, 1);

    for (const row of rows) out.set(row, [...(out.get(row) ?? []), issue]);
  }
  return out;
}

/** Filter choices with counts, only those that occur. */
export function problemFilters(issues: RedirectIssue[]): Array<{ code: RedirectIssueCode; label: string; count: number }> {
  const rows = new Map<RedirectIssueCode, Set<number>>();

  for (const [row, list] of issuesByRow(issues)) {
    for (const issue of list) {
      if (!PROBLEM_LABELS[issue.code]) continue;
      if (!rows.has(issue.code)) rows.set(issue.code, new Set());
      rows.get(issue.code)!.add(row);
    }
  }
  const intl = currentIntl();

  return (Object.keys(PROBLEM_LABELS) as RedirectIssueCode[]).filter((code) => rows.has(code)).map((code) => ({ code, label: intl.formatMessage(PROBLEM_LABELS[code]!), count: rows.get(code)!.size }));
}

/** Search: old address, new address and note, ignoring capitals. */
export function matchesSearch(redirect: { from: string; to: string; note?: string }, query: string): boolean {
  const needle = query.trim().toLowerCase();

  if (!needle) return true;
  return redirect.from.toLowerCase().includes(needle) || redirect.to.toLowerCase().includes(needle) || (redirect.note ?? "").toLowerCase().includes(needle);
}

/** Rows to render for a virtual list: the visible window plus a margin, by fixed row height. */
export function visibleWindow(scrollTop: number, viewport: number, rowHeight: number, total: number, overscan = 8): { start: number; end: number } {
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const end = Math.min(total, Math.ceil((scrollTop + viewport) / rowHeight) + overscan);

  return { start, end };
}

/** Usage as a share of a limit, for the meters (0–1, capped). */
export function share(used: number, limit: number | null): number | null {
  return limit ? Math.min(1, used / limit) : null;
}

/** The query value the WordPress import's report links with: /sites/:id/redirects?add=wordpress-import. */
export const WORDPRESS_IMPORT = "wordpress-import";

/** The import a link asks to open (`?add=`), by its folder or its exact path; null when it isn't there. */
export function importToOpen<T extends { path: string }>(imports: T[], wanted: string | null): T | null {
  if (!wanted) return null;
  return imports.find((source) => source.path === wanted || source.path.startsWith(`${wanted}/`)) ?? null;
}

/** Which list an import offer reads: the WordPress import's (by its folder), or a redirect file the site already had. */
export function importKind(source: { path: string }): "wordpress" | "file" {
  return source.path.startsWith(`${WORDPRESS_IMPORT}/`) ? "wordpress" : "file";
}

/** An import offer's name, as a list's title: “The WordPress import's redirects”, “The redirects already in public/_redirects”. */
export function importName(source: { path: string }): string {
  return currentIntl().formatMessage(
    /* i18n: Redirects: the name of a list of redirects in the site that can be brought in: the WordPress import's (keep it the same as
       the name the import's report gives it), or the redirects already in a host's file ({path}, such as public/_redirects). */
    { id: "iczfjm7q", defaultMessage: "{kind, select, wordpress {The WordPress import's redirects} other {The redirects already in {path}}}" },
    { kind: importKind(source), path: source.path },
  );
}

/** The button that reads an import offer, before the first redirect: “Bring in the WordPress import's redirects (60)”. */
export function bringInLabel(source: { path: string; count: number }): string {
  return currentIntl().formatMessage(
    /* i18n: Redirects, before the first redirect: a button that reads a list of redirects already in the site: the WordPress import's
       (keep its name the same as the import's report gives it), or the redirects already in a host's file ({path}, such as
       public/_redirects). {count} is how many it has. */
    { id: "vlmffyx7", defaultMessage: "Bring in {kind, select, wordpress {the WordPress import's redirects} other {the redirects already in {path}}} ({count, number})" },
    { kind: importKind(source), path: source.path, count: source.count },
  );
}

/** Imports with redirects still to bring in, for the offer above a list that isn't empty. */
export function waitingImports<T extends { count: number; waiting?: number }>(imports: T[]): T[] {
  return imports.filter((source) => (source.waiting ?? source.count) > 0);
}

/**
 * The host shown as chosen before the first redirect: the one the site's own
 * files point to (a netlify.toml, a vercel.json). It isn't saved by opening
 * the screen, since saving it is a change in Proof; the first redirect saved,
 * or the person's own pick, saves it.
 */
export function detectedHost(overview: Pick<RedirectsOverview, "host" | "redirects">): RedirectHostId | null {
  return overview.host.id || overview.redirects.length ? null : (overview.host.suggestion?.id ?? null);
}

/** A host's name on its own, as a choice or a label: the product's own (Cloudflare, Netlify, Vercel), or the words for a host this app doesn't know. */
export function hostName(host: RedirectHostId): string {
  return host === "other"
    ? /* i18n: Redirects: the choice of a host other than Cloudflare, Netlify and Vercel, and its name where a host's name goes (“Keep Another host”). */ currentIntl().formatMessage({
        id: "zoc3r7kb",
        defaultMessage: "Another host",
      })
    : HOST_INFO[host].name;
}

/** A host in a sentence: the product's name, or `known: "no"` for a host this app doesn't know, which each sentence words itself. */
function hostInSentence(host: RedirectHostId): { host: string; known: "yes" | "no" } {
  return { host: HOST_INFO[host].name, known: host === "other" ? "no" : "yes" };
}

/** The button that closes the choice of host without changing it: "Keep Netlify". */
export function keepHostLabel(host: RedirectHostId): string {
  return currentIntl().formatMessage(
    /* i18n: Redirects: button that closes the choice of host without changing it. {known} is no for a host this app doesn't
       know (the choice “Another host”); otherwise {host} is the host's name (Netlify, Vercel, Cloudflare). Short. */
    { id: "rn8f576e", defaultMessage: "{known, select, no {Keep the host as it is} other {Keep {host}}}" },
    hostInSentence(host),
  );
}

/** What opens the notes on how the host treats redirects: "What Netlify does with them". */
export function hostNotesTitle(host: RedirectHostId): string {
  return currentIntl().formatMessage(
    /* i18n: Redirects: opens notes on how the host treats redirects (query strings, trailing slashes, capitals). {known} is no
       for a host this app doesn't know (the choice “Another host”); otherwise {host} is the host's name (Netlify, Vercel,
       Cloudflare). */
    { id: "a1adlxyu", defaultMessage: "{known, select, no {What the host does with them} other {What {host} does with them}}" },
    hostInSentence(host),
  );
}

/* i18n: Redirects, Where they take effect, under “What {host} does with them”: for a host this app doesn't know, on query strings,
   trailing slashes and capitals alike. */
const DEPENDS = message({ id: "npubkkn0", defaultMessage: "Depends on the host." });

/** What each host does with redirects, from its docs, in the web's own words (core's HOST_INFO keeps the English for the server). */
const HOST_WORDS: Record<RedirectHostId, { howItWorks: Descriptor; queryStrings: Descriptor; trailingSlash: Descriptor; caseSensitivity: Descriptor }> = {
  cloudflare: {
    // i18n: Redirects, Where they take effect: how redirects work on Cloudflare. _redirects is a file name: keep it as it is.
    howItWorks: message({ id: "q8nb4juy", defaultMessage: "Cloudflare reads a file called _redirects from the published site and applies it before serving any page. It travels with the site, so no access key is needed." }),
    // i18n: Redirects, under “What Cloudflare does with them”. The query string is the part after “?”.
    queryStrings: message({ id: "zgke9651", defaultMessage: "Cloudflare can't match old addresses by their query string (the part after “?”); a new address may carry one." }),
    // i18n: Redirects, under “What Cloudflare does with them”.
    trailingSlash: message({ id: "enmq9858", defaultMessage: "Cloudflare treats /page and /page/ as different addresses, so each needs its own redirect." }),
    // i18n: Redirects, under “What Cloudflare does with them”. Capitals are capital letters.
    caseSensitivity: message({ id: "fzjn1qk7", defaultMessage: "Cloudflare's docs don't say whether capitals matter; keep old addresses exactly as they were." }),
  },
  netlify: {
    // i18n: Redirects, Where they take effect: how redirects work on Netlify. _redirects is a file name: keep it as it is.
    howItWorks: message({ id: "cvv3vyte", defaultMessage: "Netlify reads a file called _redirects from the published site, top to bottom, and uses the first rule that matches." }),
    // i18n: Redirects, under “What Netlify does with them”. The query string is the part after “?”.
    queryStrings: message({ id: "q7z4sjbn", defaultMessage: "Netlify passes the visitor's query string on to the new address, and can match an old address by its query parameters." }),
    // i18n: Redirects, under “What Netlify does with them”.
    trailingSlash: message({ id: "wo1rryae", defaultMessage: "Netlify matches /page and /page/ alike, so one redirect covers both." }),
    // i18n: Redirects, under “What Netlify does with them”. Capitals are capital letters.
    caseSensitivity: message({ id: "usn5ubed", defaultMessage: "Netlify matches paths with capitals exactly as written." }),
  },
  vercel: {
    // i18n: Redirects, Where they take effect: how redirects work on Vercel. vercel.json is a file name: keep it as it is.
    howItWorks: message({ id: "u961ze92", defaultMessage: "Vercel reads the redirects list in vercel.json when the site is built and applies it everywhere it serves the site." }),
    // i18n: Redirects, under “What Vercel does with them”. The query string is the part after “?”.
    queryStrings: message({ id: "wntr082m", defaultMessage: "Vercel passes the visitor's query string on to the new address; an old address can be matched by a query parameter." }),
    // i18n: Redirects, under “What Vercel does with them”.
    trailingSlash: message({ id: "kvdz47wl", defaultMessage: "Vercel treats /page and /page/ as different addresses unless the site's trailing-slash setting joins them." }),
    // i18n: Redirects, under “What Vercel does with them”. Capitals are capital letters.
    caseSensitivity: message({ id: "koolaxwd", defaultMessage: "Vercel matches old addresses with capitals exactly as written." }),
  },
  other: {
    // i18n: Redirects, Where they take effect: for a host this app can't write redirects for.
    howItWorks: message({ id: "j387g3vm", defaultMessage: "This app can't write redirects for this host. Download them in the host's format and add them where its documentation says." }),
    queryStrings: DEPENDS,
    trailingSlash: DEPENDS,
    caseSensitivity: DEPENDS,
  },
};

/** How a host takes redirects, and what it does with query strings, trailing slashes and capitals. */
export function hostWords(host: RedirectHostId): { howItWorks: string; queryStrings: string; trailingSlash: string; caseSensitivity: string } {
  const intl = currentIntl();
  const words = HOST_WORDS[host];

  return {
    howItWorks: intl.formatMessage(words.howItWorks),
    queryStrings: intl.formatMessage(words.queryStrings),
    trailingSlash: intl.formatMessage(words.trailingSlash),
    caseSensitivity: intl.formatMessage(words.caseSensitivity),
  };
}

/** The titles of the hosts' own documentation pages, by address. */
const DOC_TITLES: Record<string, Descriptor> = {
  // i18n: Redirects, under “What Cloudflare does with them”: a link to Cloudflare's documentation page of this name. Workers is Cloudflare's product name.
  [CLOUDFLARE_REDIRECTS_DOCS]: message({ id: "vpuljn3q", defaultMessage: "Redirects (Workers static assets)" }),
  // i18n: Redirects, under “What Cloudflare does with them”: a link to Cloudflare's documentation page of this name. Pages is Cloudflare's product name.
  [CLOUDFLARE_PAGES_REDIRECTS_DOCS]: message({ id: "aw0hsiua", defaultMessage: "Redirects (Pages)" }),
  // i18n: Redirects, under “What Cloudflare does with them”: a link to Cloudflare's documentation page of this name. Bulk Redirects is Cloudflare's name for the feature: use the name Cloudflare shows in your language.
  [CLOUDFLARE_BULK_DOCS]: message({ id: "ntma1moy", defaultMessage: "Bulk Redirects" }),
  // i18n: Redirects, under “What Netlify does with them”: a link to Netlify's documentation page of this name.
  [NETLIFY_REDIRECTS_DOCS]: message({ id: "cdymbv7b", defaultMessage: "Redirects and rewrites" }),
  // i18n: Redirects, under “What Netlify does with them”: a link to Netlify's documentation page of this name.
  [NETLIFY_REDIRECT_OPTIONS_DOCS]: message({ id: "ancqppc8", defaultMessage: "Redirect options" }),
  // i18n: Redirects, under “What Vercel does with them”: a link to Vercel's documentation page of this name. vercel.json is a file name.
  [VERCEL_REDIRECTS_DOCS]: message({ id: "k2zeef4f", defaultMessage: "vercel.json redirects" }),
  // i18n: Redirects, under “What Vercel does with them”: a link to Vercel's documentation page of this name.
  [VERCEL_REDIRECT_LIMITS_DOCS]: message({ id: "jglqjmis", defaultMessage: "Configuration redirects and limits" }),
};

/** A host documentation page's title in the language showing; a page this app doesn't know by its address keeps the title it came with. */
export function docTitle(doc: { title: string; url: string }): string {
  const title = DOC_TITLES[doc.url];

  return title ? currentIntl().formatMessage(title) : doc.title;
}

/**
 * Adding the Bulk Redirects permissions to the key made for putting the site
 * online, step by step. The names in “…” and after › are Cloudflare's own, on
 * its API Tokens page.
 */
const KEY_STEPS: Descriptor[] = [
  // i18n: Set the redirects on Cloudflare dialog: a step of giving the access key the permissions. API Tokens and My Profile are pages on Cloudflare: use the names Cloudflare shows in your language.
  message({ id: "gizde4hr", defaultMessage: "Open Cloudflare's API Tokens page (My Profile › API Tokens)." }),
  // i18n: Set the redirects on Cloudflare dialog: a step of giving the access key the permissions. Edit is Cloudflare's button: use the name Cloudflare shows in your language.
  message({ id: "ednb9wd7", defaultMessage: "Find the key you made for this site and select Edit (the three dots beside it)." }),
  // i18n: Set the redirects on Cloudflare dialog: a step of giving the access key the permissions. “Permissions”, “Add more” and Account › Account Filter Lists › Edit are Cloudflare's names: use the ones Cloudflare shows in your language.
  message({ id: "z9uk1fz1", defaultMessage: "Under “Permissions”, select “Add more” and choose Account › Account Filter Lists › Edit." }),
  // i18n: Set the redirects on Cloudflare dialog: a step of giving the access key the permissions. “Add more” and Account › Bulk URL Redirects › Edit are Cloudflare's names: use the ones Cloudflare shows in your language.
  message({ id: "hiar0u62", defaultMessage: "Select “Add more” again and choose Account › Bulk URL Redirects › Edit." }),
  // i18n: Set the redirects on Cloudflare dialog: a step of giving the access key the permissions. “Account Resources” is Cloudflare's name: use the one Cloudflare shows in your language.
  message({ id: "gr394a8e", defaultMessage: "Check that “Account Resources” includes the account the site's domain is in." }),
  // i18n: Set the redirects on Cloudflare dialog: the last step of giving the access key the permissions. “Continue to summary” and “Update token” are Cloudflare's buttons: use the names Cloudflare shows in your language.
  message({ id: "s4ipnzxm", defaultMessage: "Select “Continue to summary”, then “Update token”. The key stays the same, so nothing needs pasting again." }),
];

/** The steps of adding the Bulk Redirects permissions to the site's Cloudflare access key. */
export function cloudflareKeySteps(): string[] {
  const intl = currentIntl();

  return KEY_STEPS.map((step) => intl.formatMessage(step));
}

/** Where the redirects go, in one line: "Redirects are written where Netlify reads them." */
export function hostLine(host: RedirectHostId): string {
  const { file, name } = HOST_INFO[host];
  const intl = currentIntl();

  return file
    ? /* i18n: Redirects: where the redirects go, before the first one. {host} is the host's name (Netlify, Vercel, Cloudflare). */ intl.formatMessage({ id: "h93aspdd", defaultMessage: "Redirects are written where {host} reads them." }, { host: name })
    : /* i18n: Redirects: where the redirects go, before the first one, for a host this app can't write a file for. */ intl.formatMessage({ id: "aailnz0i", defaultMessage: "Redirects are downloaded in the host’s own format." });
}
