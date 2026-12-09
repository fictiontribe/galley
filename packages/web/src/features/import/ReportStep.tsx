/**
 * Step 4 — the report: the next steps as a short checklist first (review in
 * Proof → rebuild page-builder pages → set redirects → put the site online →
 * switch the domain), then what arrived, the pages to rebuild, what needs a
 * look (each item a link to its entry), redirects, SEO, and what stayed
 * behind. Every number is what the run actually did.
 */
import { useState } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { ImportReportView } from "@galley/core/types";
import { Button, Icon, buttonClass, cx } from "@/ui";
import { WORDPRESS_IMPORT } from "@/features/redirects/words";
import { REBUILD_BY_OTHERS, nextSteps, reportStanding, shortAddress, type NextStep } from "./logic";
import { useMay, useMayBuild, useShows } from "@/lib/may";
import { numberText } from "@/lib/format";

interface ReportStepProps {
  siteId: string;
  report: ImportReportView;
  onAgain: () => void;
  onRebuild: (path: string) => void;
  onRebuildAll: () => void;
  rebuilding: string | null;
}

const edit = (siteId: string, path: string) => `/sites/${siteId}/edit?path=${encodeURIComponent(path)}`;

function StepAction({ step, siteId, onRebuildAll, onAgain, mayRebuild }: { step: NextStep; siteId: string; onRebuildAll: () => void; onAgain: () => void; mayRebuild: boolean }) {
  const intl = useIntl();
  const shows = useShows();
  switch (step.id) {
    case "again":
    case "resume":
      return (
        <Button size="sm" variant="secondary" onClick={onAgain}>
          {/* i18n: Button beside a next step on the WordPress import's report: run the import again. */ intl.formatMessage({ id: "ez7y34xq", defaultMessage: "Start again" })}
        </Button>
      );
    case "proof":
      return (
        <Link className={buttonClass("secondary", "sm")} to={`/sites/${siteId}/proof`}>
          {/* i18n: Link button beside a next step on the WordPress import's report that opens Proof (glossary term). */ intl.formatMessage({ id: "x5qk38gl", defaultMessage: "Open Proof" })}
        </Link>
      );
    case "rebuild":
      return mayRebuild ? (
        <Button size="sm" variant="secondary" onClick={onRebuildAll}>
          {/* i18n: Button on the WordPress import's report that opens the dialog to rebuild every page-builder page with the assistant. */ intl.formatMessage({ id: "qu6z9ucd", defaultMessage: "Rebuild all…" })}
        </Button>
      ) : null;
    case "redirects":
      return shows("redirects") ? (
        <Link className={buttonClass("secondary", "sm")} to={`/sites/${siteId}/redirects?add=${WORDPRESS_IMPORT}`}>
          {/* i18n: Link button beside a next step on the WordPress import's report that opens Redirects (glossary term) with the import's list. */ intl.formatMessage({ id: "k4h52q59", defaultMessage: "Review redirects" })}
        </Link>
      ) : null;
    case "online":
      return shows("online") ? (
        <Link className={buttonClass("secondary", "sm")} to={`/sites/${siteId}/online`}>
          {/* i18n: Link button beside a next step on the WordPress import's report that opens Online (glossary term), to put the site on a host. */ intl.formatMessage({ id: "e4e68ysp", defaultMessage: "Put it online" })}
        </Link>
      ) : null;
    default:
      return null;
  }
}

export function ReportStep({ siteId, report, onAgain, onRebuild, onRebuildAll, rebuilding }: ReportStepProps) {
  const intl = useIntl();
  const [allRedirects, setAllRedirects] = useState(false);
  const mayPublish = useMay()("POST /api/sites/:siteId/publish");
  // Rebuilding a page runs the assistant in build mode.
  const mayRebuild = useMayBuild();
  const { posts, pages, images, updated, unchanged, embeds } = report.arrived;
  // Only what actually arrived: a zero isn't news.
  const arrived = [
    ...(posts ? [{ key: "posts", value: posts, label: /* i18n: Under a number, in what arrived on the WordPress import's report. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1. */ intl.formatMessage({ id: "raxvx0rv", defaultMessage: "{count, plural, =1 {post} other {posts}}" }, { count: posts }) }] : []),
    ...(pages ? [{ key: "pages", value: pages, label: /* i18n: Under a number, in what arrived on the WordPress import's report. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1. */ intl.formatMessage({ id: "wecrxp07", defaultMessage: "{count, plural, =1 {page} other {pages}}" }, { count: pages }) }] : []),
    ...(images ? [{ key: "images", value: images, label: /* i18n: Under a number, in what arrived on the WordPress import's report. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1. */ intl.formatMessage({ id: "ijazahft", defaultMessage: "{count, plural, =1 {image} other {images}}" }, { count: images }) }] : []),
    ...(updated ? [{ key: "updated", value: updated, label: /* i18n: Under a number, in what arrived on the WordPress import's report: entries already here from an earlier import, changed by this one. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1. */ intl.formatMessage({ id: "o1s9lh2u", defaultMessage: "{count, plural, =1 {updated} other {updated}}" }, { count: updated }) }] : []),
    ...(unchanged ? [{ key: "unchanged", value: unchanged, label: /* i18n: Under a number, in what arrived on the WordPress import's report: entries already here and unchanged. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1. */ intl.formatMessage({ id: "ebgmfwtw", defaultMessage: "{count, plural, =1 {already here} other {already here}}" }, { count: unchanged }) }] : []),
    ...(embeds ? [{ key: "embeds", value: embeds, label: /* i18n: Under a number, in what arrived on the WordPress import's report: videos and other embedded content. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1. */ intl.formatMessage({ id: "ffbuoa4e", defaultMessage: "{count, plural, =1 {video or embed} other {videos and embeds}}" }, { count: embeds }) }] : []),
  ];
  // A site-wide matter (comments, a shop) has advice but no single entry to point at; it still needs a look.
  const look = report.needsLook.filter((group) => group.items.length || group.advice);
  const redirects = allRedirects ? report.redirects.list : report.redirects.list.slice(0, 4);
  const discarded = reportStanding(report) === "discarded";

  return (
    <div className="imp-report">
      <ol className="imp-next" aria-label={/* i18n: Screen reader name of the numbered next steps on the WordPress import's report. */ intl.formatMessage({ id: "kuukueie", defaultMessage: "What to do next" })}>
        {nextSteps(report, mayPublish, mayRebuild).map((step, index) => (
          <li key={step.id} className="imp-next__item">
            <span className="imp-next__number" aria-hidden="true">
              {index + 1}
            </span>
            <div className="imp-next__text">
              <p className="imp-next__title">{step.title}</p>
              <p className="imp-next__body">{step.body}</p>
            </div>
            <StepAction step={step} siteId={siteId} onRebuildAll={onRebuildAll} onAgain={onAgain} mayRebuild={mayRebuild} />
          </li>
        ))}
      </ol>

      {/* Once all of it was discarded, the entries these sections link to are gone: only the way to start again is left. */}
      {discarded ? null : (
        <>
      {arrived.length ? (
      <section className="imp-block" aria-labelledby="imp-arrived">
        <h2 className="app-section__title" id="imp-arrived">
          {/* i18n: Heading on the WordPress import's report: the counts of what the import brought. */ intl.formatMessage({ id: "n2pt0e8w", defaultMessage: "What arrived" })}
        </h2>
        <ul className="imp-tally imp-tally--report">
          {arrived.map((item) => (
            <li key={item.key} className="imp-tally__item">
              <span className="imp-tally__value">{numberText(item.value)}</span>
              <span className="imp-tally__label">{item.label}</span>
            </li>
          ))}
        </ul>
      </section>
      ) : null}

      {report.rebuilds.length ? (
        <section className="imp-block" aria-labelledby="imp-rebuild">
          <div className="imp-block__head">
            <h2 className="app-section__title" id="imp-rebuild">
              {intl.formatMessage(
                // i18n: Heading on the WordPress import's report over the pages made with a page builder (a WordPress layout plugin). {count} is how many. Sections are the site's own building blocks for pages.
                { id: "us1njb5x", defaultMessage: "{count, plural, one {Rebuild # page from this site’s sections} other {Rebuild # pages from this site’s sections}}" },
                { count: report.rebuilds.length },
              )}
            </h2>
            {mayRebuild ? (
              <Button size="sm" variant="quiet" onClick={onRebuildAll}>
                {/* i18n: Button on the WordPress import's report that opens the dialog to rebuild every page-builder page with the assistant. */ intl.formatMessage({ id: "wrrninos", defaultMessage: "Rebuild all…" })}
              </Button>
            ) : null}
          </div>
          <p className="imp-block__lede">
            {/* i18n: Under the heading over the pages to rebuild, on the WordPress import's report. Proof is the screen of changes waiting to be published (glossary term). */ intl.formatMessage({
              id: "s8psqxdf",
              defaultMessage: "They came across as plain text so nothing was lost. The assistant rebuilds one page at a time from the old layout’s outline, using its words exactly; each result waits in Proof beside the original.",
            })}
            {mayRebuild ? null : ` ${intl.formatMessage(REBUILD_BY_OTHERS)}`}
          </p>
          <ul className="imp-rows">
            {report.rebuilds.map((rebuild) => (
              <li key={rebuild.path} className="imp-row">
                <div className="imp-row__text">
                  <Link className="imp-row__title" to={edit(siteId, rebuild.path)}>
                    {rebuild.title}
                  </Link>
                  <span className="imp-row__meta">
                    {intl.formatMessage(
                      /* i18n: Under a page to rebuild on the WordPress import's report. {builder} is the page builder it was made
                         with (for example “Elementor”); {sections} is how many sections its old layout has; {matched} how many of
                         them match a section type of this site; {started} is yes once a rebuild was started. */
                      { id: "ft0s9mqn", defaultMessage: "{builder} · {sections, plural, one {# section} other {# sections}}, {matched, plural, other {# with a matching section type}}{started, select, yes { · started} other {}}" },
                      { builder: rebuild.builder, sections: rebuild.sections, matched: rebuild.matched, started: rebuild.threadId ? "yes" : "no" },
                    )}
                  </span>
                </div>
                {/^https?:\/\//i.test(rebuild.originalUrl) ? (
                  <a className={buttonClass("quiet", "sm")} href={rebuild.originalUrl} target="_blank" rel="noopener noreferrer">
                    <Icon name="external" />
                    {/* i18n: Link beside a page to rebuild that opens the page on the old WordPress site. */ intl.formatMessage({ id: "yny4a6f1", defaultMessage: "The original" })}
                  </a>
                ) : null}
                {mayRebuild ? (
                  <Button
                    size="sm"
                    variant={rebuild.threadId ? "quiet" : "secondary"}
                    busy={rebuilding === rebuild.path}
                    // i18n: A page's rebuild button while its chat with the assistant opens.
                    busyLabel={intl.formatMessage({ id: "jxfqzltk", defaultMessage: "Opening…" })}
                    onClick={() => onRebuild(rebuild.path)}
                  >
                    {rebuild.threadId
                      ? /* i18n: Button beside a page whose rebuild was started: start it again with the assistant. */ intl.formatMessage({ id: "yfdfn7o9", defaultMessage: "Rebuild again" })
                      : /* i18n: Button beside a page made with a page builder: rebuild it with the assistant. */ intl.formatMessage({ id: "zo21qsnq", defaultMessage: "Rebuild this page" })}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {look.length ? (
        <section className="imp-block" aria-labelledby="imp-look">
          <h2 className="app-section__title" id="imp-look">
            {/* i18n: Heading on the WordPress import's report over what someone should check. */ intl.formatMessage({ id: "mwo4fyyy", defaultMessage: "Needs a look" })}
          </h2>
          <ul className="imp-groups">
            {look.map((group) => (
              <li key={group.id}>
                {group.items.length === 0 ? (
                  <div className="imp-group imp-group--plain">
                    <p className="imp-group__summary">
                      <span className="imp-group__title">{group.title}</span>
                    </p>
                    <p className="imp-group__advice">{group.advice}</p>
                  </div>
                ) : (
                <details className="imp-group">
                  <summary className="imp-group__summary">
                    <span className="imp-group__title">{group.title}</span>
                    <span className="imp-group__count">{numberText(group.items.length)}</span>
                  </summary>
                  {group.advice ? <p className="imp-group__advice">{group.advice}</p> : null}
                  <ul className="imp-group__items">
                    {group.items.slice(0, 60).map((item, index) => (
                      <li key={`${item.title}-${index}`}>
                        {item.path ? <Link to={edit(siteId, item.path)}>{item.title}</Link> : <span>{item.title}</span>}
                        {item.note !== group.title && item.note !== item.title && !/credited to the person chosen/.test(item.note) ? <span className="imp-group__note">{item.note}</span> : null}
                      </li>
                    ))}
                    {group.items.length > 60 ? (
                      <li className="g-hint">
                        {intl.formatMessage(
                          // i18n: At the end of a long list of items to check on the WordPress import's report. {count} is how many more are not shown.
                          { id: "ucxabawx", defaultMessage: "{count, plural, one {and # more} other {and # more}}" },
                          { count: group.items.length - 60 },
                        )}
                      </li>
                    ) : null}
                  </ul>
                </details>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {report.redirects.count ? (
        <section className="imp-block" aria-labelledby="imp-redirects">
          <div className="imp-block__head">
            <h2 className="app-section__title" id="imp-redirects">
              {intl.formatMessage(
                // i18n: Heading on the WordPress import's report over its redirects. {count} is how many old addresses send visitors to the new pages.
                { id: "o6dmrumi", defaultMessage: "{count, plural, one {# old address will be redirected} other {# old addresses will be redirected}}" },
                { count: report.redirects.count },
              )}
            </h2>
            <Link className={buttonClass("secondary", "sm")} to={`/sites/${siteId}/redirects?add=${WORDPRESS_IMPORT}`}>
              {/* i18n: Link button on the WordPress import's report that opens Redirects (glossary term) with the import's list. */ intl.formatMessage({ id: "mjg3cqte", defaultMessage: "Review them" })}
            </Link>
          </div>
          <p className="imp-block__lede">
            {/* i18n: Under the redirects heading on the WordPress import's report. Redirects is a screen (glossary term); “The WordPress import’s redirects” is the name of the list there. */ intl.formatMessage({
              id: "d2leg0gx",
              defaultMessage: "Old links and search results keep working. The list is ready on the Redirects screen, under “The WordPress import’s redirects”; nothing takes effect until you add it there and publish.",
            })}
          </p>
          <ul className="imp-redirects">
            {redirects.map((redirect) => (
              <li key={redirect.from} className="imp-redirect">
                <span className="g-mono imp-redirect__from">{redirect.from}</span>
                <Icon name="chevron-right" />
                <span className="g-mono imp-redirect__to">{redirect.to}</span>
              </li>
            ))}
          </ul>
          {report.redirects.list.length > 4 ? (
            <button type="button" className="g-link imp-more" onClick={() => setAllRedirects((open) => !open)}>
              {allRedirects
                ? /* i18n: Link-style button that shortens the list of redirects on the WordPress import's report again. */ intl.formatMessage({ id: "kat31lq5", defaultMessage: "Show fewer" })
                : intl.formatMessage(
                    // i18n: Link-style button that shows every redirect on the WordPress import's report. {count} is how many.
                    { id: "dxfov1me", defaultMessage: "{count, plural, one {Show all #} other {Show all #}}" },
                    { count: report.redirects.list.length },
                  )}
            </button>
          ) : null}
        </section>
      ) : null}

      {report.seo.descriptions + report.seo.titlesKept + report.seo.titlesNotKept + report.seo.descriptionsWritten + report.seo.canonicals > 0 ? (
      <section className="imp-block" aria-labelledby="imp-seo">
        <h2 className="app-section__title" id="imp-seo">
          {/* i18n: Heading on the WordPress import's report: what came across for search engines. SEO stays as it is. */ intl.formatMessage({ id: "j6kf9zs4", defaultMessage: "SEO carried over" })}
        </h2>
        <ul className="imp-ticks">
          {report.seo.descriptions ? (
            <li>
              {intl.formatMessage(
                // i18n: Under “SEO carried over”. {count} is how many page descriptions for search engines came from the WordPress SEO plugin (for example Yoast).
                { id: "qjgzdzwo", defaultMessage: "{count, plural, one {# search description from the SEO plugin.} other {# search descriptions from the SEO plugin.}}" },
                { count: report.seo.descriptions },
              )}
            </li>
          ) : null}
          {report.seo.titlesKept ? (
            <li>
              {intl.formatMessage(
                // i18n: Under “SEO carried over”. {count} is how many page titles set for search engines came across.
                { id: "pgwkxulx", defaultMessage: "{count, plural, one {# SEO title kept.} other {# SEO titles kept.}}" },
                { count: report.seo.titlesKept },
              )}
            </li>
          ) : null}
          {report.seo.titlesNotKept ? (
            <li>
              {intl.formatMessage(
                // i18n: Under “SEO carried over”. {count} is how many titles set for search engines differed from the page's title and were dropped. English says “them” for one too.
                { id: "vmy3v66c", defaultMessage: "{count, plural, one {# SEO title differed from the page title; this site has no field for them, so the page title is used.} other {# SEO titles differed from the page title; this site has no field for them, so the page title is used.}}" },
                { count: report.seo.titlesNotKept },
              )}
            </li>
          ) : null}
          {report.seo.descriptionsWritten ? (
            <li className="imp-ticks__look">
              {intl.formatMessage(
                // i18n: Under “SEO carried over”. {count} is how many page descriptions for search engines the import wrote from each page's first paragraph. English says “them” for one too.
                { id: "jebquq4g", defaultMessage: "{count, plural, one {# description written from opening paragraphs — worth a read, search engines show them.} other {# descriptions written from opening paragraphs — worth a read, search engines show them.}}" },
                { count: report.seo.descriptionsWritten },
              )}
            </li>
          ) : null}
          {report.seo.canonicals ? (
            <li>
              {intl.formatMessage(
                // i18n: Under “SEO carried over”. {count} is how many canonical addresses (the address search engines should treat as a page's own) came across.
                { id: "xjxizz6a", defaultMessage: "{count, plural, one {# canonical address kept.} other {# canonical addresses kept.}}" },
                { count: report.seo.canonicals },
              )}
            </li>
          ) : null}
        </ul>
      </section>
      ) : null}

      {report.notImported.length || report.leftBehind.length ? (
        <section className="imp-block" aria-labelledby="imp-not">
          <h2 className="app-section__title" id="imp-not">
            {/* i18n: Heading on the WordPress import's report over what the import couldn't bring. */ intl.formatMessage({ id: "u011qabo", defaultMessage: "Didn’t come across" })}
          </h2>
          {report.notImported.length ? (
            <ul className="imp-reasons">
              {report.notImported.map((item, index) => (
                <li key={`${item.title}-${index}`}>
                  <strong>{item.path ? <Link to={edit(siteId, item.path)}>{item.title}</Link> : item.title}</strong> — {item.note}
                </li>
              ))}
            </ul>
          ) : null}
          <details className="app-details">
            <summary>{/* i18n: Disclosure on the WordPress import's report: what the import doesn't bring by design, and why. */ intl.formatMessage({ id: "udujwtla", defaultMessage: "Left behind on purpose" })}</summary>
            <dl className="imp-pairs imp-pairs--wide">
              {report.leftBehind.map((entry) => (
                <div key={entry.what} className="imp-pairs__row">
                  <dt>{entry.what}</dt>
                  <dd>{entry.why}</dd>
                </div>
              ))}
            </dl>
          </details>
        </section>
      ) : null}

        </>
      )}

      <p className={cx("imp-report__source")}>
        {intl.formatMessage(
          // i18n: At the foot of the WordPress import's report: where it came from. {kind} is file for an export file, else the site itself; {address} is the old site's address (for example “www.example.com”).
          { id: "h7la253x", defaultMessage: "{kind, select, file {From an export of {address}} other {From {address}}}" },
          { kind: report.source.kind === "file" ? "file" : "address", address: shortAddress(report.source.siteUrl) },
        )}
      </p>
    </div>
  );
}
