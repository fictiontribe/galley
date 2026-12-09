/**
 * Words and small decisions the Search & AI screens share: how severity and
 * the kind of statement are named, what a batch button says, and which
 * findings a batch would act on. Copy follows brand/voice.md: "search
 * results", "AI assistants", "description shown in results".
 */
import type { AgentReadableReport, AgentView, CrawlerChoice, CrawlerPurpose, Finding, FindingKind, FindingSeverity, WriteKind } from "@galley/core/seo/types";
import type { Collection } from "@galley/core/types";
import { joinWords, nameOf } from "@/lib/format";
import { currentIntl, message } from "@/lib/intl";

/** A Badge tone (kept local so this file stays free of UI imports, for tests run without JSX). */
type SeverityTone = "danger" | "warning" | "info";

export const SEVERITY = {
  must: { label: /* i18n: Badge on a Search & AI finding: it must be fixed (the most serious). Keep it short. */ message({ id: "uxvphm6e", defaultMessage: "Must fix" }), tone: "danger" },
  should: { label: /* i18n: Badge on a Search & AI finding: it should be fixed. Keep it short. */ message({ id: "ytmv8awi", defaultMessage: "Should fix" }), tone: "warning" },
  idea: { label: /* i18n: Badge on a Search & AI finding that is only a suggestion, not a problem. Keep it short. */ message({ id: "hshw9vop", defaultMessage: "Idea" }), tone: "info" },
} as const satisfies Record<FindingSeverity, { label: unknown; tone: SeverityTone }>;

/** How many findings of a severity there are, as Search & AI counts them: "2 must fix", "1 idea". */
export const SEVERITY_COUNT = {
  // i18n: Search & AI: how many findings must be fixed, on a group's badge and in the tally sentence. {count} is a number (English keeps "must fix" for any number).
  must: message({ id: "gr8mz5il", defaultMessage: "{count, plural, other {# must fix}}" }),
  // i18n: Search & AI: how many findings should be fixed, on a group's badge and in the tally sentence. {count} is a number (English keeps "should fix" for any number).
  should: message({ id: "l0qhdnjn", defaultMessage: "{count, plural, other {# should fix}}" }),
  // i18n: Search & AI: how many suggestions (findings that aren't problems) there are, on a group's badge and in the tally sentence. {count} is a number.
  idea: message({ id: "kici1per", defaultMessage: "{count, plural, one {# idea} other {# ideas}}" }),
} as const satisfies Record<FindingSeverity, unknown>;

// i18n-ignore: a product name, the same in every language.
export const CLOUD_PRODUCT = "Galley Cloud";
// i18n-ignore: a company name, the same in every language.
export const GOOGLE = "Google";
// i18n-ignore: a product name, the same in every language.
export const CHATGPT = "ChatGPT";

/* i18n: Search & AI, where the assistant would write, when Galley Cloud has AI switched off for this site.
   {cloud} is “Galley Cloud” (a product name), a link when there is one. A workspace manager is a Galley
   Cloud workspace owner or admin. */
export const AI_OFF_LINE = message({ id: "ec56b2xt", defaultMessage: "AI is switched off for this site. A workspace manager can turn it on in {cloud}." });

/* i18n: Search & AI: a page with its place in search results, as in “/coats/ (#5)”, beside a search query. {page} is the
   page's path or title; {position} is its rank in the search results. Write the rank your language's way. */
export const PAGE_RANK = message({ id: "rvv8lm79", defaultMessage: "{page} (#{position, number})" });

/** Who says so: the source's publisher, as it writes its own name ("Google", "W3C"). */
export function sourceOwner(finding: Finding): string | null {
  return finding.source?.owner ?? null;
}

export function kindLabel(finding: Finding): string {
  const intl = currentIntl();
  const owner = sourceOwner(finding);
  const labels: Record<FindingKind, string> = {
    // i18n: Search & AI, after a finding's explanation: the finding was measured on the site itself.
    measurable: intl.formatMessage({ id: "g41qomk3", defaultMessage: "Measured" }),
    documented: owner
      ? /* i18n: Search & AI, after a finding's explanation, linking to the source: who documents the advice. {owner} is an organisation's name as it writes it, for example “Google” or “W3C”. */ intl.formatMessage({ id: "j4aa2e1f", defaultMessage: "Documented by {owner}" }, { owner })
      : /* i18n: Search & AI, after a finding's explanation: the advice is documented (by the search engine or AI provider). */ intl.formatMessage({ id: "j810kgzh", defaultMessage: "Documented" }),
    // i18n: Search & AI, after a finding's explanation: the finding is an opinion, not something measured or documented.
    judgement: intl.formatMessage({ id: "ydj091ar", defaultMessage: "A judgment, not proven" }),
  };

  return labels[finding.kind];
}

/** What a button that has the assistant write something says: for one finding (`one`), and for a batch of `n` pages (`many`). */
export const WRITE_LABEL: Record<WriteKind, { one: () => string; many: (n: number) => string }> = {
  description: {
    // i18n: Button on a Search & AI finding about a missing description shown in results: the assistant writes it.
    one: () => currentIntl().formatMessage({ id: "g0l7njwt", defaultMessage: "Write it for me" }),
    // i18n: Search & AI button and dialog title: the assistant writes the descriptions shown in search results that are missing. {count} is how many pages.
    many: (n) => currentIntl().formatMessage({ id: "s55nazsr", defaultMessage: "{count, plural, one {Write the # missing description} other {Write the # missing descriptions}}" }, { count: n }),
  },
  alt: {
    // i18n: Button on a Search & AI finding about an image without alt text: the assistant writes it.
    one: () => currentIntl().formatMessage({ id: "pfojka0b", defaultMessage: "Write it for me" }),
    // i18n: Search & AI button and dialog title: the assistant writes alt text (the text describing an image for people who can't see it). {count} is how many images.
    many: (n) => currentIntl().formatMessage({ id: "f7zzdh4x", defaultMessage: "{count, plural, one {Write alt text for # image} other {Write alt text for # images}}" }, { count: n }),
  },
  title: {
    // i18n: Button on a Search & AI finding about a page title: the assistant suggests a better one.
    one: () => currentIntl().formatMessage({ id: "stzhqcpu", defaultMessage: "Suggest a title" }),
    // i18n: Search & AI button and dialog title: the assistant suggests clearer page titles. {count} is how many pages.
    many: (n) => currentIntl().formatMessage({ id: "zh71ihnq", defaultMessage: "{count, plural, one {Suggest # clearer title} other {Suggest # clearer titles}}" }, { count: n }),
  },
  intro: {
    // i18n: Button on a Search & AI finding about a page's opening paragraph: the assistant rewrites it.
    one: () => currentIntl().formatMessage({ id: "uxjx36r1", defaultMessage: "Rewrite the opening" }),
    // i18n: Search & AI button and dialog title for a batch: the assistant rewrites the opening paragraph of several pages.
    many: () => currentIntl().formatMessage({ id: "j9lsgrb9", defaultMessage: "Rewrite the opening" }),
  },
  faq: {
    // i18n: Button on a Search & AI finding: the assistant drafts questions and answers (an FAQ) for the page.
    one: () => currentIntl().formatMessage({ id: "vpsdmakz", defaultMessage: "Draft questions and answers" }),
    // i18n: Search & AI button and dialog title: the assistant drafts questions and answers (an FAQ) for several pages. {count} is how many pages.
    many: (n) => currentIntl().formatMessage({ id: "ygutlhrv", defaultMessage: "{count, plural, one {Draft questions and answers for # page} other {Draft questions and answers for # pages}}" }, { count: n }),
  },
};

/** What a group's batch button can do: the write kind with the most pages, and the deterministic fixes. */
export function batchesFor(findings: Finding[]): { writes: Array<{ kind: WriteKind; count: number }>; fixes: Finding[] } {
  const writes = new Map<WriteKind, Set<string>>();

  for (const item of findings) {
    if (!item.write || !item.path) continue;
    const set = writes.get(item.write) ?? new Set<string>();

    set.add(`${item.path}:${item.field?.join(".") ?? ""}`);
    writes.set(item.write, set);
  }
  return {
    writes: [...writes.entries()].filter(([, set]) => set.size > 1).map(([kind, set]) => ({ kind, count: set.size })),
    fixes: findings.filter((item) => item.fix),
  };
}

/** The page a finding is about, as the rest of the app names it ("Home page", "Stockists"): never a file path. */
export function pageName(finding: Finding, collections: readonly Pick<Collection, "kind" | "path" | "label">[] = []): string | null {
  if (finding.scope === "site" && !finding.url) return null;
  return nameOf({ path: finding.path ?? null, title: finding.pageTitle ?? null, url: finding.url ?? null }, collections) || null;
}

export function editorLink(siteId: string, path: string): string {
  return `/sites/${encodeURIComponent(siteId)}/edit?path=${encodeURIComponent(path)}`;
}

/** "1 of 14 pages was checked as sent." — the rendered sample, when it isn't every page; empty when it is. */
export function sampleWords(rendering: { sampled: number; total: number }): string {
  if (rendering.sampled >= rendering.total) return "";
  return currentIntl().formatMessage(
    /* i18n: Search & AI, in the note on how the site was checked: how many of the site's pages were fetched
       and checked as the server sends them. {sampled} is how many were checked (fewer than {total}, the
       pages the site has). */
    { id: "drnnczd9", defaultMessage: "{sampled, plural, one {# of {total, plural, one {# page} other {# pages}} was checked as sent.} other {# of {total, plural, one {# page} other {# pages}} were checked as sent.}}" },
    { sampled: rendering.sampled, total: rendering.total },
  );
}

/**
 * The lede over what an AI agent reads. On a kit site that publishes something, the note under it
 * says what, so the lede says only what was found served; a kit set to publish nothing keeps its own
 * sentence in the lede, before what was served.
 */
export function agentLede(report: Pick<AgentReadableReport, "kit" | "summary" | "served">): string {
  const kit = report.kit;

  return kit && !(kit.markdownTwins || kit.llmsTxt || kit.llmsFullTxt || kit.agentPage) ? report.summary : report.served;
}

/** The line over what an AI agent receives for a page: where it was read, or that no page lives at the address. */
export function agentViewWords(view: AgentView): string {
  const intl = currentIntl();

  switch (view.kind) {
    case "markdown":
      // i18n: Search & AI, over what an AI agent receives for a page. {from} is the address it was read from.
      return intl.formatMessage({ id: "feluzv7j", defaultMessage: "The page’s own markdown version: {from}." }, { from: view.from });
    case "text":
      // i18n: Search & AI, over what an AI agent receives for a page that has no markdown version. {from} names what was read, such as “the running preview (your unpublished changes included)” or “the last build (2 hours old)”.
      return intl.formatMessage({ id: "j49mierk", defaultMessage: "No markdown version, so this is the page’s text as sent, before any script runs, read from {from}." }, { from: view.from });
    case "content":
      // i18n: Search & AI, over what an AI agent receives for a page. {from} is where it was read (a file or an address).
      return intl.formatMessage({ id: "lv1czh24", defaultMessage: "Read from {from}." }, { from: view.from });
    case "missing":
      // i18n: Search & AI, in place of what an AI agent receives for a page, when no page lives at the address chosen.
      return intl.formatMessage({ id: "n4f9mifg", defaultMessage: "No page lives at this address, so an agent gets nothing here." });
  }
}

/** What a site check read, as its report's first sentence: the entries in the content, and the rendered pages when there were any. */
export function checkedWords(pages: number, rendering: { source: "preview" | "build" | "none"; sampled: number; total: number }): string {
  const intl = currentIntl();

  if (rendering.source === "none") {
    // i18n: Search & AI, Site checks, after the tally of findings: what was checked. {pages} is a number of content entries (pages, posts, data files).
    return intl.formatMessage({ id: "w0tigz8b", defaultMessage: "Checked {pages, plural, one {# entry} other {# entries}} in the content." }, { pages });
  }
  if (rendering.sampled < rendering.total) {
    /* i18n: Search & AI, Site checks, after the tally of findings: what was checked. {pages} is a number of content entries
       (pages, posts, data files); {sampled} is how many of the site's {total} pages were fetched as visitors get them. */
    return intl.formatMessage({ id: "s9b47bhv", defaultMessage: "Checked {pages, plural, one {# entry} other {# entries}} in the content and {sampled, plural, one {# rendered page} other {# rendered pages}} (a sample of {total, number})." }, { pages, sampled: rendering.sampled, total: rendering.total });
  }
  // i18n: Search & AI, Site checks, after the tally of findings: what was checked. {pages} is a number of content entries (pages, posts, data files); {sampled} is how many pages were fetched as visitors get them.
  return intl.formatMessage({ id: "j5dfvfnt", defaultMessage: "Checked {pages, plural, one {# entry} other {# entries}} in the content and {sampled, plural, one {# rendered page} other {# rendered pages}}." }, { pages, sampled: rendering.sampled });
}

/** The findings' tally as one sentence: "1 must fix, 1 should fix, and 2 ideas.", leaving out what there is none of. */
export function tallyWords(counts: Readonly<Record<FindingSeverity, number>>): string {
  const intl = currentIntl();
  const parts = (["must", "should", "idea"] as const).filter((severity) => counts[severity]).map((severity) => intl.formatMessage(SEVERITY_COUNT[severity], { count: counts[severity] }));

  return parts.length
    ? /* i18n: Search & AI's tally of findings, in bold at the top of the site checks. {tally} is a list such as “1 must fix, 1 should fix, and 2 ideas”, already in this language. */ intl.formatMessage({ id: "kjyyrz69", defaultMessage: "{tally}." }, { tally: listed(parts) })
    : /* i18n: Search & AI's tally of findings, in bold at the top of the site checks, when there are none. */ intl.formatMessage({ id: "tlk2mt3x", defaultMessage: "Nothing to fix." });
}

/** "A and B", "A, B, and C" (brand/voice.md keeps the Oxford comma), or the first three "and N more". */
function listed(names: readonly string[]): string {
  const more = names.length - 3;
  if (more <= 0) return joinWords([...names]);
  // i18n: The last item of a list of more than three names, after the first three (“A, B, C, and 2 more”). {count} is how many names were left out.
  const rest = currentIntl().formatMessage({ id: "ybnc1vuj", defaultMessage: "{count, plural, other {# more}}" }, { count: more });
  return joinWords([...names.slice(0, 3), rest]);
}

/**
 * The crawler choices made but not saved, in words for the bar that stays in
 * view until they are saved or dropped: how many rules will change and to
 * what. Null when nothing is waiting.
 */
export function crawlerChangeWords(changes: ReadonlyArray<{ label: string; to: "allow" | "block" }>): { title: string; detail: string; confirm: string } | null {
  if (changes.length === 0) return null;
  const intl = currentIntl();
  const count = changes.length;
  const blocked = listed(changes.filter((change) => change.to === "block").map((change) => change.label));
  const allowed = listed(changes.filter((change) => change.to === "allow").map((change) => change.label));
  const detail = blocked && allowed
    ? intl.formatMessage(
        /* i18n: Search & AI, the bar of crawler choices not yet saved: what will change. {blocked} and {allowed}
           are lists of crawlers, such as “OpenAI's training crawler and Anthropic's training crawler”. */
        { id: "hs5fhpud", defaultMessage: "Block {blocked}; allow {allowed}. Nothing changes until you confirm." },
        { blocked, allowed },
      )
    : blocked
      ? /* i18n: Search & AI, the bar of crawler choices not yet saved: what will change. {blocked} is a list of crawlers, such as “OpenAI's training crawler and Anthropic's training crawler”. */ intl.formatMessage({ id: "k6ag73io", defaultMessage: "Block {blocked}. Nothing changes until you confirm." }, { blocked })
      : /* i18n: Search & AI, the bar of crawler choices not yet saved: what will change. {allowed} is a list of crawlers, such as “OpenAI's training crawler and Anthropic's training crawler”. */ intl.formatMessage({ id: "xy2ktg7x", defaultMessage: "Allow {allowed}. Nothing changes until you confirm." }, { allowed });
  return {
    // i18n: Search & AI, in bold on the bar of crawler choices not yet saved. {count} is how many crawler rules will change.
    title: intl.formatMessage({ id: "lm54lgxs", defaultMessage: "{count, plural, one {# rule will change} other {# rules will change}}" }, { count }),
    detail,
    // i18n: Button on the bar of crawler choices not yet saved: saves them. {count} is how many crawler rules change. Keep it short.
    confirm: intl.formatMessage({ id: "hlwywrcq", defaultMessage: "{count, plural, one {Change # rule} other {Change # rules}}" }, { count }),
  };
}

/**
 * The two plain choices over the crawler list: whether AI assistants may find
 * and quote the site (their search crawlers, and their visits for a person
 * who asked), and whether AI companies may train on it. The open archive
 * counts as training, as the kit's own policy words count it.
 */
export type CrawlerAudience = "assistants" | "training";
export const AUDIENCE_OF: Record<CrawlerPurpose, CrawlerAudience> = { search: "assistants", user: "assistants", training: "training", dataset: "training" };

/**
 * A choice's state from the per-crawler choices: on or off only when every
 * crawler under it agrees. A mix stays a mix, naming the fewer side, so the
 * choice never claims more than the rules say.
 */
export function audienceChoice(
  crawlers: ReadonlyArray<{ token: string; label: string; purpose: CrawlerPurpose }>,
  choices: Readonly<Record<string, CrawlerChoice>>,
  audience: CrawlerAudience
): { state: CrawlerChoice | "mixed"; note: string | null } {
  const members = crawlers.filter((crawler) => AUDIENCE_OF[crawler.purpose] === audience);
  const blocked = members.filter((crawler) => choices[crawler.token] === "block").map((crawler) => crawler.label);
  const allowed = members.filter((crawler) => choices[crawler.token] !== "block").map((crawler) => crawler.label);

  if (blocked.length === 0) return { state: "allow", note: null };
  if (allowed.length === 0) return { state: "block", note: null };
  const intl = currentIntl();
  return blocked.length <= allowed.length
    ? {
        state: "mixed",
        /* i18n: Search & AI, under a crawler choice that is partly on: the crawlers it blocks. {names} is a
           list of crawlers, such as “OpenAI's training crawler and Common Crawl's crawler”; {count} is how many. */
        note: intl.formatMessage({ id: "f63i19br", defaultMessage: "{count, plural, =1 {{names} is blocked.} other {{names} are blocked.}}" }, { count: blocked.length, names: listed(blocked) }),
      }
    : {
        state: "mixed",
        /* i18n: Search & AI, under a crawler choice that is partly off: the only crawlers it allows. {names} is a
           list of crawlers, such as “ChatGPT's search crawler”; {count} is how many. */
        note: intl.formatMessage({ id: "izbypztw", defaultMessage: "{count, plural, =1 {Only {names} is allowed.} other {Only {names} are allowed.}}" }, { count: allowed.length, names: listed(allowed) }),
      };
}

/**
 * The crawler choices after the saved rules were read again (the audit
 * refreshes whenever the site changes): a choice the person made and hasn't
 * saved is kept; everything else follows what is saved now. A choice that
 * now matches what is saved simply stops being a change.
 */
export function rebaseChoices<T extends string>(draft: Readonly<Record<string, T>>, before: Readonly<Record<string, T>>, after: Readonly<Record<string, T>>): Record<string, T> {
  const next: Record<string, T> = { ...after };
  for (const [token, choice] of Object.entries(draft)) {
    if (token in after && choice !== before[token]) next[token] = choice;
  }
  return next;
}
