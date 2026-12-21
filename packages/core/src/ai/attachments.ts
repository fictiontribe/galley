import { GalleyError } from "../errors";
import { say } from "../messages/said";
import type { ChatAttachment } from "../types";
import { DEFAULT_FILE_MB, DOCUMENT_TYPES, MAX_BYTES_WITH_VIEWS, MAX_FILES, MAX_TEXT_CHARS, MAX_VIEWS, MB, TOTAL_MB, VIEWABLE_BYTES } from "./attachment-limits";

const images = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg", "image/avif": "avif" };
type VisionMime = Exclude<keyof typeof images, "image/svg+xml" | "image/avif">;
type View = { mime: VisionMime; data: Buffer };

function invalid(name: string): never {
  // i18n: A file in an assistant request was empty, unsupported or could not be decoded.
  throw new GalleyError("invalid", say({ id: "aq5uz0zs", defaultMessage: "Couldn’t read the attachment. Check the file and try again." }), name);
}

function decode(url: string | undefined, name: string) {
  const comma = url?.indexOf(",") ?? -1;
  if (!url || comma < 0 || comma > 160) return invalid(name);
  const mime = /^data:([^;,]+);base64$/i.exec(url.slice(0, comma))?.[1]?.toLowerCase();
  const encoded = url.slice(comma + 1);
  if (!mime || !encoded || encoded.length > 40 * MB || /[^a-z0-9+/=]/i.test(encoded)) return invalid(name);
  const data = Buffer.from(encoded, "base64");
  if (!data.length || data.toString("base64") !== encoded) return invalid(name);
  return { mime, data };
}

/** Validate the entire batch before saving the first asset. Only the engine chooses paths. */
export function prepareAttachments(files: ChatAttachment[], limit = DEFAULT_FILE_MB) {
  let originals = 0, rendered = 0, count = 0, chars = 0;
  if (files.length > MAX_FILES) {
    // i18n: Assistant attachment count.
    throw new GalleyError("invalid", say({ id: "axu9h2ou", defaultMessage: "Attach at most six files at a time." }));
  }
  return files.map(({ name, dataUrl, referenceOnly, views = [], extractedText }) => {
    const { mime, data } = decode(dataUrl, name);
    originals += data.length;
    if (data.length > limit * MB || originals > TOTAL_MB * MB) {
      // i18n: Assistant upload limits. {limit} is a number in megabytes.
      throw new GalleyError("invalid", say({ id: "lk8ota11", defaultMessage: "Attach up to {limit} MB per file and 25 MB per message." }, { limit }), name);
    }
    const ext = Object.hasOwn(images, mime) ? images[mime as keyof typeof images] : undefined;
    if (!ext && !Object.values(DOCUMENT_TYPES).includes(mime)) return invalid(name);
    const visual: View[] = [];
    if (ext && ext !== "svg" && ext !== "avif" && data.length <= VIEWABLE_BYTES) {
      visual.push({ mime: mime as VisionMime, data });
      if (views.length) return invalid(name);
    }
    for (const url of views) {
      const view = decode(url, name);
      if (view.mime !== "image/jpeg" || view.data.length > VIEWABLE_BYTES || view.data.readUInt8(0) !== 255 || view.data[1] !== 216) return invalid(name);
      rendered += view.data.length;
      visual.push({ mime: view.mime, data: view.data });
    }
    let text = extractedText ?? "";
    if (mime.startsWith("text/")) {
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(data); }
      catch { return invalid(name); }
      if (text.includes("\u0000")) return invalid(name);
    }
    if (!ext && !visual.length && (!text.trim() || mime === DOCUMENT_TYPES.pdf || mime === DOCUMENT_TYPES.pptx)) return invalid(name);
    count += visual.length;
    chars += text.length;
    if (count > MAX_VIEWS || chars > MAX_TEXT_CHARS || originals + rendered > MAX_BYTES_WITH_VIEWS) {
      // i18n: The attachment previews or extracted text exceed the assistant message budget.
      throw new GalleyError("invalid", say({ id: "kysvw6vo", defaultMessage: "Too much to read at once. Split the files into shorter sections and try again." }));
    }
    return { name, mime, data, ext: referenceOnly ? undefined : ext, visual, text };
  });
}
