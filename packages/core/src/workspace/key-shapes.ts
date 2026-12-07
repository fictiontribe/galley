/**
 * Code-host access keys, as text that must never leave the editor: one list
 * of their shapes, shared by the log's scrubber (ai/errors.ts, through
 * install/secrets.ts) and by `redactRemoteUrl` (remote.ts), so both cut the
 * same things; and the keys this process holds for the site's repository,
 * cut by value wherever text leaves for the app or the log.
 */

/**
 * GitHub's, GitLab's. A GitHub app's installation key is `ghs_<app id>_<JWT>`,
 * a JWT being three base64url segments joined by `.`: the class takes `_`,
 * `.` and `-` so that it is cut whole, not only its first part.
 */
export const KEY_SHAPES: readonly RegExp[] = [/\bgh[pousr]_[A-Za-z0-9_.-]{20,}/g, /\bgithub_pat_[A-Za-z0-9_]{20,}/g, /\bglpat-[A-Za-z0-9_.-]{16,}/g];

/** `text` with every known key shape replaced by `replacement`. */
export function cutKeyShapes(text: string, replacement: string): string {
  let out = text;

  for (const shape of KEY_SHAPES) out = out.replace(shape, replacement);
  return out;
}

/** How many of the keys a program gave are remembered for cutting. */
export const KEPT_KEYS_REMEMBERED = 64;
/** Shorter values are never cut by value: cutting "1234" out of every line would hide more than it protects. */
const MIN_CUT_LENGTH = 6;

const recentKeys: string[] = [];
const namedValues = new Map<string, string[]>();

/** A key the editor was given for the site's repository: cut from everything from now on (the most recent 64). */
export function rememberRepositoryKey(key: string): void {
  if (key.length < MIN_CUT_LENGTH) return;
  const at = recentKeys.indexOf(key);

  if (at >= 0) recentKeys.splice(at, 1);
  recentKeys.push(key);
  while (recentKeys.length > KEPT_KEYS_REMEMBERED) recentKeys.shift();
}

/**
 * Values cut by value under a name of their own, replaced whole each time
 * (the stored key, which can change; the values of the variables
 * GALLEY_SITE_TOKEN_COMMAND_ENV names). An empty list forgets them.
 */
export function setCutValues(name: string, values: Iterable<string>): void {
  const kept = [...values].filter((value) => typeof value === "string" && value.length >= MIN_CUT_LENGTH);

  if (kept.length === 0) namedValues.delete(name);
  else namedValues.set(name, kept);
}

/** Every value cut by value now. */
export function cutValues(): string[] {
  const out = [...recentKeys];

  for (const values of namedValues.values()) out.push(...values);
  return out;
}

/** Tests only: forget everything remembered. */
export function forgetCutValues(): void {
  recentKeys.length = 0;
  namedValues.clear();
}

/** `text` with every kept key and named value cut out (longest first, so a value inside another goes with it). */
export function cutKeptKeys(text: string, replacement = "[redacted]"): string {
  if (!text) return text;
  const values = cutValues();

  if (values.length === 0) return text;
  let out = text;

  for (const value of [...new Set(values)].sort((a, b) => b.length - a.length)) if (out.includes(value)) out = out.split(value).join(replacement);
  return out;
}

/** `value` with every string in it (deeply) passed through `cutKeptKeys`; the same object when nothing is kept. */
export function cutKeptKeysDeep<T>(value: T): T {
  if (recentKeys.length === 0 && namedValues.size === 0) return value;
  const walk = (item: unknown, depth: number): unknown => {
    if (typeof item === "string") return cutKeptKeys(item);
    if (depth > 8 || item === null || typeof item !== "object") return item;
    if (Array.isArray(item)) return item.map((entry) => walk(entry, depth + 1));
    if (Object.getPrototypeOf(item) !== Object.prototype) return item;
    const out: Record<string, unknown> = {};

    for (const [key, entry] of Object.entries(item as Record<string, unknown>)) out[key] = walk(entry, depth + 1);
    return out;
  };

  return walk(value, 0) as T;
}
