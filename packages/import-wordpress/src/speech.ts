/**
 * Words the import keeps for later (notes, reasons, questions, advice) are
 * said when they are made, in the language of whoever runs the import: the
 * app's request, or English on the command line, where there is none.
 */
import type { Said } from "@galley/core";
import { currentLanguage, speak } from "@galley/core/messages";
import type { ImportNoteCode } from "@galley/core/types";
import type { ItemNote } from "./types";

/** A note on one item, said now. `heading`: its words over a group of items, where that isn't the note without its full stop. */
export function itemNote(code: ImportNoteCode, said: Said, heading?: Said): ItemNote {
  return { code, text: speak(said), ...(heading ? { heading: speak(heading) } : {}) };
}

/** Names as one list in the language being spoken ("A, B and C", "A or B"). English keeps its lists without a comma before the last. */
export function listOf(names: readonly string[], type: "conjunction" | "disjunction" = "conjunction"): string {
  const language = currentLanguage();

  return new Intl.ListFormat(language.startsWith("en") ? "en-GB" : language, { type }).format(names);
}
