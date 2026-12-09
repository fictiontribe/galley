/**
 * A media file's name as it is kept: lower-case words joined by hyphens, in
 * any script. "Привет, мир" → "привет-мир", "春の庭" → "春の庭"; a Latin
 * letter loses its accent ("Café crème" → "cafe-creme"). Anything else
 * (spaces, punctuation, path separators, dots, control characters) only
 * parts the words, so a name is never a path, never only dots, and is empty
 * when there are no words. Shared by the server, which keeps the name, and
 * the app, which suggests it.
 */

/** UTF-8 bytes a name may take: a file system's limit is 255, with room for a counter and the extension. */
const MAX_BYTES = 200;

export function mediaNameWords(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/(?<=\p{Script=Latin})\p{M}+/gu, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/(?<![\p{L}\p{M}])\p{M}+/gu, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

/** `name` cut to `max` characters, and to what a file name can hold in bytes, on a whole character and never ending on a hyphen. */
export function cutMediaName(name: string, max: number): string {
  let out = "";
  let count = 0;
  let bytes = 0;

  for (const char of name) {
    const code = char.codePointAt(0)!;
    const size = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;

    if (count + 1 > max || bytes + size > MAX_BYTES) break;
    out += char;
    count += 1;
    bytes += size;
  }
  return out.replace(/-+$/, "");
}
