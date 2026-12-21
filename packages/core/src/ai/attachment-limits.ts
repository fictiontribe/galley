// Shared by the picker and the engine. Base64 expands the request by a third.
// Leave room under the HTTP limit (40 MiB) for text and the JSON envelope.
export const MB = 1024 * 1024;
export const DEFAULT_FILE_MB = 10;
export const TOTAL_MB = 25;
export const MAX_FILES = 6;
export const MAX_VIEWS = 32;
export const MAX_TEXT_CHARS = 80_000;
export const MAX_BYTES_WITH_VIEWS = 28 * MB;
export const VIEWABLE_BYTES = 3_700_000;
export const DOCUMENT_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
};
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif", "image/svg+xml"];
