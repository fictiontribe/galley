/**
 * How the reports join whole sentences and phrases, as messages: the
 * punctuation between them is the language's, not English's.
 */
import { PSEUDO_LANGUAGE, SOURCE_LANGUAGE } from "../app-language";
import { currentLanguage, speak } from "../messages/language";
import { say, type Said } from "../messages/said";

/** Words already said (text in the person's language), or a Said still to be. */
export type Item = string | Said;

/** An item as text in the language of the work in progress. */
export function spoken(item: Item): string {
  return typeof item === "string" ? item : speak(item);
}

/** Sentences one after another, as a paragraph: "Checked 3 pages. Nothing to fix." `parts` has at least one. */
export function sentences(parts: readonly Item[]): Item {
  return parts.slice(0, -1).reduceRight<Item>(
    // i18n: Search & AI: two sentences one after the other in a report, as a paragraph. {first} is a whole sentence, {rest} one or more whole sentences.
    (rest, first) => say({ id: "uvdbm7o4", defaultMessage: "{first} {rest}" }, { first, rest }),
    parts[parts.length - 1]!,
  );
}

/** Clauses of one sentence, joined by semicolons: "ChatGPT's search crawler is allowed; OpenAI's training crawler is blocked". `parts` has at least one. */
export function clauses(parts: readonly Said[]): Said {
  return parts.slice(0, -1).reduceRight(
    // i18n: Search & AI: two or more parts of one sentence in a report, joined by a semicolon, such as “ChatGPT's search crawler is allowed; OpenAI's training crawler is blocked”. {first} is one part, {rest} the others.
    (rest, first) => say({ id: "dzwqeo6u", defaultMessage: "{first}; {rest}" }, { first, rest }),
    parts[parts.length - 1]!,
  );
}

/**
 * Names and phrases as one list in the language of the work in progress.
 * English (and the pseudo-language) keeps each sentence's own join from
 * before: `last` joins only the last two ("a, b and c"), `every` every pair
 * ("posts and news and events"). Other languages join through Intl.
 */
export function listOf(items: readonly Item[], english: "every" | "last" = "last"): string {
  const words = items.map(spoken);
  const language = currentLanguage();

  if (language === SOURCE_LANGUAGE || language === PSEUDO_LANGUAGE) {
    if (english === "every" || words.length < 2) return words.join(" and ");
    return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  }
  return new Intl.ListFormat(language, { type: "conjunction" }).format(words);
}
