import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { GalleyError, isGalleyError } from "@galley/core";
import { english, englishOf, say, speak, type Said } from "@galley/core/messages";
import type { GalleyErrorShape } from "@galley/core/types";
import { cutKeptKeys, cutKeyShapes } from "@galley/core/workspace";

/** Per brand/voice.md: what didn't happen and what to do — no "we", no "something went wrong". */
// i18n: The answer to anything that failed in a way nobody planned for.
export const INTERNAL_MESSAGE = say({ id: "sjs6xapc", defaultMessage: "That couldn't be done because of an unexpected problem. Try again." });

export function invalid(said: Said, detail?: string): GalleyError {
  return new GalleyError("invalid", said, detail);
}

export function notFound(said: Said): GalleyError {
  return new GalleyError("not-found", said);
}

export function forbidden(said: Said): GalleyError {
  return new GalleyError("forbidden", said);
}

/** Thrown for 401: no session, a session that ended, or a sign-in that didn't work. Travels as `unauthorized`. */
export class AuthError extends Error {
  readonly said: Said;

  constructor(said: Said) {
    // As GalleyError: a caller the type checker doesn't see may still hand over text, shown as written.
    said = typeof said === "string" ? english(said) : said;
    super(englishOf(said));
    this.name = "AuthError";
    this.said = said;
  }
}

/** Thrown for 429. */
export class RateLimitError extends Error {
  readonly said: Said;

  constructor(said: Said) {
    // As GalleyError: a caller the type checker doesn't see may still hand over text, shown as written.
    said = typeof said === "string" ? english(said) : said;
    super(englishOf(said));
    this.name = "RateLimitError";
    this.said = said;
  }
}

/** An error's body: its sentence said in the language of the request being answered, with every key the editor holds for the site's repository, and every key of a shape it can tell, cut out of it and its detail. */
export function errorBody(code: GalleyErrorShape["code"], said: Said, detail?: string, reason?: string): { error: GalleyErrorShape } {
  const cut = (text: string) => cutKeyShapes(cutKeptKeys(text), "[redacted]");
  const message = cut(speak(said));
  const more = detail ? cut(detail) : undefined;

  return { error: { code, message, ...(more ? { detail: more } : {}), ...(reason === undefined ? {} : { reason }) } };
}

/**
 * Details are shown behind "Technical details" in the UI, so they may carry
 * a git message or a validation list — but never a stack trace.
 */
function safeDetail(error: GalleyError): string | undefined {
  if (!error.detail || error.code === "internal") return undefined;
  if (/\n\s+at\s/.test(error.detail)) return undefined;
  return error.detail;
}

// i18n: A request bigger than the server takes.
export const TOO_LARGE = say({ id: "k0xj1k8a", defaultMessage: "That's too much to send in one go. The limit is 40 MB." });

export function errorResponse(c: Context, error: unknown, log: (line: string) => void): Response {
  if (isGalleyError(error)) {
    // A failure of the server's own, not something the person did: one line, with its technical cause, for whoever runs it.
    if (error.code === "internal") {
      const cause = error.detail ? (error.detail.includes("\n") ? `\n${error.detail}` : ` (${error.detail})`) : "";

      log(`${c.req.method} ${new URL(c.req.url).pathname} failed: ${error.message}${cause}`);
    }
    return c.json(errorBody(error.code, error.said, safeDetail(error), error.reason), error.status as ContentfulStatusCode);
  }
  if (error instanceof AuthError) return c.json(errorBody("unauthorized", error.said), 401);
  if (error instanceof RateLimitError) return c.json(errorBody("busy", error.said), 429);
  if (error instanceof HTTPException) {
    if (error.status === 413) return c.json(errorBody("invalid", TOO_LARGE), 413);
    if (error.status < 500) return c.json(errorBody("invalid", say({ id: "k2jgor00", defaultMessage: "That request couldn't be read. Check it and try again." })), error.status as ContentfulStatusCode);
  }
  const stack = error instanceof Error ? (error.stack ?? `${error.name}: ${error.message}`) : String(error);

  // The time is added where the line is written (log.ts), like every other line's.
  // The system's own code for it (ENOSPC, EMFILE, …), when it has one, says more than the stack does.
  const code = typeof (error as NodeJS.ErrnoException | null)?.code === "string" ? ` (${(error as NodeJS.ErrnoException).code})` : "";

  log(`${c.req.method} ${new URL(c.req.url).pathname} failed${code}:\n${stack}`);
  return c.json(errorBody("internal", INTERNAL_MESSAGE), 500);
}
