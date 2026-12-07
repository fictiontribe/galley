/**
 * "Tracking fields": the hidden fields most marketing forms carry, added in
 * one go — the five UTM parameters, the page the form was sent from, and the
 * referring page.
 */
import type { FormField } from "@galley/core/kit";
import { currentIntl } from "@/lib/intl";

export type Touch = "first" | "last";

const UTM = ["source", "medium", "campaign", "term", "content"] as const;

/** The tracking fields, for first-visit or latest-visit attribution. Their labels are written into the form's file, in the site's language. */
export function trackingFields(touch: Touch): FormField[] {
  const utm = UTM.map<FormField>((part) => ({
    id: `utm_${part}`,
    type: "hidden",
    // i18n-ignore: site content, written into the form's file.
    label: `UTM ${part}`,
    autofill: { from: "utm", key: `utm_${part}`, touch },
  }));
  return [
    ...utm,
    // i18n-ignore: site content, written into the form's file.
    { id: "page_url", type: "hidden", label: "Page address", autofill: { from: "page-url" } },
    // i18n-ignore: site content, written into the form's file.
    { id: "referrer", type: "hidden", label: "Referrer", autofill: { from: "referrer" } },
  ];
}

/** The tracking fields this form doesn't have yet (by id). */
export function missingTracking(fields: readonly Pick<FormField, "id">[], touch: Touch): FormField[] {
  const have = new Set(fields.map((field) => field.id));
  return trackingFields(touch).filter((field) => !have.has(field.id));
}

/** "Filled from the campaign link (utm_source, first visit)" */
export function describeAutofill(field: Pick<FormField, "autofill">): string | null {
  const autofill = field.autofill;
  if (!autofill) return null;
  const key = autofill.key && (autofill.from === "query" || autofill.from === "utm" || autofill.from === "cookie") ? autofill.key : null;
  const touch = autofill.from === "utm" ? (autofill.touch === "first" ? "first" : "latest") : null;
  const detail = key && touch ? "both" : key ? "key" : touch ? "touch" : "none";
  return currentIntl().formatMessage(
    /* i18n: Form builder and Test run: how a hidden field gets its value on the page. {source} says where from: query (the page address's
       ?parameters), utm (the campaign link), referrer, page_url, page_title, cookie, or other. {detail} says what follows in brackets: key (the
       parameter or cookie's {name}, such as utm_source), touch (whether the campaign link of the visitor's first or latest visit counts),
       both, or none. */
    {
      id: "b1ottokn",
      defaultMessage:
        "Filled from {source, select, query {the page address} utm {the campaign link} referrer {the page the visitor came from} page_url {the page address} page_title {the page title} cookie {a cookie} other {the page}}{detail, select, key { ({name})} touch { ({touch, select, first {first visit} other {latest visit}})} both { ({name}, {touch, select, first {first visit} other {latest visit}})} other {}}",
    },
    // ICU select keys can't hold a hyphen: page-url is page_url.
    { source: autofill.from.replace(/-/g, "_"), detail, name: key ?? "", touch: touch ?? "latest" },
  );
}
