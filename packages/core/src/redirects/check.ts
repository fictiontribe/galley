/**
 * Every way a list of redirects goes wrong, found before a visitor finds it:
 * duplicates and conflicts, redirects to themselves, chains (a → b → c) and
 * loops (a → b → a), old addresses that are still live pages, new addresses
 * that lead nowhere, query strings hosts disagree about, and the chosen
 * host's limits. Pure: the site's pages come in as `SiteRoutes`.
 */
import { speak } from "../messages/language";
import { say, type Said } from "../messages/said";
import { HOST_INFO } from "./info";
import { createMatcher } from "./match";
import { isAbsoluteUrl, isWildcard, lookupKey, pathOnly, queryOf, wildcardPrefix } from "./path";
import { hiddenPages, type SiteRoutes } from "./routes";
import type { Redirect, RedirectHostId, RedirectHostLimits, RedirectIssue, RedirectIssueCode, RedirectUsage } from "./types";
import { listed } from "./words";

export interface CheckContext {
  routes: SiteRoutes;
  host: RedirectHostId | null;
  /** Only these checks (the import review asks for one kind at a time). Default: all. */
  only?: RedirectIssueCode[];
}

/** What the chosen host can take: exact and wildcard counts, and what it leaves out. */
export function hostUsage(list: Redirect[], host: RedirectHostId | null): RedirectUsage {
  const leftOut: RedirectUsage["leftOut"] = [];
  let exact = 0;
  let dynamic = 0;

  for (const redirect of list) {
    if (host === "cloudflare" && queryOf(redirect.from)) {
      leftOut.push({
        from: redirect.from,
        // i18n: Redirects: why a redirect can't go in Cloudflare's _redirects file, after “3 can't go in Cloudflare's file:”. The query string is the part after “?”.
        reason: speak(say({ id: "s6numlnh", defaultMessage: "Cloudflare can't match an old address by its query string." })),
      });
      continue;
    }
    if (isWildcard(redirect.from) || redirect.to.includes(":splat")) dynamic += 1;
    else exact += 1;
  }
  const limits = host ? HOST_INFO[host].limits : null;
  const over = Boolean(limits && ((limits.static !== null && exact > limits.static) || (limits.dynamic !== null && dynamic > limits.dynamic) || (limits.total !== null && exact + dynamic > limits.total)));

  return { static: exact, dynamic, total: exact + dynamic, leftOut, over };
}

export function checkRedirects(list: Redirect[], ctx: CheckContext): RedirectIssue[] {
  const all: RedirectIssue[] = [];
  const only = ctx.only ? new Set(ctx.only) : null;
  const want = (...codes: RedirectIssueCode[]) => !only || codes.some((code) => only.has(code));
  const issues = { push: (issue: RedirectIssue) => (!only || only.has(issue.code) ? all.push(issue) : 0) };
  const byFrom = new Map<string, number[]>();
  const byLower = new Map<string, Set<string>>();

  list.forEach((redirect, index) => {
    const indices = byFrom.get(redirect.from);

    if (indices) indices.push(index);
    else byFrom.set(redirect.from, [index]);
    const lower = redirect.from.toLowerCase();
    const twins = byLower.get(lower);

    if (twins) twins.add(redirect.from);
    else byLower.set(lower, new Set([redirect.from]));
  });

  // Duplicates and conflicts: hosts use the first and silently ignore the rest.
  for (const [from, indices] of want("duplicate", "conflict") ? byFrom : []) {
    if (indices.length < 2) continue;
    const first = list[indices[0]!]!;
    const conflicting = indices.slice(1).filter((index) => list[index]!.to !== first.to);
    const same = indices.slice(1).filter((index) => list[index]!.to === first.to);

    if (same.length) {
      // i18n: Redirects: a problem with a redirect, shown on its row. {from} is its old address, a path; {count} how many times it is in the list (2 or more).
      const said = say({ id: "sx004eut", defaultMessage: "{from} is listed {count, plural, one {# time} other {# times}}. Only the first counts." }, { from, count: same.length + 1 });

      issues.push({ code: "duplicate", severity: "warning", indices: [indices[0]!, ...same], message: speak(said) });
    }
    if (conflicting.length) {
      // i18n: Redirects: a problem with a redirect, shown on its row. {from} is its old address, a path; {count} how many new addresses it has (2 or more); {to} the first of them.
      const said = say({ id: "a585ygn9", defaultMessage: "{from} is sent to {count, plural, one {# different place} other {# different places}}. Visitors only ever reach the first, {to}." }, { from, count: conflicting.length + 1, to: first.to });

      issues.push({ code: "conflict", severity: "error", indices: [indices[0]!, ...conflicting], message: speak(said) });
    }
  }
  for (const twins of want("case-twin") ? byLower.values() : []) {
    if (twins.size < 2) continue;
    const names = [...twins];
    const indices = names.map((name) => byFrom.get(name)![0]!);

    // i18n: Redirects: a note on redirects whose old addresses differ only in capital letters. {addresses} lists those addresses (paths), joined in your language's way (“/About and /about”).
    const said = say({ id: "lhbf8o4g", defaultMessage: "{addresses} differ only in capital letters. Most hosts treat them as different addresses, so both are kept." }, { addresses: listed(names, "and") });

    issues.push({ code: "case-twin", severity: "info", indices, message: speak(said) });
  }

  // Chains, loops and broken targets need to know where each address goes; the other checks don't.
  const matcher = want("self", "loop", "chain", "live-page", "broken-target") ? createMatcher(list, { slashInsensitive: ctx.host === "netlify" }) : createMatcher([]);
  const inLoop = new Set<number>();

  (want("splat-without-wildcard", "self", "loop", "chain", "live-page") ? list : []).forEach((redirect, index) => {
    const target = redirect.to;

    if (redirect.to.includes(":splat") && !isWildcard(redirect.from)) {
      // i18n: Redirects: a problem with a redirect, shown on its row. {to} is its new address and {from} its old one (paths); “*” is the wildcard that matches the rest of an address.
      const said = say({ id: "ug29jxmd", defaultMessage: "{to} uses what “*” matched, but {from} has no “*”." }, { to: redirect.to, from: redirect.from });

      issues.push({ code: "splat-without-wildcard", severity: "error", indices: [index], message: speak(said) });
    }
    if (!isAbsoluteUrl(target) && !isWildcard(redirect.from) && (lookupKey(redirect.from) === lookupKey(target) && queryOf(redirect.from) === queryOf(target))) {
      issues.push({
        code: "self",
        severity: "error",
        indices: [index],
        message: speak(
          redirect.from === target
            ? /* i18n: Redirects: a problem with a redirect, shown on its row. {from} is its old address, a path. */ say({ id: "gbfk4zxa", defaultMessage: "{from} redirects to itself." }, { from: redirect.from })
            : /* i18n: Redirects: a problem with a redirect, shown on its row. {from} is its old address and {to} its new one (paths). */ say(
                { id: "jfv13lm6", defaultMessage: "{from} and {to} are the same page apart from capitals or the trailing slash, so it sends visitors round in a circle on some hosts." },
                { from: redirect.from, to: target },
              ),
        ),
      });
      return;
    }
    // Chains and loops: only where the new address is a concrete page on this site.
    if (isAbsoluteUrl(target) || target.includes(":splat") || inLoop.has(index)) return;
    const route = matcher.follow(target);

    if (route.loop) {
      const members = [index, ...route.hops.map((hop) => hop.index)].filter((member, at, all) => all.indexOf(member) === at);

      for (const member of members) inLoop.add(member);
      // i18n: Redirects: a problem with redirects that lead back to where they started. {path} is the addresses a visitor goes through, joined by arrows (“/a/ → /b/ → /a/”).
      const said = say({ id: "pbzcbxxx", defaultMessage: "{path} goes round in a circle. Visitors would never arrive anywhere." }, { path: loopPath(redirect.from, target, route.hops).join(" → ") });

      issues.push({ code: "loop", severity: "error", indices: members, message: speak(said) });
      return;
    }
    if (route.hops.length > 0 && route.hops[0]!.index !== index) {
      issues.push({
        code: "chain",
        severity: "warning",
        indices: [index, ...route.hops.map((hop) => hop.index)],
        message: speak(
          // i18n: Redirects: a redirect that leads to another redirect. {path} is the addresses a visitor goes through, joined by arrows (“/a/ → /b/ → /c/”); {steps} how many redirects that takes (2 or more); {final} the address they end at.
          say(
            { id: "imaiogh7", defaultMessage: "{path} takes {steps, plural, one {# step} other {# steps}}. Pointing it straight at {final} is faster and keeps search rankings." },
            { path: [redirect.from, target, ...route.hops.map((hop) => hop.to)].join(" → "), steps: route.hops.length + 1, final: route.final },
          ),
        ),
        detail: route.final,
        suggestion: route.final,
      });
    }
  });

  (want("live-page", "broken-target", "from-query", "host-unsupported", "host-limit") ? list : []).forEach((redirect, index) => {
    // An old address that is still a page: the page becomes unreachable.
    const hidden = want("live-page") ? hiddenPages(ctx.routes, redirect.from) : [];

    if (hidden.length && !inLoop.has(index)) {
      issues.push(
        isWildcard(redirect.from)
          ? {
              code: "live-page",
              severity: "warning",
              indices: [index],
              detail: hidden[0]!.title,
              message: speak(
                // i18n: Redirects: a problem with a redirect for everything under a path. {path} is that path; {count} how many of the site's pages it hides; {title} one of those pages' title.
                say({ id: "stkeybf3", defaultMessage: "Everything under {path} is redirected, which hides {count, plural, one {# live page} other {# live pages}} there, like “{title}”." }, { path: wildcardPrefix(redirect.from), count: hidden.length, title: hidden[0]!.title }),
              ),
            }
          : {
              code: "live-page",
              severity: "warning",
              indices: [index],
              detail: hidden[0]!.title,
              // i18n: Redirects: a problem with a redirect whose old address is still one of the site's pages. {from} is that address; {title} the page's title.
              message: speak(say({ id: "lia3y0b9", defaultMessage: "{from} is the live page “{title}”. Visitors would never see it again." }, { from: redirect.from, title: hidden[0]!.title })),
            }
      );
    }
    const target = redirect.to;

    if (want("broken-target") && !isAbsoluteUrl(target) && !target.includes(":splat")) {
      const page = ctx.routes.page(target);
      const redirected = matcher.match(target);

      if (page && pathOnly(target) !== page.url && !redirected) {
        // i18n: Redirects: a problem with a redirect's new address. {to} is that address; {url} the page's own address, written the way the site writes it.
        const said = say({ id: "x70fw245", defaultMessage: "{to} is written differently from the page's own address, {url}. Hosts that tell capitals or the trailing slash apart would show a missing page." }, { to: target, url: page.url });

        issues.push({ code: "broken-target", severity: "warning", indices: [index], detail: page.title, suggestion: page.url + queryOf(target), message: speak(said) });
      } else if (!page && !redirected && !ctx.routes.exists(target)) {
        // i18n: Redirects: a problem with a redirect's new address. {to} is that address, a path on the site.
        const said = say({ id: "vwumogu1", defaultMessage: "Nothing on this site is at {to}, so visitors would land on a missing page." }, { to: target });

        issues.push({ code: "broken-target", severity: "warning", indices: [index], message: speak(said) });
      }
    }
    if (queryOf(redirect.from)) {
      /* i18n: Redirects: a note on a redirect whose old address has a query string (the part after “?”), by the site's host:
         Cloudflare, Netlify, Vercel, or another or none chosen yet. {from} is the old address. */
      const said = say(
        {
          id: "g5dexuye",
          defaultMessage:
            "{host, select, cloudflare {{from} has a query string. Cloudflare can't match old addresses by query, so it's left out of Cloudflare's file.} netlify {{from} has a query string. Netlify matches it only when a visitor's query is exactly this.} vercel {{from} has a query string. Vercel matches it with a query condition.} other {{from} has a query string. Hosts differ on whether they can match one.}}",
        },
        { host: ctx.host ?? "none", from: redirect.from },
      );

      issues.push({ code: "from-query", severity: ctx.host === "cloudflare" ? "warning" : "info", indices: [index], message: speak(said) });
    }
    if (ctx.host === "netlify" && (redirect.status === 307 || redirect.status === 308)) {
      // i18n: Redirects: a note on a redirect Netlify can't take as it is. {status} is its status code (307 or 308); {written} the code written for Netlify instead (302 or 301).
      const said = say({ id: "m0nzh5ss", defaultMessage: "Netlify's docs offer 301 and 302 only, so this {status} is written as {written} for Netlify." }, { status: redirect.status, written: redirect.status === 308 ? 301 : 302 });

      issues.push({ code: "host-unsupported", severity: "warning", indices: [index], message: speak(said) });
    }
    const limit = ctx.host ? HOST_INFO[ctx.host].limits.lineLength : null;

    if (limit !== null && redirect.from.length + redirect.to.length + 5 > limit) {
      // i18n: Redirects: a problem with a redirect too long for the host. {limit} is the host's limit in characters; {host} the host's name (Cloudflare, Vercel).
      const said = say({ id: "mxjd9adg", defaultMessage: "This redirect is longer than the {limit, plural, one {# character} other {# characters}} {host} allows for one." }, { limit, host: HOST_INFO[ctx.host!].name });

      issues.push({ code: "host-limit", severity: "error", indices: [index], message: speak(said) });
    }
  });

  // Order: a wildcard written before the exact addresses it covers would hide them on every host. Files are written specific-first, so this only reports.
  (want("shadowed") ? list : []).forEach((redirect, index) => {
    if (!isWildcard(redirect.from)) return;
    const prefix = wildcardPrefix(redirect.from);
    const hidden: number[] = [];

    for (let later = index + 1; later < list.length && hidden.length < 50; later += 1) {
      const other = list[later]!.from;

      if (other !== redirect.from && other.startsWith(prefix)) hidden.push(later);
    }
    if (hidden.length) {
      // i18n: Redirects: a note on a redirect for everything under a path, listed before exact addresses under that path. {from} is the wildcard address (“/blog/*”); {count} how many addresses it covers.
      const said = say({ id: "qop6wvnj", defaultMessage: "{from} comes before {count, plural, one {# address} other {# addresses}} it covers. They're written ahead of it in the host's file, so each still works." }, { from: redirect.from, count: hidden.length });

      issues.push({ code: "shadowed", severity: "info", indices: [index, ...hidden], message: speak(said) });
    }
  });

  if (ctx.host && want("host-limit")) {
    const usage = hostUsage(list, ctx.host);
    const info = HOST_INFO[ctx.host];
    const { limits } = info;

    if (usage.over) {
      const fewer = overLimits(info.name, usage, limits);

      issues.push({
        code: "host-limit",
        severity: "error",
        indices: [],
        message: speak(
          ctx.host === "cloudflare"
            ? /* i18n: Redirects: after the sentence saying the list is longer than Cloudflare's _redirects file takes. {fewer} is that sentence. Bulk Redirects on Cloudflare take many more. */ say(
                { id: "zq6yix32", defaultMessage: "{fewer} Set them on Cloudflare instead, which takes many more." },
                { fewer },
              )
            : fewer,
        ),
      });
    }
    if (ctx.host === "netlify" && list.length >= 10_000) {
      // i18n: Redirects: a note on a list of 10,000 redirects or more, for a site on Netlify. {count} is that number.
      const said = say({ id: "btp1tr2q", defaultMessage: "Netlify suggests wildcards for lists of {count, number} or more, and a deploy can fail when its redirects are too large." }, { count: 10_000 });

      issues.push({ code: "host-limit", severity: "info", indices: [], message: speak(said) });
    }
  }
  return all;
}

/** The list is longer than the host's file takes: what it has, against each limit it is over. {host} is a host's name. */
function overLimits(host: string, usage: RedirectUsage, limits: RedirectHostLimits): Said {
  const exact = limits.static !== null && usage.static > limits.static ? { exact: usage.static, exactLimit: limits.static } : null;
  const wildcards = limits.dynamic !== null && usage.dynamic > limits.dynamic ? { wildcards: usage.dynamic, wildcardLimit: limits.dynamic } : null;

  if (exact && wildcards) {
    // i18n: Redirects: the list is longer than the host's file takes. {host} is the host's name (Cloudflare); {exact} and {wildcards} count the list's exact and wildcard redirects; {exactLimit} and {wildcardLimit} the host's limits.
    return say(
      { id: "xwg8bpjs", defaultMessage: "{host}'s file takes fewer: this list has {exact, plural, one {# exact address} other {# exact addresses}} (the limit is {exactLimit, number}) and {wildcards, plural, one {# wildcard} other {# wildcards}} (the limit is {wildcardLimit, number})." },
      { host, ...exact, ...wildcards },
    );
  }
  if (exact) {
    // i18n: Redirects: the list is longer than the host's file takes. {host} is the host's name (Cloudflare); {exact} counts the list's exact redirects; {exactLimit} is the host's limit.
    return say({ id: "qycxf184", defaultMessage: "{host}'s file takes fewer: this list has {exact, plural, one {# exact address} other {# exact addresses}} (the limit is {exactLimit, number})." }, { host, ...exact });
  }
  if (wildcards) {
    // i18n: Redirects: the list is longer than the host's file takes. {host} is the host's name (Cloudflare); {wildcards} counts the list's wildcard redirects; {wildcardLimit} is the host's limit.
    return say({ id: "cftt7i98", defaultMessage: "{host}'s file takes fewer: this list has {wildcards, plural, one {# wildcard} other {# wildcards}} (the limit is {wildcardLimit, number})." }, { host, ...wildcards });
  }
  // Over, and not by exact or wildcard addresses: by the total, so the host states one.
  // i18n: Redirects: the list is longer than the host's file takes. {host} is the host's name (Vercel); {total} counts the list's redirects; {limit} is the host's limit.
  return say({ id: "jt7egeha", defaultMessage: "{host}'s file takes fewer: this list has {total, plural, one {# redirect} other {# redirects}} (the limit is {limit, number})." }, { host, total: usage.total, limit: limits.total! });
}

/**
 * The circle as a visitor walks it, from the redirect's old address back to
 * the first address seen again: /a/ → /b/ → /a/. `follow` starts from the new
 * address, so the old one and the new one lead the list.
 */
function loopPath(from: string, to: string, hops: ReadonlyArray<{ to: string }>): string[] {
  const path = [from, to];
  const seen = new Set([lookupKey(from), lookupKey(to)]);

  if (lookupKey(from) === lookupKey(to)) return path;
  for (const hop of hops) {
    path.push(hop.to);
    if (seen.has(lookupKey(hop.to))) break;
    seen.add(lookupKey(hop.to));
  }
  return path;
}
