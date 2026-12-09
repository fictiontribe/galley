/**
 * Every check the audit runs, in one table: its group, how serious it is,
 * what kind of statement it makes, whether it needs the rendered pages, and
 * the plain sentence that says why it matters. Findings take their `why` and
 * `source` from here, so the wording and the evidence class can't drift
 * between the screen, the assistant and the docs.
 *
 * Checks that were considered and left out because the sources don't
 * support them are listed in docs/seo-and-ai-visibility.md ("What Galley
 * deliberately doesn't check").
 */
import { say, type Said } from "../messages/said";
import type { SourceId } from "./sources";
import type { FindingGroup, FindingKind, FindingSeverity } from "./types";

export interface Spec {
  group: FindingGroup;
  severity: FindingSeverity;
  kind: FindingKind;
  needsRender: boolean;
  network?: boolean;
  title: Said;
  why: Said;
  source?: SourceId;
}

const SPECS = {
  // ── titles & descriptions
  "title-missing": {
    group: "titles", severity: "must", kind: "measurable", needsRender: false, source: "googleTitles",
    // i18n: Search & AI, Site checks: the title of a finding in the group about titles and descriptions (check title-missing). What is wrong, in a few words.
    title: say({ id: "uv422bzg", defaultMessage: "No page title" }),
    // i18n: Search & AI, Site checks: why the finding “No page title” matters, shown under it.
    why: say({ id: "pqdjj72w", defaultMessage: "Search results and AI assistants name a page by its title; without one they make one up from whatever text they find." }),
  },
  "title-duplicate": {
    group: "titles", severity: "should", kind: "documented", needsRender: false, source: "googleTitles",
    // i18n: Search & AI, Site checks: the title of a finding in the group about titles and descriptions (check title-duplicate). What is wrong, in a few words.
    title: say({ id: "ynxfloal", defaultMessage: "Same title as other pages" }),
    // i18n: Search & AI, Site checks: why the finding “Same title as other pages” matters, shown under it.
    why: say({ id: "cxpq1r5s", defaultMessage: "Google asks for a distinct title on each page: identical titles make pages hard to tell apart in results." }),
  },
  "title-long": {
    group: "titles", severity: "idea", kind: "documented", needsRender: false, source: "googleTitles",
    // i18n: Search & AI, Site checks: the title of a finding in the group about titles and descriptions (check title-long). What is wrong, in a few words.
    title: say({ id: "p9k4pesj", defaultMessage: "Title likely cut short in results" }),
    // i18n: Search & AI, Site checks: why the finding “Title likely cut short in results” matters, shown under it.
    why: say({ id: "frihcoag", defaultMessage: "Google sets no length limit but cuts titles to fit the screen, so the end of a long title may not be seen." }),
  },
  "title-short": {
    group: "titles", severity: "idea", kind: "documented", needsRender: false, source: "googleTitles",
    // i18n: Search & AI, Site checks: the title of a finding in the group about titles and descriptions (check title-short). What is wrong, in a few words.
    title: say({ id: "idjheerg", defaultMessage: "Title says almost nothing" }),
    // i18n: Search & AI, Site checks: why the finding “Title says almost nothing” matters, shown under it.
    why: say({ id: "wdxlcsft", defaultMessage: "Google lists half-empty titles as a reason it rewrites the title shown in results." }),
  },
  "title-brand-repeated": {
    group: "titles", severity: "should", kind: "documented", needsRender: false, source: "googleTitles",
    // i18n: Search & AI, Site checks: the title of a finding in the group about titles and descriptions (check title-brand-repeated). What is wrong, in a few words.
    title: say({ id: "d0lg5gs7", defaultMessage: "Site name appears twice in the title" }),
    // i18n: Search & AI, Site checks: why the finding “Site name appears twice in the title” matters, shown under it.
    why: say({ id: "uwqk6d81", defaultMessage: "Google lists repeated site names as a reason it rewrites the title shown in results." }),
  },
  "description-missing": {
    group: "titles", severity: "should", kind: "documented", needsRender: false, source: "googleSnippets",
    // i18n: Search & AI, Site checks: the title of a finding in the group about titles and descriptions (check description-missing). What is wrong, in a few words.
    title: say({ id: "epfo8r3s", defaultMessage: "No description shown in results" }),
    // i18n: Search & AI, Site checks: why the finding “No description shown in results” matters, shown under it.
    why: say({ id: "kd2u8p3o", defaultMessage: "Google uses a page's description for the snippet when it describes the page better than the page's own text; each page should have its own." }),
  },
  "description-duplicate": {
    group: "titles", severity: "should", kind: "documented", needsRender: false, source: "googleSnippets",
    // i18n: Search & AI, Site checks: the title of a finding in the group about titles and descriptions (check description-duplicate). What is wrong, in a few words.
    title: say({ id: "aehak7lp", defaultMessage: "Same description as other pages" }),
    // i18n: Search & AI, Site checks: why the finding “Same description as other pages” matters, shown under it.
    why: say({ id: "ahxtln96", defaultMessage: "Google says identical or similar descriptions across a site aren't helpful." }),
  },
  "description-short": {
    group: "titles", severity: "idea", kind: "documented", needsRender: false, source: "googleSnippets",
    // i18n: Search & AI, Site checks: the title of a finding in the group about titles and descriptions (check description-short). What is wrong, in a few words.
    title: say({ id: "i9qjsnqd", defaultMessage: "Description is very short" }),
    // i18n: Search & AI, Site checks: why the finding “Description is very short” matters, shown under it.
    why: say({ id: "wik4knkm", defaultMessage: "Google suggests descriptions that aren't too short: specific, detailed ones work better." }),
  },
  "description-long": {
    group: "titles", severity: "idea", kind: "documented", needsRender: false, source: "googleSnippets",
    // i18n: Search & AI, Site checks: the title of a finding in the group about titles and descriptions (check description-long). What is wrong, in a few words.
    title: say({ id: "oux6bbjq", defaultMessage: "Description far longer than results show" }),
    // i18n: Search & AI, Site checks: why the finding “Description far longer than results show” matters, shown under it.
    why: say({ id: "cvp4dkn1", defaultMessage: "Google sets no limit but cuts snippets to fit the screen, so most of a very long description isn't seen." }),
  },

  // ── headings & content
  "h1-missing": {
    group: "content", severity: "should", kind: "documented", needsRender: true, source: "googleTitles",
    // i18n: Search & AI, Site checks: the title of a finding in the group about headings and content (check h1-missing). What is wrong, in a few words.
    title: say({ id: "imjtpozz", defaultMessage: "No main heading" }),
    // i18n: Search & AI, Site checks: why the finding “No main heading” matters, shown under it.
    why: say({ id: "psbif8a4", defaultMessage: "Google uses the page's main visible heading as one source for the title it shows, and recommends making the main title the first h1." }),
  },
  "h1-multiple": {
    group: "content", severity: "idea", kind: "judgement", needsRender: true, source: "waiHeadings",
    // i18n: Search & AI, Site checks: the title of a finding in the group about headings and content (check h1-multiple). What is wrong, in a few words.
    title: say({ id: "dkbqw94k", defaultMessage: "More than one main heading" }),
    // i18n: Search & AI, Site checks: why the finding “More than one main heading” matters, shown under it.
    why: say({ id: "etvrapml", defaultMessage: "Google says the number of headings doesn't matter for search; a single main heading still makes the page's subject plain to readers and screen readers." }),
  },
  "heading-skip": {
    group: "content", severity: "idea", kind: "documented", needsRender: true, source: "waiHeadings",
    // i18n: Search & AI, Site checks: the title of a finding in the group about headings and content (check heading-skip). What is wrong, in a few words.
    title: say({ id: "rbwr4wpw", defaultMessage: "Heading levels skip a step" }),
    // i18n: Search & AI, Site checks: why the finding “Heading levels skip a step” matters, shown under it.
    why: say({ id: "cail5kw5", defaultMessage: "Skipped heading levels confuse screen-reader users (W3C). Google says heading order doesn't matter for search, so this is about readers, not rankings." }),
  },
  "heading-decoration": {
    group: "content", severity: "idea", kind: "judgement", needsRender: false, source: "waiHeadings",
    // i18n: Search & AI, Site checks: the title of a finding in the group about headings and content (check heading-decoration). What is wrong, in a few words.
    title: say({ id: "jn8mw9mh", defaultMessage: "A heading that isn't a heading" }),
    // i18n: Search & AI, Site checks: why the finding “A heading that isn't a heading” matters, shown under it.
    why: say({ id: "j7kv0g6e", defaultMessage: "Headings that are empty, a symbol, or a whole paragraph give readers and tools a misleading outline of the page." }),
  },
  "long-no-subheads": {
    group: "content", severity: "idea", kind: "documented", needsRender: false, source: "googleAi",
    // i18n: Search & AI, Site checks: the title of a finding in the group about headings and content (check long-no-subheads). What is wrong, in a few words.
    title: say({ id: "khdpmiu0", defaultMessage: "Long page with no subheadings" }),
    // i18n: Search & AI, Site checks: why the finding “Long page with no subheadings” matters, shown under it.
    why: say({ id: "alggdbto", defaultMessage: "Google's guide to its AI features recommends clear organisation with headings and sections; long unbroken text is hard to scan." }),
  },
  "thin-page": {
    group: "content", severity: "idea", kind: "judgement", needsRender: false, source: "googleStarter",
    // i18n: Search & AI, Site checks: the title of a finding in the group about headings and content (check thin-page). What is wrong, in a few words.
    title: say({ id: "opr2toua", defaultMessage: "Very little text" }),
    // i18n: Search & AI, Site checks: why the finding “Very little text” matters, shown under it.
    why: say({ id: "bvwlpgz3", defaultMessage: "Google has no word count target. A page with almost no text gives readers and AI assistants little to understand or quote." }),
  },
  "near-duplicate": {
    group: "content", severity: "idea", kind: "judgement", needsRender: false, source: "googleCanonical",
    // i18n: Search & AI, Site checks: the title of a finding in the group about headings and content (check near-duplicate). What is wrong, in a few words.
    title: say({ id: "i94rtu0a", defaultMessage: "Nearly the same as another page" }),
    // i18n: Search & AI, Site checks: why the finding “Nearly the same as another page” matters, shown under it.
    why: say({ id: "z6v8dqy4", defaultMessage: "Duplicate content isn't against Google's rules, but Google picks one of the copies to show; near-copies compete with each other." }),
  },
  "placeholder-text": {
    group: "content", severity: "must", kind: "measurable", needsRender: false,
    // i18n: Search & AI, Site checks: the title of a finding in the group about headings and content (check placeholder-text). What is wrong, in a few words.
    title: say({ id: "ff0tp4y7", defaultMessage: "Placeholder text left in" }),
    // i18n: Search & AI, Site checks: why the finding “Placeholder text left in” matters, shown under it.
    why: say({ id: "m3z8wpqu", defaultMessage: "Visitors, search engines and AI assistants will read and repeat it as if it were true." }),
  },
  "placeholder-address": {
    group: "content", severity: "should", kind: "measurable", needsRender: false,
    // i18n: Search & AI, Site checks: the title of a finding in the group about headings and content (check placeholder-address). What is wrong, in a few words.
    title: say({ id: "agexd7j5", defaultMessage: "Example address left in" }),
    // i18n: Search & AI, Site checks: why the finding “Example address left in” matters, shown under it.
    why: say({ id: "tdwutvw2", defaultMessage: "example.com addresses are reserved for examples: nobody receives mail or visits there." }),
  },
  "date-past-upcoming": {
    group: "content", severity: "should", kind: "judgement", needsRender: false,
    // i18n: Search & AI, Site checks: the title of a finding in the group about headings and content (check date-past-upcoming). What is wrong, in a few words.
    title: say({ id: "knoswled", defaultMessage: "Presented as upcoming, but the date has passed" }),
    // i18n: Search & AI, Site checks: why the finding “Presented as upcoming, but the date has passed” matters, shown under it.
    why: say({ id: "s38mhvum", defaultMessage: "People, and assistants answering “what's on”, may act on an event that's over." }),
  },

  // ── images
  "image-broken": {
    group: "images", severity: "must", kind: "measurable", needsRender: false,
    // i18n: Search & AI, Site checks: the title of a finding in the group about images (check image-broken). What is wrong, in a few words.
    title: say({ id: "n18nm06t", defaultMessage: "Image file not found" }),
    // i18n: Search & AI, Site checks: why the finding “Image file not found” matters, shown under it.
    why: say({ id: "p7il7qm5", defaultMessage: "The picture doesn't show, for visitors or for search engines." }),
  },
  "image-alt-missing": {
    group: "images", severity: "should", kind: "documented", needsRender: false, source: "googleImages",
    // i18n: Search & AI, Site checks: the title of a finding in the group about images (check image-alt-missing). What is wrong, in a few words.
    title: say({ id: "dv4qhwoj", defaultMessage: "Image has no alt text" }),
    // i18n: Search & AI, Site checks: why the finding “Image has no alt text” matters, shown under it.
    why: say({ id: "j5tw8un6", defaultMessage: "Alt text is how screen readers, Google Images and AI systems learn what an image shows. Leave it empty only for purely decorative images." }),
  },
  "image-alt-filename": {
    group: "images", severity: "should", kind: "documented", needsRender: false, source: "wcagF30",
    // i18n: Search & AI, Site checks: the title of a finding in the group about images (check image-alt-filename). What is wrong, in a few words.
    title: say({ id: "zx3hk12v", defaultMessage: "Alt text is a file name" }),
    // i18n: Search & AI, Site checks: why the finding “Alt text is a file name” matters, shown under it.
    why: say({ id: "lv7q6sp5", defaultMessage: "A file name isn't a text alternative (WCAG failure F30): it tells nobody what the picture shows." }),
  },
  "image-alt-redundant": {
    group: "images", severity: "idea", kind: "documented", needsRender: false, source: "waiAlt",
    // i18n: Search & AI, Site checks: the title of a finding in the group about images (check image-alt-redundant). What is wrong, in a few words. “image of” is the English the check looks for in the site's alt text, so keep it in English.
    title: say({ id: "bsi4ezwq", defaultMessage: "Alt text says “image of”" }),
    // i18n: Search & AI, Site checks: why the finding “Alt text says “image of”” matters, shown under it.
    why: say({ id: "nf67aomi", defaultMessage: "Screen readers already announce an image; the words should describe what it shows." }),
  },
  "image-oversized": {
    group: "images", severity: "idea", kind: "measurable", needsRender: true, source: "webdevImages",
    // i18n: Search & AI, Site checks: the title of a finding in the group about images (check image-oversized). What is wrong, in a few words.
    title: say({ id: "re5xykt3", defaultMessage: "Image far larger than it is shown" }),
    // i18n: Search & AI, Site checks: why the finding “Image far larger than it is shown” matters, shown under it.
    why: say({ id: "cf5ziqg4", defaultMessage: "Sending an image several times larger than its display size wastes data and slows the page." }),
  },
  "image-dimensions-missing": {
    group: "images", severity: "idea", kind: "documented", needsRender: true, source: "webdevCls",
    // i18n: Search & AI, Site checks: the title of a finding in the group about images (check image-dimensions-missing). What is wrong, in a few words.
    title: say({ id: "fq3z37pm", defaultMessage: "Image has no width and height" }),
    // i18n: Search & AI, Site checks: why the finding “Image has no width and height” matters, shown under it.
    why: say({ id: "be9vxdej", defaultMessage: "Without them the page jumps as images load (layout shift); web.dev says always include width and height." }),
  },
  "share-image-missing": {
    group: "images", severity: "should", kind: "documented", needsRender: true, source: "googleImages",
    // i18n: Search & AI, Site checks: the title of a finding in the group about images (check share-image-missing). What is wrong, in a few words.
    title: say({ id: "mw0me4zt", defaultMessage: "No picture for shares and previews" }),
    // i18n: Search & AI, Site checks: why the finding “No picture for shares and previews” matters, shown under it.
    why: say({ id: "sjdd7bwc", defaultMessage: "The share picture is the one Google and social apps use to represent the page." }),
  },
  "share-image-broken": {
    group: "images", severity: "must", kind: "measurable", needsRender: true,
    // i18n: Search & AI, Site checks: the title of a finding in the group about images (check share-image-broken). What is wrong, in a few words.
    title: say({ id: "wvl9viu0", defaultMessage: "Share picture not found" }),
    // i18n: Search & AI, Site checks: why the finding “Share picture not found” matters, shown under it.
    why: say({ id: "c4r9yvj6", defaultMessage: "Links to this page are shared without their picture." }),
  },

  // ── links
  "link-broken": {
    group: "links", severity: "must", kind: "measurable", needsRender: false,
    // i18n: Search & AI, Site checks: the title of a finding in the group about links (check link-broken). What is wrong, in a few words.
    title: say({ id: "t5zstfi9", defaultMessage: "Link to a page that doesn't exist" }),
    // i18n: Search & AI, Site checks: why the finding “Link to a page that doesn't exist” matters, shown under it.
    why: say({ id: "fqywihc4", defaultMessage: "Visitors and crawlers who follow it reach an error page." }),
  },
  "link-anchor-missing": {
    group: "links", severity: "should", kind: "measurable", needsRender: true,
    // i18n: Search & AI, Site checks: the title of a finding in the group about links (check link-anchor-missing). What is wrong, in a few words.
    title: say({ id: "ht9bp36c", defaultMessage: "Link to a part of a page that isn't there" }),
    // i18n: Search & AI, Site checks: why the finding “Link to a part of a page that isn't there” matters, shown under it.
    why: say({ id: "valy39ae", defaultMessage: "The link opens the page but doesn't scroll to what it promised." }),
  },
  "link-text-vague": {
    group: "links", severity: "idea", kind: "documented", needsRender: false, source: "googleStarter",
    // i18n: Search & AI, Site checks: the title of a finding in the group about links (check link-text-vague). What is wrong, in a few words.
    title: say({ id: "ldn50p2m", defaultMessage: "Link text doesn't say where it goes" }),
    // i18n: Search & AI, Site checks: why the finding “Link text doesn't say where it goes” matters, shown under it.
    why: say({ id: "xl18iytz", defaultMessage: "Google uses link text to understand the page linked to, and screen-reader users often browse a page by its links alone." }),
  },
  "link-text-empty": {
    group: "links", severity: "should", kind: "measurable", needsRender: true, source: "wcagLinkPurpose",
    // i18n: Search & AI, Site checks: the title of a finding in the group about links (check link-text-empty). What is wrong, in a few words.
    title: say({ id: "o0rt40l0", defaultMessage: "Link with no text" }),
    // i18n: Search & AI, Site checks: why the finding “Link with no text” matters, shown under it.
    why: say({ id: "g5tubqfo", defaultMessage: "A link with no text or image description has no name for screen readers or crawlers." }),
  },
  "link-external-dead": {
    group: "links", severity: "should", kind: "measurable", needsRender: false, network: true,
    // i18n: Search & AI, Site checks: the title of a finding in the group about links (check link-external-dead). What is wrong, in a few words.
    title: say({ id: "u8iwrn0j", defaultMessage: "Link to another site that no longer answers" }),
    // i18n: Search & AI, Site checks: why the finding “Link to another site that no longer answers” matters, shown under it.
    why: say({ id: "kzvt5s26", defaultMessage: "Visitors who follow it hit an error on the other site." }),
  },
  "page-orphan": {
    group: "links", severity: "should", kind: "documented", needsRender: false, source: "googleStarter",
    // i18n: Search & AI, Site checks: the title of a finding in the group about links (check page-orphan). What is wrong, in a few words.
    title: say({ id: "ztx27l7f", defaultMessage: "Nothing links to this page" }),
    // i18n: Search & AI, Site checks: why the finding “Nothing links to this page” matters, shown under it.
    why: say({ id: "sp2kx5k9", defaultMessage: "Search engines find pages mostly by following links; a page nothing links to is easy to miss, for crawlers and for people." }),
  },
  "link-slash-mixed": {
    group: "indexing", severity: "idea", kind: "documented", needsRender: false, source: "googleCanonical",
    // i18n: Search & AI, Site checks: the title of a finding in the group about indexing (whether search engines may show a page, and under which address) (check link-slash-mixed). What is wrong, in a few words.
    title: say({ id: "i9f7z0ef", defaultMessage: "Same page linked with and without a trailing slash" }),
    // i18n: Search & AI, Site checks: why the finding “Same page linked with and without a trailing slash” matters, shown under it.
    why: say({ id: "ww9ssr6h", defaultMessage: "Two addresses for one page are duplicates that Google has to consolidate; one consistent address is clearer." }),
  },

  // ── indexing
  "noindex-important": {
    group: "indexing", severity: "must", kind: "measurable", needsRender: false, source: "googleRobotsMeta",
    // i18n: Search & AI, Site checks: the title of a finding in the group about indexing (whether search engines may show a page, and under which address) (check noindex-important). What is wrong, in a few words.
    title: say({ id: "jshmx4jk", defaultMessage: "Kept out of search" }),
    // i18n: Search & AI, Site checks: why the finding “Kept out of search” matters, shown under it.
    why: say({ id: "xqpwn8v2", defaultMessage: "This page asks search engines not to show it, so it can't appear in results or in Google's AI answers." }),
  },
  "canonical-missing": {
    group: "indexing", severity: "idea", kind: "documented", needsRender: true, source: "googleCanonical",
    // i18n: Search & AI, Site checks: the title of a finding in the group about indexing (whether search engines may show a page, and under which address) (check canonical-missing). What is wrong, in a few words.
    title: say({ id: "i28wcto9", defaultMessage: "No preferred address declared" }),
    // i18n: Search & AI, Site checks: why the finding “No preferred address declared” matters, shown under it.
    why: say({ id: "a2mjbe2a", defaultMessage: "Google recommends each page name its own preferred address, so copies of the page add up to one address." }),
  },
  "canonical-elsewhere": {
    group: "indexing", severity: "should", kind: "documented", needsRender: true, source: "googleCanonical",
    // i18n: Search & AI, Site checks: the title of a finding in the group about indexing (whether search engines may show a page, and under which address) (check canonical-elsewhere). What is wrong, in a few words.
    title: say({ id: "m38b89pi", defaultMessage: "Says another address is the real one" }),
    // i18n: Search & AI, Site checks: why the finding “Says another address is the real one” matters, shown under it.
    why: say({ id: "e2ruowsr", defaultMessage: "Naming a different page as the preferred address tells Google to show that page instead of this one." }),
  },
  "canonical-relative": {
    group: "indexing", severity: "should", kind: "documented", needsRender: true, source: "googleCanonical",
    // i18n: Search & AI, Site checks: the title of a finding in the group about indexing (whether search engines may show a page, and under which address) (check canonical-relative). What is wrong, in a few words.
    title: say({ id: "b7y0cdk9", defaultMessage: "Preferred address isn't a full address" }),
    // i18n: Search & AI, Site checks: why the finding “Preferred address isn't a full address” matters, shown under it.
    why: say({ id: "ovl4j0s9", defaultMessage: "Google asks for full addresses, starting with https://, here." }),
  },
  "canonical-multiple": {
    group: "indexing", severity: "should", kind: "documented", needsRender: true, source: "googleCanonical",
    // i18n: Search & AI, Site checks: the title of a finding in the group about indexing (whether search engines may show a page, and under which address) (check canonical-multiple). What is wrong, in a few words.
    title: say({ id: "pmboc5cu", defaultMessage: "More than one preferred address" }),
    // i18n: Search & AI, Site checks: why the finding “More than one preferred address” matters, shown under it.
    why: say({ id: "bu0fv9f1", defaultMessage: "Conflicting preferred addresses are error-prone; Google asks for one." }),
  },
  "site-url-placeholder": {
    group: "indexing", severity: "must", kind: "measurable", needsRender: true,
    // i18n: Search & AI, Site checks: the title of a finding in the group about indexing (whether search engines may show a page, and under which address) (check site-url-placeholder). What is wrong, in a few words.
    title: say({ id: "avk8gol9", defaultMessage: "The site's own address is still an example" }),
    // i18n: Search & AI, Site checks: why the finding “The site's own address is still an example” matters, shown under it.
    why: say({ id: "bbn9n3wu", defaultMessage: "Preferred addresses, the sitemap and share links point at a placeholder domain, so search engines are sent somewhere else." }),
  },
  "sitemap-missing": {
    group: "indexing", severity: "should", kind: "documented", needsRender: true, source: "googleSitemaps",
    // i18n: Search & AI, Site checks: the title of a finding in the group about indexing (whether search engines may show a page, and under which address) (check sitemap-missing). What is wrong, in a few words.
    title: say({ id: "wwi2zyad", defaultMessage: "No sitemap" }),
    // i18n: Search & AI, Site checks: why the finding “No sitemap” matters, shown under it.
    why: say({ id: "n8str2md", defaultMessage: "A sitemap lists the pages you want found; Google and Bing both read them, and Bing uses its dates to decide what to recrawl." }),
  },
  "sitemap-missing-page": {
    group: "indexing", severity: "should", kind: "documented", needsRender: true, source: "googleSitemaps",
    // i18n: Search & AI, Site checks: the title of a finding in the group about indexing (whether search engines may show a page, and under which address) (check sitemap-missing-page). What is wrong, in a few words.
    title: say({ id: "bs3t1o6l", defaultMessage: "Missing from the sitemap" }),
    // i18n: Search & AI, Site checks: why the finding “Missing from the sitemap” matters, shown under it.
    why: say({ id: "o44cbiw7", defaultMessage: "The sitemap should list every page you want found." }),
  },
  "sitemap-bad-entry": {
    group: "indexing", severity: "should", kind: "documented", needsRender: true, source: "googleSitemaps",
    // i18n: Search & AI, Site checks: the title of a finding in the group about indexing (whether search engines may show a page, and under which address) (check sitemap-bad-entry). What is wrong, in a few words.
    title: say({ id: "nnvuv0iy", defaultMessage: "Sitemap lists an address that shouldn't be there" }),
    // i18n: Search & AI, Site checks: why the finding “Sitemap lists an address that shouldn't be there” matters, shown under it.
    why: say({ id: "n1fx1kuz", defaultMessage: "Google asks for only the addresses you want shown — not ones that are missing, redirected or kept out of search." }),
  },
  "robots-blocks-all": {
    group: "indexing", severity: "must", kind: "measurable", needsRender: false, source: "googleRobots",
    // i18n: Search & AI, Site checks: the title of a finding in the group about indexing (whether search engines may show a page, and under which address) (check robots-blocks-all). What is wrong, in a few words.
    title: say({ id: "fxz0cvt7", defaultMessage: "robots.txt blocks the whole site" }),
    // i18n: Search & AI, Site checks: why the finding “robots.txt blocks the whole site” matters, shown under it.
    why: say({ id: "jbpt40ya", defaultMessage: "Every well-behaved crawler, search engines included, is told to stay away." }),
  },
  "robots-blocks-assets": {
    group: "indexing", severity: "should", kind: "documented", needsRender: false, source: "googleRobots",
    // i18n: Search & AI, Site checks: the title of a finding in the group about indexing (whether search engines may show a page, and under which address) (check robots-blocks-assets). What is wrong, in a few words.
    title: say({ id: "m6wbu9ja", defaultMessage: "robots.txt blocks the site's styles, scripts or images" }),
    // i18n: Search & AI, Site checks: why the finding “robots.txt blocks the site's styles, scripts or images” matters, shown under it.
    why: say({ id: "wp8dvbzn", defaultMessage: "Google asks not to block files it needs to understand the page." }),
  },

  // ── structured data
  "jsonld-invalid": {
    group: "structured", severity: "must", kind: "measurable", needsRender: true,
    // i18n: Search & AI, Site checks: the title of a finding in the group about structured data (schema.org details in a page) (check jsonld-invalid). What is wrong, in a few words.
    title: say({ id: "qeuf5bgz", defaultMessage: "Structured data can't be read" }),
    // i18n: Search & AI, Site checks: why the finding “Structured data can't be read” matters, shown under it.
    why: say({ id: "dmk095pp", defaultMessage: "A block of structured data that can't be read is ignored entirely." }),
  },
  "jsonld-required-missing": {
    group: "structured", severity: "should", kind: "documented", needsRender: true, source: "googleGallery",
    // i18n: Search & AI, Site checks: the title of a finding in the group about structured data (schema.org details in a page) (check jsonld-required-missing). What is wrong, in a few words.
    title: say({ id: "liwzvopu", defaultMessage: "Structured data is missing required details" }),
    // i18n: Search & AI, Site checks: why the finding “Structured data is missing required details” matters, shown under it.
    why: say({ id: "jhg36i19", defaultMessage: "Google shows a rich result only when the properties it lists as required are present." }),
  },
  "jsonld-faq-retired": {
    group: "structured", severity: "idea", kind: "documented", needsRender: true, source: "googleUpdates",
    // i18n: Search & AI, Site checks: the title of a finding in the group about structured data (schema.org details in a page) (check jsonld-faq-retired). What is wrong, in a few words.
    title: say({ id: "yflfa3qw", defaultMessage: "Question-and-answer data no longer shows in Google" }),
    // i18n: Search & AI, Site checks: why the finding “Question-and-answer data no longer shows in Google” matters, shown under it.
    why: say({ id: "nwz5jrz0", defaultMessage: "Google stopped showing questions and answers in results on 7 May 2026. Keeping the data does no harm, and the questions on the page still help readers." }),
  },
  "jsonld-suggest-article": {
    group: "structured", severity: "idea", kind: "documented", needsRender: true, source: "googleArticle",
    // i18n: Search & AI, Site checks: the title of a finding in the group about structured data (schema.org details in a page) (check jsonld-suggest-article). What is wrong, in a few words.
    title: say({ id: "narn5eo2", defaultMessage: "Posts could describe their author and date" }),
    // i18n: Search & AI, Site checks: why the finding “Posts could describe their author and date” matters, shown under it.
    why: say({ id: "quy05pdm", defaultMessage: "Google reads article details (headline, author, dates) to understand a post; none of it is required, all of it is recommended." }),
  },
  "jsonld-suggest-site": {
    group: "structured", severity: "idea", kind: "documented", needsRender: true, source: "googleSiteNames",
    // i18n: Search & AI, Site checks: the title of a finding in the group about structured data (schema.org details in a page) (check jsonld-suggest-site). What is wrong, in a few words.
    title: say({ id: "d7zmyr3u", defaultMessage: "Home page doesn't name the site and organisation" }),
    // i18n: Search & AI, Site checks: why the finding “Home page doesn't name the site and organisation” matters, shown under it.
    why: say({ id: "fzg7sxar", defaultMessage: "Google reads the site's name from structured data on the home page, and the organisation's logo and details from it too." }),
  },
  "jsonld-suggest-breadcrumbs": {
    group: "structured", severity: "idea", kind: "documented", needsRender: true, source: "googleBreadcrumb",
    // i18n: Search & AI, Site checks: the title of a finding in the group about structured data (schema.org details in a page) (check jsonld-suggest-breadcrumbs). What is wrong, in a few words.
    title: say({ id: "o55o5szs", defaultMessage: "Nested pages have no breadcrumb trail" }),
    // i18n: Search & AI, Site checks: why the finding “Nested pages have no breadcrumb trail” matters, shown under it.
    why: say({ id: "a5zd8ket", defaultMessage: "Google can show a breadcrumb trail instead of the address on desktop results when the page describes it." }),
  },

  // ── AI visibility
  "ai-search-blocked": {
    group: "ai", severity: "idea", kind: "documented", needsRender: false,
    // i18n: Search & AI, Site checks: the title of a finding in the group about AI visibility (check ai-search-blocked). What is wrong, in a few words.
    title: say({ id: "otdugym4", defaultMessage: "An AI assistant's search crawler is blocked" }),
    // i18n: Search & AI, Site checks: why the finding “An AI assistant's search crawler is blocked” matters, shown under it.
    why: say({ id: "cchfwvnl", defaultMessage: "Its provider says blocked sites aren't shown in that assistant's search answers. This is the owner's choice; it's listed so the choice is a deliberate one." }),
  },
  "agent-readable-missing": {
    group: "ai", severity: "idea", kind: "judgement", needsRender: true, source: "llmsTxt",
    // i18n: Search & AI, Site checks: the title of a finding in the group about AI visibility (check agent-readable-missing). What is wrong, in a few words.
    title: say({ id: "b23ncvn2", defaultMessage: "No agent-readable version" }),
    // i18n: Search & AI, Site checks: why the finding “No agent-readable version” matters, shown under it.
    why: say({ id: "c5f31pku", defaultMessage: "An llms.txt file and markdown copies of pages make the site easy for AI agents to read. Google says its search doesn't use them; evidence that other AI systems read them is thin." }),
  },
  "agent-readable-broken": {
    group: "ai", severity: "should", kind: "measurable", needsRender: true, source: "llmsTxt",
    // i18n: Search & AI, Site checks: the title of a finding in the group about AI visibility (check agent-readable-broken). What is wrong, in a few words.
    title: say({ id: "yxqxm8ls", defaultMessage: "Agent-readable version has problems" }),
    // i18n: Search & AI, Site checks: why the finding “Agent-readable version has problems” matters, shown under it.
    why: say({ id: "rqm6osfa", defaultMessage: "Agents that do read it find missing pages or a file that doesn't follow the format." }),
  },
  "ai-intro-unclear": {
    group: "ai", severity: "idea", kind: "judgement", needsRender: false,
    // i18n: Search & AI, Site checks: the title of a finding in the group about AI visibility (check ai-intro-unclear). What is wrong, in a few words.
    title: say({ id: "e9uyvcvh", defaultMessage: "The first screen doesn't say who this is" }),
    // i18n: Search & AI, Site checks: why the finding “The first screen doesn't say who this is” matters, shown under it.
    why: say({ id: "zawb0dg8", defaultMessage: "People and AI assistants that read only the opening may not learn whose site this is. Plausible, not proven." }),
  },
  "facts-in-images": {
    group: "ai", severity: "idea", kind: "judgement", needsRender: false,
    // i18n: Search & AI, Site checks: the title of a finding in the group about AI visibility (check facts-in-images). What is wrong, in a few words.
    title: say({ id: "jq1y0zbs", defaultMessage: "Facts may be only in a picture" }),
    // i18n: Search & AI, Site checks: why the finding “Facts may be only in a picture” matters, shown under it.
    why: say({ id: "cx2nnzrd", defaultMessage: "Prices, hours and addresses shown only in an image can't be found, copied or quoted by search engines or assistants." }),
  },
  "byline-missing": {
    group: "ai", severity: "idea", kind: "documented", needsRender: false, source: "googleHelpful",
    // i18n: Search & AI, Site checks: the title of a finding in the group about AI visibility (check byline-missing). What is wrong, in a few words.
    title: say({ id: "dkbififl", defaultMessage: "Missing a date or author" }),
    // i18n: Search & AI, Site checks: why the finding “Missing a date or author” matters, shown under it.
    why: say({ id: "cj8qu4nt", defaultMessage: "Google encourages accurate bylines where readers expect them; a date tells readers and assistants how current a page is." }),
  },
  "js-only-content": {
    group: "ai", severity: "should", kind: "measurable", needsRender: true, source: "googleAi",
    // i18n: Search & AI, Site checks: the title of a finding in the group about AI visibility (check js-only-content). What is wrong, in a few words.
    title: say({ id: "ogwlypkg", defaultMessage: "Text appears only after scripts run" }),
    // i18n: Search & AI, Site checks: why the finding “Text appears only after scripts run” matters, shown under it.
    why: say({ id: "z5cfm2vm", defaultMessage: "Crawlers that don't run scripts — many AI crawlers among them — see an almost empty page." }),
  },
} as const satisfies Record<string, Spec>;

export type CheckCode = keyof typeof SPECS;

export function spec(code: CheckCode): Spec {
  return SPECS[code];
}

/** Every check's code, in the catalogue's order. */
export function checkCodes(): CheckCode[] {
  return Object.keys(SPECS) as CheckCode[];
}

/**
 * The groups' names in English, for the server. The web says them in the
 * person's language from its own messages, keyed by the group's code
 * (features/seo/VisibilityScreen.tsx).
 */
export const GROUP_LABELS: Record<FindingGroup, string> = {
  titles: "Titles & descriptions",
  content: "Headings & content",
  images: "Images",
  links: "Links",
  indexing: "Indexing",
  structured: "Structured data",
  ai: "AI visibility",
};

export const GROUP_ORDER: FindingGroup[] = ["titles", "content", "images", "links", "indexing", "structured", "ai"];
