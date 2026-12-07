import { useIntl } from "react-intl";
import { DISPLAY, fitWidth } from "@galley/core/seo/text";
import { cx } from "@/ui";

export interface ResultPreviewProps {
  title: string;
  address: string;
  /** Absent: the description line is left out (a title-only preview). */
  description?: string;
  /** Smaller, for the editor's panel. */
  compact?: boolean;
  /** Where the title came from, said plainly under the card. */
  note?: string;
}

/**
 * How the page would likely look in a desktop search result. Cut where the
 * estimate says it would be cut — an approximation, and labelled as one;
 * search engines often show something else.
 */
export function ResultPreview({ title, address, description, compact, note }: ResultPreviewProps) {
  const intl = useIntl();
  const shownTitle = fitWidth(
    title || /* i18n: Search & AI, in the sketch of how a page would look in a search result, in place of a page that has no title. */ intl.formatMessage({ id: "leocaukl", defaultMessage: "No title" }),
    DISPLAY.title.fontPx,
    DISPLAY.title.limit,
  ).shown;
  // i18n: Search & AI: the label over a sketch of how a page would likely look in a desktop search result (an estimate, not the real thing).
  const label = intl.formatMessage({ id: "rmklwv31", defaultMessage: "Approximate search result" });
  const shownDescription = description ? fitWidth(description, DISPLAY.description.fontPx, DISPLAY.description.limit).shown : "";

  return (
    <figure className={cx("seo-result", compact && "seo-result--compact")} aria-label={label}>
      <span className="seo-result__label">{label}</span>
      <span className="seo-result__address">{address}</span>
      <span className={cx("seo-result__title", !title && "seo-result__title--empty")}>{shownTitle}</span>
      {description === undefined ? null : <span className={cx("seo-result__description", !description && "seo-result__description--empty")}>{shownDescription || /* i18n: Search & AI, in the sketch of a search result, in place of a page's missing description. */ intl.formatMessage({ id: "th9otit0", defaultMessage: "No description, so the search engine picks text from the page." })}</span>}
      {note ? <figcaption className="seo-result__note">{note}</figcaption> : null}
    </figure>
  );
}
