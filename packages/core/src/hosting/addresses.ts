/**
 * The three addresses of a hosted install, and the name everything created
 * for it carries. Pure functions with type-only imports, so the web app and
 * the command line can check a form without the engine.
 *
 * The preview and live comparison names are derived exactly as the install
 * derives its own defaults (packages/server/src/gateway.ts,
 * `defaultGatewayOrigins`; a test keeps the two in step): `localhost`,
 * `*.localhost` and a two-label name (an apex) get `preview.` / `live.`
 * prefixed — a sibling of an apex would be someone else's domain — and any
 * other name gets `-preview` / `-live` on its first label, so all three sit
 * one level below the same domain (what a free certificate covers).
 *
 * Problems are codes, said by the web in its own messages and by the server
 * in its catalog (address-messages.ts); the English here is for the command
 * line and the web's dev mock, which speak only English.
 */
import type { EditorAddresses } from "./types";

/** One DNS label: letters, digits and dashes, at most 63, not starting or ending with a dash. */
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** "Cms.Example.com." → "cms.example.com". */
export function normalizeAddress(input: string): string {
  return input.trim().toLowerCase().replace(/\.$/, "");
}

/**
 * Why a typed address can't be an install's hostname, as a code: the web says
 * it in its own messages (features/hosting/logic.ts), the server in its
 * catalog (address-messages.ts). `scheme`: what was typed before "//" ("https:").
 */
export type AddressProblem =
  | { code: "missing" }
  | { code: "scheme"; scheme: string }
  | { code: "wildcard" }
  | { code: "path" }
  | { code: "ip" }
  | { code: "port" }
  | { code: "too-long" }
  | { code: "characters" }
  | { code: "no-domain" };

/** Which of the three addresses a problem is about. */
export type AddressField = keyof EditorAddresses;

/** Why a typed address can't be an install's hostname; null when it can. */
export function checkAddress(input: string): AddressProblem | null {
  const address = normalizeAddress(input);

  if (!address) return { code: "missing" };
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(address)) return { code: "scheme", scheme: address.split("//")[0]! };
  if (address.includes("*")) return { code: "wildcard" };
  if (/[/?#@]/.test(address)) return { code: "path" };
  if (address.startsWith("[") || address.includes(":")) return address.split(":").length > 2 ? { code: "ip" } : { code: "port" };
  if (IPV4.test(address)) return { code: "ip" };
  if (address.length > 253) return { code: "too-long" };
  const labels = address.split(".");

  if (labels.some((label) => !LABEL.test(label))) return { code: "characters" };
  if (labels.length < 2 && address !== "localhost") return { code: "no-domain" };
  return null;
}

/** A problem in English, about `what` ("The editor's address"): for the command line and the web's dev mock. */
export function addressProblemEnglish(problem: AddressProblem, what = "The editor's address"): string {
  switch (problem.code) {
    case "missing":
      return `${what} is missing. Type a name like cms.example.com.`;
    case "scheme":
      return `${what} should be just the name, without “${problem.scheme}//” — like cms.example.com.`;
    case "wildcard":
      return `${what} can't be a wildcard. Type one name, like cms.example.com.`;
    case "path":
      return `${what} should be just the name, without a path — like cms.example.com.`;
    case "ip":
      return `${what} should be a name, not an IP address: HTTPS needs a name, like cms.example.com.`;
    case "port":
      return `${what} should be just the name, without a port — like cms.example.com.`;
    case "too-long":
      return `${what} is too long for a domain name.`;
    case "characters":
      return `${what} can only use letters, digits, dashes and dots, like cms.example.com.`;
    case "no-domain":
      return `${what} needs a domain, like cms.example.com.`;
  }
}

/** Why a typed address can't be an install's hostname, in English; null when it can. For the command line. */
export function addressProblem(input: string, what = "The editor's address"): string | null {
  const problem = checkAddress(input);

  return problem && addressProblemEnglish(problem, what);
}

/**
 * The preview and live comparison names that go with an editor address, or
 * null when none can be derived (an IP address, a one-label name, a first
 * label too long to take “-preview”).
 */
export function deriveAddresses(editorInput: string): EditorAddresses | null {
  const editor = normalizeAddress(editorInput);

  if (!editor || editor.startsWith("[") || editor.includes(":") || IPV4.test(editor)) return null;
  const labels = editor.split(".");

  if (editor === "localhost" || editor.endsWith(".localhost") || labels.length === 2) return { editor, preview: `preview.${editor}`, live: `live.${editor}` };
  if (labels.length < 2) return null;
  const [first, ...rest] = labels as [string, ...string[]];

  // A DNS label is at most 63 characters.
  if (first.length + "-preview".length > 63) return null;
  return { editor, preview: `${first}-preview.${rest.join(".")}`, live: `${first}-live.${rest.join(".")}` };
}

/** What stops the three addresses a request asks for: one of them, none to derive from the editor's, or two the same. */
export type AddressesProblem = { code: "address"; field: AddressField; problem: AddressProblem } | { code: "underivable"; editor: string } | { code: "same" };

/**
 * The three addresses a request asks for — the derived defaults unless it
 * names the preview and live comparison itself — or the first problem with
 * them.
 */
export function checkAddresses(input: { address: string; previewAddress?: string; liveAddress?: string }): { addresses: EditorAddresses } | { problem: AddressesProblem } {
  const problem = checkAddress(input.address);

  if (problem) return { problem: { code: "address", field: "editor", problem } };
  const editor = normalizeAddress(input.address);
  const derived = deriveAddresses(editor);
  const preview = input.previewAddress?.trim() ? normalizeAddress(input.previewAddress) : derived?.preview;
  const live = input.liveAddress?.trim() ? normalizeAddress(input.liveAddress) : derived?.live;

  if (!preview || !live) return { problem: { code: "underivable", editor } };
  const previewProblem = checkAddress(preview);

  if (previewProblem) return { problem: { code: "address", field: "preview", problem: previewProblem } };
  const liveProblem = checkAddress(live);

  if (liveProblem) return { problem: { code: "address", field: "live", problem: liveProblem } };
  if (new Set([editor, preview, live]).size < 3) return { problem: { code: "same" } };
  return { addresses: { editor, preview, live } };
}

const SUBJECT: Record<AddressField, string> = { editor: "The editor's address", preview: "The preview's address", live: "The live comparison's address" };

/** `checkAddresses` with its problem in English: for the command line and the web's dev mock. */
export function resolveAddresses(input: { address: string; previewAddress?: string; liveAddress?: string }): { addresses: EditorAddresses } | { problem: string } {
  const resolved = checkAddresses(input);

  if ("addresses" in resolved) return resolved;
  const { problem } = resolved;

  if (problem.code === "address") return { problem: addressProblemEnglish(problem.problem, SUBJECT[problem.field]) };
  if (problem.code === "underivable") {
    return { problem: `The preview and the live comparison need addresses of their own, and none can be made from ${problem.editor}. Type them too, like cms-preview.example.com and cms-live.example.com.` };
  }
  return { problem: "The editor, the preview and the live comparison each need an address of their own." };
}

/**
 * Names everything created carries: 2–25 lowercase letters, digits and
 * dashes, starting with a letter. 25 keeps the disk's name on Fly.io
 * (`<name>_data`, at most 30) and every derived name within each host's limits.
 */
export const EDITOR_NAME = /^[a-z](?:[a-z0-9-]{0,23}[a-z0-9])$/;
export const MAX_EDITOR_NAME = 25;

/** Why a short name can't be used, as a code (said by the web and the server, as `AddressProblem` is); null when it can. */
export type EditorNameProblem = "missing" | "too-long" | "characters";

export function checkEditorName(name: string): EditorNameProblem | null {
  if (!name) return "missing";
  if (name.length > MAX_EDITOR_NAME) return "too-long";
  if (!EDITOR_NAME.test(name) || name.includes("--")) return "characters";
  return null;
}

/** `checkEditorName` in English: for the command line and the web's dev mock. */
export function editorNameProblem(name: string): string | null {
  const problem = checkEditorName(name);

  if (problem === "missing") return "Give the editor a short name, like “acme-editor”.";
  if (problem === "too-long") return `Keep the name to ${MAX_EDITOR_NAME} characters or fewer.`;
  if (problem === "characters") return "Use lowercase letters, digits and single dashes, starting with a letter and ending with a letter or digit — like “acme-editor”.";
  return null;
}

/** "Lowfield Studio" → "lowfield-studio-editor": a name every host accepts, from the site's own name. */
export function defaultEditorName(siteName: string): string {
  const suffix = "-editor";
  let slug = siteName
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (!slug) slug = "site";
  if (!/^[a-z]/.test(slug)) slug = `site-${slug}`;
  const room = MAX_EDITOR_NAME - suffix.length;

  if (slug.length > room) {
    // Cut between words, not inside one, when there is a word boundary to cut at.
    const cut = slug.slice(0, room);

    slug = slug[room] === "-" || !cut.includes("-") ? cut : cut.slice(0, cut.lastIndexOf("-"));
  }
  return `${slug.replace(/-+$/g, "")}${suffix}`;
}

/** How many labels `host` has below `zone` ("cms.example.com" in "example.com" → 1); -1 when it isn't in the zone. */
export function depthBelow(host: string, zone: string): number {
  if (host === zone) return 0;
  if (!host.endsWith(`.${zone}`)) return -1;
  return host.slice(0, -(zone.length + 1)).split(".").length;
}
