import { english, englishOf, sameMessage, say, type Said } from "./messages/said";
import type { GalleyErrorShape } from "./types";

const STATUS: Record<GalleyErrorShape["code"], number> = {
  "not-found": 404,
  unauthorized: 401,
  conflict: 409,
  forbidden: 403,
  invalid: 400,
  git: 500,
  preview: 500,
  ai: 502,
  unconfigured: 400,
  busy: 409,
  internal: 500,
};

/**
 * The one error class the engine throws on purpose. `said` is what the
 * person using the app is told — plain words, no stack traces, no git jargon —
 * put into their language where the server answers (messages/language.ts).
 * `message` is the same sentence in English, for logs, the command line and
 * agents; `detail` carries the technical cause for logs.
 */
export class GalleyError extends Error {
  readonly code: GalleyErrorShape["code"];
  readonly said: Said;
  readonly detail?: string;
  readonly status: number;
  /** Finer than `code`, for code to act on (GalleyErrorShape `reason`); the subclasses that have one say it. */
  readonly reason?: string;

  /**
   * `status`: only where the code's own status would say the wrong thing —
   * a code host that couldn't be asked is somebody else's server not
   * answering (502), not a failure of this one (the 500 of "git").
   */
  constructor(code: GalleyErrorShape["code"], said: Said, detail?: string, status?: number, reason?: string) {
    // A caller the type checker doesn't see (an extension in plain JavaScript) may still hand over text: it is shown as written.
    said = typeof said === "string" ? english(said) : said;
    super(englishOf(said));
    this.name = "GalleyError";
    this.code = code;
    this.said = said;
    this.detail = detail;
    this.status = status ?? STATUS[code];
    if (reason !== undefined) this.reason = reason;
  }

  /** Whether this error says `other` (values aside): how code recognizes a particular refusal, never by its English. */
  says(other: Said): boolean {
    return sameMessage(this.said, other);
  }

  toJSON(): GalleyErrorShape {
    return { code: this.code, message: this.message, detail: this.detail, status: this.status, ...(this.reason === undefined ? {} : { reason: this.reason }) };
  }
}

export function isGalleyError(value: unknown): value is GalleyError {
  return value instanceof GalleyError;
}

// i18n: The fallback error when something failed without saying why.
export const SOMETHING_WENT_WRONG = say({ id: "e9krjyc8", defaultMessage: "Something went wrong." });

/** Wraps anything thrown into a GalleyError without losing a deliberate one. */
export function toGalleyError(value: unknown, fallback: Said = SOMETHING_WENT_WRONG): GalleyError {
  if (isGalleyError(value)) return value;
  const detail = value instanceof Error ? (value.stack ?? value.message) : String(value);

  return new GalleyError("internal", fallback, detail);
}

/** What `value` tells a person: a GalleyError's sentence, else `fallback`. */
export function saidOf(value: unknown, fallback: Said): Said {
  return isGalleyError(value) ? value.said : fallback;
}
