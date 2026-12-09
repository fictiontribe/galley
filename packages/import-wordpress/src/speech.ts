/**
 * Words the import keeps for later (notes, reasons, questions, advice) are
 * said when they are made, in the language of whoever runs the import: the
 * app's request, or English on the command line, where there is none.
 */
import type { Said } from "@galley/core";
import { PSEUDO_LANGUAGE, SOURCE_LANGUAGE } from "@galley/core/app-language";
import { formatList } from "@galley/core/lists";
import { currentLanguage, speak } from "@galley/core/messages";
import type { ImportNoteCode } from "@galley/core/types";
import type { ItemNote } from "./types";

/** A note on one item, said now. `heading`: its words over a group of items, where that isn't the note without its full stop. */
export function itemNote(code: ImportNoteCode, said: Said, heading?: Said): ItemNote {
  return { code, text: speak(said), ...(heading ? { heading: speak(heading) } : {}) };
}

/**
 * Names as one list in the language being spoken. English (and the
 * pseudo-language) keeps each sentence's own join from before: `every`
 * joins every pair ("A or B or C", "“A” and “B” and “C”"), `last` only the
 * last ("A, B and C"). Other languages join through Intl ("A, B et C").
 */
export function listOf(names: readonly string[], joiner: "and" | "or", english: "every" | "last"): string {
  const language = currentLanguage();

  if (language === SOURCE_LANGUAGE || language === PSEUDO_LANGUAGE) {
    if (english === "every" || names.length < 2) return names.join(` ${joiner} `);
    return `${names.slice(0, -1).join(", ")} ${joiner} ${names[names.length - 1]}`;
  }
  return formatList(language, names, { type: joiner === "or" ? "disjunction" : "conjunction" });
}
