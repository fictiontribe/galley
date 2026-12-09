/**
 * How the reports join whole sentences and phrases, as messages: the
 * punctuation between them is the language's, not English's.
 */
import { speak } from "../messages/language";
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

function both(first: Item, last: Item): Said {
  // i18n: Search & AI: the last two items of a list in a sentence, such as “llms.txt and agent.md”. {first} and {last} are items: names, or short phrases.
  return say({ id: "hnv1qj0e", defaultMessage: "{first} and {last}" }, { first, last });
}

/** Names joined by "and" alone: "posts and news and events". `items` has at least one. */
export function everyOf(items: readonly Item[]): Item {
  return items.slice(0, -1).reduceRight<Item>((rest, first) => both(first, rest), items[items.length - 1]!);
}

/** A list in running text: "a", "a and b", "a, b and c". `items` (names as text, phrases as Saids) has at least one. */
export function listOf(items: readonly Item[]): Item {
  if (items.length === 1) return items[0]!;
  if (items.length === 2) return both(items[0]!, items[1]!);
  // i18n: Search & AI: an item of a list in a sentence, before the rest of the list, such as “llms.txt, llms-full.txt and agent.md”. {first} is an item, {rest} the others (“llms-full.txt and agent.md”).
  return say({ id: "e1357kkl", defaultMessage: "{first}, {rest}" }, { first: items[0]!, rest: listOf(items.slice(1)) });
}
