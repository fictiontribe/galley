/**
 * Why removing leaves a recorded thing alone, in the words every host shares,
 * and the list a sentence names things in. Each is said where the removal is
 * shown (`speak`); a host's own reasons sit in its file.
 */
import { PSEUDO_LANGUAGE, SOURCE_LANGUAGE } from "../app-language";
import { formatList } from "../lists";
import { currentLanguage, speak } from "../messages/language";
import { say, type Said } from "../messages/said";

// i18n: Why removing the hosted editor leaves one thing it created alone: it was deleted already. Shown under “Left alone”.
export const ALREADY_GONE = say({ id: "ph70kbf9", defaultMessage: "It's already gone." });

// i18n: Why removing the hosted editor leaves a DNS name alone: the note this app wrote on it at Cloudflare was edited.
export const NOTE_CHANGED = say({ id: "z9qtaew5", defaultMessage: "Its note on Cloudflare was changed, so it may belong to something else now." });

// i18n: Why removing the hosted editor leaves a DNS name alone: it now leads to another place.
export const POINTS_ELSEWHERE = say({ id: "qa2cqbj0", defaultMessage: "It points somewhere else now." });

// i18n: Why removing the hosted editor leaves something alone: a kind of thing this app can't check.
export const UNKNOWN_KIND = say({ id: "n4ep9hsm", defaultMessage: "This app doesn't know how to check it, so it was left alone." });

// i18n: Why removing the hosted editor leaves a DNS name alone: the Cloudflare key it was made with isn't stored any more.
export const NO_CLOUDFLARE_KEY = say({ id: "u8zv2lvb", defaultMessage: "There's no Cloudflare key on this computer to check it with, so it was left alone." });

/** Why removing leaves alone something renamed since it was created: `name` is its name now. */
export function renamed(name: string): Said {
  // i18n: Why removing the hosted editor leaves something alone. {name} is its name on the host now.
  return say({ id: "hia92g1x", defaultMessage: "It's called “{name}” now, so it was changed after it was created." }, { name });
}

/**
 * Things in a sentence, each said, the list joined as the language of the work
 * in progress joins one. English (and the pseudo-language, which reads as
 * English) keeps the joins these sentences always had: "a and b and c", or
 * "a, b or c"; other languages join through Intl ("a, b et c"). `clauses`:
 * the things are verb phrases, which Japanese parts with a comma before または.
 */
export function spokenList(things: Said[], joiner: "and" | "or" = "and", { clauses = false }: { clauses?: boolean } = {}): string {
  const language = currentLanguage();
  const items = things.map(speak);

  if (language === SOURCE_LANGUAGE || language === PSEUDO_LANGUAGE) {
    if (joiner === "and" || items.length < 2) return items.join(" and ");
    return `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
  }
  return formatList(language, items, { type: joiner === "or" ? "disjunction" : "conjunction", clauses });
}
