/**
 * A list joined the way a language joins one: Intl.ListFormat, with the
 * spacing Japanese and Chinese messages already follow. Their messages put a
 * space beside a value in Latin script and none beside their own, so a joining
 * word takes one beside a Latin item ("news 和 events", "A または B") and none
 * beside a Chinese or Japanese one ("新闻和活动"). Intl writes none either way.
 *
 * `clauses` is for items that are verb phrases or sentences: Japanese then
 * puts its comma before または and および ("…を作成する、または…を削除する"),
 * where Intl joins two items with none.
 *
 * Pure, with no catalogs: the server and the web both use it.
 */

export interface ListOptions {
  type?: "conjunction" | "disjunction";
  style?: "long" | "narrow";
  clauses?: boolean;
}

const SPACED = /^(ja|zh)(-|$)/i;
const OWN_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
/** An item edge in a script written with spaces: Latin, Cyrillic or Greek letters, and ASCII digits and marks ("/about/", "v2"). */
const LATIN = /[!-~\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u;
const CLAUSE_JOIN = /^(または|および)/;

const first = (text: string): string => [...text][0] ?? "";
const last = (text: string): string => [...text].at(-1) ?? "";

export interface ListPart {
  type: "element" | "literal";
  value: string;
}

/** formatList's pieces, in order: each item (an element) and the joins between them, spaced as formatList spaces them. */
export function formatListToParts(locale: string, items: readonly string[], options: ListOptions = {}): ListPart[] {
  const parts = new Intl.ListFormat(locale, { type: options.type ?? "conjunction", style: options.style ?? "long" }).formatToParts(items);

  if (!SPACED.test(locale)) return parts;
  return parts.map((part, index) => {
    if (part.type === "element") return part;
    const before = parts[index - 1]?.value ?? "";
    const after = parts[index + 1]?.value ?? "";
    let literal = part.value;

    if (options.clauses && /^ja/i.test(locale) && CLAUSE_JOIN.test(literal) && !before.endsWith("、")) literal = `、${literal}`;
    if (OWN_SCRIPT.test(first(literal)) && LATIN.test(last(before))) literal = ` ${literal}`;
    if (OWN_SCRIPT.test(last(literal)) && LATIN.test(first(after))) literal = `${literal} `;
    return { type: "literal", value: literal };
  });
}

export function formatList(locale: string, items: readonly string[], options: ListOptions = {}): string {
  return formatListToParts(locale, items, options).map((part) => part.value).join("");
}
