/**
 * The WordPress move's pure parts: what the address box accepts, the words
 * for counts and steps, which next steps are done, and the chunked reading
 * of an export file. No React here, so it is tested on its own.
 */
import type { ImportInspection, ImportNoteCode, ImportReportItem, ImportReportView, ImportRunStatus, ImportStep } from "@galley/core/types";
import { money, numberText } from "@/lib/format";
import { currentIntl, message, type Descriptor } from "@/lib/intl";

// i18n: Heading of the WordPress import's report.
export const REPORT_TITLE = message({ id: "oealheb8", defaultMessage: "Your WordPress site is here" });

export type FlowStep = "source" | "plan" | "run" | "report";
export const FLOW: FlowStep[] = ["source", "plan", "run", "report"];
export const FLOW_LABEL: Record<FlowStep, Descriptor> = {
  // i18n: Step 1 of 4 in Bring your WordPress site, in the row of steps at the top: where the old site is. Keep it short.
  source: message({ id: "d9qa1d2f", defaultMessage: "Where it is" }),
  // i18n: Step 2 of 4 in Bring your WordPress site, in the row of steps at the top: what will come across from the old site. Keep it short.
  plan: message({ id: "lfmt71uy", defaultMessage: "What comes across" }),
  // i18n: Step 3 of 4 in Bring your WordPress site, in the row of steps at the top: the import running. Keep it short.
  run: message({ id: "gcly2ax7", defaultMessage: "Bringing it over" }),
  // i18n: Step 4 of 4 in Bring your WordPress site, in the row of steps at the top: what the import did. Keep it short.
  report: message({ id: "avk18680", defaultMessage: "The report" }),
};

/* i18n: WordPress's menu path to its export screen, quoted in Bring your WordPress site. Use the labels WordPress
   shows in your language (Tools, then Export); › joins the menu to its item. */
export const WP_TOOLS_EXPORT = message({ id: "u841j91u", defaultMessage: "Tools › Export" });
// i18n: The option on WordPress's export screen that exports everything, quoted in Bring your WordPress site. Use the label WordPress shows in your language.
export const WP_ALL_CONTENT = message({ id: "xgt3sox0", defaultMessage: "All content" });

/** Enough of an address to be worth looking at: a dot or a port in a host, no spaces. */
export function addressReady(text: string): boolean {
  const value = text.trim();
  if (!value || /\s/.test(value)) return false;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return /\.[a-z]{2,}$/i.test(url.hostname) || url.port !== "" || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) || url.hostname === "localhost";
  } catch {
    return false;
  }
}

/** "https://www.example.com/" → "www.example.com". */
export function shortAddress(value: string): string {
  return value.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

/** The counts of a quick look, as the person reads them: what's there, and the one thing that won't come across. */
export function inspectionFacts(look: ImportInspection): Array<{ value: string; label: string; muted?: boolean }> {
  const intl = currentIntl();
  const { posts, pages, media, comments } = look.counts;
  const fact = (n: number | null, label: (count: number) => string, muted?: boolean) => (n === null ? null : { value: numberText(n), label: label(n), ...(muted ? { muted } : {}) });
  return [
    fact(posts, (count) =>
      intl.formatMessage(
        // i18n: Under a number, in what Bring your WordPress site found on the old site. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1.
        { id: "vn26lo4i", defaultMessage: "{count, plural, =1 {post} other {posts}}" },
        { count },
      ),
    ),
    fact(pages, (count) =>
      intl.formatMessage(
        // i18n: Under a number, in what Bring your WordPress site found on the old site. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1.
        { id: "krluxlvr", defaultMessage: "{count, plural, =1 {page} other {pages}}" },
        { count },
      ),
    ),
    fact(media, (count) =>
      intl.formatMessage(
        // i18n: Under a number, in what Bring your WordPress site found on the old site: its media library. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1.
        { id: "xtgx8k5k", defaultMessage: "{count, plural, =1 {image or file} other {images and files}}" },
        { count },
      ),
    ),
    fact(
      comments || null,
      (count) =>
        intl.formatMessage(
          // i18n: Under a number, in what Bring your WordPress site found on the old site: its comments, which aren't imported. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1.
          { id: "aup9ttev", defaultMessage: "{count, plural, =1 {comment — stays behind} other {comments — stay behind}}" },
          { count },
        ),
      true,
    ),
  ].filter((entry): entry is NonNullable<typeof entry> => entry !== null);
}

/** Notes whose words are their group's heading, item after item: under it each item shows only its title. */
const SAID_BY_HEADING: ReadonlySet<ImportNoteCode> = new Set<ImportNoteCode>([
  "untitled",
  "image-from-text",
  "author-credited",
  "default-image",
  "canonical-kept",
  "noindex-lost",
  "reusable-block",
  "builder-as-text",
  "featured-from-text",
  "featured-none",
]);

/**
 * Whether an item of a "needs a look" group shows its note: only when the
 * note says more than the item's title and the group's heading. Decided by
 * the note's code; a report kept from before codes (written in English)
 * compares the server's own words, as the report did then.
 */
export function noteAdds(item: ImportReportItem, group: Pick<ImportReportView["needsLook"][number], "title">): boolean {
  if (item.note === item.title || item.note === group.title) return false;
  if (!item.code) return !/credited to the person chosen/.test(item.note);
  return !SAID_BY_HEADING.has(item.code);
}

/** "Bringing over posts — 41 of 312". */
export function stepLine(step: ImportStep): string {
  return step.total
    ? currentIntl().formatMessage(
        // i18n: One step of a running WordPress import. {step} is the step's name from the server (for example “Bringing over posts”); {done} of {total} is how far it got.
        { id: "rewk0y1w", defaultMessage: "{step} — {done, number} of {total, number}" },
        { step: step.label, done: step.done ?? 0, total: step.total },
      )
    : step.label;
}

/** The steps worth showing: a step that had nothing to do disappears once the run is past it. */
export function visibleSteps(status: ImportRunStatus): ImportStep[] {
  return status.steps.filter((step) => step.state !== "skipped" && !(step.id === "pages" && status.state === "done" && !step.total));
}

export interface NextStep {
  id: "again" | "resume" | "proof" | "published" | "rebuild" | "redirects" | "online" | "domain";
  title: string;
  body: string;
}

/**
 * Where what the import brought stands now: all of it still "waiting" in
 * Proof (or the report doesn't say), "some-waiting", or none of it waiting —
 * all "published", all "discarded", or "settled" (some of each).
 */
export type ReportStanding = "waiting" | "some-waiting" | "published" | "discarded" | "settled";

export function reportStanding(report: ImportReportView): ReportStanding {
  const standing = report.standing;
  if (!standing || standing.pending + standing.published + standing.discarded === 0) return "waiting";
  if (standing.pending > 0) return standing.published + standing.discarded > 0 ? "some-waiting" : "waiting";
  if (standing.published === 0) return "discarded";
  return standing.discarded === 0 ? "published" : "settled";
}

/** Which of published and discarded are above zero, when at least one is: the zero is left out of the sentence. */
function outcome(standing: NonNullable<ImportReportView["standing"]>): "both" | "published" | "discarded" {
  if (standing.published && standing.discarded) return "both";
  return standing.published ? "published" : "discarded";
}

/** The `publisher` value of a sentence that says who puts changes live (`{publisher, select, you {…} other {…}}`): you, or an editor or owner. */
const publisher = (mayPublish: boolean) => (mayPublish ? "you" : "other");

/**
 * The report's heading and the line under it, true to where its changes stand
 * now. `mayPublish` false: the person's role doesn't include publishing, so
 * the line says who puts the changes live.
 */
export function reportHead(report: ImportReportView, mayPublish = true): { title: string; lede: string } {
  const intl = currentIntl();
  const standing = reportStanding(report);
  if (standing === "discarded") {
    return {
      // i18n: Heading of the WordPress import's report once everything it brought was discarded in Proof.
      title: intl.formatMessage({ id: "tt334aw3", defaultMessage: "The import was discarded" }),
      // i18n: Under the heading of the WordPress import's report once everything it brought was discarded. Proof is the screen of changes waiting to be published (glossary term).
      lede: intl.formatMessage({ id: "ye8v0ia1", defaultMessage: "Everything it brought was discarded in Proof, so none of it is waiting. Start again to bring your WordPress site over." }),
    };
  }
  const title = report.stopped
    ? /* i18n: Heading of the WordPress import's report when the import was stopped part-way. */ intl.formatMessage({ id: "m6fay7le", defaultMessage: "Part of your WordPress site is here" })
    : intl.formatMessage(REPORT_TITLE);
  const where =
    standing === "published"
      ? /* i18n: Under the heading of the WordPress import's report once everything it brought was published. */ intl.formatMessage({ id: "vkj9372j", defaultMessage: "Everything it brought is published." })
      : standing === "settled"
        ? intl.formatMessage(
            /* i18n: Under the heading of the WordPress import's report once nothing it brought waits in Proof (the screen of
               changes waiting to be published; glossary term). {total} is how many entries (posts and pages) it brought;
               {published} and {discarded} split them. */
            { id: "n8tftmz4", defaultMessage: "None of it is waiting in Proof any more: {total, plural, one {# entry} other {# entries}}, {published, plural, other {# published}} and {discarded, plural, other {# discarded}}." },
            { total: report.standing!.published + report.standing!.discarded, published: report.standing!.published, discarded: report.standing!.discarded },
          )
        : standing === "some-waiting"
          ? intl.formatMessage(
              /* i18n: Under the heading of the WordPress import's report when some of what it brought was published or discarded.
                 {publisher} is you when the person may publish, other when an editor or owner (roles) has to. */
              { id: "fiy13mz3", defaultMessage: "Some of it is still a pending change: nothing more goes live until {publisher, select, you {you publish} other {an editor or owner publishes}}." },
              { publisher: publisher(mayPublish) },
            )
          : intl.formatMessage(
              /* i18n: Under the heading of the WordPress import's report while all it brought waits to be published. {publisher}
                 is you when the person may publish, other when an editor or owner (roles) has to. */
              { id: "k0u606va", defaultMessage: "Everything is a pending change: nothing is live until {publisher, select, you {you publish} other {an editor or owner publishes}}." },
              { publisher: publisher(mayPublish) },
            );
  const stopped = report.stopped
    ? /* i18n: First sentences under the heading of the WordPress import's report when the import was stopped part-way; the report's own line follows. */ intl.formatMessage({
        id: "pbm6oxg9",
        defaultMessage: "The import was stopped; what had arrived is kept. Start it again to bring the rest — nothing is duplicated.",
      })
    : null;
  return { title, lede: stopped ? `${stopped} ${where}` : where };
}

/** Review in Proof → rebuild page-builder pages → set redirects → put the site online → switch the domain. Once it was all discarded: start again. */
/* i18n: On the WordPress import's report, for someone whose role doesn't include build mode (which rebuilding pages
   needs), after the sentence about the pages to rebuild. Editor and owner are roles. */
export const REBUILD_BY_OTHERS = message({ id: "rk0pqj3q", defaultMessage: "An editor or owner can rebuild them with the assistant." });

/** `mayPublish` false: the person's role doesn't include publishing. `mayRebuild` false: it doesn't include build mode, which rebuilding needs. */
export function nextSteps(report: ImportReportView, mayPublish = true, mayRebuild = true): NextStep[] {
  const intl = currentIntl();
  const standing = reportStanding(report);
  if (standing === "discarded") {
    return [
      {
        id: "again",
        // i18n: A next step on the WordPress import's report once everything it brought was discarded.
        title: intl.formatMessage({ id: "i6im3wpt", defaultMessage: "Bring it over again" }),
        // i18n: Under the next step “Bring it over again” on the WordPress import's report.
        body: intl.formatMessage({ id: "ozos645j", defaultMessage: "From its address or an export file, as before. Nothing from the discarded import is left to get in the way." }),
      },
    ];
  }
  const arrived = report.arrived.posts + report.arrived.pages + report.arrived.updated;
  const images = report.arrived.images;
  const rebuilt = report.rebuilds.filter((rebuild) => rebuild.threadId).length;
  // i18n: A next step on the WordPress import's report. Proof is the screen of changes waiting to be published (glossary term).
  const reviewTitle = () => intl.formatMessage({ id: "z38d1zvn", defaultMessage: "Review it in Proof" });
  const steps: NextStep[] = [];
  if (report.stopped) {
    steps.push({
      id: "resume",
      // i18n: A next step on the WordPress import's report when the import was stopped part-way.
      title: intl.formatMessage({ id: "tfdktl9l", defaultMessage: "Finish bringing it over" }),
      // i18n: Under the next step “Finish bringing it over” on the WordPress import's report.
      body: intl.formatMessage({ id: "yu9u7wep", defaultMessage: "Start the import again: what arrived stays as it is and the rest follows. Nothing is duplicated." }),
    });
  }
  if (standing === "published" || standing === "settled") {
    steps.push({
      id: "published",
      // i18n: A next step on the WordPress import's report once nothing it brought waits in Proof (glossary term).
      title: intl.formatMessage({ id: "voazy91s", defaultMessage: "Nothing is waiting in Proof" }),
      body:
        standing === "published"
          ? intl.formatMessage(
              // i18n: Under the next step “Nothing is waiting in Proof” once everything the import brought was published. {count} is how many entries (posts and pages).
              { id: "tk4cbf2c", defaultMessage: "{count, plural, one {All # entry it brought is published.} other {All # entries it brought are published.}}" },
              { count: report.standing!.published },
            )
          : intl.formatMessage(
              // i18n: Under the next step “Nothing is waiting in Proof” once some of what the import brought was published and the rest discarded. {published} and {discarded} are how many entries.
              { id: "zpat2kb5", defaultMessage: "Of what it brought, {published, plural, other {# published}} and {discarded, plural, other {# discarded}}." },
              { published: report.standing!.published, discarded: report.standing!.discarded },
            ),
    });
  } else if (standing === "some-waiting") {
    steps.push({
      id: "proof",
      title: reviewTitle(),
      body: intl.formatMessage(
        /* i18n: Under the next step “Review it in Proof” when some of what the import brought was published or discarded.
           {pending} is how many entries still wait; {outcome} says which of {published} and {discarded} (how many entries)
           are above zero, and only those are named. */
        {
          id: "sz22dxz0",
          defaultMessage:
            "{pending, plural, one {# entry is} other {# entries are}} still waiting there; {outcome, select, both {{published, plural, other {# published}} and {discarded, plural, other {# discarded}}} published {{published, plural, other {# published}}} other {{discarded, plural, other {# discarded}}}}.",
        },
        { pending: report.standing!.pending, outcome: outcome(report.standing!), published: report.standing!.published, discarded: report.standing!.discarded },
      ),
    });
  } else {
    steps.push({
      id: "proof",
      title: reviewTitle(),
      body:
        arrived || images
          ? intl.formatMessage(
              /* i18n: Under the next step “Review it in Proof” on the WordPress import's report. {arrived} is which of
                 {entries} (posts and pages) and {images} (how many of each) arrived, and only those are named. {publisher}
                 is you when the person may publish, other when an editor or owner (roles) has to. */
              {
                id: "lz6fsbgj",
                defaultMessage:
                  "{arrived, select, both {{entries, plural, one {# entry} other {# entries}} and {images, plural, one {# image} other {# images}} are waiting there.} entries {{entries, plural, one {# entry is} other {# entries are}} waiting there.} other {{images, plural, one {# image is} other {# images are}} waiting there.}} Nothing is live until {publisher, select, you {you publish} other {an editor or owner publishes}}.",
              },
              { arrived: arrived && images ? "both" : arrived ? "entries" : "images", entries: arrived, images, publisher: publisher(mayPublish) },
            )
          : /* i18n: Under the next step “Review it in Proof” when the import brought nothing new. */ intl.formatMessage({ id: "grfvtxr5", defaultMessage: "Nothing new arrived this time." }),
    });
  }
  if (report.rebuilds.length) {
    const pages = report.rebuilds.length;
    steps.push({
      id: "rebuild",
      // i18n: A next step on the WordPress import's report: pages made with a page builder (a WordPress layout plugin) to rebuild from this site's sections.
      title: intl.formatMessage({ id: "kgxgyc3h", defaultMessage: "Rebuild the page-builder pages" }),
      body: !mayRebuild
        ? intl.formatMessage(
            /* i18n: Under the next step “Rebuild the page-builder pages”, for someone whose role doesn't include build mode
               (which rebuilding needs). {count} is how many pages. Editor and owner are roles. */
            {
              id: "wpv9ing8",
              defaultMessage:
                "{count, plural, one {# page came across as plain text. An editor or owner can rebuild it with the assistant.} other {# pages came across as plain text. An editor or owner can rebuild them with the assistant.}}",
            },
            { count: pages },
          )
        : rebuilt
          ? intl.formatMessage(
              // i18n: Under the next step “Rebuild the page-builder pages”. {rebuilt} is how many of the {count} pages have a rebuild started.
              { id: "iwk958pm", defaultMessage: "{rebuilt, plural, one {# of {count, number} started with the assistant.} other {# of {count, number} started with the assistant.}}" },
              { rebuilt, count: pages },
            )
          : intl.formatMessage(
              // i18n: Under the next step “Rebuild the page-builder pages”. {count} is how many pages. Sections are the site's own building blocks for pages.
              { id: "rpj4yqg0", defaultMessage: "{count, plural, one {# page came across as plain text; the assistant rebuilds each from this site’s sections.} other {# pages came across as plain text; the assistant rebuilds each from this site’s sections.}}" },
              { count: pages },
            ),
    });
  }
  if (report.redirects.count) {
    steps.push({
      id: "redirects",
      // i18n: A next step on the WordPress import's report: add the redirects from the old site's addresses.
      title: intl.formatMessage({ id: "pdl4cp6r", defaultMessage: "Set the redirects" }),
      body: intl.formatMessage(
        // i18n: Under the next step “Set the redirects”. {count} is how many old addresses get a redirect. English says “keep” for one too.
        { id: "c9jwr4yr", defaultMessage: "{count, plural, one {So # old address keep working, and search engines follow them.} other {So # old addresses keep working, and search engines follow them.}}" },
        { count: report.redirects.count },
      ),
    });
  }
  steps.push(
    {
      id: "online",
      // i18n: A next step on the WordPress import's report: get the site onto a host at a real address.
      title: intl.formatMessage({ id: "tt9zw1ox", defaultMessage: "Put the site online" }),
      // i18n: Under the next step “Put the site online”. The app is this editor.
      body: intl.formatMessage({ id: "pcm27a94", defaultMessage: "Publish, then put it on a host — the app walks you through it." }),
    },
    {
      id: "domain",
      // i18n: A next step on the WordPress import's report: point the site's domain at the new site.
      title: intl.formatMessage({ id: "omdd2rft", defaultMessage: "Switch the domain" }),
      // i18n: Under the next step “Switch the domain”. WordPress stays as it is.
      body: intl.formatMessage({ id: "qx1ijrqz", defaultMessage: "When the new site looks right online, point your domain at it. Keep WordPress running until then." }),
    },
  );
  return steps;
}

export const CHUNK_BYTES = 6 * 1024 * 1024;

/** Base64 of a slice of bytes (the browser's own encoder, a chunk at a time so a big file never sits in one string). */
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let at = 0; at < bytes.length; at += step) binary += String.fromCharCode(...bytes.subarray(at, at + step));
  return btoa(binary);
}

/** Whether a dropped file looks like an export, before it is sent: the server checks properly. */
export function exportFileProblem(file: { name: string; size: number }): string | null {
  const intl = currentIntl();
  if (!/\.(xml|wxr)$/i.test(file.name)) {
    return intl.formatMessage(
      /* i18n: Error in Bring your WordPress site when the dropped file isn't a WordPress export. {menu} is WordPress's
         “Tools › Export” and {option} its “All content”, each as WordPress shows them in your language. Keep “.xml”. */
      { id: "bwozq8tm", defaultMessage: "That isn’t an export file. WordPress’s export ends in .xml — in WordPress, open {menu} and choose “{option}”." },
      { menu: intl.formatMessage(WP_TOOLS_EXPORT), option: intl.formatMessage(WP_ALL_CONTENT) },
    );
  }
  if (file.size > 200 * 1024 * 1024) {
    return intl.formatMessage(
      // i18n: Error in Bring your WordPress site when the export file is too big to upload. {menu} is WordPress's “Tools › Export”, as WordPress shows it in your language.
      { id: "b9f5nlu7", defaultMessage: "That export is over 200 MB, more than can be uploaded here. Export posts and pages separately ({menu} lets you choose), or use the command line." },
      { menu: intl.formatMessage(WP_TOOLS_EXPORT) },
    );
  }
  if (file.size === 0) {
    // i18n: Error in Bring your WordPress site when the dropped export file is empty.
    return intl.formatMessage({ id: "m9nwebsm", defaultMessage: "That file is empty. Export it from WordPress again." });
  }
  return null;
}

/** A rough cost as a short phrase: "about $0.40–$1.20", "up to about $1.20", "under $0.01". */
export function costRange(estimate: { low: number; high: number } | null): string | null {
  if (!estimate) return null;
  const intl = currentIntl();

  if (estimate.high < 0.01) {
    // i18n: The cost of rebuilding pages with the assistant when it is too small to show. {amount} is the smallest price shown, in US dollars ($0.01).
    return intl.formatMessage({ id: "cd5mvec9", defaultMessage: "under {amount}" }, { amount: money(0.01) });
  }
  if (estimate.low < 0.01) {
    // i18n: The estimated cost of rebuilding pages with the assistant, when the least it may cost is too small to show. {amount} is the most, a price in US dollars (for example “$1.20”).
    return intl.formatMessage({ id: "u4kbb32r", defaultMessage: "up to about {amount}" }, { amount: money(estimate.high) });
  }
  return estimate.low === estimate.high
    ? intl.formatMessage(
        // i18n: The estimated cost of rebuilding pages with the assistant. {amount} is a price in US dollars (for example “$0.42”).
        { id: "wqd0f56q", defaultMessage: "about {amount}" },
        { amount: money(estimate.low) },
      )
    : intl.formatMessage(
        // i18n: The estimated cost of rebuilding pages with the assistant, as a range. {low} and {high} are prices in US dollars (for example “$0.40” and “$1.20”).
        { id: "k81y2s64", defaultMessage: "about {low}–{high}" },
        { low: money(estimate.low), high: money(estimate.high) },
      );
}
