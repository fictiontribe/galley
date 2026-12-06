/**
 * Words and small decisions the Search & AI screens share: how severity and
 * the kind of statement are named, what a batch button says, and which
 * findings a batch would act on. Copy follows brand/voice.md: "search
 * results", "AI assistants", "description shown in results".
 */
import type { CrawlerChoice, CrawlerPurpose, Finding, FindingKind, FindingSeverity, WriteKind } from "@galley/core/seo/types";
import type { Collection } from "@galley/core/types";
import { nameOf, plural } from "@/lib/format";

/** A Badge tone (kept local so this file stays free of UI imports, for tests run without JSX). */
type SeverityTone = "danger" | "warning" | "info";

export const SEVERITY: Record<FindingSeverity, { label: string; tone: SeverityTone }> = {
  must: { label: "Must fix", tone: "danger" },
  should: { label: "Should fix", tone: "warning" },
  idea: { label: "Idea", tone: "info" },
};

/** Who says so, from the source's own label ("Google Search Central — title links" → "Google"). */
export function sourceOwner(finding: Finding): string | null {
  const label = finding.source?.label;

  if (!label) return null;
  return label.split(/\s+[—-]\s+/)[0]!.replace(/ Search Central| Webmaster Blog/, "").replace(/^W3C WCAG 2\.2|^W3C WAI/, "W3C");
}

export function kindLabel(finding: Finding): string {
  const owner = sourceOwner(finding);
  const labels: Record<FindingKind, string> = {
    measurable: "Measured",
    documented: owner ? `Documented by ${owner}` : "Documented",
    judgement: "A judgement, not proven",
  };

  return labels[finding.kind];
}

export const WRITE_LABEL: Record<WriteKind, { one: string; many: (n: number) => string; noun: string }> = {
  description: { one: "Write it for me", many: (n) => `Write the ${n} missing ${n === 1 ? "description" : "descriptions"}`, noun: "description" },
  alt: { one: "Write it for me", many: (n) => `Write alt text for ${n} ${n === 1 ? "image" : "images"}`, noun: "alt text" },
  title: { one: "Suggest a title", many: (n) => `Suggest ${n} clearer ${n === 1 ? "title" : "titles"}`, noun: "title" },
  intro: { one: "Rewrite the opening", many: () => "Rewrite the opening", noun: "opening" },
  faq: { one: "Draft questions and answers", many: (n) => `Draft questions and answers for ${n} ${n === 1 ? "page" : "pages"}`, noun: "questions and answers" },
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

export function count(n: number, one: string, many = plural(one)): string {
  return `${n} ${n === 1 ? one : many}`;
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
  return `${rendering.sampled} of ${rendering.total} ${rendering.total === 1 ? "page" : "pages"} ${rendering.sampled === 1 ? "was" : "were"} checked as sent.`;
}

/** The findings' tally as one sentence: "1 must fix, 1 should fix, and 2 ideas.", leaving out what there is none of. */
export function tallyWords(counts: Readonly<Record<FindingSeverity, number>>): string {
  const parts = [
    counts.must ? `${counts.must} must fix` : null,
    counts.should ? `${counts.should} should fix` : null,
    counts.idea ? count(counts.idea, "idea") : null,
  ].filter((part): part is string => part !== null);

  return parts.length ? `${listed(parts)}.` : "Nothing to fix.";
}

/** "A and B", "A, B, and C" (brand/voice.md keeps the Oxford comma), or the first three "and N more". */
function listed(names: readonly string[]): string {
  const shown = names.length > 3 ? [...names.slice(0, 3), `${names.length - 3} more`] : [...names];
  if (shown.length < 3) return shown.join(" and ");
  return `${shown.slice(0, -1).join(", ")}, and ${shown[shown.length - 1]}`;
}

/**
 * The crawler choices made but not saved, in words for the bar that stays in
 * view until they are saved or dropped: how many rules will change and to
 * what. Null when nothing is waiting.
 */
export function crawlerChangeWords(changes: ReadonlyArray<{ label: string; to: "allow" | "block" }>): { title: string; detail: string; confirm: string } | null {
  if (changes.length === 0) return null;
  const rules = count(changes.length, "rule");
  const blocked = changes.filter((change) => change.to === "block").map((change) => change.label);
  const allowed = changes.filter((change) => change.to === "allow").map((change) => change.label);
  const parts = [blocked.length ? `Block ${listed(blocked)}` : null, allowed.length ? `${blocked.length ? "allow" : "Allow"} ${listed(allowed)}` : null].filter(Boolean);
  return { title: `${rules} will change`, detail: `${parts.join("; ")}. Nothing changes until you confirm.`, confirm: `Change ${rules}` };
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
  const fewer = blocked.length <= allowed.length;
  const names = fewer ? blocked : allowed;
  return { state: "mixed", note: `${fewer ? "" : "Only "}${listed(names)} ${names.length === 1 ? "is" : "are"} ${fewer ? "blocked" : "allowed"}.` };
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
