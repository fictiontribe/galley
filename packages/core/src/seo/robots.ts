/**
 * robots.txt: parsing and matching per RFC 9309 (groups by user agent, the
 * longest matching rule wins, Allow wins a tie, `*` and `$` in paths), the
 * documented AI crawlers and what each provider says its crawler is for, and
 * a surgical edit that changes only a marked block of the file.
 *
 * Honouring robots.txt is voluntary on the crawler's side; the reports say
 * so, and quote each provider's own caveats.
 */
import { speak } from "../messages/language";
import { englishOf, say, type Said } from "../messages/said";
import { sourceRef, type SourceId } from "./sources";
import { clauses } from "./words";
import type { CrawlerChoice, CrawlerInfo, CrawlerStatus } from "./types";

export interface RobotsGroup {
  agents: string[];
  rules: Array<{ allow: boolean; path: string }>;
  /** Line numbers (0-based) the group spans, for refusing edits that would collide. */
  lines: [number, number];
}

export interface RobotsFile {
  groups: RobotsGroup[];
  sitemaps: string[];
}

export function parseRobots(text: string): RobotsFile {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  let current: RobotsGroup | null = null;
  let lastWasAgent = false;

  text.split(/\r?\n/).forEach((line, index) => {
    const clean = line.replace(/#.*$/, "").trim();
    const colon = clean.indexOf(":");

    if (colon === -1) return;
    const key = clean.slice(0, colon).trim().toLowerCase();
    const value = clean.slice(colon + 1).trim();

    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [], lines: [index, index] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      current.lines[1] = index;
      lastWasAgent = true;
      return;
    }
    if (key === "sitemap") {
      if (value) sitemaps.push(value);
      return;
    }
    lastWasAgent = false;
    if ((key === "allow" || key === "disallow") && current) {
      // An empty Disallow allows everything; it adds no rule.
      if (value !== "") current.rules.push({ allow: key === "allow", path: value });
      current.lines[1] = index;
    }
  });
  return { groups, sitemaps };
}

function ruleMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const source = body
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");

  return new RegExp(`^${source}${anchored ? "$" : ""}`).test(path);
}

/** The groups that apply to a token: those naming it, else the `*` group(s). */
export function groupsFor(file: RobotsFile, token: string): { groups: RobotsGroup[]; by: "rule" | "wildcard" | "default" } {
  const wanted = token.toLowerCase();
  const named = file.groups.filter((group) => group.agents.includes(wanted));

  if (named.length) return { groups: named, by: "rule" };
  const wildcard = file.groups.filter((group) => group.agents.includes("*"));

  return wildcard.length ? { groups: wildcard, by: "wildcard" } : { groups: [], by: "default" };
}

export function isAllowed(file: RobotsFile, token: string, path: string): { allowed: boolean; by: "rule" | "wildcard" | "default" } {
  const { groups, by } = groupsFor(file, token);
  let best: { allow: boolean; length: number } | null = null;

  for (const group of groups) {
    for (const rule of group.rules) {
      if (!ruleMatches(rule.path, path)) continue;
      const length = rule.path.length;

      if (!best || length > best.length || (length === best.length && rule.allow)) best = { allow: rule.allow, length };
    }
  }
  return { allowed: best ? best.allow : true, by };
}

// ─────────────────────────────────────────────── the crawlers

/**
 * What each provider documents, in its own terms. Tokens are matched
 * case-insensitively. The site kit carries the same catalogue
 * (packages/astro/src/visibility/crawlers.js, exported as `aiCrawlers`) for
 * the robots.txt it writes; the app can't import the kit at runtime, so the
 * words are mirrored here and test/seo/kit.test.ts fails when they drift.
 */
interface CrawlerSpec {
  token: string;
  vendor: string;
  label: Said;
  purpose: CrawlerInfo["purpose"];
  crawls: boolean;
  what: Said;
  ifBlocked: Said;
  caveat?: Said;
  source: SourceId;
}

const CRAWLER_SPECS: CrawlerSpec[] = [
  {
    token: "OAI-SearchBot",
    vendor: "OpenAI",
    // i18n: Search & AI, the name of an AI crawler or control, as the AI crawler list and its sentences show it (OpenAI's robots.txt token OAI-SearchBot). A noun phrase: it is the subject of “… is allowed” and “… is blocked”. Product names (ChatGPT, Claude, Gemini…) stay as they are.
    label: say({ id: "d3nczxjr", defaultMessage: "ChatGPT's search crawler" }),
    purpose: "search",
    crawls: true,
    // i18n: Search & AI, under an AI crawler's name (OAI-SearchBot): what it does, as OpenAI documents it.
    what: say({ id: "ehfp9gg7", defaultMessage: "Finds pages to show and link in ChatGPT's search answers." }),
    // i18n: Search & AI, beside an AI crawler (OAI-SearchBot): what blocking it does, as OpenAI documents it.
    ifBlocked: say({ id: "do2p9tui", defaultMessage: "OpenAI says the site isn't shown in ChatGPT search answers (it may still appear as a plain link)." }),
    source: "openaiBots",
  },
  {
    token: "GPTBot",
    vendor: "OpenAI",
    // i18n: Search & AI, the name of an AI crawler or control, as the AI crawler list and its sentences show it (OpenAI's robots.txt token GPTBot). A noun phrase: it is the subject of “… is allowed” and “… is blocked”. Product names (ChatGPT, Claude, Gemini…) stay as they are.
    label: say({ id: "lfct5eou", defaultMessage: "OpenAI's training crawler" }),
    purpose: "training",
    crawls: true,
    // i18n: Search & AI, under an AI crawler's name (GPTBot): what it does, as OpenAI documents it.
    what: say({ id: "m1aw849t", defaultMessage: "Collects pages that may be used to train OpenAI's models." }),
    // i18n: Search & AI, beside an AI crawler (GPTBot): what blocking it does, as OpenAI documents it.
    ifBlocked: say({ id: "nvl6bhbi", defaultMessage: "OpenAI says the site's content shouldn't be used to train its models." }),
    source: "openaiBots",
  },
  {
    token: "ChatGPT-User",
    vendor: "OpenAI",
    // i18n: Search & AI, the name of an AI crawler or control, as the AI crawler list and its sentences show it (OpenAI's robots.txt token ChatGPT-User). A noun phrase: it is the subject of “… is allowed” and “… is blocked”. Product names (ChatGPT, Claude, Gemini…) stay as they are.
    label: say({ id: "s4akufo0", defaultMessage: "ChatGPT fetching a page for someone" }),
    purpose: "user",
    crawls: true,
    // i18n: Search & AI, under an AI crawler's name (ChatGPT-User): what it does, as OpenAI documents it.
    what: say({ id: "vmxf021o", defaultMessage: "Visits a page when a person asks ChatGPT something that needs it." }),
    // i18n: Search & AI, beside an AI crawler (ChatGPT-User): what blocking it does, as OpenAI documents it.
    ifBlocked: say({ id: "tb1f7yb7", defaultMessage: "ChatGPT may not open the page for the person who asked." }),
    // i18n: Search & AI, under an AI crawler (ChatGPT-User): a caveat OpenAI itself states.
    caveat: say({ id: "y2h37lfj", defaultMessage: "OpenAI says robots rules may not apply, because a person started the visit." }),
    source: "openaiBots",
  },
  {
    token: "Claude-SearchBot",
    vendor: "Anthropic",
    // i18n: Search & AI, the name of an AI crawler or control, as the AI crawler list and its sentences show it (Anthropic's robots.txt token Claude-SearchBot). A noun phrase: it is the subject of “… is allowed” and “… is blocked”. Product names (ChatGPT, Claude, Gemini…) stay as they are.
    label: say({ id: "s39aamkx", defaultMessage: "Claude's search crawler" }),
    purpose: "search",
    crawls: true,
    // i18n: Search & AI, under an AI crawler's name (Claude-SearchBot): what it does, as Anthropic documents it.
    what: say({ id: "x15hitth", defaultMessage: "Reads pages to improve the search results Claude gives." }),
    // i18n: Search & AI, beside an AI crawler (Claude-SearchBot): what blocking it does, as Anthropic documents it.
    ifBlocked: say({ id: "ihjdl761", defaultMessage: "Anthropic says the site isn't indexed for Claude's search, which may reduce its visibility there." }),
    source: "anthropicBots",
  },
  {
    token: "ClaudeBot",
    vendor: "Anthropic",
    // i18n: Search & AI, the name of an AI crawler or control, as the AI crawler list and its sentences show it (Anthropic's robots.txt token ClaudeBot). A noun phrase: it is the subject of “… is allowed” and “… is blocked”. Product names (ChatGPT, Claude, Gemini…) stay as they are.
    label: say({ id: "os254hxq", defaultMessage: "Anthropic's training crawler" }),
    purpose: "training",
    crawls: true,
    // i18n: Search & AI, under an AI crawler's name (ClaudeBot): what it does, as Anthropic documents it.
    what: say({ id: "njtup3e1", defaultMessage: "Collects pages that may be used to train Anthropic's models." }),
    // i18n: Search & AI, beside an AI crawler (ClaudeBot): what blocking it does, as Anthropic documents it.
    ifBlocked: say({ id: "cju230s8", defaultMessage: "Anthropic says the site's future pages are left out of its training data." }),
    source: "anthropicBots",
  },
  {
    token: "Claude-User",
    vendor: "Anthropic",
    // i18n: Search & AI, the name of an AI crawler or control, as the AI crawler list and its sentences show it (Anthropic's robots.txt token Claude-User). A noun phrase: it is the subject of “… is allowed” and “… is blocked”. Product names (ChatGPT, Claude, Gemini…) stay as they are.
    label: say({ id: "uyxt2dlj", defaultMessage: "Claude fetching a page for someone" }),
    purpose: "user",
    crawls: true,
    // i18n: Search & AI, under an AI crawler's name (Claude-User): what it does, as Anthropic documents it.
    what: say({ id: "xbhpay0b", defaultMessage: "Visits a page when a person asks Claude something that needs it." }),
    // i18n: Search & AI, beside an AI crawler (Claude-User): what blocking it does, as Anthropic documents it.
    ifBlocked: say({ id: "lkvbrmcx", defaultMessage: "Claude can't open the page for the person who asked." }),
    source: "anthropicBots",
  },
  {
    token: "PerplexityBot",
    vendor: "Perplexity",
    // i18n: Search & AI, the name of an AI crawler or control, as the AI crawler list and its sentences show it (Perplexity's robots.txt token PerplexityBot). A noun phrase: it is the subject of “… is allowed” and “… is blocked”. Product names (ChatGPT, Claude, Gemini…) stay as they are.
    label: say({ id: "ca9vljnt", defaultMessage: "Perplexity's search crawler" }),
    purpose: "search",
    crawls: true,
    // i18n: Search & AI, under an AI crawler's name (PerplexityBot): what it does, as Perplexity documents it.
    what: say({ id: "s56ubjq3", defaultMessage: "Finds pages to show and link in Perplexity's answers. Perplexity says it isn't used to train models." }),
    // i18n: Search & AI, beside an AI crawler (PerplexityBot): what blocking it does, as Perplexity documents it.
    ifBlocked: say({ id: "zzquv0o9", defaultMessage: "The site isn't surfaced in Perplexity's search results." }),
    source: "perplexityBots",
  },
  {
    token: "Perplexity-User",
    vendor: "Perplexity",
    // i18n: Search & AI, the name of an AI crawler or control, as the AI crawler list and its sentences show it (Perplexity's robots.txt token Perplexity-User). A noun phrase: it is the subject of “… is allowed” and “… is blocked”. Product names (ChatGPT, Claude, Gemini…) stay as they are.
    label: say({ id: "uyw3iovk", defaultMessage: "Perplexity fetching a page for someone" }),
    purpose: "user",
    crawls: true,
    // i18n: Search & AI, under an AI crawler's name (Perplexity-User): what it does, as Perplexity documents it.
    what: say({ id: "xeqg0o0c", defaultMessage: "Visits a page when a person asks Perplexity something that needs it." }),
    // i18n: Search & AI, beside an AI crawler (Perplexity-User): what blocking it does, as Perplexity documents it.
    ifBlocked: say({ id: "f21n9clt", defaultMessage: "Usually nothing: Perplexity says this fetcher generally ignores robots.txt." }),
    // i18n: Search & AI, under an AI crawler (Perplexity-User): a caveat Perplexity itself states.
    caveat: say({ id: "f1z1nvfj", defaultMessage: "Perplexity says it generally ignores robots.txt, because a person started the visit." }),
    source: "perplexityBots",
  },
  {
    token: "Google-Extended",
    vendor: "Google",
    // i18n: Search & AI, the name of an AI crawler or control, as the AI crawler list and its sentences show it (Google's robots.txt token Google-Extended). A noun phrase: it is the subject of “… is allowed” and “… is blocked”. Product names (ChatGPT, Claude, Gemini…) stay as they are.
    label: say({ id: "wh6iqq9k", defaultMessage: "Google's Gemini training control" }),
    purpose: "training",
    crawls: false,
    // i18n: Search & AI, under an AI crawler's name (Google-Extended): what it does, as Google documents it.
    what: say({ id: "xeq1wkj8", defaultMessage: "Not a crawler: a setting Google reads to decide whether pages it crawls may train Gemini models and ground Gemini answers." }),
    // i18n: Search & AI, beside an AI crawler (Google-Extended): what blocking it does, as Google documents it.
    ifBlocked: say({ id: "y7m02ru8", defaultMessage: "Google says it doesn't affect inclusion or ranking in Google Search. AI Overviews and AI Mode are part of Search and follow Googlebot." }),
    source: "googleCrawlers",
  },
  {
    token: "Applebot-Extended",
    vendor: "Apple",
    // i18n: Search & AI, the name of an AI crawler or control, as the AI crawler list and its sentences show it (Apple's robots.txt token Applebot-Extended). A noun phrase: it is the subject of “… is allowed” and “… is blocked”. Product names (ChatGPT, Claude, Gemini…) stay as they are.
    label: say({ id: "x83pu138", defaultMessage: "Apple's AI training control" }),
    purpose: "training",
    crawls: false,
    // i18n: Search & AI, under an AI crawler's name (Applebot-Extended): what it does, as Apple documents it.
    what: say({ id: "s3xe1ahe", defaultMessage: "Not a crawler: a setting Apple reads to decide whether pages Applebot crawled may train its foundation models." }),
    // i18n: Search & AI, beside an AI crawler (Applebot-Extended): what blocking it does, as Apple documents it.
    ifBlocked: say({ id: "nci4thjh", defaultMessage: "Apple says the pages can still appear in Spotlight, Siri and Safari search, and ranking isn't affected." }),
    source: "appleBots",
  },
  {
    token: "CCBot",
    vendor: "Common Crawl",
    // i18n: Search & AI, the name of an AI crawler or control, as the AI crawler list and its sentences show it (Common Crawl's robots.txt token CCBot). A noun phrase: it is the subject of “… is allowed” and “… is blocked”. Product names (ChatGPT, Claude, Gemini…) stay as they are.
    label: say({ id: "qxqgskcc", defaultMessage: "Common Crawl's crawler" }),
    purpose: "dataset",
    crawls: true,
    // i18n: Search & AI, under an AI crawler's name (CCBot): what it does, as Common Crawl documents it.
    what: say({ id: "qmnatiwi", defaultMessage: "Builds an open archive of the web that anyone can download — widely used as AI training data by others." }),
    // i18n: Search & AI, beside an AI crawler (CCBot): what blocking it does, as Common Crawl documents it.
    ifBlocked: say({ id: "abwudqb7", defaultMessage: "New crawls leave the site out of the archive; copies already published stay." }),
    source: "ccbot",
  },
];

/** A crawler's words, each put by `put` (English for the kit's catalogue, the person's language for a report). */
function crawlerInfo(spec: CrawlerSpec, put: (said: Said) => string): CrawlerInfo {
  return {
    token: spec.token,
    vendor: spec.vendor,
    label: put(spec.label),
    purpose: spec.purpose,
    crawls: spec.crawls,
    what: put(spec.what),
    ifBlocked: put(spec.ifBlocked),
    ...(spec.caveat ? { caveat: put(spec.caveat) } : {}),
    source: sourceRef(spec.source, put),
  };
}

/** The catalogue in English, as the site kit says it. */
export const CRAWLERS: CrawlerInfo[] = CRAWLER_SPECS.map((spec) => crawlerInfo(spec, englishOf));

/** The catalogue in the language of the work in progress, for a report a person reads. */
function saidCrawlers(): CrawlerInfo[] {
  return CRAWLER_SPECS.map((spec) => crawlerInfo(spec, speak));
}

/** Search engines, for context in the same report (not AI-specific, not part of the policy controls). */
export const SEARCH_ENGINES = ["Googlebot", "Bingbot", "Applebot"];

/**
 * One plain sentence about a policy in the kit's own words ("Blocks AI
 * training (GPTBot, CCBot); allows AI search (OAI-SearchBot)."). Mirrors the
 * kit's describePolicy(); the drift test compares the two.
 */
export function describePolicy(choices: Record<string, CrawlerChoice>): string {
  const groups = new Map<string, string[]>();

  for (const [token, choice] of Object.entries(choices)) {
    const crawler = CRAWLERS.find((c) => c.token.toLowerCase() === token.toLowerCase());
    const purpose = crawler?.purpose ?? "other";
    const key = `${choice} ${purpose === "dataset" ? "training" : purpose}`;

    groups.set(key, [...(groups.get(key) ?? []), crawler?.token ?? token]);
  }
  const words: Record<string, string> = { training: "AI training", search: "AI search", user: "fetches for a person", other: "other crawlers" };
  const parts = [...groups.entries()]
    .sort(([a], [b]) => (a.startsWith("block") === b.startsWith("block") ? a.localeCompare(b) : a.startsWith("block") ? -1 : 1))
    .map(([key, tokens]) => {
      const [choice = "", kind = ""] = key.split(" ");

      return `${choice === "block" ? "blocks" : "allows"} ${words[kind] ?? kind} (${tokens.join(", ")})`;
    });

  if (parts.length === 0) return "No AI crawler is named, so every crawler follows the site-wide rules.";
  const sentence = parts.join("; ");

  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;
}

/** Statuses straight from the kit's data file: what it will write into robots.txt. */
export function kitCrawlerStatus(choices: Record<string, CrawlerChoice>, siteBlocked: boolean): CrawlerStatus[] {
  return saidCrawlers().map((crawler) => {
    const choice = Object.entries(choices).find(([token]) => token.toLowerCase() === crawler.token.toLowerCase())?.[1];

    return { ...crawler, allowed: choice ? choice === "allow" && !siteBlocked : !siteBlocked, decidedBy: choice ? "rule" : "wildcard" };
  });
}

export function crawlerStatus(file: RobotsFile | null): CrawlerStatus[] {
  return saidCrawlers().map((crawler) => {
    if (!file) return { ...crawler, allowed: true, decidedBy: "default" as const };
    const result = isAllowed(file, crawler.token, "/");

    return { ...crawler, allowed: result.allowed, decidedBy: result.by };
  });
}

/** A company's crawlers' states in one line; `statuses` has at least one. */
function vendorLine(vendor: string, statuses: CrawlerStatus[]): string {
  const states = statuses.map((status) =>
    // i18n: Search & AI, one crawler's state in a line of the AI crawler summary. {label} is the crawler's name, such as “ChatGPT's search crawler”.
    say({ id: "fe6hcv7e", defaultMessage: "{state, select, allowed {{label} is allowed} other {{label} is blocked}}" }, { state: status.allowed ? "allowed" : "blocked", label: status.label }),
  );
  // i18n: Search & AI, one line of the AI crawler summary per company. {vendor} is the company's name, such as OpenAI; {states} is its crawlers' states, such as “ChatGPT's search crawler is allowed; OpenAI's training crawler is blocked”.
  return speak(say({ id: "j9a6kfw7", defaultMessage: "{vendor}: {states}." }, { vendor, states: clauses(states) }));
}

/** One plain line per vendor: "OpenAI: ChatGPT's search crawler is allowed; OpenAI's training crawler is blocked; …". */
export function summarizeCrawlers(statuses: CrawlerStatus[]): string[] {
  const vendors = [...new Set(statuses.map((status) => status.vendor))];

  return vendors.map((vendor) => vendorLine(vendor, statuses.filter((status) => status.vendor === vendor)));
}

// ─────────────────────────────────────────────── changing the policy

export const POLICY_START = "# --- AI crawlers: start (edited from the site's Search & AI settings) ---";
export const POLICY_END = "# --- AI crawlers: end ---";

export type PolicyPlan = { ok: true; text: string; changed: boolean } | { ok: false; reason: Said };

/** A policy that can't be written, and why. */
const refused = (reason: Said): PolicyPlan => ({ ok: false, reason });

/**
 * The robots.txt text with the AI-crawler choices applied. Only the marked
 * block is written (added at the end the first time); every other byte of
 * the file stays as it was. A token that already has its own group outside
 * the block is refused rather than overridden: someone wrote that rule on
 * purpose, and the two would disagree.
 */
export function planRobotsPolicy(text: string, choices: Record<string, CrawlerChoice>): PolicyPlan {
  const known = new Map(CRAWLERS.map((crawler) => [crawler.token.toLowerCase(), crawler.token]));
  const start = text.indexOf(POLICY_START);
  const endMarker = start === -1 ? -1 : text.indexOf(POLICY_END, start);

  if (start !== -1 && endMarker === -1) return { ok: false, reason: say({ id: "d4j56r1i", defaultMessage: "robots.txt has the start of the AI crawler section but not its end, so it can't be changed safely. Fix the file by hand." }) };
  const blockEnd = endMarker === -1 ? -1 : endMarker + POLICY_END.length;
  const outside = start === -1 ? text : `${text.slice(0, start)}${text.slice(blockEnd)}`;
  const outsideFile = parseRobots(outside);
  const previous = start === -1 ? new Map<string, CrawlerChoice>() : currentChoices(text.slice(start, blockEnd));
  const lines: string[] = [];

  for (const crawler of CRAWLERS) {
    const choice = choices[crawler.token] ?? previous.get(crawler.token.toLowerCase());

    if (!choice) continue;
    const own = outsideFile.groups.some((group) => group.agents.includes(crawler.token.toLowerCase()));
    const fallsTo = isAllowed(outsideFile, crawler.token, "/").allowed;

    if (own) {
      if (choices[crawler.token] && fallsTo !== (choice === "allow")) {
        // i18n: {crawler} is a crawler's name, such as GPTBot.
        return refused(say({ id: "sdu91aeh", defaultMessage: "robots.txt already has its own rules for {crawler}. Change them there, so the file doesn't say two different things." }, { crawler: crawler.token }));
      }
      continue;
    }
    // Only write a group when it changes the outcome: "allow" under a
    // permissive * group needs no line at all.
    if (choice === "allow" && fallsTo) continue;
    lines.push(`User-agent: ${crawler.token}`, choice === "allow" ? "Allow: /" : "Disallow: /", "");
  }
  for (const token of Object.keys(choices)) {
    // i18n: {crawler} is a crawler's name, such as GPTBot.
    if (!known.has(token.toLowerCase())) return refused(say({ id: "mxamakkc", defaultMessage: "{crawler} isn't one of the crawlers this setting covers." }, { crawler: token }));
  }
  const block = lines.length ? `${POLICY_START}\n${lines.join("\n")}${POLICY_END}` : "";
  let next: string;

  if (start === -1) {
    if (!block) return { ok: true, text, changed: false };
    next = `${text}${text === "" || text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n"}${block}\n`;
  } else {
    next = block ? `${text.slice(0, start)}${block}${text.slice(blockEnd)}` : `${text.slice(0, start).replace(/\n+$/, "\n")}${text.slice(blockEnd).replace(/^\n+/, "")}`;
  }
  return { ok: true, text: next, changed: next !== text };
}

function currentChoices(block: string): Map<string, CrawlerChoice> {
  const out = new Map<string, CrawlerChoice>();

  for (const group of parseRobots(block).groups) {
    const blocked = group.rules.some((rule) => !rule.allow && rule.path === "/");

    for (const agent of group.agents) out.set(agent, blocked ? "block" : "allow");
  }
  return out;
}
