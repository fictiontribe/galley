/**
 * Step 2 — what will come across: the counts, where each kind lands on this
 * site, the page-builder pages called out, the few questions that need a
 * person (each already answered with its sensible default), and what stays
 * behind and why. Nothing is written yet.
 */
import { useIntl } from "react-intl";
import type { ImportPlanView } from "@galley/core/types";
import { joinWords, numberText } from "@/lib/format";
import { Badge, Icon, cx } from "@/ui";

interface PlanStepProps {
  plan: ImportPlanView;
  answers: Record<string, string>;
  onAnswer: (id: string, value: string) => void;
  busy: boolean;
}

function Tally({ plan }: { plan: ImportPlanView }) {
  const intl = useIntl();
  const { posts, pages, images, authors, categories, tags } = plan.counts;
  const items = [
    {
      key: "posts",
      value: posts,
      // i18n: Under a number, in what Bring your WordPress site will bring over. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1.
      label: intl.formatMessage({ id: "c7vd1x11", defaultMessage: "{count, plural, =1 {post} other {posts}}" }, { count: posts }),
    },
    {
      key: "pages",
      value: pages,
      // i18n: Under a number, in what Bring your WordPress site will bring over. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1.
      label: intl.formatMessage({ id: "ox6qeg6o", defaultMessage: "{count, plural, =1 {page} other {pages}}" }, { count: pages }),
    },
    {
      key: "images",
      value: images,
      // i18n: Under a number, in what Bring your WordPress site will bring over. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1.
      label: intl.formatMessage({ id: "p4epwi09", defaultMessage: "{count, plural, =1 {image} other {images}}" }, { count: images }),
    },
    {
      key: "authors",
      value: authors,
      // i18n: Under a number, in what Bring your WordPress site will bring over: the people who wrote the posts. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1.
      label: intl.formatMessage({ id: "sgm2lt4j", defaultMessage: "{count, plural, =1 {author} other {authors}}" }, { count: authors }),
    },
    {
      key: "categories",
      value: categories,
      // i18n: Under a number, in what Bring your WordPress site will bring over: WordPress post categories. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1.
      label: intl.formatMessage({ id: "jx9njr3y", defaultMessage: "{count, plural, =1 {category} other {categories}}" }, { count: categories }),
    },
    {
      key: "tags",
      value: tags,
      // i18n: Under a number, in what Bring your WordPress site will bring over: WordPress post tags. {count} is that number, shown above it. Give the word every plural form your language has (one, few, many…), not only =1.
      label: intl.formatMessage({ id: "jmmhlvcj", defaultMessage: "{count, plural, =1 {tag} other {tags}}" }, { count: tags }),
    },
  ];
  return (
    <ul className="imp-tally" aria-label={/* i18n: Screen reader name of the counts of what Bring your WordPress site will bring over. */ intl.formatMessage({ id: "zr1jwgmd", defaultMessage: "What will come across" })}>
      {items.map((item) => (
        <li key={item.key} className="imp-tally__item">
          <span className="imp-tally__value">{numberText(item.value)}</span>
          <span className="imp-tally__label">{item.label}</span>
        </li>
      ))}
    </ul>
  );
}

export function PlanStep({ plan, answers, onAnswer, busy }: PlanStepProps) {
  const intl = useIntl();
  const skippedByReason = new Map<string, string[]>();
  for (const item of plan.skipped) skippedByReason.set(item.reason, [...(skippedByReason.get(item.reason) ?? []), item.title]);
  return (
    <div className={cx("imp-plan", busy && "imp-plan--busy")} aria-busy={busy}>
      <Tally plan={plan} />

      <section className="imp-block" aria-labelledby="imp-where">
        <h2 className="app-section__title" id="imp-where">
          {/* i18n: Heading on Bring your WordPress site's second step: where the posts and pages land on this site. */ intl.formatMessage({ id: "k1e2vtjm", defaultMessage: "Where it goes" })}
        </h2>
        <ul className="imp-routes">
          {plan.destinations.map((destination) => (
            <li key={destination.kind} className="imp-route">
              <span className="imp-route__from">
                {intl.formatMessage(
                  /* i18n: What comes from the WordPress site, before an arrow to where it lands on this site. {kind} is pages or
                     posts; {count} is how many. English uses the plural for any number. WordPress stays as it is. */
                  { id: "mw4srzak", defaultMessage: "{kind, select, pages {{count, plural, one {# WordPress pages} other {# WordPress pages}}} other {{count, plural, one {# WordPress posts} other {# WordPress posts}}}}" },
                  { kind: destination.kind, count: destination.count },
                )}
              </span>
              <Icon name="chevron-right" className="imp-route__arrow" />
              <span className="imp-route__to">
                <strong>{destination.label}</strong>
                <span className="g-mono imp-route__key">{destination.collection}</span>
              </span>
              <details className="app-details imp-route__fields">
                <summary>{/* i18n: Disclosure on Bring your WordPress site's second step: which WordPress detail fills which field of this site. */ intl.formatMessage({ id: "jx632tvx", defaultMessage: "How the details match" })}</summary>
                <dl className="imp-pairs">
                  {destination.fields.map((field) => (
                    <div key={field.label} className="imp-pairs__row">
                      <dt>{field.label}</dt>
                      <dd>
                        {intl.formatMessage(
                          // i18n: Beside a field of this site: the WordPress detail that fills it. {field} is that detail in the server's words, a phrase (for example “the excerpt” or “the SEO description, else the excerpt”).
                          { id: "wtrfcita", defaultMessage: "from {field}" },
                          { field: field.from },
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
                {destination.unmapped.length ? (
                  <p className="g-hint">
                    {intl.formatMessage(
                      // i18n: Under which WordPress detail fills which field. {details} is a list of WordPress details with no field on this site, in the server's words (for example “featured images and authors”).
                      { id: "nz5mkka2", defaultMessage: "This site has nowhere to keep {details}." },
                      { details: joinWords(destination.unmapped) },
                    )}
                  </p>
                ) : null}
              </details>
            </li>
          ))}
        </ul>
      </section>

      {plan.builders.map((builder) => (
        <section
          key={builder.name}
          className="imp-callout"
          aria-label={intl.formatMessage(
            // i18n: Screen reader name of the box about pages made with a page builder (a WordPress layout plugin). {builder} is its name (for example “Elementor”).
            { id: "fmhwcuci", defaultMessage: "Pages made with {builder}" },
            { builder: builder.name },
          )}
        >
          <p className="imp-callout__title">
            {intl.formatMessage(
              // i18n: Title of the box about pages made with a page builder (a WordPress layout plugin). {count} is how many pages; {builder} is its name (for example “Elementor”).
              { id: "lofmw17g", defaultMessage: "{count, plural, one {# page was built with {builder}} other {# pages were built with {builder}}}" },
              { count: builder.count, builder: builder.name },
            )}
          </p>
          <p className="imp-callout__body">
            {/* i18n: In the box about pages made with a page builder, on Bring your WordPress site's second step. Sections are the site's own building blocks for pages. */ intl.formatMessage({
              id: "nc6tu5vt",
              defaultMessage: "Their words and images come across; their layouts are rebuilt from this site’s own sections, one page at a time with the assistant, after the import.",
            })}
          </p>
          <ul className="imp-chips">
            {builder.titles.map((title) => (
              <li key={title} className="g-tag">
                {title}
              </li>
            ))}
          </ul>
        </section>
      ))}

      {plan.questions.length ? (
        <section className="imp-block" aria-labelledby="imp-questions">
          <h2 className="app-section__title" id="imp-questions">
            {intl.formatMessage(
              // i18n: Heading of the questions on Bring your WordPress site's second step, each already answered with a suggestion. {count} is how many.
              { id: "mdfqmw9q", defaultMessage: "{count, plural, =1 {One thing to decide} other {# things to decide}}" },
              { count: plan.questions.length },
            )}
          </h2>
          {plan.questions.map((question) => {
            const value = answers[question.id] ?? question.answer;
            return (
              <fieldset key={question.id} className="imp-question">
                <legend className="imp-question__text">{question.question}</legend>
                <div className="imp-question__options">
                  {question.options.map((option) => (
                    <label key={option.value} className={cx("imp-option", value === option.value && "imp-option--on")}>
                      <input type="radio" name={question.id} value={option.value} checked={value === option.value} onChange={() => onAnswer(question.id, option.value)} />
                      <span>{option.label.replace(/ \(src\/.*\)$/, "")}</span>
                      {option.value === question.default ? (
                        <Badge tone="accent" mark={null}>
                          {/* i18n: Badge beside the suggested answer to a question on Bring your WordPress site's second step. Keep it short. */ intl.formatMessage({ id: "bwhaeu0f", defaultMessage: "Suggested" })}
                        </Badge>
                      ) : null}
                    </label>
                  ))}
                </div>
              </fieldset>
            );
          })}
        </section>
      ) : null}

      <section className="imp-block" aria-labelledby="imp-search">
        <h2 className="app-section__title" id="imp-search">
          {/* i18n: Heading on Bring your WordPress site's second step: what keeps the site's place in search results. */ intl.formatMessage({ id: "aj6r92mp", defaultMessage: "Search rankings" })}
        </h2>
        <ul className="imp-ticks">
          {plan.seo.descriptions ? (
            <li>
              {intl.formatMessage(
                // i18n: Under “Search rankings” before an import. {count} is how many page descriptions for search engines the WordPress SEO plugin (for example Yoast) has. English says “come” for one too.
                { id: "sy92wtg0", defaultMessage: "{count, plural, one {# search description from the SEO plugin come across.} other {# search descriptions from the SEO plugin come across.}}" },
                { count: plan.seo.descriptions },
              )}
            </li>
          ) : null}
          {plan.seo.titles ? (
            <li>
              {intl.formatMessage(
                // i18n: Under “Search rankings” before an import. {count} is how many page titles set for search engines come across.
                { id: "exwo68vj", defaultMessage: "{count, plural, one {# SEO title kept.} other {# SEO titles kept.}}" },
                { count: plan.seo.titles },
              )}
            </li>
          ) : null}
          {plan.seo.canonicals ? (
            <li>
              {intl.formatMessage(
                // i18n: Under “Search rankings” before an import. {count} is how many canonical addresses (the address search engines should treat as a page's own) come across.
                { id: "uxe2qn8k", defaultMessage: "{count, plural, one {# canonical address kept.} other {# canonical addresses kept.}}" },
                { count: plan.seo.canonicals },
              )}
            </li>
          ) : null}
          <li>
            {plan.redirects
              ? intl.formatMessage(
                  // i18n: Under “Search rankings” before an import. {count} is how many old addresses will send visitors to the new pages.
                  { id: "an8y4p2n", defaultMessage: "{count, plural, one {# old address will redirect to the new ones — you review them after the import.} other {# old addresses will redirect to the new ones — you review them after the import.}}" },
                  { count: plan.redirects },
                )
              : /* i18n: Under “Search rankings” before an import, when no address changes. */ intl.formatMessage({ id: "rxoybx8t", defaultMessage: "Every address stays the same, so nothing needs redirecting." })}
          </li>
        </ul>
      </section>

      <section className="imp-block" aria-labelledby="imp-behind">
        <h2 className="app-section__title" id="imp-behind">
          {/* i18n: Heading on Bring your WordPress site's second step: what the import doesn't bring, and why. */ intl.formatMessage({ id: "r5gk23kf", defaultMessage: "What stays behind" })}
        </h2>
        <dl className="imp-pairs imp-pairs--wide">
          {plan.notComing.map((entry) => (
            <div key={entry.what} className="imp-pairs__row">
              <dt>{entry.what}</dt>
              <dd>{entry.why}</dd>
            </div>
          ))}
          {plan.features.map((feature) => (
            <div key={feature.title} className="imp-pairs__row">
              <dt>{feature.title}</dt>
              <dd>{feature.advice}</dd>
            </div>
          ))}
        </dl>
        {plan.skipped.length ? (
          <details className="app-details">
            <summary>
              {intl.formatMessage(
                // i18n: Disclosure on Bring your WordPress site's second step: the items the import leaves out, grouped by reason. {count} is how many.
                { id: "xweserds", defaultMessage: "{count, plural, one {# item won’t be brought over, and why} other {# items won’t be brought over, and why}}" },
                { count: plan.skipped.length },
              )}
            </summary>
            <ul className="imp-reasons">
              {[...skippedByReason.entries()].map(([reason, titles]) => (
                <li key={reason}>
                  <strong>
                    {intl.formatMessage(
                      // i18n: Items left out of an import, before the reason. {titles} is a list of up to four titles (for example “Shop, Cart and Checkout”); {more} is how many more there are (0 when none).
                      { id: "z7msvndi", defaultMessage: "{more, plural, =0 {{titles}} one {{titles} and # more} other {{titles} and # more}}" },
                      { titles: joinWords(titles.slice(0, 4)), more: Math.max(0, titles.length - 4) },
                    )}
                  </strong> — {reason}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      {plan.notes.length ? (
        <ul className="imp-notes">
          {plan.notes.map((note) => (
            <li key={note}>
              <Icon name="warning" />
              <span>{note}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
