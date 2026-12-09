/**
 * A name or what someone typed, inside a sentence, in the quotation marks of
 * the language it is said in: “email” in English, «email» in Russian,
 * 「email」 in Japanese. The marks live in the catalog, never in the code.
 */
import { say, type Said } from "./said";

export function quoted(text: string): Said {
  // i18n: A name or a piece of text quoted inside a sentence or a list, such as a field's name (“email”), a block's name or a setting's key. Use your language's quotation marks.
  return say({ id: "u5yz2i00", defaultMessage: "“{text}”" }, { text });
}
