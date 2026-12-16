import { invalid } from "./errors";
import { UPLOAD_TYPES } from "./mime";
import { say } from "@galley/core";
import { isOfficeFile } from "@galley/core/office-files";

export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

/** What browsers send for a file whose type the computer doesn't know. */
const UNNAMED_TYPES = new Set(["application/octet-stream", "application/zip", "application/x-zip-compressed"]);

/**
 * Decodes a `data:` URL carrying an upload. Refuses anything that isn't an
 * image, an MP4 video, a PDF or an Office file, and anything over the size limit — checked
 * on the encoded length first so an oversized upload is never decoded.
 * A computer without Office names no type for its files, or only a ZIP's: for
 * one whose name (`filename`) is an Office file's, that passes, and the media
 * library checks what it holds.
 */
export function decodeMediaDataUrl(value: string, filename = "", limit = MAX_MEDIA_BYTES): { mime: string; data: Uint8Array } {
  const match = /^data:([^;,]*)((?:;[^;,=]+=[^;,]*)*)(;base64)?,/i.exec(value);

  if (!match) throw invalid(say({ id: "n8gt0zmm", defaultMessage: "That upload couldn't be read. Choose the file again." }));
  const mime = (match[1] || "text/plain").trim().toLowerCase();

  if (!Object.hasOwn(UPLOAD_TYPES, mime) && !(isOfficeFile(filename) && UNNAMED_TYPES.has(mime))) {
    throw invalid(say({ id: "mp9egh9w", defaultMessage: "Only images, MP4 videos, PDFs, and Word, Excel, or PowerPoint files (.docx, .xlsx, .pptx) can be added to media." }), `Received ${mime}.`);
  }
  const payload = value.slice(match[0].length);
  const base64 = Boolean(match[3]);
  const estimated = base64 ? Math.floor((payload.length * 3) / 4) : payload.length;
  const tooLarge = () => invalid(say({ id: "zy8rq3ki", defaultMessage: "That file is too large. Media files can be up to {megabytes} MB." }, { megabytes: Math.round(limit / (1024 * 1024)) }));

  if (estimated > limit + 3) throw tooLarge();
  let data: Uint8Array;

  if (base64) {
    const clean = payload.replace(/\s+/g, "");

    if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(clean)) throw invalid(say({ id: "n8gt0zmm", defaultMessage: "That upload couldn't be read. Choose the file again." }));
    data = Buffer.from(clean, "base64");
  } else {
    try {
      data = Buffer.from(decodeURIComponent(payload), "utf8");
    } catch {
      throw invalid(say({ id: "n8gt0zmm", defaultMessage: "That upload couldn't be read. Choose the file again." }));
    }
  }
  if (data.byteLength > limit) throw tooLarge();
  if (data.byteLength === 0) throw invalid(say({ id: "j6oerkqn", defaultMessage: "That file is empty." }));
  return { mime, data };
}
