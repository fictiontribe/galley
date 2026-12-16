import { isOfficeFile, OFFICE_TYPES } from "@galley/core/office-files";

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  map: "application/json; charset=utf-8",
  webmanifest: "application/manifest+json",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  mdx: "text/markdown; charset=utf-8",
  yaml: "text/yaml; charset=utf-8",
  yml: "text/yaml; charset=utf-8",
  toml: "text/plain; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  pdf: "application/pdf",
  mp4: "video/mp4",
  ...OFFICE_TYPES,
  webm: "video/webm",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  wasm: "application/wasm",
  zip: "application/zip",
};

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");

  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function contentTypeFor(path: string): string {
  const ext = extensionOf(path);

  return (Object.hasOwn(TYPES, ext) ? TYPES[ext] : undefined) ?? "application/octet-stream";
}

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "ico", "bmp", "tif", "tiff"]);

export function isImagePath(path: string): boolean {
  return IMAGE_EXTENSIONS.has(extensionOf(path));
}

/**
 * Content type for bytes served from a site's files on the app's own origin.
 * Anything a browser would run as a document or script (HTML, JS, XML) goes
 * out as plain text: a file in someone's site must never execute with the
 * app's cookies. SVG keeps its type (thumbnails need it) under a CSP that
 * forbids scripts.
 */
export function rawContentTypeFor(path: string): string {
  const type = contentTypeFor(path);

  if (/^(text\/html|text\/javascript|application\/xml|application\/wasm)/.test(type)) return "text/plain; charset=utf-8";
  return type;
}

/**
 * How a site's file is given out on the app's own origin: an Office file is
 * only ever saved, never opened in the page. Null for a type that may show.
 */
export function rawDispositionFor(path: string): string | null {
  if (!isOfficeFile(path)) return null;
  const name = path.slice(path.lastIndexOf("/") + 1);
  // The plain name is for old readers; filename* carries the real one, in any script (RFC 6266).
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

  return `attachment; filename="${name.replace(/[^A-Za-z0-9._-]/g, "_")}"; filename*=UTF-8''${encoded}`;
}

/** Media types a data: URL upload may carry. Mirrors what the media library accepts. */
export const UPLOAD_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "application/pdf": "pdf",
  "video/mp4": "mp4",
  ...Object.fromEntries(Object.entries(OFFICE_TYPES).map(([extension, type]) => [type, extension])),
};
