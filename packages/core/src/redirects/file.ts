/**
 * The list file in the site: `{ "redirects": [ … ] }`, one redirect per line
 * in the canonical order, keys always in the same order. A bulk import is
 * then a readable Proof — one added line per redirect — and two people
 * adding redirects rarely touch the same lines.
 */
import { say, type Said } from "../messages/said";
import { canonicalOrder } from "./match";
import { REDIRECT_STATUSES } from "./info";
import type { Redirect } from "./types";

const KEYS = ["from", "to", "status", "note", "source"] as const;

function ordered(redirect: Redirect): Redirect {
  const out: Record<string, unknown> = {};

  for (const key of KEYS) if (redirect[key] !== undefined && redirect[key] !== "") out[key] = redirect[key];
  return out as unknown as Redirect;
}

export function serializeList(list: Redirect[]): string {
  const items = canonicalOrder(list).map((redirect) => `    ${JSON.stringify(ordered(redirect))}`);

  return items.length ? `{\n  "redirects": [\n${items.join(",\n")}\n  ]\n}\n` : `{\n  "redirects": []\n}\n`;
}

export type ReadList = { ok: true; redirects: Redirect[] } | { ok: false; problem: Said; redirects: Redirect[] };

const JSON_WORD = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;

/**
 * The place a text first stops being JSON, counted in characters from its
 * start; null when this reader finds no such place, or can't follow the text
 * that far (brackets nested thousands deep). Used only to say where a
 * mistake is, after JSON.parse has refused the text.
 */
export function firstMistake(text: string): number | null {
  let at = 0;
  const space = () => {
    while (at < text.length && " \t\n\r".includes(text[at]!)) at += 1;
  };
  const stop = (): never => {
    throw at;
  };
  const string = () => {
    if (text[at] !== '"') stop();
    at += 1;
    for (;;) {
      const ch = text[at];

      if (ch === undefined || ch < " ") stop();
      if (ch === '"') {
        at += 1;
        return;
      }
      if (ch === "\\") {
        const escaped = text[at + 1];

        if (escaped === "u" ? !/^[0-9a-fA-F]{4}$/.test(text.slice(at + 2, at + 6)) : escaped === undefined || !'"\\/bfnrt'.includes(escaped)) stop();
        at += escaped === "u" ? 6 : 2;
        continue;
      }
      at += 1;
    }
  };
  const value = (): void => {
    space();
    const opened = text[at];

    if (opened === "{" || opened === "[") {
      const closing = opened === "{" ? "}" : "]";

      at += 1;
      space();
      if (text[at] === closing) {
        at += 1;
        return;
      }
      for (;;) {
        if (opened === "{") {
          space();
          string();
          space();
          if (text[at] !== ":") stop();
          at += 1;
        }
        value();
        space();
        if (text[at] === ",") {
          at += 1;
          continue;
        }
        if (text[at] !== closing) stop();
        at += 1;
        return;
      }
    }
    if (opened === '"') return string();
    JSON_WORD.lastIndex = at;
    const word = JSON_WORD.exec(text);

    if (!word) stop();
    at += word![0].length;
  };

  try {
    value();
    space();
    return at < text.length ? at : null;
  } catch (thrown) {
    // A place, or nothing: this only says where, after the text has been refused already. Brackets nested deeper
    // than this reader can follow end here, and are no reason to fail whoever asked what is wrong with the list.
    return typeof thrown === "number" ? thrown : null;
  }
}

/** A list file that can't be read at all, and why. */
function unreadable(problem: Said): ReadList {
  return { ok: false, redirects: [], problem };
}

/** Reads the list file. Anything that isn't plainly a redirect is a problem to fix by hand; nothing is dropped quietly. */
export function readList(text: string): ReadList {
  let value: unknown;

  if (text.trim() === "") return { ok: true, redirects: [] };
  // Without the byte order mark some editors put first: it is no part of what a person sees or counts from.
  const body = text.replace(/^﻿/, "");

  try {
    value = JSON.parse(body);
  } catch {
    // Where it goes wrong, never what is written there: the parser's own message quotes the file, and this sentence
    // is shown to the assistant and to anyone who may look at the redirects.
    const at = firstMistake(body);

    if (at === null) return unreadable(say({ id: "qz0ylmvq", defaultMessage: "The redirects file has a formatting mistake, so it can't be read. Look there for a missing comma, quote or bracket." }));
    const line = body.slice(0, at).split("\n").length;
    const column = at - body.lastIndexOf("\n", at - 1);

    // i18n: {line} and {column} say where in the file the mistake is.
    return unreadable(say({ id: "up4k9lro", defaultMessage: "The redirects file has a formatting mistake near line {line}, column {column}, so it can't be read. Look there for a missing comma, quote or bracket." }, { line, column }));
  }
  const list = (value as { redirects?: unknown })?.redirects;

  // i18n: “redirects” is the list's name in the file; it stays as written.
  if (!Array.isArray(list)) return unreadable(say({ id: "kfbuf205", defaultMessage: "The redirects file should hold a “redirects” list." }));
  const redirects: Redirect[] = [];
  const problems: Said[] = [];
  const push = (problem: Said) => problems.push(problem);

  list.forEach((raw, index) => {
    const item = raw as Partial<Redirect> | null;
    const number = index + 1;

    // i18n: {number} counts the redirects in the file from 1.
    if (!item || typeof item !== "object") return push(say({ id: "g858mx2m", defaultMessage: "Redirect {number} isn't a redirect." }, { number }));
    // i18n: {number} counts the redirects in the file from 1.
    if (typeof item.from !== "string" || !item.from.startsWith("/")) return push(say({ id: "zuvrv5nk", defaultMessage: "Redirect {number}: the old address must be a path starting with “/”." }, { number }));
    // i18n: {number} counts the redirects in the file from 1; {from} is its old address.
    if (typeof item.to !== "string" || item.to.trim() === "") return push(say({ id: "e2bfoqz4", defaultMessage: "Redirect {number} ({from}) has no new address." }, { number, from: item.from }));
    // i18n: {number} counts the redirects in the file from 1; {from} is its old address.
    if (!REDIRECT_STATUSES.includes(item.status as never)) return push(say({ id: "akj5molm", defaultMessage: "Redirect {number} ({from}): the status must be 301, 302, 307 or 308." }, { number, from: item.from }));
    redirects.push(ordered({ from: item.from, to: item.to, status: item.status!, ...(typeof item.note === "string" ? { note: item.note } : {}), ...(typeof item.source === "string" ? { source: item.source } : {}) }));
  });
  if (problems.length === 1) return { ok: false, redirects, problem: problems[0]! };
  // i18n: {problem} is the first problem, a sentence of its own; {more} counts the others.
  const andMore = (first: Said) => say({ id: "y2pwa4c8", defaultMessage: "{problem} (and {more, plural, other {# more}})" }, { problem: first, more: problems.length - 1 });

  if (problems.length > 1) return { ok: false, redirects, problem: andMore(problems[0]!) };
  return { ok: true, redirects };
}

export { defaultListFile } from "./locate";
