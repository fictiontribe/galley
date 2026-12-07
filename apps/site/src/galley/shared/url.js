// Vendored from @galleycms/astro 0.5.0 by scripts/vendor.mjs. Don't edit: run the script again to update.
// @ts-check
// Safe URL validation for links, download targets, consent policy links,
// form actions, and script `src` attributes.
//
// Allows only https://, http://, (optionally mailto:/tel: and #fragment), or a
// single-slash root-relative /path — rejecting javascript:, data:, vbscript:,
// file:, protocol-relative //, backslash /\, and control characters.

const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * Whether `raw` is a safe URL under the requested mode:
 * - `"href"`: https://, http://, mailto:, tel:, #fragment, or single-slash /path
 * - `"http-or-path"`: https://, http://, or single-slash /path
 * - `"script-src"`: https://, http://, or single-slash /path
 *
 * @param {unknown} raw
 * @param {"href" | "http-or-path" | "script-src"} [mode]
 * @returns {boolean}
 */
export function isSafeHref(raw, mode = "href") {
  if (typeof raw !== "string") return false;
  const value = raw.trim();

  if (!value || CONTROL.test(value)) return false;
  if (value.startsWith("/")) {
    return !value.startsWith("//") && !value.startsWith("/\\");
  }
  if (mode === "href" && value.startsWith("#")) return true;
  let parsed;

  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol === "https:" || parsed.protocol === "http:") return Boolean(parsed.hostname);
  if (mode === "href" && (parsed.protocol === "mailto:" || parsed.protocol === "tel:")) return true;
  return false;
}

/**
 * Returns the trimmed URL when safe, otherwise `options.fallback` (default `""`).
 *
 * @param {unknown} raw
 * @param {{ mode?: "href" | "http-or-path" | "script-src"; fallback?: string }} [options]
 * @returns {string}
 */
export function safeHref(raw, options = {}) {
  const mode = options.mode ?? "href";

  if (typeof raw === "string" && isSafeHref(raw, mode)) return raw.trim();
  return options.fallback ?? "";
}
