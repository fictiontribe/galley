/**
 * A media file's name as it is kept: lower-case words joined by hyphens, in
 * any script. "Привет, мир" → "привет-мир", "春の庭" → "春の庭"; a Latin
 * letter loses its accent ("Café crème" → "cafe-creme"). Anything else
 * (spaces, punctuation, path separators, dots, control characters, and
 * characters that show nothing, such as variation selectors and fillers)
 * only parts the words, so a name is never a path, never only dots, and is
 * empty when there are no words. Lengths count the characters a person
 * sees, so a cut never splits one. Shared by the server, which keeps the
 * name, and the app, which suggests it.
 */

/** UTF-8 bytes a name may take: a file system's limit is 255, with room for a counter and the extension. */
const MAX_BYTES = 200;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const utf8 = new TextEncoder();

export function mediaNameWords(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "-")
    .replace(/(?<=\p{Script=Latin})\p{M}+/gu, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/(?<![\p{L}\p{M}])\p{M}+/gu, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

/** How many characters a person sees in `text`: "हिन्दी" is two, "กิน" two. */
export function mediaNameLength(text: string): number {
  let count = 0;

  for (const _ of graphemes.segment(text)) count += 1;
  return count;
}

/** `name` cut to `max` characters a person sees, and to what a file name can hold in bytes, never inside one and never ending on a hyphen. */
export function cutMediaName(name: string, max: number): string {
  let out = "";
  let count = 0;
  let bytes = 0;

  for (const { segment } of graphemes.segment(name)) {
    const size = utf8.encode(segment).length;

    if (count + 1 > max || bytes + size > MAX_BYTES) break;
    out += segment;
    count += 1;
    bytes += size;
  }
  return out.replace(/-+$/, "");
}
