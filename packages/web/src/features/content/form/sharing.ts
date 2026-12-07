import type { Collection, Field } from "@galley/core/types";
import { currentIntl, message } from "@/lib/intl";

/**
 * A page built from sections shows its sections, not its title (that is the
 * page's hidden heading), so the title, description, share image and the
 * search-engine switch only reach search results and shared links. On such a
 * page they fold into one card after the sections; anywhere else they stay
 * where the site puts them.
 */
export interface SharingSplit {
  /** Keys the card shows, so the rest of the form leaves them out. */
  keys: string[];
  /** The fields the card shows, in the site's order. */
  fields: Field[];
  /** The key whose value names the card when it's folded. */
  titleKey: string | null;
}

// i18n: Label of a page's noindex switch, in the Search and sharing card of a page built from sections.
const HIDE_FROM_SEARCH = message({ id: "dq0y3np3", defaultMessage: "Hide from search engines" });

const DESCRIPTION = ["description", "metaDescription", "meta_description", "seoDescription"];
const SHARE_IMAGE = ["image", "shareImage", "share_image", "ogImage", "og_image", "socialImage"];
const NOINDEX = ["noindex", "noIndex", "no_index"];

const altKeys = (key: string) => [`${key}alt`, `${key}_alt`, `${key}-alt`];

export function splitSharing(fields: readonly Field[], collection: Collection | null): SharingSplit | null {
  if (!fields.some((field) => field.type === "blocks" && !field.hidden)) return null;
  const titleKey = collection?.titleField ?? "title";
  const wanted = new Set([titleKey, ...DESCRIPTION, ...SHARE_IMAGE, ...NOINDEX].map((key) => key.toLowerCase()));
  for (const key of SHARE_IMAGE) for (const alt of altKeys(key.toLowerCase())) wanted.add(alt);
  const picked = fields.filter((field) => !field.hidden && field.type !== "blocks" && wanted.has(field.key.toLowerCase()));
  if (picked.length === 0) return null;
  return {
    keys: picked.map((field) => field.key),
    fields: picked.map((field) => (NOINDEX.includes(field.key) && field.type === "boolean" ? { ...field, label: currentIntl().formatMessage(HIDE_FROM_SEARCH) } : field)),
    titleKey: picked.some((field) => field.key === titleKey) ? titleKey : null,
  };
}
