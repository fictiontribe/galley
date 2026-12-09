/**
 * People on a hosted install, decided without a browser: what sign-in sends,
 * what a one-time link's address carries, what a name or e-mail needs, and
 * how long a link stays good, in plain words.
 */
import type { InstallMeta } from "@galley/core/install/types";
import { LINK_PATHS, needsName, type AccountRole, type CustomRole, type LinkPreview } from "@galley/core/install/accounts";
import { currentIntl, message, type Descriptor } from "@/lib/intl";
import { roleName } from "@/lib/may";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The body of POST /api/auth/login: the e-mail goes along only when the install signs in with one. */
export function loginBody(signInWith: InstallMeta["signInWith"], email: string, password: string): { password: string; email?: string } {
  return signInWith === "email" ? { email: email.trim().toLowerCase(), password } : { password };
}

/** What still stops sign-in, or null. */
export function loginProblem(signInWith: InstallMeta["signInWith"], email: string, password: string): string | null {
  const intl = currentIntl();
  if (signInWith === "email") {
    return email.trim() && password
      ? null
      : /* i18n: Error under the sign-in form, on an editor where people sign in with an e-mail, when the e-mail or the password is empty. */ intl.formatMessage({ id: "amggin2r", defaultMessage: "Enter your e-mail and password." });
  }
  return password ? null : /* i18n: Error under the sign-in form, on an editor with one shared password, when it is empty. */ intl.formatMessage({ id: "sop0xwrc", defaultMessage: "Enter the password." });
}

export function emailProblem(email: string): string | null {
  const intl = currentIntl();
  if (!email.trim()) return /* i18n: Error under an e-mail field (sign-in help, first run, Your account, People) when it is empty. */ intl.formatMessage({ id: "h7onv97d", defaultMessage: "Enter an e-mail address." });
  if (!EMAIL.test(email.trim())) {
    return intl.formatMessage(
      // i18n: Error under an e-mail field when what was typed isn't an e-mail address. Keep name@example.com exactly as it is: it is a sample address.
      { id: "wwy84gx7", defaultMessage: "That e-mail address is missing something. It should look like name@example.com." },
    );
  }
  return null;
}

export function nameProblem(name: string): string | null {
  return name.trim()
    ? null
    : /* i18n: Error under a person's name field (first run, an invitation, Your account) when it is empty. Their name is shown with each version they publish. */ currentIntl().formatMessage({ id: "vugdr7r8", defaultMessage: "Enter a name. It goes with everything published under it." });
}

/** Which one-time link page an address is, or null. */
export function linkKindAt(pathname: string): LinkPreview["kind"] | null {
  if (pathname === LINK_PATHS.invitation) return "invitation";
  if (pathname === LINK_PATHS.password) return "password";
  return null;
}

/** The code a one-time link carries in its fragment (`/join#<code>`), or null. */
export function codeFromHash(hash: string): string | null {
  const code = decodeURIComponent(hash.replace(/^#/, "")).trim();
  return code ? code : null;
}

/**
 * "in 7 days", "in 45 minutes", "now": how long a link has left, as a `{when}` in a sentence. Intl
 * says it, in the format locale (lib/format.ts), so each language has its own words for it.
 */
export function timeLeft(expiresAt: string, now: number = Date.now()): string {
  const intl = currentIntl();
  const ms = Date.parse(expiresAt) - now;
  if (!Number.isFinite(ms) || ms <= 0) return intl.formatRelativeTime(0, "second", { numeric: "auto" });
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return intl.formatRelativeTime(Math.max(1, minutes), "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 48) return intl.formatRelativeTime(hours, "hour");
  return intl.formatRelativeTime(Math.round(hours / 24), "day");
}

/** Who someone is, for a line of text: their name, else their e-mail. */
export function personLabel(person: { name: string; email: string }): string {
  return (
    person.name ||
    person.email ||
    /* i18n: Stands for a person with neither a name nor an e-mail: the owner of an editor set up before it had accounts. It is shown
       on its own (the account menu, People's list) and as the person's name inside other sentences (“Remove {name}?”). Owner is a
       role name. */
    currentIntl().formatMessage({ id: "lowdhylx", defaultMessage: "The first owner" })
  );
}

/** A role as it is shown: a custom role (`customRoleOf`) as “Marketing (Editor)”, else the role's own name. */
export function roleLabel(role: AccountRole, custom: CustomRole | null | undefined): string {
  if (!custom) return roleName(role);
  return currentIntl().formatMessage(
    /* i18n: A custom role, wherever a role is shown (People, invitations, Your account, the account menu). {name} is the name an
       owner gave it; in brackets, the built-in role whose access it has (Editor or Contributor; glossary terms, as role names). */
    { id: "yb8dlkcl", defaultMessage: "{name} ({base, select, editor {Editor} other {Contributor}})" },
    { name: custom.name, base: custom.base },
  );
}

/** Two letters for the account button. */
export function initials(person: { name: string; email: string }): string {
  const words = person.name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0]?.[0] ?? ""}${words[words.length - 1]?.[0] ?? ""}`.toUpperCase();
  if (words.length === 1) return (words[0] ?? "").slice(0, 2).toUpperCase();
  return (person.email[0] ?? "?").toUpperCase();
}

interface AddressBar {
  pathname: string;
  search: string;
  hash: string;
}

interface PageHistory {
  state: unknown;
  replaceState(state: unknown, unused: string, url: string): void;
}

let taken: { path: string; code: string | null } | null = null;

/**
 * Take a one-time link's code out of the address bar, once, and remember it
 * for the page that uses it. Replacing the address (rather than navigating)
 * keeps the code out of the browser's history too; asking again on the same
 * page — React may render a screen twice — gives the same code.
 */
export function takeLinkCode(address?: AddressBar, past?: PageHistory): string | null {
  // Written against the parts it uses, so the same code runs (and is checked) without a browser.
  const browser = globalThis as unknown as { location: AddressBar; history: PageHistory };
  const location = address ?? browser.location;
  const history = past ?? browser.history;
  if (location.hash) {
    const code = codeFromHash(location.hash);
    const path = location.pathname;
    history.replaceState(history.state, "", path + location.search);
    taken = { path, code };
    return code;
  }
  return taken && taken.path === location.pathname ? taken.code : null;
}

/**
 * What an account that isn't complete is asked for: both details (the owner
 * of an install from before accounts, who has neither), or only a name
 * (someone who has an e-mail: they accepted an invitation with a name
 * someone here already has, or their name held nothing a reader can see; or
 * someone who signs in through the identity provider, whose e-mail comes
 * from it, and who has no password to type).
 */
export function completeKind(account: { name: string; email: string; viaProvider?: true }): "details" | "name" {
  return account.viaProvider || needsName(account) ? "name" : "details";
}

/** providerRefusal's sentence for each code the server sends. */
const REFUSALS: Record<string, Descriptor> = {
  // i18n: On the sign-in page (or Your account) when the identity provider didn't answer. {provider} is its name (“Acme ID”).
  "provider-unreachable": message({ id: "q4knscpy", defaultMessage: "{provider} didn’t answer. Try again in a moment." }),
  /* i18n: On the sign-in page when signing in through the identity provider is turned off because it doesn't say it supports
     PKCE and this editor has no client secret for it. {provider} is its name (“Acme ID”). Keep PKCE as it is. "This editor" is
     the hosted app, not the Editor role. */
  "provider-no-pkce": message({ id: "vnnu506s", defaultMessage: "Signing in with {provider} is turned off: it doesn’t say it protects its sign-in codes (PKCE), and this editor has no client secret for it. Whoever runs the server can fix this." }),
  /* i18n: On the sign-in page when this editor's settings for the identity provider are wrong. {provider} is its name (“Acme
     ID”), twice. "This editor" is the hosted app, not the Editor role. */
  "provider-misconfigured": message({ id: "c7pe6m1j", defaultMessage: "Signing in with {provider} isn’t working: this editor’s settings for it don’t match {provider}. Whoever runs the server can see why in its log." }),
  // i18n: On the sign-in page when a sign-in through the identity provider came back but couldn't be matched to the one started here.
  "refused-state": message({ id: "d4enm4ag", defaultMessage: "That sign-in couldn’t be finished. Start it again." }),
  // i18n: On the sign-in page when a newer sign-in through the identity provider, started in another tab, replaced this one.
  "another-tab": message({ id: "wdxtb98y", defaultMessage: "Another sign-in was started in this browser. Start again." }),
  // i18n: On the sign-in page when the identity provider refused to sign the person in. {provider} is its name (“Acme ID”).
  "provider-error": message({ id: "xopdpnta", defaultMessage: "{provider} didn’t sign you in. Try again, or ask whoever looks after your account there." }),
  // i18n: On the sign-in page when the person cancelled at the identity provider. {provider} is its name (“Acme ID”).
  "provider-cancelled": message({ id: "iy87n8bj", defaultMessage: "The sign-in was cancelled at {provider}." }),
  /* i18n: On the sign-in page when the identity provider's answer failed its checks. {provider} is its name (“Acme ID”). "This
     editor" is the hosted app, not the Editor role. */
  "refused-token": message({ id: "ajr6cppj", defaultMessage: "{provider}’s answer couldn’t be checked, so you weren’t signed in. Try again; if it keeps happening, tell whoever runs this editor." }),
  /* i18n: On the sign-in page when the person's account at the identity provider gives them no role here. {provider} is its name
     (“Acme ID”). “Your account” is their account there, not the Your account screen. "This editor" is the hosted app, not the
     Editor role. */
  "no-role": message({ id: "jih4w0i7", defaultMessage: "Your account at {provider} doesn’t say what you may do in this editor. Ask whoever looks after your account there." }),
  /* i18n: On the sign-in page when the person's account at the identity provider gives a role this editor doesn't have. {provider}
     is its name (“Acme ID”). “Your account” is their account there, not the Your account screen. "This editor" is the hosted
     app, not the Editor role. */
  "bad-role": message({ id: "vtvxrilb", defaultMessage: "Your account at {provider} gives a role this editor doesn’t know. Ask whoever looks after your account there." }),
  // i18n: On the sign-in page when an owner removed this person. "This editor" is the hosted app, not the Editor role; owners are people with the Owner role.
  removed: message({ id: "ax53no8m", defaultMessage: "You were removed from this editor. Ask one of its owners." }),
  // i18n: On the sign-in page when an owner switched this person's account off. "This editor" is the hosted app; owners are people with the Owner role.
  "switched-off": message({ id: "rw24zmi7", defaultMessage: "Your account on this editor is switched off. Ask one of its owners." }),
  // i18n: On the sign-in page after this person was signed out (by an owner, or everywhere at once), when the time isn't known.
  "signed-out": message({ id: "m2azt976", defaultMessage: "You were signed out. Sign in again." }),
  // i18n: On the sign-in page when the editor has as many accounts as it can take. "This editor" is the hosted app; owners are people with the Owner role.
  full: message({ id: "te5g8xtg", defaultMessage: "This editor can’t take any more accounts. Ask one of its owners." }),
  // i18n: On the sign-in page after too many sign-ins from this address.
  "too-many": message({ id: "mxhtp6yi", defaultMessage: "Too many sign-ins from here. Wait a minute, then try again." }),
  /* i18n: In Your account when connecting the account to the identity provider failed because the provider didn't ask the person
     to sign in again. {provider} is its name (“Acme ID”). */
  "link-stale": message({ id: "scrfnlqd", defaultMessage: "{provider} didn’t ask you to sign in again, so nothing was connected. Try again." }),
};

/** Why a sign-in through the identity provider was refused (`/login?signin=<code>`), in the sign-in page's words. Null: not a code it sends. */
export function providerRefusal(code: string | null, provider: string, at: string | null = null): string | null {
  if (code === null || !Object.hasOwn(REFUSALS, code)) return null;
  const intl = currentIntl();
  if (code === "signed-out" && at && /^\d{1,16}$/.test(at)) {
    return intl.formatMessage(
      // i18n: On the sign-in page after this person was signed out (by an owner, or everywhere at once). {time} is the clock time it happened, “16:40” or “04:40 PM”.
      { id: "llgtnbnj", defaultMessage: "You were signed out at {time}. Sign in again." },
      { time: intl.formatTime(new Date(Number(at)), { hour: "2-digit", minute: "2-digit" }) },
    );
  }
  return intl.formatMessage(REFUSALS[code]!, { provider });
}
