/**
 * Whether an upload named .docx, .xlsx or .pptx is one. Such a file is a ZIP
 * whose `[Content_Types].xml` says what each part is, the main one included,
 * so that is what is read: a renamed ZIP, another Office format (a template, a
 * .docm) or a web page never passes by its name. Only the list of parts and
 * that one small file are read; nothing else is unpacked.
 */
import { inflateRawSync } from "node:zlib";

/** What the main part is, for each kind. A template, a slide show and a file with macros each say something else. */
const MAIN_TYPES: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml",
};
const CONTENT_TYPES = "[content_types].xml";
/** A large presentation's list of parts is some hundred KB; more than this is no Office file. */
const MAX_CONTENT_TYPES_BYTES = 2 * 1024 * 1024;

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_DIRECTORY = 0x06054b50;
const END_BYTES = 22;
const MAX_COMMENT_BYTES = 0xffff;

interface ZipEntry {
  encrypted: boolean;
  method: number;
  compressedSize: number;
  headerAt: number;
}

/** The files in a ZIP by lower-cased name (names in an Office file ignore case); null when it isn't a whole ZIP, or a name is there twice. */
function zipEntries(zip: Buffer): Map<string, ZipEntry> | null {
  if (zip.length < END_BYTES || zip.readUInt32LE(0) !== LOCAL_HEADER) return null;
  let end = zip.length - END_BYTES;
  const first = Math.max(0, end - MAX_COMMENT_BYTES);

  while (end >= first && zip.readUInt32LE(end) !== END_OF_DIRECTORY) end -= 1;
  if (end < first) return null;
  const count = zip.readUInt16LE(end + 10);
  const entries = new Map<string, ZipEntry>();
  let at = zip.readUInt32LE(end + 16);

  for (let index = 0; index < count; index += 1) {
    if (at + 46 > end || zip.readUInt32LE(at) !== CENTRAL_HEADER) return null;
    const nameEnd = at + 46 + zip.readUInt16LE(at + 28);

    if (nameEnd > end) return null;
    const name = zip.toString("utf8", at + 46, nameEnd).replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();

    if (entries.has(name)) return null;
    entries.set(name, {
      encrypted: (zip.readUInt16LE(at + 8) & 1) === 1,
      method: zip.readUInt16LE(at + 10),
      compressedSize: zip.readUInt32LE(at + 20),
      headerAt: zip.readUInt32LE(at + 42),
    });
    at = nameEnd + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return entries;
}

/** One small file of a ZIP as text; null when it can't be read or is larger than `limit`. */
function readEntry(zip: Buffer, entry: ZipEntry, limit: number): string | null {
  const { headerAt, compressedSize } = entry;

  if (entry.encrypted || headerAt + 30 > zip.length || zip.readUInt32LE(headerAt) !== LOCAL_HEADER) return null;
  const start = headerAt + 30 + zip.readUInt16LE(headerAt + 26) + zip.readUInt16LE(headerAt + 28);

  if (start + compressedSize > zip.length) return null;
  const packed = zip.subarray(start, start + compressedSize);
  let bytes: Buffer;

  try {
    if (entry.method === 8) bytes = inflateRawSync(packed, { maxOutputLength: limit });
    else if (entry.method === 0 && packed.length <= limit) bytes = packed;
    else return null;
  } catch {
    return null; // Damaged, or it unpacks to more than the limit.
  }
  return new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : "utf-8").decode(bytes);
}

/** Why a file can't be kept as a .docx, .xlsx or .pptx: it isn't one, or it holds macros. Null when it can. */
export function officeProblem(ext: string, data: Uint8Array): "invalid" | "macros" | null {
  const zip = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const entries = zipEntries(zip);
  const listed = entries?.get(CONTENT_TYPES);
  const text = entries && listed ? readEntry(zip, listed, MAX_CONTENT_TYPES_BYTES) : null;

  // Comments, entities and character codes never occur in this file, and could hide what it says.
  if (!entries || !text || /<!|&#/.test(text)) return "invalid";
  const types: string[] = [];
  let main = false;

  for (const [, kind, attributes] of text.matchAll(/<(?:\w{1,40}:)?(Default|Override)\s([^<>]*)>/g)) {
    const type = /\bContentType\s*=\s*["']([^"']*)["']/.exec(attributes!)?.[1]?.trim().toLowerCase();

    if (!type) continue;
    types.push(type);
    if (type !== MAIN_TYPES[ext]) continue;
    const part = /\bPartName\s*=\s*["']\/*([^"']*)["']/.exec(attributes!)?.[1]?.toLowerCase();

    if (kind === "Default" || (part && entries.has(part))) main = true;
  }
  const macros = types.some((type) => /macroenabled|macrosheet|vbaproject/.test(type)) || [...entries.keys()].some((name) => /(?:^|\/)(?:vbaproject\.bin|(?:intl)?macrosheets\/)/.test(name));

  if (macros) return "macros";
  return main && entries.has("_rels/.rels") ? null : "invalid";
}
