/**
 * Addresses, normalised one way everywhere: what an old address is (a path
 * on this site, or a page on another domain), the site's trailing-slash
 * style, percent-encoding, query strings and fragments. Pure functions; why
 * an address can't be read is said in the language of the work in progress.
 */
import { speak } from "../messages/language";
import { say, type Said } from "../messages/said";
import type { ReadNote } from "./types";

/** How the site writes its page addresses: "/about/" or "/about". */
export type SlashStyle = "always" | "never";

export interface AddressContext {
  /** Hostnames that are this site (lowercase, no port). The www. twin of each counts too. */
  siteHosts: string[];
  trailingSlash: SlashStyle;
}

export type OldAddress =
  | { kind: "path"; path: string; notes: ReadNote[] }
  | { kind: "other-domain"; host: string; path: string }
  | { kind: "invalid"; reason: string; needsPerson?: boolean };

export type NewAddress = { kind: "path"; path: string; notes: ReadNote[] } | { kind: "url"; url: string; notes: ReadNote[] } | { kind: "invalid"; reason: string; needsPerson?: boolean };

/** Why an address on a pasted line can't be read, shown beside the line in Add many. */
const WHY = {
  // i18n: Redirects, Add many: why a pasted line wasn't read as a redirect.
  oldEmpty: say({ id: "k31zoqh4", defaultMessage: "The old address is empty." }),
  // i18n: Redirects, Add many: why a pasted line wasn't read as a redirect. %20 is how a space is written in a web address: keep it as it is.
  oldSpace: say({ id: "ljzdeoz6", defaultMessage: "The old address has a space in it. Write spaces as %20." }),
  // i18n: Redirects, Add many: why a pasted line wasn't read as a redirect (it starts like “mailto:”).
  oldNotWeb: say({ id: "sn2hujqb", defaultMessage: "The old address isn't a web address." }),
  // i18n: Redirects, Add many: why a pasted line wasn't read as a redirect.
  oldIncomplete: say({ id: "fzq1y28z", defaultMessage: "The old address isn't a complete web address." }),
  // i18n: Redirects, Add many: why a pasted line was left for a person. “*” is a wildcard: the rest of an address.
  wildcardNotFolder: say({ id: "tamfxft1", defaultMessage: "A wildcard that isn't a whole folder (like “/blog*”) also catches addresses that only start the same way. Write it as “/blog/*”." }),
  // i18n: Redirects, Add many: why a pasted line was left for a person. A wildcard (“*”) stands for the rest of an address.
  wildcardInside: say({ id: "am638fqg", defaultMessage: "A wildcard in the middle of an address isn't something every host supports." }),
  // i18n: Redirects, Add many: why a pasted line was left for a person. “:slug” is an example of a placeholder: keep it as it is.
  oldPlaceholder: say({ id: "xcxsp8mt", defaultMessage: "This uses a placeholder (like “:slug”), which isn't a one-to-one redirect." }),
  // i18n: Redirects, Add many: why a pasted line wasn't read as a redirect.
  newEmpty: say({ id: "c7shkiff", defaultMessage: "The new address is empty." }),
  // i18n: Redirects, Add many: why a pasted line wasn't read as a redirect. %20 is how a space is written in a web address: keep it as it is.
  newSpace: say({ id: "rhilm8qr", defaultMessage: "The new address has a space in it. Write spaces as %20." }),
  // i18n: Redirects, Add many: why a pasted line wasn't read as a redirect (it starts like “mailto:”).
  newNotWeb: say({ id: "ab1havu1", defaultMessage: "The new address isn't a web address." }),
  // i18n: Redirects, Add many: why a pasted line was left for a person. “:splat” and “*” are written in the addresses: keep them as they are.
  splatWithoutWildcard: say({ id: "dd5flmfs", defaultMessage: "The new address uses “:splat”, but the old one has no “*” for it to come from." }),
  // i18n: Redirects, Add many: why a pasted line was left for a person. {placeholder} is the placeholder as written in the line (“:id”).
  newPlaceholder: (placeholder: string) => say({ id: "nvfns1f6", defaultMessage: "The new address uses the placeholder “{placeholder}”, which isn't a one-to-one redirect." }, { placeholder }),
  // i18n: Redirects, Add many: why a pasted line wasn't read as a redirect.
  newIncomplete: say({ id: "xu96pddq", defaultMessage: "The new address isn't a complete web address." }),
} satisfies Record<string, Said | ((value: string) => Said)>;

/** File extensions that make a last path segment a file, never a page (so no trailing slash is added). */
const FILE_EXTENSION = /\.[A-Za-z0-9]{1,8}$/;
/** Endings that read like a file name, not a top-level domain, in a bare "x.html" address. */
const FILE_TLDS = new Set(["html", "htm", "php", "asp", "aspx", "jsp", "cfm", "pdf", "jpg", "jpeg", "png", "gif", "webp", "svg", "xml", "json", "txt", "css", "js", "zip", "doc", "docx", "xls", "xlsx", "mp4", "mp3", "md"]);

export function isAbsoluteUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

/** "www.example.com" and "example.com" are the same site for this purpose. */
export function bareHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
}

export function hostSet(hosts: string[]): Set<string> {
  return new Set(hosts.filter(Boolean).map(bareHost));
}

/** The hostname of an absolute URL, or null. */
export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * "example.com/old-page" — a host without a scheme, as Cloudflare's list
 * exports write it. "about.html" is a file, not a host.
 */
export function looksLikeBareHost(value: string): boolean {
  const match = /^([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?=\/|$)/i.exec(value);

  if (!match) return false;
  const tld = match[1]!.split(".").pop()!.toLowerCase();

  return !FILE_TLDS.has(tld) && /^[a-z]{2,24}$/.test(tld);
}

/** Decodes what percent-encoding can safely be decoded (reserved characters like %2F stay encoded). */
export function decodePath(path: string): string {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

/**
 * Encodes a stored path for a host's file: spaces, non-ASCII letters and
 * other unsafe characters become %XX; existing %XX sequences, `*` and `:`
 * are kept, so a path is never encoded twice.
 */
export function encodePath(path: string): string {
  let out = "";

  for (let index = 0; index < path.length; index += 1) {
    const char = path[index]!;

    if (char === "%") {
      out += /^[0-9A-Fa-f]{2}$/.test(path.slice(index + 1, index + 3)) ? "%" : "%25";
      continue;
    }
    if (/[A-Za-z0-9\-._~!$&'()*+,;=:@/?#[\]]/.test(char)) {
      out += char;
      continue;
    }
    const code = path.codePointAt(index)!;
    const whole = String.fromCodePoint(code);

    out += encodeURIComponent(whole);
    if (whole.length === 2) index += 1;
  }
  return out;
}

export function isWildcard(from: string): boolean {
  return from.endsWith("*");
}

/** "/blog/*" → "/blog/". */
export function wildcardPrefix(from: string): string {
  return from.slice(0, -1);
}

function splitQuery(value: string): { path: string; query: string; fragment: string } {
  const hashAt = value.indexOf("#");
  const fragment = hashAt === -1 ? "" : value.slice(hashAt);
  const beforeHash = hashAt === -1 ? value : value.slice(0, hashAt);
  const queryAt = beforeHash.indexOf("?");

  return { path: queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt), query: queryAt === -1 ? "" : beforeHash.slice(queryAt), fragment };
}

/** Applies the site's trailing-slash style to a page path (never to files, wildcards or the home page). */
export function withSlashStyle(path: string, style: SlashStyle): string {
  if (path === "/" || path.endsWith("*") || path.endsWith(":splat")) return path;
  const last = path.split("/").filter(Boolean).pop() ?? "";

  if (FILE_EXTENSION.test(last)) return path.replace(/\/+$/, "");
  return style === "always" ? `${path.replace(/\/+$/, "")}/` : path.replace(/\/+$/, "") || "/";
}

function cleanPath(raw: string, notes: ReadNote[]): string {
  let path = raw.trim();

  if (!path.startsWith("/")) {
    path = `/${path}`;
    notes.push("leading-slash");
  }
  if (/\/{2,}/.test(path)) {
    path = path.replace(/\/{2,}/g, "/");
    notes.push("doubled-slashes");
  }
  const decoded = decodePath(path);

  if (decoded !== path) notes.push("decoded");
  return decoded;
}

/** An old address: a path on this site, a page on another domain, or something that can't be one. */
export function readOldAddress(input: string, ctx: AddressContext, options: { bareHosts?: boolean } = {}): OldAddress {
  let value = input.trim();
  const notes: ReadNote[] = [];

  if (value === "") return { kind: "invalid", reason: speak(WHY.oldEmpty) };
  if (/\s/.test(value)) return { kind: "invalid", reason: speak(WHY.oldSpace) };
  if (options.bareHosts && !value.startsWith("/") && !isAbsoluteUrl(value) && looksLikeBareHost(value)) value = `https://${value}`;
  if (value.startsWith("//")) value = `https:${value}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !isAbsoluteUrl(value)) return { kind: "invalid", reason: speak(WHY.oldNotWeb) };
  if (isAbsoluteUrl(value)) {
    let url: URL;

    try {
      url = new URL(value.replace(/\*$/, "__galley_wildcard__"));
    } catch {
      return { kind: "invalid", reason: speak(WHY.oldIncomplete) };
    }
    const host = url.hostname.toLowerCase();
    const path = url.pathname.replace("__galley_wildcard__", "*") + url.search.replace("__galley_wildcard__", "*");

    if (!hostSet(ctx.siteHosts).has(bareHost(host))) return { kind: "other-domain", host, path };
    notes.push("own-host-removed");
    value = path + (url.hash ? url.hash : "");
  }
  const parts = splitQuery(value);

  if (parts.fragment) notes.push("fragment-dropped");
  const path = cleanPath(parts.path, notes);

  if (path.includes("*") && (path.indexOf("*") !== path.length - 1 || !path.endsWith("/*"))) {
    if (path.indexOf("*") === path.length - 1 && !path.endsWith("/*")) {
      // "/blog*" also matches "/blogroll": say so rather than quietly widening or narrowing it.
      return { kind: "invalid", needsPerson: true, reason: speak(WHY.wildcardNotFolder) };
    }
    return { kind: "invalid", needsPerson: true, reason: speak(WHY.wildcardInside) };
  }
  if (/(^|\/):[A-Za-z]\w*/.test(path)) return { kind: "invalid", needsPerson: true, reason: speak(WHY.oldPlaceholder) };
  // The old address keeps its own trailing slash: it is the old site's address, and hosts that tell
  // "/a" from "/a/" would never match a redirect whose old address was "corrected" to the new site's style.
  return { kind: "path", path: path + parts.query, notes };
}

/** A new address: a path on this site (a full address of this site is shortened to its path), or an absolute URL elsewhere. */
export function readNewAddress(input: string, ctx: AddressContext, options: { wildcard: boolean }): NewAddress {
  let value = input.trim();
  const notes: ReadNote[] = [];

  if (value === "") return { kind: "invalid", reason: speak(WHY.newEmpty) };
  if (/\s/.test(value)) return { kind: "invalid", reason: speak(WHY.newSpace) };
  if (value.startsWith("//")) value = `https:${value}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !isAbsoluteUrl(value)) return { kind: "invalid", reason: speak(WHY.newNotWeb) };
  if (/:splat/.test(value) && !options.wildcard) return { kind: "invalid", needsPerson: true, reason: speak(WHY.splatWithoutWildcard) };
  const placeholder = /(^|[/=&])(:(?!splat\b)[A-Za-z]\w*)/.exec(value.replace(/^https?:\/\/[^/]+/i, ""));

  if (placeholder) return { kind: "invalid", needsPerson: true, reason: speak(WHY.newPlaceholder(placeholder[2]!)) };
  if (isAbsoluteUrl(value)) {
    let url: URL;

    try {
      url = new URL(value);
    } catch {
      return { kind: "invalid", reason: speak(WHY.newIncomplete) };
    }
    if (!hostSet(ctx.siteHosts).has(bareHost(url.hostname))) return { kind: "url", url: value, notes };
    notes.push("own-host-shortened");
    value = url.pathname + url.search + url.hash;
  }
  const parts = splitQuery(value);
  let path = cleanPath(parts.path, notes);
  const styled = path.endsWith(":splat") ? path : withSlashStyle(path, ctx.trailingSlash);

  if (styled !== path && path !== "/") notes.push(ctx.trailingSlash === "always" ? "slash-added" : "slash-removed");
  path = styled;
  return { kind: "path", path: path + parts.query + parts.fragment, notes };
}

/** The path part of a stored address (no query or fragment). */
export function pathOnly(address: string): string {
  return splitQuery(address).path;
}

export function queryOf(address: string): string {
  return splitQuery(address).query;
}

/** "/About/" and "/about" both → "/about": how the site's own pages are looked up. */
export function lookupKey(path: string): string {
  const only = decodePath(pathOnly(path));

  return `/${only.replace(/^\/+/, "").replace(/\/+$/, "").replace(/\/index\.html?$/i, "").replace(/\.html?$/i, "")}`.toLowerCase();
}
