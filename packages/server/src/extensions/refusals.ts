/**
 * The refusals an extension throws, in its own words: shown as written, in
 * whatever language the extension writes them (the app's own refusals are
 * messages, said in each person's language: ../errors.ts).
 */
import type { GalleyError } from "@galley/core";
import { english } from "@galley/core/messages";
import { forbidden as refuse, invalid as reject, notFound as missing } from "../errors";

export function invalid(message: string, detail?: string): GalleyError {
  return reject(english(message), detail);
}

export function notFound(message: string): GalleyError {
  return missing(english(message));
}

export function forbidden(message: string): GalleyError {
  return refuse(english(message));
}
