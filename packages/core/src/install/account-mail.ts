/**
 * The two e-mails accounts send: an invitation, and a link to choose a new
 * password. Plain and short, text and simple HTML, through the server's one
 * outgoing mail (forms/mail.ts, GALLEY_SMTP_URL and GALLEY_MAIL_FROM).
 *
 * Each says who it is from (by name, never an address), what it lets the
 * person do, when the link stops working, and that an e-mail nobody expected
 * can be ignored. The product is named by the caller from brand.ts, never
 * here. The link is the only secret in either, and the message is handed to
 * the transport and nowhere else — never to a log.
 *
 * Each is written in the language it is given: the recipient's
 * (messages/language.ts `recipientLanguage`). Dates are said in that
 * language, in UTC.
 */
import { PSEUDO_LANGUAGE, type AppLanguage } from "../app-language";
import type { MailMessage } from "../forms/mail";
import { format } from "../messages/language";
import { message, say } from "../messages/said";
import type { AccountRole } from "./accounts";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ESCAPES[char]!);
}

/** One line of header text: no line breaks (header injection), a sane length. */
function headerText(text: string, max = 120): string {
  const flat = text.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();

  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** "25 Nov 2026, 14:05 UTC" in English: the e-mail is read wherever the person is, so the zone is said. */
function when(iso: string, language: AppLanguage): string {
  const locale = language === "en" || language === PSEUDO_LANGUAGE ? "en-GB" : language;

  return `${new Date(iso).toLocaleString(locale, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;
}

function html(paragraphs: string[], link: { url: string; label: string }): string {
  return [
    `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.45;color:#1a1a1a;">`,
    ...paragraphs.slice(0, 1).map((text) => `<p style="margin:0 0 16px">${escapeHtml(text)}</p>`),
    `<p style="margin:0 0 16px"><a href="${escapeHtml(link.url)}">${escapeHtml(link.label)}</a></p>`,
    ...paragraphs.slice(1).map((text) => `<p style="margin:0 0 12px;color:#555">${escapeHtml(text)}</p>`),
    `</body></html>`,
  ].join("");
}

export interface IdentityLinkedEmailInput {
  to: string;
  product: string;
  address: string;
  /** The identity provider's name. */
  provider: string;
}

/** To the address an account had when it was connected to the identity provider: said once, so a link someone else made is noticed. */
export function identityLinkedEmail(input: IdentityLinkedEmailInput, language: AppLanguage): MailMessage {
  const host = new URL(input.address).host;
  const { product, provider } = input;
  // i18n: E-mail to someone whose account was just connected to the identity provider. {product} is the editor's name (Galley), {host} its hostname, {provider} the identity provider's name.
  const first = format(say({ id: "rp1ip7cz", defaultMessage: "Your account on {product} at {host} now signs in through {provider}." }, { product, host, provider }), language);
  const rest = [
    format(say({ id: "zbe0gn4t", defaultMessage: "Its password stopped working, and every other browser signed in as you was signed out." }), language),
    format(say({ id: "v7fknvdy", defaultMessage: "If this wasn't you, tell an owner of this editor straight away." }), language),
  ];

  // i18n: The link in an e-mail that opens the editor.
  const label = format(say({ id: "oxsomqut", defaultMessage: "Open the editor" }), language);

  return {
    to: [input.to],
    // i18n: E-mail subject. {host} is the editor's hostname, {provider} the identity provider's name.
    subject: headerText(format(say({ id: "pwcrbrn1", defaultMessage: "Your account at {host} now signs in through {provider}" }, { host, provider }), language)),
    text: [first, "", ...rest.flatMap((line) => [line, ""]), input.address].join("\n"),
    html: html([first, ...rest], { url: input.address, label }),
  };
}

export interface EmailChangedEmailInput {
  /** The address the account had. */
  to: string;
  product: string;
  address: string;
}

/**
 * To the address an account had, when its e-mail changes: said once, with no
 * link and not the new address, so a change someone else made is noticed.
 */
export function emailChangedEmail(input: EmailChangedEmailInput, language: AppLanguage): MailMessage {
  const host = new URL(input.address).host;
  const { product } = input;
  // i18n: E-mail to the address an account had before its e-mail was changed. {product} is the editor's name (Galley), {host} its hostname.
  const first = format(say({ id: "xmkqry8p", defaultMessage: "The e-mail address your account on {product} at {host} signs in with was changed, so it is no longer this one." }, { product, host }), language);
  const rest = [
    format(say({ id: "t86aeevc", defaultMessage: "Links to choose a new password now go to the new address." }), language),
    format(say({ id: "cjr58b7w", defaultMessage: "If this wasn't you or an owner of the editor, tell an owner straight away." }), language),
  ];

  return {
    to: [input.to],
    // i18n: E-mail subject. {host} is the editor's hostname.
    subject: headerText(format(say({ id: "mh3iyd07", defaultMessage: "Your sign-in e-mail at {host} was changed" }, { host }), language)),
    text: [first, "", ...rest.flatMap((line) => [line, ""])].join("\n").trimEnd(),
    html: [
      `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.45;color:#1a1a1a;">`,
      `<p style="margin:0 0 16px">${escapeHtml(first)}</p>`,
      ...rest.map((text) => `<p style="margin:0 0 12px;color:#555">${escapeHtml(text)}</p>`),
      `</body></html>`,
    ].join(""),
  };
}

export interface InvitationEmailInput {
  to: string;
  /** The product's name (brand.ts). */
  product: string;
  /** The editor's address, so the person knows which one this is. */
  address: string;
  invitedBy: string;
  role: AccountRole;
  url: string;
  expiresAt: string;
}

export function invitationEmail(input: InvitationEmailInput, language: AppLanguage): MailMessage {
  const host = new URL(input.address).host;
  const { invitedBy, product, role } = input;
  /* i18n: The first line of an invitation e-mail. {invitedBy} is the inviting person's name, {host} the
     editor's hostname, {product} its name (Galley). Owner, Editor and Contributor are the roles. */
  const first = format(say({ id: "f7m1508i", defaultMessage: "{invitedBy} invited you to edit the site at {host} with {product}, as {role, select, owner {an Owner} editor {an Editor} other {a Contributor}}." }, { invitedBy, host, product, role }), language);
  const rest = [
    // i18n: In an invitation e-mail. {expires} is a date and time, like "25 Nov 2026, 14:05 UTC".
    format(say({ id: "aeu99w1z", defaultMessage: "Open the link to choose your name and a password. It works once, until {expires}." }, { expires: when(input.expiresAt, language) }), language),
    format(say({ id: "lj1j0sys", defaultMessage: "If you didn't expect this e-mail, you can ignore it: nothing happens until the link is opened." }), language),
  ];

  // i18n: The link in an invitation e-mail.
  const label = format(say({ id: "wk1voqii", defaultMessage: "Accept the invitation" }), language);

  return {
    to: [input.to],
    // i18n: E-mail subject. {invitedBy} is the inviting person's name, {host} the editor's hostname.
    subject: headerText(format(say({ id: "p09p0kmb", defaultMessage: "{invitedBy} invited you to edit {host}" }, { invitedBy, host }), language)),
    text: [first, "", input.url, "", ...rest.flatMap((line) => [line, ""])].join("\n"),
    html: html([first, ...rest], { url: input.url, label }),
  };
}

export interface PasswordLinkEmailInput {
  to: string;
  product: string;
  address: string;
  url: string;
  expiresAt: string;
  /** An owner made the link for them; absent: they asked for it themselves. */
  madeBy?: string;
}

// i18n: E-mail from an owner who made someone a new-password link. {madeBy} is the owner's name, {product} the editor's name (Galley), {host} its hostname.
const MADE_BY_OWNER = message({ id: "am2vxezc", defaultMessage: "{madeBy} made you a link to choose a new password for {product} at {host}." });
// i18n: E-mail after someone asked for a new-password link themselves. {product} is the editor's name (Galley), {host} its hostname.
const ASKED_FOR = message({ id: "g6rlzfe2", defaultMessage: "Someone asked for a link to choose a new password for {product} at {host}." });

export function passwordLinkEmail(input: PasswordLinkEmailInput, language: AppLanguage): MailMessage {
  const host = new URL(input.address).host;
  const { madeBy, product } = input;
  const first = madeBy ? format(say(MADE_BY_OWNER, { madeBy, product, host }), language) : format(say(ASKED_FOR, { product, host }), language);
  const rest = [
    // i18n: In a new-password e-mail. {expires} is a date and time, like "25 Nov 2026, 14:05 UTC".
    format(say({ id: "mwl2edud", defaultMessage: "It works once, until {expires}. Your current password keeps working until the link is used." }, { expires: when(input.expiresAt, language) }), language),
    format(say({ id: "koujtfkg", defaultMessage: "If you didn't ask for this, you can ignore this e-mail: nothing changes unless the link is opened." }), language),
  ];

  // i18n: The link in a new-password e-mail.
  const label = format(say({ id: "llz9ag9a", defaultMessage: "Choose a new password" }), language);

  return {
    to: [input.to],
    // i18n: E-mail subject. {host} is the editor's hostname.
    subject: headerText(format(say({ id: "nvd1nb34", defaultMessage: "Choose a new password for {host}" }, { host }), language)),
    text: [first, "", input.url, "", ...rest.flatMap((line) => [line, ""])].join("\n"),
    html: html([first, ...rest], { url: input.url, label }),
  };
}
