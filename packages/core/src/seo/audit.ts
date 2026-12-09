/**
 * The audit: content checks over every entry (re-reading only entries whose
 * content hash changed since the last run), then — when a preview is running
 * or a build exists — rendered checks over a stated sample of pages, the
 * sitemap, robots rules and the agent-readable files.
 *
 * Nothing here writes, starts a process, or reaches beyond the site's own
 * preview. The result is counts and findings with evidence, never a score.
 */
import { entryUrl, slugForPath } from "../content/entries/paths";
import { parseDocument } from "../content/document/parse";
import { readList } from "../redirects/file";
import { isRedirectsFile, listFileOf } from "../redirects/locate";
import { inSharedLanguage, speak } from "../messages/language";
import { message, say, type Said } from "../messages/said";
import type { Collection, EditOp, Entry, JsonValue, MediaItem, SiteModel, SiteService } from "../types";
import { GROUP_ORDER, spec, type CheckCode } from "./catalog";
import { readContentPage, type ContentPage } from "./content";
import {
  aiContentChecks,
  bylineChecks,
  contentInbound,
  descriptionChecks,
  duplicateChecks,
  headingContentChecks,
  imageChecks,
  linkChecks,
  navTargets,
  noindexChecks,
  orphanChecks,
  placeholderChecks,
  qualityChecks,
  exampleAddressChecks,
  slashChecks,
  titleChecks,
  upcomingChecks,
  type ContentContext,
} from "./content-checks";
import { checkCatalogue, finding, sortFindings } from "./finding";
import { parseLlmsTxt, parseRedirects, parseSitemap, pathKey, type Redirect } from "./files";
import { localizeFacts, parsePage, stripBase } from "./html";
import { crawlerReport, readRobots, ROBOTS_GLOB } from "./policy";
import { detectKit, KIT_GLOB, type KitInfo } from "./kit";
import { findRenderSource, type Fetched, type RenderSource } from "./render";
import {
  brandOf,
  canonicalChecks,
  headingChecks,
  imageRenderChecks,
  isNoindex,
  jsOnlyCheck,
  linkRenderChecks,
  noindexRenderedCheck,
  PLACEHOLDER_HOST,
  renderedDescriptionChecks,
  renderedTitleChecks,
  shareImageRenderChecks,
  structuredDataChecks,
  type RenderedPage,
} from "./rendered-checks";
import { isAllowed } from "./robots";
import { shingles, jaccard, plainText, DISPLAY, fitWidth, textWidth, collapse, wordCount } from "./text";
import type { AgentReadableReport, AuditOptions, CrawlerReport, EntryAudit, Finding, FindingGroup, FixProposal, RenderInfo, ResultPreview, SeverityCounts, SiteAudit } from "./types";
import { clauses, listOf, sentences, spoken } from "./words";

const DEFAULT_RENDER_CAP = 60;
const READ_CONCURRENCY = 24;
const RENDER_CONCURRENCY = 6;
const SITEMAP_CHECK_CAP = 200;
/** Rendered results win over content ones for these: the rendered title is the one results show. */
const RENDER_WINS = new Set(["title-long", "title-short", "title-brand-repeated"]);
// i18n: Search & AI, an address the sitemap lists that asks search engines not to show it. {path} is the address on the site, such as /about/.
const KEPT_OUT = message({ id: "w8uimz41", defaultMessage: "{path} — kept out of search" });
// i18n: Search & AI, under the finding that nothing links to a page, when only the content was read.
const ORPHAN_IN_CONTENT = message({ id: "sos5iddd", defaultMessage: "No page, menu or settings file in the content links here." });
// i18n: Search & AI, how the site's pages were checked: the checks of the rendered pages were switched off for this run.
const RENDER_OFF = message({ id: "xi9ma6sz", defaultMessage: "Rendered checks were turned off for this run." });
// i18n: Search & AI, how the site's pages were checked: nothing rendered was found.
const NO_RENDER_SOURCE = message({ id: "nz6ar5y8", defaultMessage: "Neither a running preview nor a build of the site was found, so only the content files were checked." });
// i18n: Search & AI, why the check of links to other sites didn't run: it runs only when asked for.
const EXTERNAL_OFF = message({ id: "zgfgiofv", defaultMessage: "Off unless asked for: it makes requests to other sites." });
const ASSET_PATHS = ["/_astro/app.css", "/_astro/app.js", "/assets/app.css", "/assets/app.js", "/_next/static/app.js", "/css/site.css", "/js/site.js", "/images/photo.jpg"];

interface Cached {
  hash: string;
  /** The file's modification time when it was read: an unchanged mtime skips even the read. */
  modifiedAt: number;
  page: ContentPage;
}

interface SiteState {
  pages: Map<string, Cached>;
  urls: Set<string>;
  /** Findings of the last full audit, for applying fixes and planning batches. */
  last: { at: number; findings: Map<string, Finding>; hashes: Map<string, string> } | null;
}

const STATES = new Map<string, SiteState>();

function stateFor(site: SiteService): SiteState {
  let state = STATES.get(site.root);

  if (!state) {
    state = { pages: new Map(), urls: new Set(), last: null };
    STATES.set(site.root, state);
  }
  return state;
}

/** Forget what was read for a site (tests; a site removed from the app). */
export function forgetAudit(root: string): void {
  STATES.delete(root);
}

async function mapLimit<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;

        out[index] = await run(items[index]!);
      }
    })
  );
  return out;
}

interface Collected {
  pages: ContentPage[];
  reused: number;
  newest: number;
}

/**
 * Every entry as a ContentPage. A page is re-parsed only when its bytes
 * changed — except that pages whose links point at an address that appeared
 * or disappeared are re-read too, so the engine's broken-link verdicts stay
 * true when other pages are added, moved or removed.
 */
async function collect(site: SiteService, model: SiteModel, state: SiteState, only?: string): Promise<Collected> {
  const listed: Array<{ path: string; collection: Collection; modifiedAt: number }> = [];

  // The redirects list and the host files written from it are not page content: their addresses are
  // not links (an old address is meant to match no page), and a fix must never rewrite them.
  if (only && state.pages.size > 0) {
    const collection = isRedirectsFile(model, only) ? undefined : model.collections.find((c) => only.startsWith(c.path.replace(/\/?$/, "/")) || c.path === only);

    if (collection) listed.push({ path: only, collection, modifiedAt: Date.now() });
    for (const [path, cached] of state.pages) if (path !== only) listed.push({ path, collection: model.collections.find((c) => c.id === cached.page.collection)!, modifiedAt: 0 });
  } else {
    for (const collection of model.collections) {
      const list = await site.listEntries(collection.id).catch(() => null);

      for (const item of list?.items ?? []) if (!isRedirectsFile(model, item.path)) listed.push({ path: item.path, collection, modifiedAt: item.modifiedAt });
    }
  }
  let reused = 0;
  const reread = async (path: string, collection: Collection): Promise<ContentPage | null> => {
    try {
      // Kept for everyone's audits: the engine's warnings in it (a broken link, a missing image) are said in the shared language.
      const entry = await inSharedLanguage(() => site.readEntry(path));

      return readContentPage(entry, collection);
    } catch {
      return null;
    }
  };
  const results = await mapLimit(listed, READ_CONCURRENCY, async ({ path, collection, modifiedAt }) => {
    const cached = state.pages.get(path);

    if (cached && ((only && path !== only) || (!only && modifiedAt > 0 && cached.modifiedAt === modifiedAt))) {
      reused += 1;
      return cached.page;
    }
    const file = await site.readFile(path).catch(() => null);

    if (!file) return null;
    if (cached && cached.hash === file.hash) {
      reused += 1;
      cached.modifiedAt = modifiedAt;
      return cached.page;
    }
    const page = await reread(path, collection);

    if (page) state.pages.set(path, { hash: file.hash, modifiedAt, page });
    else if (cached) state.pages.delete(path);
    return page;
  });
  const pages = results.filter((page): page is ContentPage => page !== null);
  const present = new Set(pages.map((page) => page.path));

  for (const path of [...state.pages.keys()]) if (!present.has(path) && !only) state.pages.delete(path);
  const urls = new Set(pages.filter((page) => page.url).map((page) => pathKey(page.url!)));
  const changed = new Set([...urls].filter((url) => !state.urls.has(url)).concat([...state.urls].filter((url) => !urls.has(url))));

  if (state.urls.size > 0 && (changed.size > 0 || !only)) {
    const affected = pages.filter((page) => page.issues.some((issue) => issue.code === "broken-image") || (changed.size > 0 && page.links.some((link) => changed.has(pathKey(link.href)))));

    await mapLimit(affected, READ_CONCURRENCY, async (page) => {
      const collection = model.collections.find((c) => c.id === page.collection);
      const fresh = collection ? await reread(page.path, collection) : null;

      if (fresh) {
        const known = state.pages.get(page.path);

        state.pages.set(page.path, { hash: known?.hash ?? fresh.hash, modifiedAt: known?.modifiedAt ?? 0, page: fresh });
        pages[pages.indexOf(page)] = fresh;
      }
    });
  }
  state.urls = urls;
  return { pages, reused, newest: Math.max(0, ...listed.map((item) => item.modifiedAt)) };
}

/** Site files that tell the engine where moved pages went. */
const REDIRECT_FILES = new Set(["_redirects", "public/_redirects", "static/_redirects", "netlify.toml", "vercel.json"]);

async function readRedirects(site: SiteService, model: SiteModel, files: string[]): Promise<Redirect[]> {
  const out: Redirect[] = [];
  // The site's own list first: it is the source the host's file is written from, and the only one when the host is "other".
  const list = (await site.readFile(listFileOf(model)).catch(() => null))?.content;

  for (const redirect of list ? readList(list).redirects : []) {
    if (!/[*:]/.test(redirect.from) && !/[*:]/.test(redirect.to.replace(/^https?:/, ""))) out.push({ from: redirect.from, to: redirect.to, status: redirect.status });
  }

  for (const file of files.filter((path) => REDIRECT_FILES.has(path))) {
    const text = (await site.readFile(file).catch(() => null))?.content;

    if (text) out.push(...parseRedirects(file, text));
  }
  return out;
}

/**
 * Pages renamed in the pending changes: one entry deleted and one added in
 * the same collection, whose text is clearly the same page (git's own rename
 * test, on content). Anything less certain isn't treated as a move.
 */
async function pendingMoves(site: SiteService, model: SiteModel, pages: ContentPage[]): Promise<Map<string, string>> {
  const moves = new Map<string, string>();
  const changes = await site.changes().catch(() => null);

  if (!changes) return moves;
  const deleted = changes.files.filter((file) => file.status === "deleted" && file.kind === "content");
  const added = changes.files.filter((file) => file.status === "added" && file.kind === "content");

  for (const gone of deleted) {
    const collection = model.collections.find((c) => c.id === gone.collection);

    if (!collection?.url) continue;
    const bytes = await site.readBase(gone.path).catch(() => null);

    if (!bytes) continue;
    const before = parseDocument(Buffer.from(bytes).toString("utf8"), collection.format);
    const oldText = plainText(`${JSON.stringify(before.data ?? {})} ${before.body ?? ""}`);
    const candidates = added
      .filter((file) => file.collection === collection.id)
      .map((file) => ({ file, page: pages.find((page) => page.path === file.path) }))
      .filter((item) => item.page?.url && jaccard(shingles(oldText), shingles(`${item.page.title?.value ?? ""} ${item.page.description?.value ?? ""} ${item.page.text}`)) >= 0.5);
    const oldUrl = entryUrl(model, collection, slugForPath(collection, gone.path));

    if (candidates.length === 1 && oldUrl) moves.set(pathKey(oldUrl), candidates[0]!.page!.url!);
  }
  return moves;
}

/** Address keys of pages that list other entries (a blog index): a short page there isn't thin. */
function listingKeys(model: SiteModel): Set<string> {
  const out = new Set<string>();

  for (const collection of model.collections) {
    const prefix = collection.url?.split("{")[0];

    if (prefix && prefix !== "/") out.add(pathKey(prefix));
    // A collection without pages of its own is usually listed on a page named after it (/changelog/).
    out.add(`/${collection.id.toLowerCase()}`);
  }
  return out;
}

function emptyCounts(): SeverityCounts {
  return { must: 0, should: 0, idea: 0 };
}

function countOf(findings: Finding[]): SeverityCounts {
  const counts = emptyCounts();

  for (const item of findings) counts[item.severity] += 1;
  return counts;
}

function dedupe(findings: Finding[]): Finding[] {
  const byId = new Map<string, Finding>();

  for (const item of findings) {
    const known = byId.get(item.id);

    if (!known) byId.set(item.id, item);
    else if (item.rendered && !known.rendered && RENDER_WINS.has(item.code)) byId.set(item.id, { ...item, fix: item.fix ?? known.fix, write: item.write ?? known.write, field: item.field ?? known.field });
  }
  return [...byId.values()];
}

interface RenderedSet {
  info: RenderInfo;
  pages: RenderedPage[];
  findings: Finding[];
  agent: AgentReadableReport;
  /** Every page known to the source was rendered, so the rendered link graph is complete. */
  complete: boolean;
  types: Map<string, string[]>;
}

/** What the kit is set to publish, in plain words. */
function kitSummary(kit: KitInfo): Said {
  // i18n: Search & AI, an item in “The site kit publishes {what}, set in {file}.”, beside file names such as llms.txt and agent.md.
  const twins = say({ id: "y0rwlqo4", defaultMessage: "a markdown version of each page" });
  const parts = [
    kit.agentReadable.markdownTwins ? twins : null,
    kit.agentReadable.llmsTxt ? "llms.txt" : null,
    kit.agentReadable.llmsFullTxt ? "llms-full.txt" : null,
    kit.agentReadable.agentPage ? "agent.md" : null,
  ].filter((part): part is string | Said => part !== null);

  return parts.length
    ? /* i18n: Search & AI, what the site kit publishes for AI agents. {what} is a list of file names and phrases, such as “a markdown version of each page, llms.txt and agent.md”; {file} is the site's settings file. Site kit is a product term. */ say({ id: "cz595v0t", defaultMessage: "The site kit publishes {what}, set in {file}." }, { what: listOf(parts), file: kit.file })
    : /* i18n: Search & AI. {file} is the site's settings file. Site kit is a product term; llms.txt and markdown copies of pages are the agent-readable version. */ say({ id: "najyuukz", defaultMessage: "The site kit is set to publish no agent-readable version ({file})." }, { file: kit.file });
}

// i18n: Search & AI, what an AI agent reads, when the site kit says what it publishes and nothing rendered could be checked.
const CHECK_WHAT_IS_SERVED = message({ id: "xnodhm2f", defaultMessage: "Start the preview or build the site to check what is served." });

function kitPublishing(kit: KitInfo | null): Pick<AgentReadableReport, "kit"> {
  return kit ? { kit: { file: kit.file, ...kit.agentReadable } } : {};
}

function noRender(total: number, cap: number, reason: Said, kit: KitInfo | null = null): RenderedSet {
  const served = kit
    ? say(CHECK_WHAT_IS_SERVED)
    : /* i18n: Search & AI, what an AI agent reads, when nothing rendered could be checked. An agent-readable version is llms.txt and markdown copies of pages. */ say({ id: "z1la3qya", defaultMessage: "Start the preview or build the site to check whether an agent-readable version is served." });

  return {
    info: { source: "none", detail: speak(reason), sampled: 0, total, cap },
    pages: [],
    findings: [],
    agent: {
      llmsTxt: { present: false },
      markdownTwins: { checked: 0, advertised: 0, reachable: 0 },
      known: false,
      ...kitPublishing(kit),
      summary: spoken(kit ? sentences([kitSummary(kit), served]) : served),
      served: speak(served),
    },
    complete: false,
    types: new Map(),
  };
}

/** Which pages to render: the home page, the menu's pages, then the rest spread evenly — deterministic, and stated. */
function sample(urls: string[], priority: Set<string>, cap: number): string[] {
  const unique = [...new Set(urls)].filter((url) => !/(^|\/)404(\.html|\/)?$/.test(url));
  const first = unique.filter((url) => url === "/" || priority.has(pathKey(url)));
  const rest = unique.filter((url) => !first.includes(url)).sort();
  const room = Math.max(0, cap - first.length);
  const step = rest.length > room && room > 0 ? rest.length / room : 1;
  const picked = room === 0 ? [] : rest.length <= room ? rest : Array.from({ length: room }, (_, index) => rest[Math.floor(index * step)]!);

  return [...first.slice(0, cap), ...picked].slice(0, cap);
}

/** How long the audit keeps asking pages that didn't answer the first time, all told. */
const RETRY_BUDGET_MS = 60_000;

/**
 * Every chosen page from the source, and the ones that didn't answer. A
 * preview the status bar calls running still compiles each page the first
 * time it is asked (and its first request can wait on a dependency pass), so
 * asking for many at once on first open used to time every one of them out.
 * The home page goes first, patiently, to wake it; the rest go in parallel;
 * any that didn't answer are asked once more, one at a time, with time to
 * compile. Only pages that still don't answer are reported. When even the
 * patient first request fails the preview isn't answering at all, and
 * nothing more is asked of it.
 */
export async function fetchPages(source: Pick<RenderSource, "kind" | "get">, urls: readonly string[], concurrency = RENDER_CONCURRENCY, budgetMs = RETRY_BUDGET_MS): Promise<{ got: Map<string, Fetched | null>; unanswered: string[] }> {
  const got = new Map<string, Fetched | null>();
  const answered = (page: Fetched | null | undefined) => Boolean(page) && page!.status < 500;

  if (source.kind !== "preview") {
    await mapLimit([...urls], concurrency, async (url) => got.set(url, await source.get(url)));
    return { got, unanswered: [] };
  }
  const deadline = Date.now() + budgetMs;
  const [first, ...rest] = urls;

  if (first === undefined) return { got, unanswered: [] };
  got.set(first, await source.get(first, { patient: true }));
  const awake = answered(got.get(first));

  await mapLimit(rest, concurrency, async (url) => got.set(url, await source.get(url)));
  if (awake) {
    for (const url of urls) {
      if (answered(got.get(url))) continue;
      if (Date.now() > deadline) break;
      const again = await source.get(url, { patient: true });

      got.set(url, again);
      // No answer at all to a patient ask means the preview has stopped answering: don't wait on each of the rest.
      // (A page that fails with a server error is that page's own problem; the others are still asked.)
      if (!again) break;
    }
  }
  return { got, unanswered: urls.filter((url) => !answered(got.get(url))) };
}

/** What the report says about pages the preview didn't serve, or null when every page answered. */
function unansweredPages(count: number): Said | null {
  if (count === 0) return null;
  // i18n: Search & AI, how the site's pages were checked: pages the running preview didn't send. {count} is a number of pages.
  return say({ id: "vkpss1yu", defaultMessage: "{count, plural, one {# page didn't answer the running preview, even when asked again, so it wasn't checked.} other {# pages didn't answer the running preview, even when asked again, so they weren't checked.}} Check again in a moment." }, { count });
}

/** The same as text to add after a sentence (with its space), or nothing when every page answered. */
export function unansweredNote(count: number): string {
  const said = unansweredPages(count);

  return said ? ` ${speak(said)}` : "";
}

async function renderedAudit(site: SiteService, source: RenderSource, model: SiteModel, pages: ContentPage[], cap: number, siteName: string, kit: KitInfo | null, only?: string): Promise<RenderedSet> {
  const byKey = new Map(pages.filter((page) => page.url).map((page) => [pathKey(page.url!), page]));
  const nav = navTargets(model, pages);
  const listed = await source.pages();
  const contentUrls = pages.filter((page) => page.isPage && !page.draft && page.url).map((page) => page.url!);
  const all = only ? [only] : [...new Set([...(listed ?? []), ...contentUrls])];
  const chosen = only ? [only] : sample(all, nav, cap);
  const media = new Map<string, MediaItem>((await site.listMedia().catch(() => [] as MediaItem[])).map((item) => [item.url, item]));
  const rendered: RenderedPage[] = [];
  // Pages labelled HTML that aren't (a broken dev server, an error dump): checking them would only invent findings.
  const unreadable: string[] = [];
  // Pages that didn't answer at all (or answered with a server error), even when asked again.
  const { got: fetched, unanswered } = await fetchPages(source, chosen);

  for (const urlPath of chosen) {
    const got = fetched.get(urlPath) ?? null;

    if (!got || !/html/.test(got.type) || got.status >= 400) continue;
    if (!/<(html|head|body|!doctype|title|main|div|p)\b/i.test(got.body.slice(0, 4000))) {
      unreadable.push(urlPath);
      continue;
    }
    rendered.push({ urlPath, status: got.status, facts: localizeFacts(parsePage(got.body), source.base), page: byKey.get(pathKey(urlPath)) ?? null });
  }
  rendered.sort((a, b) => a.urlPath.localeCompare(b.urlPath));
  const findings: Finding[] = [];
  const ids = new Map(rendered.map((item) => [pathKey(item.urlPath), item.facts.ids]));
  const types = new Map<string, string[]>();
  const contentAlts = new Map<string, Set<string>>();

  for (const page of pages) for (const image of page.images) if (image.altField !== null || image.inBody) contentAlts.set(image.src, (contentAlts.get(image.src) ?? new Set()).add(image.alt ?? ""));
  const exists = async (path: string) => {
    const got = await source.size(path);

    return got !== null || media.has(path);
  };

  for (const item of rendered) {
    findings.push(...renderedTitleChecks(item, siteName));
    findings.push(...renderedDescriptionChecks(item));
    findings.push(...headingChecks(item));
    findings.push(...(await imageRenderChecks(item, media, (url) => source.size(url), contentAlts)));
    findings.push(...(await shareImageRenderChecks(item, exists)));
    findings.push(...linkRenderChecks(item, (key) => ids.get(key) ?? null));
    findings.push(...canonicalChecks(item));
    findings.push(...jsOnlyCheck(item));
    findings.push(...noindexRenderedCheck(item, pathKey(item.urlPath) === "/" || nav.has(pathKey(item.urlPath))));
    const data = structuredDataChecks(item);

    findings.push(...data.findings);
    types.set(pathKey(item.urlPath), data.types);
  }
  // Duplicate titles and descriptions as sent (a site-wide fallback description shows up here).
  if (!only) {
    for (const [code, pick] of [
      ["title-duplicate", (item: RenderedPage) => item.facts.title],
      ["description-duplicate", (item: RenderedPage) => item.facts.metas.get("description") ?? null],
    ] as const) {
      const groups = new Map<string, RenderedPage[]>();

      for (const item of rendered) {
        if (isNoindex(item.facts)) continue;
        const value = pick(item);

        if (!value) continue;
        const key = collapse(value).toLowerCase();

        groups.set(key, [...(groups.get(key) ?? []), item]);
      }
      for (const group of groups.values()) {
        if (group.length < 2) continue;
        for (const item of group) {
          findings.push(
            finding(code, {
              ...(item.page ? { path: item.page.path, url: item.page.url, pageTitle: item.page.title?.value } : { url: item.urlPath }),
              field: code === "title-duplicate" ? (item.page?.title?.field ?? null) : (item.page?.descriptionField ?? null),
              write: item.page ? (code === "title-duplicate" ? "title" : "description") : null,
              rendered: true,
              evidence: { value: pick(item) ?? "", pages: group.filter((other) => other !== item).map((other) => ({ url: other.urlPath, ...(other.facts.title ? { title: other.facts.title } : {}) })) },
            })
          );
        }
      }
    }
  }
  const agent = await agentReport(source, rendered, Boolean(only), kit);

  if (!only) {
    findings.push(...(await sitemapChecks(source, rendered, byKey)));
    findings.push(...agent.findings);
    findings.push(...structuredSuggestions(model, rendered, types, kit, source.base));
    // Placeholder hosts in what the site sends: preferred addresses and share links.
    const hosts = new Set<string>();

    for (const item of rendered) {
      for (const link of item.facts.links.filter((l) => l.rel === "canonical")) {
        try {
          const host = new URL(link.href).hostname;

          if (PLACEHOLDER_HOST.test(host)) hosts.add(host);
        } catch {
          // Relative canonicals are reported by their own check.
        }
      }
    }
    if (hosts.size) {
      // i18n: Search & AI, under the finding that the site's own address is still an example domain. `site` is a setting's name in an Astro site's configuration: keep it as it is.
      const note = speak(say({ id: "r1ubi67p", defaultMessage: "Set the site's real address in its settings (for an Astro site, `site` in its configuration)." }));

      findings.push(finding("site-url-placeholder", { rendered: true, evidence: { values: [...hosts], note } }));
    }
  }
  const info: RenderInfo = {
    source: source.kind,
    detail: spoken(
      sentences(
        [
          // i18n: Search & AI, how the site's pages were checked. {source} names what was read: “the running preview (your unpublished changes included)” or “the last build (2 hours old)”.
          say({ id: "r65qc9xz", defaultMessage: "Rendered checks used {source}." }, { source: source.detail }),
          unreadable.length
            ? /* i18n: Search & AI, how the site's pages were checked. {count} is a number of pages; {pages} lists up to three of their addresses, separated by commas. */ say({ id: "upoeibpp", defaultMessage: "{count, plural, one {# page came back as something other than HTML ({pages}) and was skipped.} other {# pages came back as something other than HTML ({pages}) and were skipped.}}" }, { count: unreadable.length, pages: unreadable.slice(0, 3).join(", ") })
            : null,
          unansweredPages(unanswered.length),
        ].filter((part): part is Said => part !== null),
      ),
    ),
    sampled: rendered.length,
    total: only ? 1 : all.length,
    cap,
    ...(source.stale ? { stale: true } : {}),
  };

  const withKit = kit ? { ...agent.report, ...kitPublishing(kit), summary: spoken(sentences([kitSummary(kit), agent.served])) } : agent.report;

  return { info, pages: rendered, findings, agent: withKit, complete: listed !== null && rendered.length >= all.length, types };
}

async function sitemapChecks(source: RenderSource, rendered: RenderedPage[], byKey: Map<string, ContentPage>): Promise<Finding[]> {
  const robots = await source.get("/robots.txt");
  const fromRobots = robots?.status === 200 ? [...robots.body.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]!) : [];
  const starts = [...new Set([...fromRobots.map((url) => safePath(url)).filter((p): p is string => p !== null), "/sitemap.xml", "/sitemap-index.xml"])];
  const seen = new Set<string>();
  const urls: string[] = [];
  let found = false;
  const queue = [...starts];

  while (queue.length && seen.size < 8) {
    const path = queue.shift()!;

    if (seen.has(path)) continue;
    seen.add(path);
    const got = await source.get(path);

    if (!got || got.status !== 200 || /html/.test(got.type)) continue;
    const parsed = parseSitemap(got.body);

    if (!parsed.urls.length && !parsed.sitemaps.length) continue;
    found = true;
    urls.push(...parsed.urls.map((url) => url.loc));
    for (const next of parsed.sitemaps) {
      const p = safePath(next);

      if (p) queue.push(p);
    }
  }
  if (!found) {
    // i18n: Search & AI, under the finding that the site has no sitemap, below the addresses that were tried.
    const note = say({ id: "t1ak7djy", defaultMessage: "None of these addresses serves a sitemap." });

    return [finding("sitemap-missing", { rendered: true, evidence: { values: starts, note: speak(note) } })];
  }
  const listed = new Set(urls.map((url) => safePath(url)).filter((p): p is string => p !== null).map((p) => pathKey(stripBase(p, source.base))));
  const out: Finding[] = [];

  for (const item of rendered) {
    if (isNoindex(item.facts) || item.status !== 200) continue;
    const canonical = item.facts.links.find((link) => link.rel === "canonical")?.href;

    if (canonical && safePath(canonical) !== null && pathKey(stripBase(safePath(canonical)!, source.base)) !== pathKey(item.urlPath)) continue;
    if (listed.has(pathKey(item.urlPath))) continue;
    out.push(finding("sitemap-missing-page", { ...(item.page ? { path: item.page.path, url: item.page.url, pageTitle: item.page.title?.value } : { url: item.urlPath }), rendered: true }));
  }
  const renderedByKey = new Map(rendered.map((item) => [pathKey(item.urlPath), item]));
  const bad: string[] = [];

  for (const url of urls.slice(0, SITEMAP_CHECK_CAP)) {
    const based = safePath(url);

    if (!based) continue;
    const path = stripBase(based, source.base);
    const known = renderedByKey.get(pathKey(path));

    if (known) {
      if (isNoindex(known.facts)) bad.push(speak(say(KEPT_OUT, { path })));
      continue;
    }
    const content = byKey.get(pathKey(path));

    if (content?.noindex.value) {
      bad.push(speak(say(KEPT_OUT, { path })));
      continue;
    }
    if (content) continue;
    const got = await source.get(path);

    if (!got || got.status >= 400) {
      // i18n: Search & AI, an address the sitemap lists that has no page. {path} is the address on the site, such as /about/.
      bad.push(speak(say({ id: "iangs2h0", defaultMessage: "{path} — no page there" }, { path })));
    } else if (pathKey(got.finalPath) !== pathKey(path)) {
      // i18n: Search & AI, an address the sitemap lists that redirects. {path} and {target} are addresses on the site, such as /about/.
      bad.push(speak(say({ id: "s5cm6v5p", defaultMessage: "{path} — redirects to {target}" }, { path, target: got.finalPath })));
    }
  }
  if (bad.length) {
    const checked = Math.min(urls.length, SITEMAP_CHECK_CAP);
    const note =
      urls.length > SITEMAP_CHECK_CAP
        ? /* i18n: Search & AI, under the addresses the sitemap shouldn't list. {count} is how many are wrong, {checked} how many were checked, {total} how many the sitemap lists. */ say({ id: "dc0qly5q", defaultMessage: "{checked, plural, other {{count} of the # addresses checked (of {total}).}}" }, { count: bad.length, checked, total: urls.length })
        : /* i18n: Search & AI, under the addresses the sitemap shouldn't list. {count} is how many are wrong, {checked} how many were checked. */ say({ id: "tb97s31c", defaultMessage: "{checked, plural, other {{count} of the # addresses checked.}}" }, { count: bad.length, checked });

    out.push(finding("sitemap-bad-entry", { rendered: true, evidence: { values: bad.slice(0, 20), note: speak(note) } }));
  }
  return out;
}

function hostOf(url: string): string | null {
  try {
    return /^https?:\/\//i.test(url) ? new URL(url).hostname : null;
  } catch {
    return null;
  }
}

function safePath(url: string): string | null {
  try {
    return new URL(url, "http://local.invalid").pathname;
  } catch {
    return null;
  }
}

/** A page the kit (and the llms.txt proposal) deliberately leaves out: kept out of search, a redirect, or a copy of another page. */
function excludedFromAgents(item: RenderedPage, kit: KitInfo | null): boolean {
  if (isNoindex(item.facts) || item.facts.refresh) return true;
  const canonical = item.facts.links.find((link) => link.rel === "canonical")?.href;
  const canonicalPath = canonical ? safePath(canonical) : null;

  if (canonicalPath && pathKey(canonicalPath) !== pathKey(item.urlPath)) return true;
  const excluded = kit?.data.agentReadable && typeof kit.data.agentReadable === "object" && !Array.isArray(kit.data.agentReadable) ? (kit.data.agentReadable as { exclude?: JsonValue }).exclude : undefined;

  return Array.isArray(excluded) && excluded.some((glob) => typeof glob === "string" && globMatch(glob, item.urlPath));
}

/** The kit's page globs: "*" within a segment, "**" across them. */
function globMatch(glob: string, path: string): boolean {
  const source = glob
    .split("**")
    .map((part) => part.split("*").map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*"))
    .join(".*");

  return new RegExp(`^${source}$`).test(path) || new RegExp(`^${source}$`).test(path.replace(/\/$/, ""));
}

async function agentReport(source: RenderSource, rendered: RenderedPage[], quick: boolean, kit: KitInfo | null): Promise<{ report: AgentReadableReport; findings: Finding[]; served: Said }> {
  const findings: Finding[] = [];
  const llms = quick ? null : await source.get("/llms.txt");
  const llmsPresent = Boolean(llms && llms.status === 200 && !/html/.test(llms.type) && llms.body.trim());
  let llmsReport: AgentReadableReport["llmsTxt"] = { present: false };
  const served = async (path: string) => {
    const got = quick ? null : await source.get(path);

    return Boolean(got && got.status === 200 && !/html/.test(got.type) && got.body.trim());
  };
  const agentPage = await served("/agent.md");
  const fullText = await served("/llms-full.txt");

  if (llmsPresent) {
    const parsed = parseLlmsTxt(llms!.body);
    const problems: Array<string | Said> = [...parsed.problems];
    const missing: string[] = [];

    const ownHosts = new Set(rendered.flatMap((item) => item.facts.links.filter((link) => link.rel === "canonical").map((link) => hostOf(link.href))).filter((host): host is string => host !== null));

    for (const link of parsed.links.slice(0, 20)) {
      const path = safePath(link.url);
      const host = hostOf(link.url);

      // Only the site's own addresses can be checked here; links to other sites are theirs.
      if (!path || (host !== null && !ownHosts.has(host) && !PLACEHOLDER_HOST.test(host))) continue;
      const got = await source.get(path);

      if (!got || got.status >= 400) missing.push(link.url);
    }
    if (missing.length) {
      // i18n: Search & AI, a problem with the site's llms.txt file. {count} is how many of its links lead nowhere; {links} lists up to five of them, separated by commas.
      problems.push(say({ id: "olyvc2a6", defaultMessage: "{count, plural, other {# of its links lead nowhere: {links}.}}" }, { count: missing.length, links: missing.slice(0, 5).join(", ") }));
    }
    const problem = problems.length ? spoken(sentences(problems)) : null;

    llmsReport = { present: true, url: "/llms.txt", valid: problems.length === 0, links: parsed.links.length, ...(problem ? { problem } : {}) };
    if (problem) findings.push(finding("agent-readable-broken", { rendered: true, key: "llms", evidence: { value: "/llms.txt", note: problem } }));
  }
  const eligible = rendered.filter((item) => !excludedFromAgents(item, kit));
  let advertised = 0;
  let reachable = 0;
  const unreachable: string[] = [];
  const withoutTwin: RenderedPage[] = [];

  for (const item of eligible) {
    const twin = item.facts.links.find((link) => link.rel === "alternate" && link.type === "text/markdown");

    if (!twin) {
      withoutTwin.push(item);
      continue;
    }
    advertised += 1;
    if (advertised > 10) continue;
    const path = safePath(new URL(twin.href, `http://local.invalid${item.urlPath}`).href);
    const got = path ? await source.get(path) : null;

    if (got && got.status === 200 && !/html/.test(got.type)) reachable += 1;
    else unreachable.push(twin.href);
  }
  if (unreachable.length) {
    // i18n: Search & AI, under the finding that the agent-readable version has problems, below the addresses of markdown copies that weren't served.
    const note = say({ id: "ooccrt3c", defaultMessage: "Pages advertise a markdown version that isn't served." });

    findings.push(finding("agent-readable-broken", { rendered: true, key: "twins", evidence: { values: unreachable.slice(0, 5), note: speak(note) } }));
  }
  // The kit promises a twin for every page it doesn't leave out on purpose; one without is a gap.
  if (kit?.agentReadable.markdownTwins && advertised > 0 && withoutTwin.length) {
    // i18n: Search & AI, under the finding that the agent-readable version has problems. {count} is how many pages have no markdown copy, {checked} how many were checked. Site kit is a product term.
    const note = say({ id: "chvcme8q", defaultMessage: "{checked, plural, other {{count} of # pages checked have no markdown version, though the site kit makes one for every page it doesn't leave out on purpose.}}" }, { count: withoutTwin.length, checked: eligible.length });

    findings.push(finding("agent-readable-broken", { rendered: true, key: "missing-twins", evidence: { pages: withoutTwin.slice(0, 8).map((item) => ({ url: item.urlPath, ...(item.facts.title ? { title: item.facts.title } : {}) })), note: speak(note) } }));
  }
  // A kit that writes llms.txt at build time: its absence from the preview is no finding.
  const previewOnly = !llmsPresent && source.kind === "preview" && Boolean(kit?.agentReadable.llmsTxt);

  if (!quick && !llmsPresent && !previewOnly && advertised === 0) {
    const note = kit
      ? /* i18n: Search & AI, under the finding that the site has no agent-readable version. {file} is the site's settings file; agentReadable is a setting's name in it: keep it as it is. Site kit is a product term. */ say({ id: "s77pv9cm", defaultMessage: "The site kit is set not to publish it ({file} → agentReadable)." }, { file: kit.file })
      : /* i18n: Search & AI, under the finding that the site has no agent-readable version. “Agent-readable version” is the name of a section of the Search & AI guide. */ say({ id: "lnpjv2tt", defaultMessage: "No /llms.txt, and no page advertises a markdown version. See “Agent-readable version” in the Search & AI guide for how to turn it on." });

    findings.push(finding("agent-readable-missing", { rendered: true, evidence: { note: speak(note) } }));
  }
  const published = [llmsPresent ? "llms.txt" : null, fullText ? "llms-full.txt" : null, agentPage ? "agent.md" : null].filter((name): name is string => name !== null);
  const where = source.kind;
  // Say which copy of the site was read: beside "This site publishes llms.txt" (the kit's setting), a bare
  // "no llms.txt is served" reads as a contradiction when only the preview was asked.
  const servedPart = quick
    ? null
    : published.length
      ? llmsPresent && !llmsReport.valid
        ? /* i18n: Search & AI, what an AI agent reads: the first part of a sentence whose parts are joined by semicolons. {files} lists file names, such as “llms.txt and agent.md”. */ say({ id: "nfmkbm5m", defaultMessage: "{where, select, preview {The preview serves {files} (llms.txt with problems)} other {The last build serves {files} (llms.txt with problems)}}" }, { where, files: listOf(published) })
        : /* i18n: Search & AI, what an AI agent reads: the first part of a sentence whose parts are joined by semicolons. {files} lists file names, such as “llms.txt and agent.md”. */ say({ id: "w8rjwyy2", defaultMessage: "{where, select, preview {The preview serves {files}} other {The last build serves {files}}}" }, { where, files: listOf(published) })
      : previewOnly
        ? /* i18n: Search & AI, what an AI agent reads: the first part of a sentence whose parts are joined by semicolons. Site kit is a product term. */ say({ id: "ea7nqbbs", defaultMessage: "The preview doesn't serve llms.txt; the site kit writes it when the site is built" })
        : /* i18n: Search & AI, what an AI agent reads: the first part of a sentence whose parts are joined by semicolons. */ say({ id: "yh310snh", defaultMessage: "{where, select, preview {The preview serves no llms.txt} other {The last build serves no llms.txt}}" }, { where });
  const first = servedPart === null ? "yes" : "no";
  const parts = [
    servedPart,
    advertised
      ? /* i18n: Search & AI, what an AI agent reads: a part of a sentence whose parts are joined by semicolons. {count} is how many pages have a markdown copy, {checked} how many were checked. */ say({ id: "djns09dn", defaultMessage: "{checked, plural, other {{count} of # pages checked have a markdown version}}" }, { count: advertised, checked: eligible.length })
      : /* i18n: Search & AI, what an AI agent reads: a part of a sentence whose parts are joined by semicolons. {checked} is how many pages were checked. {first} is yes when this part begins the sentence (English starts it with a capital). */ say({ id: "az60x93c", defaultMessage: "{first, select, yes {{checked, plural, other {None of the # pages checked has a markdown version}}} other {{checked, plural, other {none of the # pages checked has a markdown version}}}}" }, { first, checked: eligible.length }),
    eligible.length < rendered.length
      ? /* i18n: Search & AI, what an AI agent reads: the last part of a sentence whose parts are joined by semicolons. {count} is a number of pages. */ say({ id: "weqhd8tt", defaultMessage: "{count, plural, other {# left out on purpose (kept out of search, redirects or copies)}}" }, { count: rendered.length - eligible.length })
      : null,
  ].filter((part): part is Said => part !== null);
  // i18n: Search & AI, what an AI agent reads: one sentence. {parts} is its parts, joined by semicolons.
  const summary = say({ id: "cv9sy5sa", defaultMessage: "{parts}." }, { parts: clauses(parts) });

  return {
    report: {
      llmsTxt: llmsReport,
      markdownTwins: { checked: eligible.length, advertised, reachable },
      known: true,
      ...(quick ? {} : { agentPage, fullText }),
      summary: speak(summary),
      served: speak(summary),
    },
    findings,
    served: summary,
  };
}

/**
 * On a kit site, article details come from the data file's
 * `structuredData.articles`: adding the posts' collections there is the
 * whole fix. "auto" (the default) means pages that say they are articles;
 * naming collections makes it explicit, so the fix keeps any already named.
 */
function articleFix(kit: KitInfo | null, collections: string[]): FixProposal | null {
  if (!kit || !kit.exists || !collections.length) return null;
  const named = kit.articles === false || kit.articles === "auto" ? [] : kit.articles;
  const missing = collections.filter((id) => !named.includes(id));

  if (!missing.length) return null;
  const structured = kit.data.structuredData;
  const ops: EditOp[] =
    structured && typeof structured === "object" && !Array.isArray(structured)
      ? Array.isArray(structured.articles)
        ? missing.map((id, index) => ({ op: "insert" as const, path: ["structuredData", "articles"], index: named.length + index, value: id }))
        : [{ op: "set", path: ["structuredData", "articles"], value: [...named, ...missing] }]
      : [{ op: "set", path: ["structuredData"], value: { articles: missing } }];

  // i18n: Search & AI, one line of what a fix will change, in its confirmation. {collections} is a comma list of collection ids. Site kit is a product term.
  const summary = say({ id: "hi7afj6y", defaultMessage: "Add {collections} to the site kit's article collections" }, { collections: missing.join(", ") });

  return {
    // i18n: Search & AI, a button that adds collections to the site kit's list of article collections. {collections} names them (their ids, joined by “and”). Keep it short.
    label: speak(say({ id: "a2cluk7m", defaultMessage: "Describe {collections} as articles" }, { collections: listOf(missing, "every") })),
    after: JSON.stringify([...named, ...missing]),
    edits: [{ path: kit.file, ops, summary: speak(summary) }],
  };
}

function structuredSuggestions(model: SiteModel, rendered: RenderedPage[], types: Map<string, string[]>, kit: KitInfo | null = null, base = ""): Finding[] {
  const out: Finding[] = [];
  const dated = new Set(model.collections.filter((collection) => collection.dateField && collection.url).map((collection) => collection.id));
  const articles = rendered.filter((item) => item.page && dated.has(item.page.collection) && !isNoindex(item.facts) && !(types.get(pathKey(item.urlPath)) ?? []).some((type) => !/^(BreadcrumbList|WebSite|WebPage|Organization|ImageObject|Person|ListItem)$/.test(type)));

  if (articles.length) {
    // i18n: Search & AI, under the finding that posts could describe their author and date (article structured data). {count} is a number of posts; {author} is yes when the content has an author too.
    const note = say({ id: "ades5mn8", defaultMessage: "{count, plural, one {# rendered post with a date and no article details.} other {# rendered posts with a date and no article details.}} {author, select, yes {The content already has the headline, author and date.} other {The content already has the headline and date.}}" }, { count: articles.length, author: articles.some((item) => item.page?.author.value) ? "yes" : "no" });

    out.push(finding("jsonld-suggest-article", { rendered: true, fix: articleFix(kit, [...new Set(articles.map((item) => item.page!.collection))]), evidence: { pages: articles.slice(0, 12).map((item) => ({ path: item.page!.path, url: item.urlPath, ...(item.page!.title ? { title: item.page!.title.value } : {}) })), note: speak(note) } }));
  }
  const home = rendered.find((item) => pathKey(item.urlPath) === "/");

  if (home) {
    const homeTypes = types.get("/") ?? [];
    // Google gives site names to a domain or subdomain only, never a sub-directory: under a base path, WebSite doesn't apply.
    const missing = (base ? ["Organization"] : ["WebSite", "Organization"]).filter((type) => !homeTypes.some((t) => t === type || (type === "Organization" && /Organization|LocalBusiness|Corporation|Store|Restaurant/.test(t))));

    if (missing.length) {
      const which = missing.length === 2 ? "both" : missing[0] === "WebSite" ? "website" : "organization";
      // i18n: Search & AI, under the finding that the home page doesn't name the site and organisation. WebSite and Organization are schema.org type names: keep them as they are.
      const note = say({ id: "uhhqhtpn", defaultMessage: "{which, select, both {The home page has no WebSite or Organization details.} website {The home page has no WebSite details.} other {The home page has no Organization details.}}" }, { which });

      out.push(finding("jsonld-suggest-site", { rendered: true, url: "/", evidence: { values: missing, note: speak(note) } }));
    }
  }
  const deep = rendered.filter((item) => item.urlPath.split("/").filter(Boolean).length >= 2 && !isNoindex(item.facts) && !(types.get(pathKey(item.urlPath)) ?? []).includes("BreadcrumbList"));

  if (deep.length) {
    // i18n: Search & AI, under the finding that nested pages have no breadcrumb trail. {count} is a number of pages.
    const note = say({ id: "i8dhmhzw", defaultMessage: "{count, plural, one {# nested page checked.} other {# nested pages checked.}}" }, { count: deep.length });

    out.push(finding("jsonld-suggest-breadcrumbs", { rendered: true, evidence: { pages: deep.slice(0, 8).map((item) => ({ url: item.urlPath, ...(item.facts.title ? { title: item.facts.title } : {}) })), note: speak(note) } }));
  }
  return out;
}

function crawlerFindings(report: CrawlerReport, robotsText: string | null): Finding[] {
  if (!robotsText || !report.blocksEverything) return [];
  return [finding("robots-blocks-all", { evidence: { value: robotsText.split(/\r?\n/).filter((line) => /disallow:\s*\/\s*$/i.test(line)).slice(0, 3).join("\n") } })];
}

function assetFindings(robots: { file: import("./robots").RobotsFile | null; text: string | null }): Finding[] {
  if (!robots.file || !robots.text) return [];
  const blocked = ASSET_PATHS.filter((path) => !isAllowed(robots.file!, "googlebot", path).allowed && isAllowed(robots.file!, "googlebot", "/").allowed);

  if (!blocked.length) return [];
  // i18n: Search & AI, under the finding that robots.txt blocks the site's styles, scripts or images, below example paths. Googlebot is a crawler's name.
  const note = say({ id: "zc7g4c9e", defaultMessage: "Paths like these are refused to Googlebot." });

  return [finding("robots-blocks-assets", { evidence: { values: blocked, note: speak(note) } })];
}

function aiSearchFindings(report: CrawlerReport): Finding[] {
  if (report.blocksEverything || !report.readable) return [];
  return report.crawlers
    .filter((crawler) => crawler.purpose === "search" && !crawler.allowed)
    .map((crawler) => {
      // i18n: Search & AI, Site checks: the title of a finding that an AI assistant's search crawler is blocked. {crawler} is the crawler's name, such as “ChatGPT's search crawler”.
      const title = say({ id: "ambco4x9", defaultMessage: "{crawler} is blocked" }, { crawler: crawler.label });

      return { ...finding("ai-search-blocked", { key: crawler.token, title: speak(title), evidence: { value: crawler.token, note: crawler.ifBlocked } }), source: crawler.source };
    });
}

/** Writing robots.txt needs build mode; the engine enforces it, this only says so up front. */
function robotsWritable(model: SiteModel): boolean {
  return model.ai.allowBuild;
}

function summarize(counts: SeverityCounts, pages: number, render: RenderInfo): string {
  const parts: string[] = [];
  const total = counts.must + counts.should + counts.idea;

  parts.push(`Checked ${pages} ${pages === 1 ? "entry" : "entries"} in the content${render.source === "none" ? "" : ` and ${render.sampled} rendered page${render.sampled === 1 ? "" : "s"}${render.sampled < render.total ? ` (a sample of ${render.total})` : ""}`}.`);
  if (total === 0) parts.push("Nothing to fix or suggest.");
  else {
    const list = [counts.must ? `${counts.must} must fix` : null, counts.should ? `${counts.should} should fix` : null, counts.idea ? `${counts.idea} idea${counts.idea === 1 ? "" : "s"}` : null].filter(Boolean);

    parts.push(`${list.join(", ")}.`.replace(/^./, (c) => c.toUpperCase()));
  }
  if (render.source === "none") parts.push("Checks of the pages as visitors get them were skipped: start the preview or build the site to run them.");
  return parts.join(" ");
}

export interface PreparedAudit {
  model: SiteModel;
  pages: ContentPage[];
  reused: number;
  newest: number;
  context: ContentContext;
  /** The site files the audit looks at (robots, redirects, code routes, the site kit). */
  files: string[];
  /** The site kit, when the site uses it. */
  kit: KitInfo | null;
  /** Words each rendered page was sent with, once rendered checks ran. */
  renderedWords?: Map<string, number>;
}

/**
 * Dynamic routes written in code ("blog/tags/[tag]/[...page].astro"), as
 * tests on an address. The engine's link check can't know which values
 * such a route makes; a "broken" link one of them could answer is said
 * with less certainty until the rendered site confirms it.
 */
function codeRoutes(model: SiteModel, files: string[]): RegExp[] {
  if (!model.routesDir) return [];
  const dir = model.routesDir.replace(/\/+$/, "");

  return files
    .filter((file) => file.startsWith(`${dir}/`) && /\.(astro|md|mdx|ts|js|html)$/.test(file) && /\[[^\]]+\]/.test(file))
    .map((file) => {
      const route = file
        .slice(dir.length)
        .replace(/\.(astro|md|mdx|ts|js|html)$/, "")
        .replace(/\/index$/, "")
        .split("/")
        .map((segment) => (/^\[\.\.\.[^\]]+\]$/.test(segment) ? "(?:.*)" : segment.replace(/\[[^\]]+\]/g, "[^/]+").replace(/[.+?^${}()|\\]/g, (c) => (c === "^" ? c : `\\${c}`))))
        .join("/");

      return new RegExp(`^${route.replace(/\/\(\?:\.\*\)/g, "(?:/.*)?")}/?$`, "i");
    });
}

/** A broken-link verdict checked against the rendered site, or made less certain when code may make the page. */
async function settleBrokenLinks(findings: Finding[], source: RenderSource | null, routes: RegExp[]): Promise<Finding[]> {
  const out: Finding[] = [];

  for (const item of findings) {
    if (item.code !== "link-broken" || !item.evidence.value || item.fix) {
      out.push(item);
      continue;
    }
    const target = item.evidence.value.split(/[?#]/)[0]!;

    if (source) {
      const got = await source.get(target);

      if (got && got.status < 400) continue;
      // i18n: Search & AI, under a finding about a link to a page that doesn't exist: the rendered site has none there either.
      const either = say({ id: "y863x0wj", defaultMessage: "{where, select, preview {The preview has no page there either.} other {The build has no page there either.}}" }, { where: source.kind });

      out.push({ ...item, rendered: true, evidence: { ...item.evidence, note: spoken(item.evidence.note ? sentences([item.evidence.note, either]) : either) } });
      continue;
    }
    if (routes.some((route) => route.test(target))) {
      // i18n: Search & AI, under a finding about a link to a page that may not exist.
      const note = say({ id: "xitzdy8t", defaultMessage: "No content entry lives at this address, but a page the site's code makes might. Start the preview or build the site to confirm." });

      out.push({ ...item, severity: "should", evidence: { ...item.evidence, note: speak(note) } });
      continue;
    }
    out.push(item);
  }
  return out;
}

async function prepare(site: SiteService, options: AuditOptions, only?: string): Promise<PreparedAudit> {
  const model = await site.model();
  const state = stateFor(site);
  const collected = await collect(site, model, state, only);
  // One listing of the site's own files serves robots, redirects and code routes.
  const routes = model.routesDir ? `,${model.routesDir.replace(/\/+$/, "")}/**/*` : "";
  const files = await site.listFiles({ glob: `{_redirects,public/_redirects,static/_redirects,netlify.toml,vercel.json,${ROBOTS_GLOB.slice(1, -1)},${KIT_GLOB.slice(1, -1)}${routes}}` }).catch(() => [] as string[]);
  const kit = await detectKit(site, files);
  const redirects = await readRedirects(site, model, files);
  // Moves only matter for links that are broken; reading the pending changes is slow on big sites.
  const broken = collected.pages.some((page) => page.issues.some((issue) => issue.code === "broken-link"));
  const moves = broken ? await pendingMoves(site, model, collected.pages) : new Map<string, string>();
  const context: ContentContext = { model, pages: collected.pages, siteName: model.name, now: options.now ?? new Date(), redirects, moves };

  return { model, ...collected, context, files, kit };
}

function contentFindings(prepared: PreparedAudit): Finding[] {
  const { context: ctx, model, pages } = prepared;
  const out: Finding[] = [];
  const nav = navTargets(model, pages);

  for (const page of pages) {
    out.push(...titleChecks(ctx, page), ...descriptionChecks(page), ...imageChecks(page), ...linkChecks(ctx, page), ...noindexChecks(ctx, page, nav), ...placeholderChecks(page), ...headingContentChecks(page), ...aiContentChecks(ctx, page), ...bylineChecks(ctx, page), ...upcomingChecks(ctx, page));
  }
  out.push(...duplicateChecks(ctx), ...slashChecks(ctx), ...exampleAddressChecks(pages), ...qualityChecks(ctx, listingKeys(model), prepared.renderedWords));
  return out;
}

/**
 * The content checks alone, over entries already read — no files, no git,
 * no rendering. For callers that hold entries themselves (the app's
 * fixture backend); the real audit is auditSite.
 */
export function auditEntries(model: SiteModel, entries: Entry[], options: { now?: Date } = {}): Finding[] {
  const pages = entries
    .filter((entry) => !isRedirectsFile(model, entry.path))
    .map((entry) => {
      const collection = model.collections.find((c) => c.id === entry.collection);

      return collection ? readContentPage(entry, collection) : null;
    })
    .filter((page): page is ContentPage => page !== null);
  const context: ContentContext = { model, pages, siteName: model.name, now: options.now ?? new Date(), redirects: [], moves: new Map() };
  const findings = contentFindings({ model, pages, reused: 0, newest: 0, context, files: [], kit: null });

  findings.push(...orphanChecks(context, contentInbound(pages), topLevel(model), say(ORPHAN_IN_CONTENT)));
  return sortFindings(dedupe(findings));
}

/** Pages collections whose entries sit at the top of the site: the code doesn't list them, a menu or a link must. */
function topLevel(model: SiteModel): (page: ContentPage) => boolean {
  const ids = new Set(model.collections.filter((collection) => collection.url && /^\/?\{slug\}/.test(collection.url)).map((collection) => collection.id));

  return (page) => ids.has(page.collection);
}

export async function auditSite(site: SiteService, options: AuditOptions = {}): Promise<SiteAudit> {
  const started = Date.now();
  const prepared = await prepare(site, options);
  const cap = options.renderCap ?? DEFAULT_RENDER_CAP;
  const source = options.render === "off" ? null : await findRenderSource(site, prepared.model, prepared.newest);
  const visiblePages = prepared.pages.filter((page) => page.isPage && !page.draft).length;
  const render = source ? await renderedAudit(site, source, prepared.model, prepared.pages, cap, prepared.context.siteName, prepared.kit) : noRender(visiblePages, cap, options.render === "off" ? say(RENDER_OFF) : say(NO_RENDER_SOURCE), prepared.kit);
  const robots = await readRobots(site, source, prepared.files, prepared.kit);
  const crawlers = crawlerReport(robots, robotsWritable(prepared.model));
  prepared.renderedWords = new Map(render.pages.map((item) => [pathKey(item.urlPath), wordCount(item.facts.text)]));
  let findings = await settleBrokenLinks(contentFindings(prepared), source, source ? [] : codeRoutes(prepared.model, prepared.files));
  const inbound = contentInbound(prepared.pages);

  if (render.complete) {
    for (const item of render.pages) {
      for (const anchor of item.facts.anchors) {
        if (!/^\/(?!\/)/.test(anchor.href)) continue;
        const key = pathKey(anchor.href);
        const set = inbound.get(key) ?? new Set<string>();

        set.add(item.page?.path ?? item.urlPath);
        inbound.set(key, set);
      }
    }
    // i18n: Search & AI, under the finding that nothing links to a page, when the rendered site was read too.
    const how = say({ id: "gv562m4b", defaultMessage: "No page of the rendered site and no content file links here." });

    findings.push(...orphanChecks(prepared.context, inbound, (page) => page.url !== null, how));
  } else {
    // i18n: Search & AI, under the finding that nothing links to a page, when only the content files were read.
    const how = say({ id: "er8gtcua", defaultMessage: "No page, menu or settings file in the content links here. (Pages written in code, such as a blog index, aren't counted without a preview or build.)" });

    findings.push(...orphanChecks(prepared.context, inbound, topLevel(prepared.model), how));
  }
  findings.push(...crawlerFindings(crawlers, robots.text), ...assetFindings(robots), ...aiSearchFindings(crawlers));
  // A placeholder address found in the content explains the rendered one.
  if (findings.some((item) => item.code === "placeholder-address" && /^https?:/.test(item.evidence.value ?? ""))) render.findings = render.findings.filter((item) => item.code !== "site-url-placeholder");
  findings.push(...render.findings);
  findings = sortFindings(dedupe(findings));
  if (options.groups?.length) findings = findings.filter((item) => options.groups!.includes(item.group));
  const counts = countOf(findings);
  const byGroup = Object.fromEntries(GROUP_ORDER.map((group) => [group, countOf(findings.filter((item) => item.group === group))])) as Record<FindingGroup, SeverityCounts>;
  const skipped = render.info.source === "none" ? checkCatalogue().filter((check) => check.needsRender).map((check) => ({ code: check.code, reason: render.info.detail })) : [];
  const state = stateFor(site);

  state.last = { at: Date.now(), findings: new Map(findings.map((item) => [item.id, item])), hashes: new Map(prepared.pages.map((page) => [page.path, page.hash])) };
  return {
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    pages: { checked: prepared.pages.length, reused: prepared.reused },
    rendering: render.info,
    counts,
    byGroup,
    summary: summarize(counts, prepared.pages.length, render.info),
    findings,
    skipped: [...skipped, { code: "link-external-dead", reason: speak(say(EXTERNAL_OFF)) }],
    crawlers,
    agentReadable: render.agent,
    checks: checkCatalogue(),
  };
}

function addressFor(model: SiteModel, url: string | null): string {
  let host = "your-site";

  try {
    if (model.urls.production) host = new URL(model.urls.production).host;
  } catch {
    // Keep the neutral name.
  }
  const parts = (url ?? "/").split("/").filter(Boolean);

  return [host.replace(/^www\./, ""), ...parts].join(" › ");
}

export function resultPreview(model: SiteModel, page: ContentPage | null, rendered: RenderedPage | null): ResultPreview {
  const renderedTitle = rendered?.facts.title ?? null;
  const contentTitle = page?.title?.value ?? null;
  const title = renderedTitle ?? contentTitle ?? "";
  const renderedDescription = rendered?.facts.metas.get("description") ?? null;
  const contentDescription = page?.description?.value ?? null;
  const description = renderedDescription ?? contentDescription ?? "";
  const shownTitle = fitWidth(title, DISPLAY.title.fontPx, DISPLAY.title.limit);
  const shownDescription = fitWidth(description, DISPLAY.description.fontPx, DISPLAY.description.limit);

  return {
    title,
    titleFrom: renderedTitle ? "rendered" : contentTitle ? "content" : "none",
    shownTitle: shownTitle.shown,
    titleWidth: textWidth(title, DISPLAY.title.fontPx),
    titleLimit: DISPLAY.title.limit,
    address: addressFor(model, page?.url ?? rendered?.urlPath ?? null),
    description,
    descriptionFrom: renderedDescription ? "rendered" : contentDescription ? "content" : "none",
    shownDescription: shownDescription.shown,
    ...(page?.title?.field ? { titleField: page.title.field } : {}),
    ...(page?.descriptionField ? { descriptionField: page.descriptionField } : {}),
  };
}

/**
 * One entry, fast enough for the editor: this entry is re-read, the rest of
 * the site comes from the cache (so duplicates and links are still judged
 * against the whole site), and only this page is rendered.
 */
export async function auditEntry(site: SiteService, path: string, options: AuditOptions = {}): Promise<EntryAudit> {
  const state = stateFor(site);

  if (state.pages.size === 0) await prepare(site, options);
  const prepared = await prepare(site, options, path);
  const page = prepared.pages.find((item) => item.path === path) ?? null;
  const entry = page ? null : await site.readEntry(path);
  const url = page?.url ?? entry?.url ?? null;
  const source = options.render === "off" || !url ? null : await findRenderSource(site, prepared.model, prepared.newest);
  const render = source && url ? await renderedAudit(site, source, prepared.model, prepared.pages, 1, prepared.context.siteName, prepared.kit, url) : noRender(
          1,
          1,
          url
            ? /* i18n: Search & AI, how one page was checked: nothing rendered was found. */ say({ id: "lzmkviry", defaultMessage: "Neither a running preview nor a build of the site was found, so only the content was checked." })
            : /* i18n: Search & AI, how one entry was checked: it has no page of its own (a data file, or an entry the site doesn't publish as a page). */ say({ id: "rl058ypx", defaultMessage: "This entry has no page of its own." }),
          prepared.kit,
        );
  const mine = (item: Finding) => item.path === path || (url !== null && item.url === url) || Boolean(item.evidence.pages?.some((ref) => ref.path === path) && item.scope === "site");
  const findings = sortFindings(dedupe([...contentFindings(prepared).filter(mine), ...render.findings.filter(mine)]));
  const rendered = render.pages[0] ?? null;

  return {
    path,
    url,
    title: page?.title?.value ?? entry?.title ?? path,
    findings,
    preview: resultPreview(prepared.model, page, rendered),
    structuredData: rendered ? (render.types.get(pathKey(rendered.urlPath)) ?? []) : null,
    rendering: render.info,
    counts: countOf(findings),
  };
}

/** The last full audit's finding, by id (fixes and batches act on what the person saw). */
export function lastFinding(site: SiteService, id: string): { finding: Finding; hash: string | undefined } | null {
  const last = stateFor(site).last;
  const item = last?.findings.get(id);

  return item ? { finding: item, hash: item.path ? last!.hashes.get(item.path) : undefined } : null;
}

export function lastFindings(site: SiteService): Finding[] {
  return [...(stateFor(site).last?.findings.values() ?? [])];
}

export function catalogueEntry(code: string) {
  return spec(code as CheckCode);
}
