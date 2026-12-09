/**
 * The primary sources behind every "documented" finding, with the date each
 * page was read. docs/seo-and-ai-visibility.md lists the same pages; keep
 * the two together when a platform changes its guidance.
 */
import { say, type Said } from "../messages/said";
import type { SourceRef } from "./types";

const CHECKED = "2026-11-23";

/** A source as written here: who publishes it (a name, never translated), the page's name and its address. */
interface Source {
  owner: string;
  label: Said;
  url: string;
}

function source(owner: string, label: Said, url: string): Source {
  return { owner, label, url };
}

export const SOURCES = {
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/appearance/title-link). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleTitles: source("Google", say({ id: "wau9gbar", defaultMessage: "Google Search Central — title links" }), "https://developers.google.com/search/docs/appearance/title-link"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/appearance/snippet). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleSnippets: source("Google", say({ id: "f28m55hw", defaultMessage: "Google Search Central — snippets and meta descriptions" }), "https://developers.google.com/search/docs/appearance/snippet"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/appearance/google-images). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleImages: source("Google", say({ id: "bk15fqr3", defaultMessage: "Google Search Central — image SEO" }), "https://developers.google.com/search/docs/appearance/google-images"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleCanonical: source("Google", say({ id: "r62q5192", defaultMessage: "Google Search Central — consolidating duplicate URLs" }), "https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleSitemaps: source("Google", say({ id: "f3puxuk3", defaultMessage: "Google Search Central — build a sitemap" }), "https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/crawling-indexing/robots/intro). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleRobots: source("Google", say({ id: "ls169vym", defaultMessage: "Google Search Central — robots.txt introduction" }), "https://developers.google.com/search/docs/crawling-indexing/robots/intro"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleRobotsMeta: source("Google", say({ id: "t5h31ktw", defaultMessage: "Google Search Central — robots meta tag" }), "https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/fundamentals/seo-starter-guide). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleStarter: source("Google", say({ id: "df28d7wz", defaultMessage: "Google Search Central — SEO starter guide" }), "https://developers.google.com/search/docs/fundamentals/seo-starter-guide"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/fundamentals/creating-helpful-content). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleHelpful: source("Google", say({ id: "oja3v5ia", defaultMessage: "Google Search Central — creating helpful content" }), "https://developers.google.com/search/docs/fundamentals/creating-helpful-content"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/fundamentals/ai-optimization-guide). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleAi: source("Google", say({ id: "daxvmyhr", defaultMessage: "Google Search Central — optimizing for generative AI features" }), "https://developers.google.com/search/docs/fundamentals/ai-optimization-guide"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/appearance/structured-data/search-gallery). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleGallery: source("Google", say({ id: "v6vrcr3b", defaultMessage: "Google Search Central — structured data search gallery" }), "https://developers.google.com/search/docs/appearance/structured-data/search-gallery"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/updates). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleUpdates: source("Google", say({ id: "kijjpsrz", defaultMessage: "Google Search Central — documentation updates (FAQ rich results retired 7 May 2026)" }), "https://developers.google.com/search/updates"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/appearance/structured-data/article). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleArticle: source("Google", say({ id: "npxj4cpq", defaultMessage: "Google Search Central — Article structured data" }), "https://developers.google.com/search/docs/appearance/structured-data/article"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/appearance/structured-data/breadcrumb). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleBreadcrumb: source("Google", say({ id: "t1lj7egj", defaultMessage: "Google Search Central — Breadcrumb structured data" }), "https://developers.google.com/search/docs/appearance/structured-data/breadcrumb"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/appearance/structured-data/organization). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleOrganization: source("Google", say({ id: "m6c7m330", defaultMessage: "Google Search Central — Organization structured data" }), "https://developers.google.com/search/docs/appearance/structured-data/organization"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/appearance/site-names). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleSiteNames: source("Google", say({ id: "fqjjagjs", defaultMessage: "Google Search Central — site names (WebSite structured data)" }), "https://developers.google.com/search/docs/appearance/site-names"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/appearance/structured-data/event). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleEvent: source("Google", say({ id: "x55by4ms", defaultMessage: "Google Search Central — Event structured data" }), "https://developers.google.com/search/docs/appearance/structured-data/event"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/appearance/structured-data/local-business). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleLocalBusiness: source("Google", say({ id: "fwsrd6lv", defaultMessage: "Google Search Central — LocalBusiness structured data" }), "https://developers.google.com/search/docs/appearance/structured-data/local-business"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/appearance/structured-data/product-snippet). Google Search Central is Google's name for its documentation: use the name Google gives it in your language.
  googleProduct: source("Google", say({ id: "nrw1tkyh", defaultMessage: "Google Search Central — Product snippets" }), "https://developers.google.com/search/docs/appearance/structured-data/product-snippet"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers). Names of organisations, products and papers stay as they are.
  googleCrawlers: source("Google", say({ id: "ukojfpwe", defaultMessage: "Google — common crawlers (Google-Extended)" }), "https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://developers.openai.com/api/docs/bots). Names of organisations, products and papers stay as they are.
  openaiBots: source("OpenAI", say({ id: "uthsb46y", defaultMessage: "OpenAI — overview of OpenAI crawlers" }), "https://developers.openai.com/api/docs/bots"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler). Names of organisations, products and papers stay as they are.
  anthropicBots: source("Anthropic", say({ id: "wdxvxpyv", defaultMessage: "Anthropic — how site owners can block Anthropic's crawlers" }), "https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://docs.perplexity.ai/guides/bots). Names of organisations, products and papers stay as they are.
  perplexityBots: source("Perplexity", say({ id: "sd3hzlrh", defaultMessage: "Perplexity — Perplexity crawlers" }), "https://docs.perplexity.ai/guides/bots"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://support.apple.com/en-us/119829). Names of organisations, products and papers stay as they are.
  appleBots: source("Apple", say({ id: "jamsbo4q", defaultMessage: "Apple — about Applebot" }), "https://support.apple.com/en-us/119829"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://commoncrawl.org/ccbot). Names of organisations, products and papers stay as they are.
  ccbot: source("Common Crawl", say({ id: "vmcefoah", defaultMessage: "Common Crawl — CCBot" }), "https://commoncrawl.org/ccbot"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://llmstxt.org/). Names of organisations, products and papers stay as they are.
  llmsTxt: source("llmstxt.org", say({ id: "etd49tn2", defaultMessage: "llms.txt proposal (Jeremy Howard, v2)" }), "https://llmstxt.org/"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://ahrefs.com/blog/llmstxt-study/). Names of organisations, products and papers stay as they are.
  ahrefsLlms: source("Ahrefs", say({ id: "gqg4lvgv", defaultMessage: "Ahrefs — llms.txt study, 137,210 domains (June 2026)" }), "https://ahrefs.com/blog/llmstxt-study/"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://arxiv.org/abs/2311.09735). Names of organisations, products and papers stay as they are.
  geoPaper: source("Aggarwal et al.", say({ id: "yhomaked", defaultMessage: "Aggarwal et al., GEO: Generative Engine Optimization (KDD 2024)" }), "https://arxiv.org/abs/2311.09735"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://web.dev/articles/optimize-cls). Names of organisations, products and papers stay as they are.
  webdevCls: source("web.dev", say({ id: "aas6hw8r", defaultMessage: "web.dev — optimize Cumulative Layout Shift" }), "https://web.dev/articles/optimize-cls"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://web.dev/articles/serve-responsive-images). Names of organisations, products and papers stay as they are.
  webdevImages: source("web.dev", say({ id: "hjhi3w6q", defaultMessage: "web.dev — serve responsive images" }), "https://web.dev/articles/serve-responsive-images"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://www.w3.org/WAI/WCAG22/Techniques/failures/F30). W3C, WCAG and WAI are names.
  wcagF30: source("W3C", say({ id: "wdt9b95h", defaultMessage: "W3C WCAG 2.2 — failure F30 (text alternatives that aren't alternatives)" }), "https://www.w3.org/WAI/WCAG22/Techniques/failures/F30"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://www.w3.org/WAI/tutorials/images/decision-tree/). W3C, WCAG and WAI are names.
  waiAlt: source("W3C", say({ id: "ashtt456", defaultMessage: "W3C WAI — alt decision tree" }), "https://www.w3.org/WAI/tutorials/images/decision-tree/"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://www.w3.org/WAI/tutorials/page-structure/headings/). W3C, WCAG and WAI are names.
  waiHeadings: source("W3C", say({ id: "bf85wwav", defaultMessage: "W3C WAI — headings" }), "https://www.w3.org/WAI/tutorials/page-structure/headings/"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context). W3C, WCAG and WAI are names.
  wcagLinkPurpose: source("W3C", say({ id: "frk0td5h", defaultMessage: "W3C WCAG 2.2 — link purpose (in context)" }), "https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://blogs.bing.com/webmaster/July-2025/Keeping-Content-Discoverable-with-Sitemaps-in-AI-Powered-Search). Names of organisations, products and papers stay as they are.
  bingSitemaps: source("Bing", say({ id: "ag4ci6gj", defaultMessage: "Bing Webmaster Blog — sitemaps in AI-powered search (31 July 2025)" }), "https://blogs.bing.com/webmaster/July-2025/Keeping-Content-Discoverable-with-Sitemaps-in-AI-Powered-Search"),
  // i18n: Search & AI, the name of the page a finding cites as its source, beside a link to it (https://www.rfc-editor.org/rfc/rfc9309). Names of organisations, products and papers stay as they are.
  rfc9309: source("RFC 9309", say({ id: "in4iaus2", defaultMessage: "RFC 9309 — Robots Exclusion Protocol" }), "https://www.rfc-editor.org/rfc/rfc9309"),
} as const satisfies Record<string, Source>;

export type SourceId = keyof typeof SOURCES;

/** A source as a finding or a crawler cites it, its name put into words by `put` (`speak`; `englishOf` for the kit's English catalogue). */
export function sourceRef(id: SourceId, put: (label: Said) => string): SourceRef {
  const { owner, label, url } = SOURCES[id];

  return { owner, label: put(label), url, checked: CHECKED };
}
