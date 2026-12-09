/**
 * "Add many": what a pasted list would do to the site's redirects, before
 * anything is written. The parsed lines are merged with the list (or replace
 * it), each kind of problem is settled by the resolution in force, and the
 * review says — in groups, in plain words — what was understood, what was
 * left out and why, and what would change. The same function with the same
 * input gives the same list, so confirming writes exactly what was reviewed.
 *
 * Loops are refused: they block confirming until the person chooses to leave
 * them out.
 */
import { speak } from "../messages/language";
import { say } from "../messages/said";
import { checkRedirects, hostUsage } from "./check";
import { HOST_INFO } from "./info";
import { canonicalOrder } from "./match";
import type { SiteRoutes } from "./routes";
import type { ImportMode, ImportProblem, ImportResolutions, ImportReview, ParsedRedirect, ParseResult, ReadNote, Redirect, RedirectHostId, RedirectIssue } from "./types";
import { listed, READ_NOTES } from "./words";

export interface ReviewOptions {
  mode: ImportMode;
  resolutions?: ImportResolutions;
  routes: SiteRoutes;
  host: RedirectHostId | null;
}

export type FullResolutions = Required<ImportResolutions>;

export const DEFAULT_RESOLUTIONS: FullResolutions = {
  duplicates: "keep-first",
  conflicts: "keep-first",
  chains: "flatten",
  livePages: "leave-out",
  missingStatus: 301,
  brokenTargets: "keep",
  loops: "refuse",
};

const MAX_EXAMPLES = 20;
const MAX_PREVIEW = 500;

type Item = Redirect & { line?: number; imported: boolean };

const same = (a: Redirect, b: Redirect) => a.to === b.to && a.status === b.status;

// i18n: Redirects, Add many: a choice for repeated lines or an old address sent to two places: the first one stays. Short.
const KEEP_FIRST = say({ id: "ac086abh", defaultMessage: "Keep the first" });
// i18n: Redirects, Add many: a choice for pasted redirects with a problem: don't add them. Short.
const LEAVE_OUT = say({ id: "m2c66dvp", defaultMessage: "Leave them out" });

export interface ReviewOutcome {
  review: ImportReview;
  /** The whole list as it would be saved. */
  result: Redirect[];
}

function example(item: { from: string; to?: string; line?: number }, detail?: string) {
  return { from: item.from, ...(item.to !== undefined ? { to: item.to } : {}), ...(item.line !== undefined ? { line: item.line } : {}), ...(detail ? { detail } : {}) };
}

export function reviewImport(existing: Redirect[], parsed: ParseResult, options: ReviewOptions): ReviewOutcome {
  const resolutions: FullResolutions = { ...DEFAULT_RESOLUTIONS, ...stripUndefined(options.resolutions ?? {}) };
  const problems: ImportProblem[] = [];
  const add = (problem: ImportProblem) => {
    if (problem.count > 0) problems.push({ ...problem, examples: problem.examples.slice(0, MAX_EXAMPLES) });
  };

  // 1. Lines without a kind take the chosen one.
  const missing = parsed.redirects.filter((redirect) => redirect.statusMissing);
  const incoming: ParsedRedirect[] = parsed.redirects.map((redirect) => (redirect.statusMissing ? { ...redirect, status: resolutions.missingStatus } : redirect));

  add({
    code: "missing-status",
    severity: "warning",
    count: missing.length,
    // i18n: Redirects, Add many: the title of a group of pasted lines with no kind (permanent or temporary). {count} is how many lines.
    title: speak(say({ id: "octsk96f", defaultMessage: "{count, plural, one {# line} other {# lines}} didn't say permanent or temporary" }, { count: missing.length })),
    // i18n: Redirects, Add many: under “3 lines didn't say permanent or temporary”. Cloudflare, Netlify and Apache are hosts and web servers.
    body: speak(say({ id: "yplo99g5", defaultMessage: "Hosts disagree here: Cloudflare reads a missing kind as temporary, Netlify as permanent, Apache as temporary. Choose what these are." })),
    resolution: {
      key: "missingStatus",
      value: String(resolutions.missingStatus),
      options: [
        { value: "301", label: /* i18n: Redirects, Add many: a choice for pasted lines with no kind. 301 is the status code. Short. */ speak(say({ id: "wl3dcerk", defaultMessage: "Permanent (301)" })) },
        { value: "302", label: /* i18n: Redirects, Add many: a choice for pasted lines with no kind. 302 is the status code. Short. */ speak(say({ id: "sigxih0l", defaultMessage: "Temporary (302)" })) },
      ],
    },
    examples: missing.map((redirect) => example(redirect)),
  });

  // 2. Within the import: the same old address twice.
  const firstByFrom = new Map<string, ParsedRedirect>();
  const duplicates: ParsedRedirect[] = [];
  const conflicts: Array<{ kept: Redirect & { line?: number }; other: Redirect & { line?: number } }> = [];

  for (const redirect of incoming) {
    const first = firstByFrom.get(redirect.from);

    if (!first) {
      firstByFrom.set(redirect.from, redirect);
      continue;
    }
    if (same(first, redirect)) duplicates.push(redirect);
    else {
      conflicts.push({ kept: first, other: redirect });
      if (resolutions.conflicts === "keep-last") firstByFrom.set(redirect.from, redirect);
    }
  }
  add({
    code: "duplicate",
    severity: "info",
    count: duplicates.length,
    // i18n: Redirects, Add many: the title of a group of pasted lines that repeat another line. {count} is how many.
    title: speak(say({ id: "wtl1uxmo", defaultMessage: "{count, plural, one {# duplicate} other {# duplicates}}" }, { count: duplicates.length })),
    // i18n: Redirects, Add many: under “3 duplicates”.
    body: speak(say({ id: "kkc4t1ui", defaultMessage: "The same old address with the same new address appears more than once. Only one is kept." })),
    resolution: { key: "duplicates", value: "keep-first", options: [{ value: "keep-first", label: speak(KEEP_FIRST) }] },
    // i18n: Redirects, Add many: beside an example of a repeated line: where it is. {line} is the line's number in the pasted list.
    examples: duplicates.map((redirect) => example(redirect, speak(say({ id: "ttztyu4m", defaultMessage: "line {line}" }, { line: redirect.line })))),
  });

  // 3. Against the list already there.
  const items = new Map<string, Item>();

  if (options.mode === "add") for (const redirect of existing) if (!items.has(redirect.from)) items.set(redirect.from, { ...redirect, imported: false });
  let unchanged = 0;

  for (const redirect of firstByFrom.values()) {
    const current = items.get(redirect.from);
    const item: Item = { from: redirect.from, to: redirect.to, status: redirect.status, ...(redirect.note ? { note: redirect.note } : {}), ...(redirect.source ? { source: redirect.source } : {}), line: redirect.line, imported: true };

    if (!current) {
      items.set(redirect.from, item);
      continue;
    }
    if (same(current, redirect)) {
      unchanged += 1;
      continue;
    }
    conflicts.push({ kept: current, other: item });
    // "first" is the list's own redirect, which came before the import.
    if (resolutions.conflicts === "keep-last") items.set(redirect.from, item);
  }
  add({
    code: "conflict",
    severity: "warning",
    count: conflicts.length,
    // i18n: Redirects, Add many: the title of a group of old addresses sent to two different new addresses. {count} is how many.
    title: speak(say({ id: "u4zbkkd9", defaultMessage: "{count, plural, one {# old address} other {# old addresses}} sent to two places" }, { count: conflicts.length })),
    // i18n: Redirects, Add many: under “3 old addresses sent to two places”.
    body: speak(say({ id: "t3vlyld4", defaultMessage: "Each old address can go to one place only. Choose which one stays." })),
    resolution: {
      key: "conflicts",
      value: resolutions.conflicts === "keep-last" ? "keep-last" : "keep-first",
      options: [
        {
          value: "keep-first",
          label: speak(
            options.mode === "add"
              ? /* i18n: Redirects, Add many: a choice for an old address sent to two places, when adding to the list: the redirect already in the list stays. Short. */ say({ id: "e4yvvsmh", defaultMessage: "Keep the first (the list's own wins)" })
              : KEEP_FIRST,
          ),
        },
        { value: "keep-last", label: /* i18n: Redirects, Add many: a choice for an old address sent to two places: the last one in the pasted list stays. Short. */ speak(say({ id: "jajvs5q7", defaultMessage: "Use the last" })) },
      ],
    },
    examples: conflicts.map(({ kept, other }) =>
      example(
        { from: kept.from, to: resolutions.conflicts === "keep-last" ? other.to : kept.to, ...(other.line !== undefined ? { line: other.line } : {}) },
        // i18n: Redirects, Add many: beside an example of an old address sent to two places: the other new address. {address} is that address.
        speak(say({ id: "qz80gfd2", defaultMessage: "also {address}" }, { address: resolutions.conflicts === "keep-last" ? kept.to : other.to })),
      ),
    ),
  });

  // 4. Redirects to themselves are never kept.
  let list = [...items.values()];
  const selfIssues = checkRedirects(list, { routes: options.routes, host: options.host, only: ["self"] });
  const selfSet = new Set(selfIssues.flatMap((issue) => issue.indices).filter((index) => list[index]!.imported));

  add({
    code: "self",
    severity: "info",
    count: selfSet.size,
    // i18n: Redirects, Add many: the title of a group of pasted redirects whose new address is their own old address. {count} is how many.
    title: speak(say({ id: "sbk0wyl5", defaultMessage: "{count, plural, one {# redirect} other {# redirects}} to the same address" }, { count: selfSet.size })),
    // i18n: Redirects, Add many: under “2 redirects to the same address”.
    body: speak(say({ id: "whjnz1bg", defaultMessage: "These point at themselves, so they're left out." })),
    examples: [...selfSet].map((index) => example(list[index]!)),
  });
  list = list.filter((_, index) => !selfSet.has(index));

  // 5. Old addresses that are live pages.
  const live = checkRedirects(list, { routes: options.routes, host: options.host, only: ["live-page"] }).filter((issue) => list[issue.indices[0]!]!.imported);

  add({
    code: "live-page",
    severity: "warning",
    count: live.length,
    // i18n: Redirects, Add many: the title of a group of pasted redirects whose old address is a page the site still has. {count} is how many redirects.
    title: speak(say({ id: "gd3yqg9m", defaultMessage: "{count, plural, one {# would hide a live page} other {# would hide live pages}}" }, { count: live.length })),
    // i18n: Redirects, Add many: under “2 would hide live pages”.
    body: speak(say({ id: "v94o3n05", defaultMessage: "These old addresses are pages the site still has. Redirecting them means visitors never see those pages again." })),
    resolution: {
      key: "livePages",
      value: resolutions.livePages,
      options: [{ value: "leave-out", label: speak(LEAVE_OUT) }, { value: "keep", label: /* i18n: Redirects, Add many: a choice for redirects that would hide live pages: add them all the same. Short. */ speak(say({ id: "y892s27l", defaultMessage: "Redirect anyway" })) }],
    },
    examples: live.map((issue) => example(list[issue.indices[0]!]!, issue.detail ? /* i18n: Redirects, Add many: beside an example of a redirect that would hide a live page: the page's title, in quotes. {title} is that title. */ speak(say({ id: "rhdg8vrv", defaultMessage: "“{title}”" }, { title: issue.detail })) : undefined)),
  });
  if (resolutions.livePages === "leave-out") {
    const drop = new Set(live.map((issue) => issue.indices[0]!));

    list = list.filter((_, index) => !drop.has(index));
  }

  // 6. Loops: refused until left out.
  const loops = checkRedirects(list, { routes: options.routes, host: options.host, only: ["loop"] });
  const loopMembers = new Set(loops.flatMap((issue) => issue.indices));
  const loopImported = [...loopMembers].filter((index) => list[index]!.imported);

  add({
    code: "loop",
    severity: resolutions.loops === "leave-out" ? "info" : "error",
    count: loops.length,
    // i18n: Redirects, Add many: the title of a group of pasted redirects that lead back to where they started. {count} is how many.
    title: speak(say({ id: "hbmtnxad", defaultMessage: "{count, plural, one {# loop} other {# loops}}" }, { count: loops.length })),
    // i18n: Redirects, Add many: under “2 loops”.
    body: speak(say({ id: "jnczbple", defaultMessage: "These send visitors round in a circle, so they can't be added. Leave them out, or fix the addresses and paste again." })),
    resolution: { key: "loops", value: resolutions.loops, options: [{ value: "leave-out", label: speak(LEAVE_OUT) }] },
    examples: loops.map((issue) => example({ from: list[issue.indices[0]!]!.from, to: list[issue.indices[0]!]!.to, ...(list[issue.indices[0]!]!.line !== undefined ? { line: list[issue.indices[0]!]!.line! } : {}) }, issue.message)),
  });
  if (resolutions.loops === "leave-out" && loopImported.length) {
    // The import's side of each loop goes; when a loop is only the list's own, it is left for the list's checks to show.
    const drop = new Set(loopImported);

    list = list.filter((_, index) => !drop.has(index));
  }

  // 7. Chains: point straight at the final address.
  const chains = checkRedirects(list, { routes: options.routes, host: options.host, only: ["chain"] });

  add({
    code: "chain",
    severity: "warning",
    count: chains.length,
    // i18n: Redirects, Add many: the title of a group of pasted redirects that lead to another redirect. {count} is how many.
    title: speak(say({ id: "ix3ai200", defaultMessage: "{count, plural, one {# chain} other {# chains}}" }, { count: chains.length })),
    // i18n: Redirects, Add many: under “2 chains”.
    body: speak(say({ id: "nf7ddgmz", defaultMessage: "These go through more than one redirect before arriving. Pointing each straight at the final address is faster for visitors and keeps search rankings." })),
    resolution: {
      key: "chains",
      value: resolutions.chains,
      options: [
        { value: "flatten", label: /* i18n: Redirects, Add many: a choice for redirects that lead to another redirect. Short. */ speak(say({ id: "bnh5l381", defaultMessage: "Point straight to the final address" })) },
        { value: "keep", label: /* i18n: Redirects, Add many: a choice for redirects that lead to another redirect: leave them as they are. Short. */ speak(say({ id: "fnzp7er4", defaultMessage: "Keep the steps" })) },
      ],
    },
    examples: chains.map((issue) => example(list[issue.indices[0]!]!, `→ ${issue.suggestion}`)),
  });
  if (resolutions.chains === "flatten") {
    list = list.map((item, index) => {
      const chain = chains.find((issue) => issue.indices[0] === index);

      if (!chain?.suggestion) return item;
      return { ...item, to: chain.suggestion };
    });
  }

  // 8. New addresses that lead nowhere.
  const broken = checkRedirects(list, { routes: options.routes, host: options.host, only: ["broken-target"] }).filter((issue) => list[issue.indices[0]!]!.imported);
  const fixable = broken.filter((issue) => issue.suggestion);

  add({
    code: "broken-target",
    severity: "warning",
    count: broken.length,
    // i18n: Redirects, Add many: the title of a group of pasted redirects whose new address has nothing at it on the site. {count} is how many.
    title: speak(say({ id: "rst8kc92", defaultMessage: "{count, plural, one {# new address} other {# new addresses}} not found on this site" }, { count: broken.length })),
    body: speak(
      fixable.length
        ? /* i18n: Redirects, Add many: under “3 new addresses not found on this site”, when some look like a page written differently. */ say({ id: "z2ce9ju8", defaultMessage: "Nothing is at these addresses on the site yet. Some are a page written slightly differently, which can be used instead." })
        : /* i18n: Redirects, Add many: under “3 new addresses not found on this site”. */ say({ id: "bynbii1l", defaultMessage: "Nothing is at these addresses on the site yet. Keep them if the pages are still to come." }),
    ),
    resolution: {
      key: "brokenTargets",
      value: resolutions.brokenTargets,
      options: [
        { value: "keep", label: /* i18n: Redirects, Add many: a choice for redirects whose new address has nothing at it yet: keep them. Short. */ speak(say({ id: "ll9fs4bn", defaultMessage: "Keep them" })) },
        ...(fixable.length ? [{ value: "use-suggestion", label: /* i18n: Redirects, Add many: a choice for redirects whose new address is a page written differently: use the page's own address. Short. */ speak(say({ id: "bkz0zkdo", defaultMessage: "Use the page that matches" })) }] : []),
        { value: "leave-out", label: speak(LEAVE_OUT) },
      ],
    },
    examples: broken.map((issue) => example(list[issue.indices[0]!]!, issue.suggestion ? /* i18n: Redirects, Add many: beside an example of a new address with nothing at it: the page that looks meant. {address} is that page's address. */ speak(say({ id: "qzi124gt", defaultMessage: "the page is {address}" }, { address: issue.suggestion })) : undefined)),
  });
  if (resolutions.brokenTargets === "leave-out") {
    const drop = new Set(broken.map((issue) => issue.indices[0]!));

    list = list.filter((_, index) => !drop.has(index));
  } else if (resolutions.brokenTargets === "use-suggestion") {
    const fix = new Map(fixable.map((issue) => [issue.indices[0]!, issue.suggestion!]));

    list = list.map((item, index) => (fix.has(index) ? { ...item, to: fix.get(index)! } : item));
  }

  // 9. Informational: query strings, adjustments made while reading.
  const final = canonicalOrder(list);
  const finalIssues = checkRedirects(final, { routes: options.routes, host: options.host, only: ["from-query", "host-limit"] });
  const queries = finalIssues.filter((issue) => issue.code === "from-query" && (final[issue.indices[0]!] as Item).imported);

  add({
    code: "from-query",
    severity: options.host === "cloudflare" ? "warning" : "info",
    count: queries.length,
    // i18n: Redirects, Add many: the title of a group of pasted old addresses with a query string (the part after “?”). {count} is how many.
    title: speak(say({ id: "pdvy07jt", defaultMessage: "{count, plural, one {# old address} other {# old addresses}} with a query string" }, { count: queries.length })),
    /* i18n: Redirects, Add many: under “2 old addresses with a query string”: what the site's host does with them (Cloudflare,
       Netlify, Vercel, another host, or none chosen yet). The query string is the part after “?”. */
    body: speak(
      say(
        {
          id: "l0qgh047",
          defaultMessage:
            "{host, select, cloudflare {Cloudflare can't match old addresses by their query string (the part after “?”); a new address may carry one.} netlify {Netlify passes the visitor's query string on to the new address, and can match an old address by its query parameters.} vercel {Vercel passes the visitor's query string on to the new address; an old address can be matched by a query parameter.} none {Hosts differ on whether an old address can be matched by its query string (the part after “?”).} other {Depends on the host.}}",
        },
        { host: options.host ?? "none" },
      ),
    ),
    examples: queries.map((issue) => example(final[issue.indices[0]!]!)),
  });
  const notes = new Map<ReadNote, ParsedRedirect[]>();

  for (const redirect of parsed.redirects) {
    for (const note of redirect.adjusted) {
      const lines = notes.get(note);

      if (lines) lines.push(redirect);
      else notes.set(note, [redirect]);
    }
  }
  for (const [note, lines] of notes) {
    add({ code: "note", severity: "info", count: lines.length, title: speak(READ_NOTES[note].title(lines.length)), body: speak(READ_NOTES[note].says), examples: lines.map((redirect) => example(redirect)) });
  }

  // 10. Lines not read.
  const rejectedBy = (kind: "malformed" | "needs-person" | "other-domain") => parsed.rejected.filter((line) => line.kind === kind);

  add({
    code: "malformed",
    severity: "warning",
    count: rejectedBy("malformed").length,
    // i18n: Redirects, Add many: the title of a group of pasted lines that weren't read as redirects. {count} is how many lines.
    title: speak(say({ id: "m2i7leoz", defaultMessage: "{count, plural, one {# line} other {# lines}} not understood" }, { count: rejectedBy("malformed").length })),
    // i18n: Redirects, Add many: under “3 lines not understood”.
    body: speak(say({ id: "f1765610", defaultMessage: "These lines weren't read as redirects and won't be added. Each says why." })),
    examples: rejectedBy("malformed").map((line) => ({ from: line.text, line: line.line, detail: line.reason })),
  });
  add({
    code: "needs-person",
    severity: "warning",
    count: rejectedBy("needs-person").length,
    // i18n: Redirects, Add many: the title of a group of pasted lines that are rules too clever to read as one redirect each. {count} is how many lines.
    title: speak(say({ id: "wv9lzb7k", defaultMessage: "{count, plural, one {# line needs} other {# lines need}} a person" }, { count: rejectedBy("needs-person").length })),
    // i18n: Redirects, Add many: under “3 lines need a person”.
    body: speak(say({ id: "cud62s5m", defaultMessage: "These are real rules, but more than a plain redirect from one address to another. They won't be added; a developer can carry them over by hand." })),
    examples: rejectedBy("needs-person").map((line) => ({ from: line.text, line: line.line, detail: line.reason })),
  });
  add({
    code: "other-domain",
    severity: "warning",
    count: rejectedBy("other-domain").length,
    // i18n: Redirects, Add many: the title of a group of pasted old addresses on a domain that isn't the site's. {count} is how many.
    title: speak(say({ id: "bie7yln5", defaultMessage: "{count, plural, one {# old address} other {# old addresses}} on another domain" }, { count: rejectedBy("other-domain").length })),
    body: speak(
      parsed.unknownHosts.length
        ? /* i18n: Redirects, Add many: under “3 old addresses on another domain”. {domains} lists up to three of those domains (www.example.com), joined in your language's way. */ say(
            { id: "f4tqea2m", defaultMessage: "These start with {domains}. If that is this site's address, say so and they're read as this site's." },
            { domains: listed(parsed.unknownHosts.map((host) => host.host).slice(0, 3), "comma") },
          )
        : /* i18n: Redirects, Add many: under “3 old addresses on another domain”. */ say({ id: "v28j4tq2", defaultMessage: "These are on another domain, which this site's redirects can't answer for." }),
    ),
    examples: rejectedBy("other-domain").map((line) => ({ from: line.text, line: line.line, detail: line.reason })),
  });

  if (options.host) {
    const usage = hostUsage(final, options.host);

    if (usage.over) {
      const limit = finalIssues.find((issue) => issue.code === "host-limit" && issue.indices.length === 0);

      // i18n: Redirects, Add many: the title of the problem that the list would be longer than the host's file takes. {host} is the host's name (Cloudflare, Vercel).
      const title = say({ id: "jr1xgahd", defaultMessage: "Over {host}'s limits" }, { host: HOST_INFO[options.host].name });

      add({ code: "host-limit", severity: "warning", count: 1, title: speak(title), body: limit?.message ?? "", examples: [] });
    }
  }

  const before = new Map(existing.map((redirect) => [redirect.from, redirect]));
  let addCount = 0;
  let change = 0;
  const preview: ImportReview["preview"] = [];

  for (const item of final as Item[]) {
    const was = options.mode === "add" ? before.get(item.from) : undefined;
    const state: "new" | "changed" | "same" = !was ? "new" : same(was, item) ? "same" : "changed";

    if (!item.imported && state === "same") continue;
    if (state === "new") addCount += 1;
    if (state === "changed") change += 1;
    if (preview.length < MAX_PREVIEW) preview.push({ from: item.from, to: item.to, status: item.status, ...(item.note ? { note: item.note } : {}), ...(item.source ? { source: item.source } : {}), ...(item.line !== undefined ? { line: item.line } : {}), state });
  }
  // Lines that were read but aren't in the result: duplicates and unchanged ones aren't "left out", they're already there.
  const leftOut = parsed.redirects.length - (final as Item[]).filter((item) => item.imported).length - unchanged - duplicates.length;
  const blocking = resolutions.loops === "refuse" ? loops.length : 0;
  const result = final.map(({ line: _line, imported: _imported, ...redirect }) => redirect as Redirect);

  return {
    result,
    review: {
      format: parsed.format,
      formatLabel: parsed.formatLabel,
      understood: parsed.redirects.length,
      rejected: parsed.rejected,
      ignored: parsed.ignored,
      unknownHosts: parsed.unknownHosts,
      preview,
      counts: { add: addCount, change, same: unchanged, leftOut: Math.max(0, leftOut) + parsed.rejected.length, total: result.length },
      problems: problems.sort((a, b) => rank(a) - rank(b)),
      resolutions,
      blocking,
      mode: options.mode,
    },
  };
}

function rank(problem: ImportProblem): number {
  return problem.severity === "error" ? 0 : problem.severity === "warning" ? 1 : 2;
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>;
}

/** Issues the list has, for showing in the list (not the review). */
export function listIssues(list: Redirect[], routes: SiteRoutes, host: RedirectHostId | null): RedirectIssue[] {
  return checkRedirects(list, { routes, host });
}
