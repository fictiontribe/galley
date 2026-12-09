/**
 * The people on a hosted install, over its state file (state.ts): signing
 * in, first run's owner, invitations, roles, switching off, removing, and
 * the one-time links that let someone in (an invitation, a new password).
 *
 * Every change goes through the store's one-at-a-time `update`, and every
 * rule is checked inside it against the state as it is at that moment — two
 * owners demoting each other at once can't leave the install without one.
 *
 * A one-time link's code is 32 random bytes; only its SHA-256 is kept, so the
 * state file (and a backup of it) can't be used to sign anyone in. Nothing
 * this module returns for the API carries a hash or a code: the code is
 * handed back once, to the caller that made the link, to put in the link.
 */
import { PRODUCT } from "../brand";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { AppLanguage } from "../app-language";
import { GalleyError } from "../errors";
import {
  ACCOUNT_ROLES,
  CUSTOM_ROLE_BASES,
  CUSTOM_ROLE_LIMITS,
  customRoleOf,
  INVITATION_DAYS,
  PASSWORD_LINK_MINUTES,
  readSidebarPreference,
  ROLE_ACCESS,
  ROLE_NAMES,
  SCREEN_ID,
  UNSAFE_NAME,
  type Account,
  type AccountRole,
  type AccountSession,
  type CustomRole,
  type CustomRoleBase,
  type Invitation,
  type LinkPreview,
  type OperatorAccount,
  type PeopleAccount,
  type SidebarPreference,
} from "./accounts";
import { lookalikeKey, nameKey, tidyName } from "./names";
import { hashPassword, passwordProblem, verifyPassword } from "./password";
import { hasOwner, otherIssuer, PROVIDER_LOGOUT_KEPT_MS, PROVIDER_LOGOUTS_KEPT, sha256Hex, signsInWithPassword, spendSetupCode, TOMBSTONES_KEPT, type InstallStateFile, type InstallStore, type StoredAccount, type StoredLink, type StoredTombstone } from "./state";
import { english, say } from "../messages/said";

/** One refusal for every code that can't be used — unknown, used, taken back, expired — so a guesser learns nothing. */
export const LINK_REFUSED = say({ id: "iscsbe4e", defaultMessage: "This link doesn't work any more: it was used already, taken back, or it ran out. Ask an owner of this editor for a new one." });
export const ASK_ANOTHER_OWNER = say({ id: "clbv60pi", defaultMessage: "Ask another owner to change your own account." });
export const LAST_OWNER = say({ id: "rd2wzag7", defaultMessage: "This is the last owner who can sign in, so they stay an owner and stay switched on. Make someone else an owner first." });
export const NAME_LIMIT = 100;
/** A typed current password that isn't the person's: the route counts it against the address's limit. */
export const WRONG_CURRENT_PASSWORD = say({ id: "jatdjgaw", defaultMessage: "That isn't your current password." });
/** Someone who isn't an owner asks to change the e-mail they sign in with. */
export const OWN_EMAIL_REFUSAL = say({ id: "cpfuam2b", defaultMessage: "Only an owner can change the e-mail you sign in with. Ask an owner of this editor to change it for you." });
/** The server's access token asked to change an account in any way but switching it off. */
export const TOKEN_ONLY_SWITCHES_OFF = say({ id: "wp7flw0s", defaultMessage: "With the server's access token, an account can only be switched off ('{' \"disabled\": true '}'). Switching someone on, a role and an e-mail are an owner's, in People." });
/** A custom role asked for by id isn't there: another owner deleted it, or it never was. */
export const CUSTOM_ROLE_GONE = say({ id: "wpr0u4cp", defaultMessage: "That role isn't on this editor any more. Reload the list." });
/** A custom role for someone who signs in through the identity provider would change the role it gives them. */
export const PROVIDER_GIVES_ROLE = say({ id: "qkx9qefc", defaultMessage: "This person's role comes from where they sign in. Choose a custom role with the same access, or change their role there." });
/** The server's access token asked to delete an account that is still switched on. */
export const TOKEN_DELETES_ONLY_SWITCHED_OFF = say({ id: "z7t5lo8o", defaultMessage: "With the server's access token, only an account that is switched off can be deleted. Switch it off first." });
/** Taking the provider off an account (from a recovery session), or binding another subject in its place (`galley accounts link --replace`), when the list of removed ones is full: the subject it was linked to has nowhere to go. */
// i18n: “This editor” is this app. “People” and “Removed” are the names of a screen and of a list on it; `galley accounts unremove` is a command, kept as it is.
export const REMOVED_LIST_FULL_FOR_TAKE_OFF = say({ id: "vtkhgovt", defaultMessage: "This editor remembers at most {max, plural, one {# removed account} other {# removed accounts}}, and the list is full, so the subject this account was linked to can't be remembered as removed. Let some of the removed back first (People, under Removed, or `galley accounts unremove` on the server), then try again." }, { max: TOMBSTONES_KEPT });
/** Deleting a linked account when the list of removed ones is full. */
/** A removed account that signed in through a provider, as the list of removed accounts shows it. */
export interface RemovedIdentity {
  id: string;
  issuer: string;
  subject: string;
  removedAt: string;
  /** The account that removed it; null: the server's access token, or the server. */
  removedBy: string | null;
}

function removedIdentity(removed: StoredTombstone): RemovedIdentity {
  return { id: removed.id, issuer: removed.issuer, subject: removed.subject, removedAt: removed.removedAt, removedBy: removed.removedBy };
}

// i18n: “This editor” is this app.
export const REMOVED_LIST_FULL = say({ id: "znz231tf", defaultMessage: "This editor remembers at most {max, plural, one {# removed account} other {# removed accounts}} that signed in through its identity provider, and the list is full, so this account can't be deleted now. Switch it off instead." }, { max: TOMBSTONES_KEPT });
/** An account with no password (it signs in through a provider) asked to change it. */
export const NO_PASSWORD_TO_CHANGE = say({ id: "b0qjqw4k", defaultMessage: "This account signs in without a password, so it has none to change." });
/** An account with no password asked to change its own e-mail, which needs the current password. */
export const NO_PASSWORD_FOR_EMAIL = say({ id: "lxrgal11", defaultMessage: "This account signs in without a password, so its e-mail can't be changed in the editor." });
/** The longest e-mail address there can be (RFC 5321's path limit). */
export const EMAIL_LIMIT = 254;

const CODE = /^[A-Za-z0-9_-]{43}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const EMAIL = /^[^@\s,;:<>"()[\]\\]+@[^@\s,;:<>"()[\]\\]+\.[^@\s,;:<>"()[\]\\]+$/;

/** What a sign-in attempt came to. The reason is for the log only: the person is told the same thing whatever it is. */
export type SignInResult = { ok: true; account: Account } | { ok: false; reason: "unknown" | "wrong" | "disabled" | "no-password"; account: Account | null };

/** A one-time link just made: its code goes into the link, once, and nowhere else. */
export interface MadeLink {
  id: string;
  code: string;
  expiresAt: string;
}

/** What a sign-in through the identity provider brings, its ID token already checked. */
export interface ProviderSignIn {
  issuer: string;
  subject: string;
  /** The `name` claim, as sent (null: none). */
  name: string | null;
  /** The e-mail, only when the provider marked it verified (null otherwise). */
  email: string | null;
  /** From the role claim, else the default role: the caller has refused a sign-in with neither. */
  role: AccountRole;
  /** The ID token's `iat`, in ms (the provider's clock). */
  issuedAt: number;
}

/** Why a sign-in through the provider was refused. */
export type ProviderSignInRefusal = "removed" | "switched-off" | "full" | "signed-out";

export type ProviderSignInResult =
  | {
      ok: true;
      account: Account;
      created: boolean;
      /** What changed at this sign-in, said for the log (no e-mails, no subjects). */
      notes: string[];
    }
  | { ok: false; reason: ProviderSignInRefusal; account: Account | null; signedOutAt?: number };

/** The most accounts an install's state holds: past it, the next start would refuse the state. */
export const ACCOUNTS_KEPT = 10_000;

export interface PeopleService {
  /** Everyone (with their subject, for those who sign in through the provider), the open invitations (newest first) and the custom roles. */
  list(): { accounts: PeopleAccount[]; invitations: Invitation[]; roles: CustomRole[] };
  get(id: string): Account | null;
  /** The signed-in person as GET /api/meta tells the app: their account and what their role may do. */
  session(id: string): AccountSession | null;
  /** What the sign-in page asks for: the password alone only while everyone here who signs in with a password is an owner with no e-mail yet. */
  signInWith(): "email" | "password" | "provider";

  /**
   * Checks an e-mail and password. Without an e-mail, the password is tried
   * against the account that has none yet (an owner carried over from the
   * single password; never an account with no password or with an identity
   * at a provider). An account with no password is refused ("no-password"),
   * and so, while a provider is set up, is one linked to it, whatever
   * password it has: the provider is its one way in.
   * Takes as long for an unknown e-mail as for a wrong password: a stand-in
   * hash is checked when there is no such account or no password.
   */
  verify(email: string | null, password: string): Promise<SignInResult>;
  /** Writes down when this person signed in. */
  noteSignIn(id: string): Promise<void>;
  /**
   * A sign-in through the identity provider: the account with that issuer
   * and subject, brought up to date (name, e-mail, role), or made at the
   * first sign-in — never found by e-mail. Refused for a removed subject, an
   * account switched off here, an ID token from before the subject's last
   * logout at the provider, and a new account past the limit; nothing is
   * written then.
   */
  signInThroughProvider(input: ProviderSignIn): Promise<ProviderSignInResult>;
  /**
   * The identity provider signed this subject out (back-channel logout): the
   * account's sessions issued up to a minute after the logout end, and a
   * sign-in whose ID token is from before it is refused. For a subject with
   * no account here, the logout is kept a while, so a sign-in begun before it
   * can't make the account after it. Both times only ever go up. It never
   * makes an account, switches one on or changes a role. `full`: the list of
   * recent logouts holds as many as it can, so this one wasn't kept.
   */
  providerLogout(input: { issuer: string; subject: string; issuedAt: number }): Promise<{ ok: true; account: Account | null } | { ok: false; reason: "full" }>;
  /**
   * `galley accounts link`: binds an account to a subject at the provider.
   * The subject must be on no other account and not removed, and the account
   * must have no identity yet unless `replace` (a wrong link put right): the
   * subject it replaces is then remembered as removed, by whoever runs the
   * server (refused with nothing changed when that list is full). Refused
   * while any account or removed account names another issuer. The account loses its password and open password
   * links, and every session of it ends. Two accounts are never merged.
   */
  linkIdentity(
    accountId: string,
    identity: { issuer: string; subject: string },
    options?: {
      replace?: boolean;
      /** Linked in the app: the role the provider gives them, set now under the last-owner rule. */
      role?: AccountRole;
      /** Linked in the app: the ID token's `iat` (ms). Refused when the provider signed this subject out at or after it. */
      issuedAt?: number;
    }
  ): Promise<{ account: Account; replaced: { issuer: string; subject: string; removed: boolean } | null; keptOwner: boolean }>;
  /** Whether `password` is this account's own (false for an account with none). Takes as long either way. */
  passwordIs(accountId: string, password: string): Promise<boolean>;
  /**
   * From a recovery session (`serve --reset-password`): the account stops
   * signing in through the provider and signs in with this new password
   * instead — the way to put a wrong link right from the app. The subject
   * it was linked to is remembered as removed. Every other session of it
   * ends. Refused with passwords off: the provider is the one way in there.
   */
  removeIdentity(accountId: string, newPassword: string): Promise<{ account: Account; removed: { issuer: string; subject: string } }>;
  /**
   * `galley accounts rekey`: every identity and removed account under one
   * issuer moves to another, in one write — or none does, when one would
   * meet an identity or removed account already under the new issuer.
   */
  rekeyIssuer(from: string, to: string): Promise<{ accounts: number; removed: number }>;
  /**
   * At a start with an identity provider set up: an account linked to it
   * that has a password (from a link used while no provider was set up)
   * loses it, with its open new-password links and every session, so the
   * provider is again its one way in. How many did.
   */
  dropProviderAccountPasswords(): Promise<number>;
  /**
   * The removed accounts that signed in through a provider, oldest first: each entry's id, its identity, when it was
   * removed, and by which account (null: the server's access token, or the server).
   */
  removed(): RemovedIdentity[];
  /**
   * Takes the removed entry with this id off the list, so that identity may sign in again (as a new account) or be
   * linked. What the removal ended stays ended. Not-found when no entry has the id.
   */
  unremove(id: string): Promise<RemovedIdentity>;
  /** Makes the first owner, named by subject (GALLEY_OIDC_OWNER), while the install has no owner. Nothing when it has one. */
  nameFirstOwner(issuer: string, subject: string): Promise<Account | null>;
  /** Whether `password` is the password of one of the owners who has one (GALLEY_PASSWORD, at start-up). */
  ownerPasswordIs(password: string): Promise<boolean>;

  /** First run: the owner. Spends the setup code. Without a name or an e-mail the owner is `incomplete`. */
  createOwner(input: { password: string; name?: string; email?: string }): Promise<Account>;
  /** A starting value (GALLEY_OWNER_NAME / GALLEY_OWNER_EMAIL): fills in what the owner is missing. False when nothing was missing or the e-mail is taken. */
  completeOwner(input: { name?: string; email?: string }): Promise<boolean>;

  /** With a custom role, the invitation gives its base as the role, and the custom role while it is there when the invitation is used. */
  invite(byId: string, input: { email: string; role: AccountRole } | { email: string; customRoleId: string }): Promise<{ invitation: Invitation; link: MadeLink }>;
  /** Takes an invitation back; its link stops working. Returns what it was. */
  cancelInvitation(byId: string, invitationId: string): Promise<Invitation>;
  /** Writes down whether a link's e-mail went out. */
  markEmailed(linkId: string, emailed: boolean): Promise<void>;
  /**
   * Changes someone's role or e-mail, or switches them off or on. Switching
   * off ends their sessions and their open links at once; a new e-mail ends
   * their open links (each was made for the old one). A role change, custom
   * or not, ends no session: the next request reads the new role.
   *
   * `customRoleId` gives a custom role, and its base becomes their role;
   * null takes it off (with `role`, that role and no custom role). A `role`
   * on its own is a built-in role and takes any custom role off. Someone who
   * signs in through the identity provider keeps the role it gives: only a
   * custom role with that base. `byId` null: the server's access token,
   * which may only switch an account off.
   */
  change(byId: string | null, accountId: string, input: { role?: AccountRole; customRoleId?: string | null; disabled?: boolean; email?: string }): Promise<{ before: Account; after: Account }>;
  /** Removes someone: their sessions and open links end at once. */
  /**
   * Deletes an account. One that signs in through the identity provider is
   * remembered as removed (a tombstone), so its next sign-in doesn't make it
   * again. `byId` null: the server's access token, only for an account
   * already switched off.
   */
  remove(byId: string | null, accountId: string): Promise<Account>;
  /** Everyone, as the server's access token is shown them: no name, no e-mail; the subject only of an identity at `issuer`. */
  forOperator(issuer: string): OperatorAccount[];
  /** The account whose identity at `issuer` has this subject, as the server's access token is shown it; null: none. */
  byIdentity(issuer: string, subject: string): OperatorAccount | null;
  /**
   * A new-password link for someone. `byId` null: whoever runs the server
   * (`serve --reset-password`), which also switches the account back on.
   * Their older new-password link stops working; their password keeps
   * working until this one is used.
   */
  passwordLink(byId: string | null, accountId: string): Promise<{ account: Account; link: MadeLink }>;
  /** "I forgot my password": a new-password link for an enabled account with this e-mail, or null. */
  forgot(email: string): Promise<{ account: Account; link: MadeLink } | null>;
  /** What a code is for, before anyone types anything. Throws LINK_REFUSED for any code that can't be used. */
  checkLink(code: string): LinkPreview;
  /**
   * Uses a code: an invitation makes the account (a name is needed), a
   * new-password link sets the password and ends that person's other
   * sessions. Either way the link is spent.
   */
  useLink(code: string, input: { password?: string; name?: string }): Promise<{ kind: LinkPreview["kind"]; account: Account }>;

  /** Changes a person's own password. False: `current` isn't their password. Their other sessions end. */
  changePassword(accountId: string, current: string, next: string): Promise<boolean>;
  /**
   * A person's own name, e-mail, language and sidebar. A different e-mail needs their
   * current password, and is theirs to change only as an owner or while their
   * account has none yet; everyone else's is changed by an owner (`change`).
   * A null language or sidebar clears it.
   */
  updateProfile(accountId: string, input: { name?: string; email?: string; password?: string; language?: AppLanguage | null; sidebar?: SidebarPreference | null }): Promise<Account>;
  /** Signs one person out of every browser. */
  signOut(accountId: string): Promise<void>;
  /** Signs everyone out of every browser: the install's own "sign out everywhere", and each person's, so whatever is bound to a person's session (an open event stream) ends too. */
  signOutEveryone(): Promise<void>;
  /** The operator's way back in (`serve --reset-password`): a new-password link for the only owner, or the owner with this e-mail. Null: there is no owner yet. */
  rescue(target?: string | RescueTarget): Promise<{ account: Account; link: MadeLink } | null>;

  /** The custom roles owners made here, in the order they were made. */
  roles(): CustomRole[];
  /** A custom role: a name nobody's role here has, an Editor's or a Contributor's rights, and the screens it shows. */
  createRole(input: { name: string; base: CustomRoleBase; screens: string[] }): Promise<CustomRole>;
  /** A custom role's name or screens. Its base never changes, so nobody's role, session or invitation does. */
  changeRole(roleId: string, input: { name?: string; screens?: string[] }): Promise<{ before: CustomRole; after: CustomRole }>;
  /** Deletes a custom role and takes it off everyone and every open invitation in the same write. They keep its base as their role, and their sessions. */
  removeRole(roleId: string): Promise<{ role: CustomRole; people: number }>;
}

export interface PeopleOptions {
  /** The clock, in ms (tests move it to see links run out). */
  now?: () => number;
  /**
   * An identity provider is set up: an account that signs in through it gets
   * no password by any link, so taking it away at the provider takes its
   * access away. (Without one — the provider taken away — such an account
   * can be given a password, as any other.)
   */
  providerConfigured?: boolean;
  /** GALLEY_OIDC_ONLY: passwords are off. No password is checked, set or invited; the one way in besides the provider is a `serve --reset-password` link. */
  passwordsOff?: boolean;
}

/** Said for anything passwords are needed for while they are off (GALLEY_OIDC_ONLY). */
export const PASSWORDS_OFF = say({ id: "gd8h870e", defaultMessage: "Passwords are off on this editor: people sign in through its identity provider." });

/** Which owner `serve --reset-password` is for: by e-mail, by account id, or by subject at the provider. */
export interface RescueTarget {
  email?: string;
  accountId?: string;
  subject?: string;
}

/** A password link for someone who signs in through the identity provider, while one is set up. */
export const NO_PASSWORD_FOR_PROVIDER_ACCOUNT = say({ id: "jzbkqsl6", defaultMessage: "This person signs in through the identity provider: a password would give them a way in that the provider can't take away." });

/** An account as the server's access token is shown it: no name, no e-mail. */
function operatorAccount(stored: StoredAccount, issuer: string): OperatorAccount {
  return { id: stored.id, role: stored.role, disabled: stored.disabled, subject: stored.identity?.issuer === issuer ? stored.identity.subject : null };
}

export function publicAccount(stored: StoredAccount): Account {
  return {
    id: stored.id,
    name: stored.name,
    email: stored.email,
    role: stored.role,
    createdAt: stored.createdAt,
    lastSeenAt: stored.lastSeenAt,
    disabled: stored.disabled,
    ...(stored.incomplete ? { incomplete: true } : {}),
  };
}

/** An account as People and the person themselves see it: with the custom role they hold (`customRoleOf`), and no other. */
function heldAccount(stored: StoredAccount, roles: readonly CustomRole[]): Account {
  const held = customRoleOf(stored, roles);

  return held ? { ...publicAccount(stored), customRoleId: held.id } : publicAccount(stored);
}

function publicInvitation(link: StoredLink, roles: readonly CustomRole[]): Invitation {
  const held = customRoleOf(link, roles);

  return { id: link.id, email: link.email, role: link.role ?? "contributor", ...(held ? { customRoleId: held.id } : {}), invitedBy: link.createdByName, createdAt: link.createdAt, expiresAt: link.expiresAt, emailed: link.emailed };
}

/** An e-mail address as it is kept and compared: trimmed and lower-case. Throws a plain refusal for one that can't be an address. */
export function normalizeEmail(raw: unknown): string {
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";

  if (!email) throw new GalleyError("invalid", say({ id: "o5q88hou", defaultMessage: "Add an e-mail address." }));
  if (email.length > EMAIL_LIMIT || !EMAIL.test(email)) throw new GalleyError("invalid", say({ id: "fjjtbza9", defaultMessage: "That doesn't look like an e-mail address. Check it and try again." }));
  return email;
}

/**
 * A person's name as it is kept: single spaces, no line breaks or angle
 * brackets (it ends up in e-mails and in the repository's history), and
 * nothing in it that a reader can't see (names.ts).
 */
export function cleanName(raw: unknown): string {
  // i18n: Said when a person's name is too long. {max} is the most characters a name may have.
  const tooLong = () => new GalleyError("invalid", say({ id: "qi2ex3yi", defaultMessage: "Keep the name under {max, plural, one {# character} other {# characters}}." }, { max: NAME_LIMIT }));

  // Far past the limit already: refused before any of it is read through.
  if (typeof raw === "string" && raw.length > NAME_LIMIT * 16) throw tooLong();
  const name = typeof raw === "string" ? tidyName(raw) : "";

  if (!name) throw new GalleyError("invalid", say({ id: "p45uhm2h", defaultMessage: "Add a name. It's what this editor shows, and what your publishes carry." }));
  if ([...name].length > NAME_LIMIT) throw tooLong();
  if (/[<>]/.test(name)) throw new GalleyError("invalid", say({ id: "l91yzgl5", defaultMessage: "A name can't contain '<' or >." }));
  return name;
}

/** Said when a name would read as another person's here. */
function nameTaken(name: string): GalleyError {
  return new GalleyError("conflict", say({ id: "oyk72ods", defaultMessage: "Someone here is already called “{name}”. Add something that tells the two apart, such as a middle initial." }, { name }));
}

/** Whether someone else here has a name a reader would take for this one (names.ts `nameKey`). */
function sharesName(state: InstallStateFile, name: string, exceptId: string | null): boolean {
  const key = nameKey(name);

  return key !== "" && state.accounts.some((account) => account.id !== exceptId && account.name !== "" && nameKey(account.name) === key);
}

/** A subject as the provider sends it: 1 to 255 printable ASCII characters. */
function validSubjectText(subject: unknown): subject is string {
  return typeof subject === "string" && /^[\x20-\x7e]{1,255}$/.test(subject);
}

/** Never starting with "-": an id is typed on the command line (`galley accounts link <account id>`), where it would read as an option. */
function newId(): string {
  for (;;) {
    const id = randomBytes(9).toString("base64url");

    if (!id.startsWith("-")) return id;
  }
}

function sameHex(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");

  return left.length === 32 && right.length === 32 && timingSafeEqual(left, right);
}

/** The open link a code belongs to. Every link is compared, in constant time, so how long this takes says nothing about a near miss. */
function linkFor(state: InstallStateFile, code: unknown, now: number): StoredLink | null {
  if (typeof code !== "string" || !CODE.test(code)) return null;
  const sha = sha256Hex(code);
  let found: StoredLink | null = null;

  for (const link of state.links) if (sameHex(link.codeSha256, sha) && !found) found = link;
  if (!found || Date.parse(found.expiresAt) <= now) return null;
  if (found.kind === "password") {
    const account = state.accounts.find((candidate) => candidate.id === found!.accountId);

    if (!account || account.disabled) return null;
  }
  return found;
}

function notHere(): GalleyError {
  return new GalleyError("not-found", say({ id: "dfs0uovj", defaultMessage: "That person isn't on this editor any more. Reload the list." }));
}

function customRoleIn(state: InstallStateFile, id: string): CustomRole {
  const role = ID.test(id) ? state.customRoles.find((candidate) => candidate.id === id) : undefined;

  if (!role) throw new GalleyError("not-found", CUSTOM_ROLE_GONE);
  return role;
}

/** A custom role's name as kept: tidied as a person's is (names.ts), 1 to CUSTOM_ROLE_LIMITS.name characters. */
function cleanRoleName(raw: unknown): string {
  // i18n: Said when a custom role's name is too long (People › Roles). {max} is the most characters it may have.
  const tooLong = () => new GalleyError("invalid", say({ id: "ibiilzb4", defaultMessage: "Keep the role's name to {max, plural, one {# character} other {# characters}} or fewer." }, { max: CUSTOM_ROLE_LIMITS.name }));

  if (typeof raw === "string" && raw.length > CUSTOM_ROLE_LIMITS.name * 16) throw tooLong();
  if (typeof raw === "string" && UNSAFE_NAME.test(raw)) throw new GalleyError("invalid", say({ id: "ltz8wkqg", defaultMessage: "A role's name can't hold control characters, or ones that change the direction of the text." }));
  const name = typeof raw === "string" ? tidyName(raw.normalize("NFC")) : "";

  if (!name) throw new GalleyError("invalid", say({ id: "iexmj2x4", defaultMessage: "Give the role a name." }));
  if ([...name].length > CUSTOM_ROLE_LIMITS.name) throw tooLong();
  return name;
}

/** Refuses a name a reader would take for a built-in role's, or for another custom role's here (names.ts `lookalikeKey`: any case, width or accent, and look-alike letters). */
function checkRoleNameFree(roles: readonly CustomRole[], name: string, exceptId: string | null): void {
  const key = lookalikeKey(name);
  const builtIn = ACCOUNT_ROLES.find((role) => lookalikeKey(ROLE_NAMES[role]) === key);

  // i18n: Said when a new custom role is named like a built-in one. Owner, Editor and Contributor are the built-in roles; write each as the app names that role.
  if (builtIn) throw new GalleyError("conflict", say({ id: "ry70shy8", defaultMessage: "{role, select, owner {Owner is a built-in role. Give the custom role another name.} editor {Editor is a built-in role. Give the custom role another name.} other {Contributor is a built-in role. Give the custom role another name.}}" }, { role: builtIn }));
  const taken = roles.find((role) => role.id !== exceptId && lookalikeKey(role.name) === key);

  if (taken) throw new GalleyError("conflict", say({ id: "w35jr937", defaultMessage: "There's a role called “{name}” here already. Give this one another name." }, { name: taken.name }));
}

/** The screens a custom role shows, each once, by the app's screen ids (checked by shape: the app keeps the list). */
function roleScreens(raw: readonly string[]): string[] {
  if (!raw.every((id) => typeof id === "string" && SCREEN_ID.test(id))) throw new GalleyError("invalid", say({ id: "oedq55xh", defaultMessage: "Name each screen by its id, such as “media” or “forms”." }));
  const screens = [...new Set(raw)];

  // i18n: Said when a custom role lists too many screens (People › Roles). {max} is the most screens a role may show.
  if (screens.length > CUSTOM_ROLE_LIMITS.screens) throw new GalleyError("invalid", say({ id: "k7bkbcix", defaultMessage: "A role shows at most {max, plural, one {# screen} other {# screens}}." }, { max: CUSTOM_ROLE_LIMITS.screens }));
  return screens;
}

export function createPeople(store: InstallStore, options: PeopleOptions = {}): PeopleService {
  const now = options.now ?? Date.now;
  let standIn: Promise<string> | null = null;
  /** A hash nobody's password matches, checked when there's no such account, so an unknown e-mail costs as long as a wrong password. */
  const standInHash = () => (standIn ??= hashPassword(randomBytes(24).toString("base64url")));

  const iso = (ms: number) => new Date(ms).toISOString();
  const accountOf = (state: InstallStateFile, id: string): StoredAccount | undefined => (ID.test(id) ? state.accounts.find((account) => account.id === id) : undefined);
  const prune = (draft: InstallStateFile) => {
    const at = now();

    draft.links = draft.links.filter((link) => Date.parse(link.expiresAt) > at);
  };
  /** A moment after now and after every earlier sign-out of this person: cookies issued up to it stop counting. */
  const endSessions = (account: StoredAccount) => {
    account.sessionsValidAfter = Math.max(now(), account.sessionsValidAfter + 1);
  };
  const dropPasswordLinks = (draft: InstallStateFile, accountId: string) => {
    draft.links = draft.links.filter((link) => !(link.kind === "password" && link.accountId === accountId));
  };
  const enabledOwners = (state: InstallStateFile, except?: string) => state.accounts.filter((account) => account.role === "owner" && !account.disabled && account.id !== except).length;
  const mintLink = (input: Omit<StoredLink, "id" | "codeSha256" | "createdAt" | "expiresAt" | "emailed">, lifetimeMs: number): { stored: StoredLink; made: MadeLink } => {
    const code = randomBytes(32).toString("base64url");
    const at = now();
    const stored: StoredLink = { ...input, id: newId(), codeSha256: sha256Hex(code), createdAt: iso(at), expiresAt: iso(at + lifetimeMs), emailed: false };

    return { stored, made: { id: stored.id, code, expiresAt: stored.expiresAt } };
  };
  /** `server`: made by `serve --reset-password`, and marked so; "forgot my password" links are not. */
  const passwordLinkFor = (draft: InstallStateFile, target: StoredAccount, by: StoredAccount | null, server = false) => {
    dropPasswordLinks(draft, target.id);
    const { stored, made } = mintLink(
      { kind: "password", email: target.email, role: null, accountId: target.id, createdBy: by?.id ?? null, ...(server ? { madeBy: "server" as const } : {}), createdByName: by?.name ?? "" },
      PASSWORD_LINK_MINUTES * 60_000
    );

    draft.links.push(stored);
    return made;
  };
  /** A new-password link for `accountId`, made by `byId` (null: nobody in the app); `server` marks it as `serve --reset-password`'s. */
  const makePasswordLink = async (byId: string | null, accountId: string, server: boolean) => {
    let result: { account: Account; link: MadeLink } | null = null;

    await store.update((draft) => {
      prune(draft);
      const target = accountOf(draft, accountId);
      const by = byId === null ? null : accountOf(draft, byId);

      if (!target) throw notHere();
      if (byId !== null && !by) throw notHere();
      // The server's own link (`serve --reset-password`) is the one way in besides the provider, and is marked so; nobody else's.
      if (!server && options.passwordsOff) throw new GalleyError("forbidden", say({ id: "s571s0ry", defaultMessage: "{passwordsOff} A new-password link can't be made." }, { passwordsOff: PASSWORDS_OFF }));
      if (!server && target.identity && options.providerConfigured) throw new GalleyError("conflict", NO_PASSWORD_FOR_PROVIDER_ACCOUNT);
      if (target.disabled) {
        if (byId !== null) throw new GalleyError("conflict", say({ id: "dpb73cor", defaultMessage: "This account is switched off, so it can't sign in. Switch it on first." }));
        target.disabled = false;
      }
      result = { account: publicAccount(target), link: passwordLinkFor(draft, target, by ?? null, server) };
    });
    return result!;
  };

  /**
   * What a link is for, as things stand: an invitation, a new password, or —
   * for the server's own link, where the account signs in through the
   * provider or passwords are off — a sign-in that asks for no password.
   * Null: no way in while passwords are off (only the server's link is).
   */
  const kindOf = (state: InstallStateFile, link: StoredLink): LinkPreview["kind"] | null => {
    if (link.kind === "invitation") return options.passwordsOff ? null : "invitation";
    const account = accountOf(state, link.accountId ?? "");

    if (link.madeBy === "server" && (options.passwordsOff || (account?.identity && options.providerConfigured))) return "sign-in";
    return options.passwordsOff ? null : "password";
  };
  /** The server's link used as a sign-in: spent, and nothing else changed (the owner was switched back on when it was made). */
  const signInByLink = async (code: string): Promise<{ kind: LinkPreview["kind"]; account: Account }> => {
    let result: { kind: LinkPreview["kind"]; account: Account } | null = null;

    await store.update((draft) => {
      prune(draft);
      const link = linkFor(draft, code, now());

      if (!link || kindOf(draft, link) !== "sign-in") throw new GalleyError("not-found", LINK_REFUSED);
      draft.links = draft.links.filter((candidate) => candidate !== link);
      result = { kind: "sign-in", account: publicAccount(accountOf(draft, link.accountId ?? "")!) };
    });
    return result!;
  };

  const people: PeopleService = {
    list() {
      const state = store.read();
      const at = now();

      return {
        // Owners see how each signs in: the subject at the provider, for those who sign in through it.
        accounts: state.accounts.map((account) => ({ ...heldAccount(account, state.customRoles), ...(account.identity ? { subject: account.identity.subject } : {}) })),
        invitations: state.links
          .filter((link) => link.kind === "invitation" && Date.parse(link.expiresAt) > at)
          .map((link) => publicInvitation(link, state.customRoles))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        roles: state.customRoles,
      };
    },

    get(id) {
      const account = ID.test(id) ? store.account(id) : null;

      return account ? publicAccount(account) : null;
    },

    session(id) {
      const stored = ID.test(id) ? store.account(id) : null;

      if (!stored) return null;
      const customRole = customRoleOf(stored, store.customRoles());

      return {
        ...publicAccount(stored),
        ...(customRole ? { customRoleId: customRole.id, customRole } : {}),
        access: [...ROLE_ACCESS[stored.role]],
        // Whether they sign in through the provider is theirs to know (no password to change, a name the only thing to add); never which subject.
        ...(stored.identity ? { viaProvider: true as const } : {}),
        language: stored.language ?? null,
        sidebar: stored.sidebar ?? null,
      };
    },

    signInWith() {
      if (options.passwordsOff) return "provider";
      const withPasswords = store.read().accounts.filter((account) => !account.disabled && signsInWithPassword(account));

      return withPasswords.length > 0 && withPasswords.every((account) => account.email === "") ? "password" : "email";
    },

    async verify(email, password) {
      const state = store.read();
      let account: StoredAccount | undefined;

      if (email === null) account = state.accounts.find((candidate) => candidate.email === "" && signsInWithPassword(candidate));
      else {
        const wanted = typeof email === "string" ? email.trim().toLowerCase() : "";

        account = wanted ? state.accounts.find((candidate) => candidate.email === wanted) : undefined;
      }
      // While a provider is set up, an account linked to it signs in only through it: a password it was given while none was
      // set up is no way in, or removing the person at the provider would leave them one. The stand-in hash is checked then too.
      const usable = account && (options.providerConfigured ? signsInWithPassword(account) : account.passwordHash !== null) ? account.passwordHash : null;
      const matches = await verifyPassword(password, usable ?? (await standInHash()));

      if (!account) return { ok: false, reason: "unknown", account: null };
      if (usable === null) return { ok: false, reason: "no-password", account: publicAccount(account) };
      if (!matches) return { ok: false, reason: "wrong", account: publicAccount(account) };
      if (account.disabled) return { ok: false, reason: "disabled", account: publicAccount(account) };
      return { ok: true, account: publicAccount(account) };
    },

    async signInThroughProvider(input) {
      let result: ProviderSignInResult | null = null;
      let changedOthers = false;

      await store.update((draft) => {
        const at = now();
        const sameIdentity = (identity: { issuer: string; subject: string } | undefined) => identity?.issuer === input.issuer && identity.subject === input.subject;
        const account = draft.accounts.find((candidate) => sameIdentity(candidate.identity));

        if (draft.tombstones.some((one) => sameIdentity(one))) {
          result = { ok: false, reason: "removed", account: account ? publicAccount(account) : null };
          return;
        }
        // A sign-in begun before the provider signed this subject out can't finish after it (both times are the provider's).
        const logoutAt = account ? account.providerLogoutAt : draft.providerLogouts.filter((one) => sameIdentity(one)).reduce<number | undefined>((latest, one) => Math.max(latest ?? 0, one.at), undefined);

        if (logoutAt !== undefined && input.issuedAt <= logoutAt) {
          result = { ok: false, reason: "signed-out", account: account ? publicAccount(account) : null, signedOutAt: logoutAt };
          return;
        }
        if (account?.disabled) {
          result = { ok: false, reason: "switched-off", account: publicAccount(account) };
          return;
        }
        const notes: string[] = [];
        // A name nobody here shares and the editor's own check takes; else the part of the e-mail before the @; else none.
        const nameFrom = (raw: string | null, exceptId: string | null): string => {
          for (const candidate of [raw, input.email?.split("@")[0] ?? null]) {
            if (candidate === null) continue;
            try {
              const name = cleanName(candidate);

              if (!sharesName(draft, name, exceptId)) return name;
              notes.push("its name is taken here, so it was left without one");
              return "";
            } catch {
              notes.push("the name it was sent can't be used here");
            }
          }
          return "";
        };
        // The e-mail: verified at the provider, taken by the editor's own check, and nobody else's here.
        const emailFor = (exceptId: string | null): string => {
          if (input.email === null) return "";
          try {
            const email = normalizeEmail(input.email);

            if (draft.accounts.some((candidate) => candidate.email === email && candidate.id !== exceptId)) {
              notes.push("its e-mail is another account's here, so it has none");
              return "";
            }
            return email;
          } catch {
            notes.push("the e-mail it was sent can't be used here");
            return "";
          }
        };

        if (!account) {
          if (draft.accounts.length >= ACCOUNTS_KEPT) {
            result = { ok: false, reason: "full", account: null };
            return;
          }
          const name = nameFrom(input.name, null);
          const created: StoredAccount = {
            id: newId(),
            name,
            email: emailFor(null),
            role: input.role,
            passwordHash: null,
            passwordChangedAt: iso(at),
            createdAt: iso(at),
            lastSeenAt: iso(at),
            disabled: false,
            incomplete: !name,
            sessionsValidAfter: 0,
            identity: { issuer: input.issuer, subject: input.subject },
          };

          draft.accounts.push(created);
          result = { ok: true, account: publicAccount(created), created: true, notes };
          return;
        }
        // Every sign-in after the first brings the account up to date, by the same rules.
        if (input.name !== null) {
          let name = "";

          try {
            name = cleanName(input.name);
          } catch {
            notes.push("the name it was sent can't be used here, so it kept its own");
          }
          if (name && name !== account.name) {
            if (sharesName(draft, name, account.id)) notes.push("its new name is taken here, so it kept its own");
            else {
              account.name = name;
              changedOthers = true;
            }
          }
        }
        const email = emailFor(account.id);

        if (email !== account.email) {
          // Its open password links went to the old address.
          dropPasswordLinks(draft, account.id);
          account.email = email;
        }
        // The provider is authoritative for the role, except where that would leave no owner who can sign in.
        if (input.role !== account.role) {
          if (account.role === "owner" && enabledOwners(draft, account.id) === 0) notes.push(`the provider says ${input.role}, but it is the last owner here, so it stays an owner`);
          else {
            notes.push(`its role is now ${input.role}, as the provider says`);
            account.role = input.role;
            delete account.customRoleId;
            changedOthers = true;
          }
        }
        account.incomplete = !account.name;
        account.lastSeenAt = iso(at);
        result = { ok: true, account: publicAccount(account), created: false, notes };
      });
      // A changed role or name applies to whatever shows it at once.
      if (changedOthers) store.sessionsChanged();
      return result!;
    },

    async providerLogout({ issuer, subject, issuedAt }) {
      let result: { ok: true; account: Account | null } | { ok: false; reason: "full" } = { ok: true, account: null };

      await store.update((draft) => {
        const at = now();
        const same = (one: { issuer: string; subject: string } | undefined) => one?.issuer === issuer && one.subject === subject;
        const account = draft.accounts.find((candidate) => same(candidate.identity));

        // Only those an ID token from before them could still be taken against are kept.
        draft.providerLogouts = draft.providerLogouts.filter((one) => at - one.at < PROVIDER_LOGOUT_KEPT_MS);
        if (account) {
          // Never assigned, only raised: an older logout, or one sent again, takes nothing back.
          account.providerLogoutAt = Math.max(account.providerLogoutAt ?? 0, issuedAt);
          // Sessions made up to a minute after it end too (a provider clock behind ours), never one made after now.
          account.sessionsValidAfter = Math.max(account.sessionsValidAfter, Math.min(issuedAt + 60_000, at));
          result = { ok: true, account: publicAccount(account) };
          return;
        }
        const kept = draft.providerLogouts.find((one) => same(one));

        if (kept) kept.at = Math.max(kept.at, issuedAt);
        else if (draft.providerLogouts.length >= PROVIDER_LOGOUTS_KEPT) result = { ok: false, reason: "full" };
        else draft.providerLogouts.push({ issuer, subject, at: issuedAt });
      });
      if (result.ok && result.account) store.sessionsChanged();
      return result;
    },

    async linkIdentity(accountId, identity, linkOptions = {}) {
      if (!validSubjectText(identity.subject)) throw new GalleyError("invalid", say({ id: "q2jor6js", defaultMessage: "A subject is 1 to 255 printable characters, as the provider sends it in `sub`." }));
      let result: { account: Account; replaced: { issuer: string; subject: string; removed: boolean } | null; keptOwner: boolean } | null = null;

      await store.update((draft) => {
        const target = accountOf(draft, accountId);
        const same = (one: { issuer: string; subject: string } | undefined) => one?.issuer === identity.issuer && one.subject === identity.subject;

        // English: an id is typed only at `galley accounts link`; the app links the signed-in person's own account.
        if (!target) throw new GalleyError("not-found", english("No account here has that id. `galley accounts list` shows them."));
        // Kept by issuer, byte for byte, as a start checks: under another one, the removed under the first would be free.
        const otherOne = otherIssuer(draft, identity.issuer);

        // English: a server started with another issuer refuses to start (install.ts), so only `galley accounts link` reaches this.
        if (otherOne !== undefined) {
          throw new GalleyError(
            "conflict",
            english(`GALLEY_OIDC_ISSUER is “${identity.issuer}”, but this install has accounts, or removed accounts, from another identity provider: “${otherOne}”. Accounts are kept by issuer, byte for byte, so nothing was linked. Set GALLEY_OIDC_ISSUER to exactly “${otherOne}”, as the server is started with, or move them to the new issuer first, with the server stopped: \`${PRODUCT.slug} accounts rekey --from ${otherOne} --to ${identity.issuer}\`.`)
          );
        }
        const other = draft.accounts.find((account) => account !== target && same(account.identity));

        // Refused here for the app's own link (server oidc/routes.ts) as much as for `galley accounts link`: said, not English.
        if (other) {
          const command = `${PRODUCT.slug} accounts unremove <subject>`;

          // i18n: “Subject” is the identity provider's id for a person. {id} is an account's id, {name} the person's name; {command} a command typed on the server.
          if (other.name) throw new GalleyError("conflict", say({ id: "nzit02v5", defaultMessage: "That subject already has its own account here ({id}, {name}). Two accounts are never merged: delete that one first, then take its subject off the list of removed accounts (`{command}`)." }, { id: other.id, name: other.name, command }));
          // i18n: “Subject” is the identity provider's id for a person. {id} is an account's id; {command} a command typed on the server.
          throw new GalleyError("conflict", say({ id: "imoipmgd", defaultMessage: "That subject already has its own account here ({id}). Two accounts are never merged: delete that one first, then take its subject off the list of removed accounts (`{command}`)." }, { id: other.id, command }));
        }
        if (draft.tombstones.some((removed) => same(removed))) {
          // i18n: “Subject” is the identity provider's id for a person; “this editor” is this app. {command} is a command typed on the server.
          throw new GalleyError("conflict", say({ id: "wavst1k2", defaultMessage: "That subject is on this editor's list of removed accounts, so it can't be linked. Take it off the list first, on the server with the server stopped: `{command}`." }, { command: `${PRODUCT.slug} accounts unremove <subject>` }));
        }
        // Only `galley accounts link` reaches this: the app refuses to start a link for an account that has one (server oidc/routes.ts).
        if (target.identity && !linkOptions.replace) {
          throw new GalleyError("conflict", english(`That account signs in through the provider already (subject ${target.identity.subject}). To bind another subject in its place, add --replace.`));
        }
        const replaced = target.identity && !same(target.identity) ? { ...target.identity } : null;
        // The subject put right is remembered as removed, as when a recovery session takes the provider off: it can't sign in
        // again (as a new account) or be linked until it is let back. A link under another issuer than the accounts hold is
        // refused above; the issuer is checked again so that a removal is never written under one the server won't start with.
        const rememberReplaced = replaced !== null && replaced.issuer === identity.issuer && !draft.tombstones.some((removed) => removed.issuer === replaced.issuer && removed.subject === replaced.subject);

        if (rememberReplaced && draft.tombstones.length >= TOMBSTONES_KEPT) throw new GalleyError("conflict", REMOVED_LIST_FULL_FOR_TAKE_OFF);
        // A logout from the provider for this subject, kept while it had no account here: the account carries it from now on,
        // and a sign-in from before it can't be what links it.
        const logoutAt = draft.providerLogouts.filter((one) => same(one)).reduce<number | undefined>((latest, one) => Math.max(latest ?? 0, one.at), target.providerLogoutAt);

        if (linkOptions.issuedAt !== undefined && logoutAt !== undefined && linkOptions.issuedAt <= logoutAt) {
          throw new GalleyError("conflict", say({ id: "jyhovpdu", defaultMessage: "The identity provider signed that person out after the sign-in this link came from, so nothing was connected. Start again." }));
        }
        if (logoutAt !== undefined) target.providerLogoutAt = logoutAt;
        // The provider's role, as at a sign-in: but never leaving no owner who can sign in.
        let keptOwner = false;

        if (linkOptions.role !== undefined && linkOptions.role !== target.role) {
          if (target.role === "owner" && !target.disabled && enabledOwners(draft, target.id) === 0) keptOwner = true;
          else {
            target.role = linkOptions.role;
            delete target.customRoleId;
          }
        }
        // Removed by whoever runs the server, as a deletion with the server's access token is.
        if (rememberReplaced) draft.tombstones.push({ id: newId(), issuer: replaced.issuer, subject: replaced.subject, removedAt: iso(now()), removedBy: null });
        target.identity = { issuer: identity.issuer, subject: identity.subject };
        // From now on the provider is its one way in: no password, no link to choose one, no session from before.
        target.passwordHash = null;
        dropPasswordLinks(draft, target.id);
        endSessions(target);
        target.incomplete = !target.name;
        result = { account: publicAccount(target), replaced: replaced && { ...replaced, removed: replaced.issuer === identity.issuer }, keptOwner };
      });
      store.sessionsChanged();
      return result!;
    },

    async passwordIs(accountId, password) {
      const account = accountOf(store.read(), accountId);
      const matches = await verifyPassword(password, account?.passwordHash ?? (await standInHash()));

      return Boolean(account && account.passwordHash !== null && matches);
    },

    async removeIdentity(accountId, newPassword) {
      if (options.passwordsOff) throw new GalleyError("forbidden", say({ id: "tlpkps2q", defaultMessage: "{passwordsOff} Signing in through it is the one way in here." }, { passwordsOff: PASSWORDS_OFF }));
      const problem = passwordProblem(newPassword);

      if (problem) throw new GalleyError("invalid", problem);
      const hash = await hashPassword(newPassword);
      let result: { account: Account; removed: { issuer: string; subject: string } } | null = null;

      await store.update((draft) => {
        const target = accountOf(draft, accountId);

        if (!target) throw notHere();
        if (!target.identity) throw new GalleyError("conflict", say({ id: "wohjjrtj", defaultMessage: "This account doesn't sign in through the identity provider." }));
        const removed = { ...target.identity };

        // The subject it was wrongly linked to is remembered as removed: it can't come back as an account of its own until an owner lets it.
        if (!draft.tombstones.some((one) => one.issuer === removed.issuer && one.subject === removed.subject)) {
          if (draft.tombstones.length >= TOMBSTONES_KEPT) throw new GalleyError("conflict", REMOVED_LIST_FULL_FOR_TAKE_OFF);
          draft.tombstones.push({ id: newId(), issuer: removed.issuer, subject: removed.subject, removedAt: iso(now()), removedBy: target.id });
        }
        delete target.identity;
        delete target.providerLogoutAt;
        target.passwordHash = hash;
        target.passwordChangedAt = iso(now());
        dropPasswordLinks(draft, target.id);
        endSessions(target);
        target.incomplete = !target.name || !target.email;
        result = { account: publicAccount(target), removed };
      });
      store.sessionsChanged();
      return result!;
    },

    async dropProviderAccountPasswords() {
      let dropped = 0;

      if (!options.providerConfigured) return 0;
      if (!store.read().accounts.some((account) => account.identity && account.passwordHash !== null)) return 0;
      await store.update((draft) => {
        dropped = 0;
        for (const account of draft.accounts) {
          if (!account.identity || account.passwordHash === null) continue;
          account.passwordHash = null;
          dropPasswordLinks(draft, account.id);
          endSessions(account);
          dropped += 1;
        }
      });
      if (dropped > 0) store.sessionsChanged();
      return dropped;
    },

    async rekeyIssuer(from, to) {
      let moved = { accounts: 0, removed: 0 };

      await store.update((draft) => {
        if (from === to) throw new GalleyError("invalid", english("--from and --to are the same issuer: nothing to move."));
        const under = (issuer: string) => new Set([...draft.accounts.flatMap((account) => (account.identity?.issuer === issuer ? [account.identity.subject] : [])), ...draft.tombstones.flatMap((removed) => (removed.issuer === issuer ? [removed.subject] : []))]);
        const there = under(to);
        const clashes = [...under(from)].filter((subject) => there.has(subject));

        if (clashes.length > 0) {
          throw new GalleyError("conflict", english(`${clashes.length === 1 ? "One subject is" : `${clashes.length} subjects are`} already under ${to} as well as under ${from}, so nothing was moved: two accounts are never merged. Delete whichever account shouldn't stay, or take a removed one off the list (\`${PRODUCT.slug} accounts unremove <subject>\`, under its issuer), then run this again.`));
        }
        for (const account of draft.accounts) {
          if (account.identity?.issuer !== from) continue;
          account.identity = { issuer: to, subject: account.identity.subject };
          moved.accounts += 1;
        }
        for (const removed of draft.tombstones) {
          if (removed.issuer !== from) continue;
          removed.issuer = to;
          moved.removed += 1;
        }
        for (const logout of draft.providerLogouts) if (logout.issuer === from) logout.issuer = to;
      });
      return moved;
    },

    removed() {
      return store.read().tombstones.map(removedIdentity);
    },

    async unremove(id) {
      let found: RemovedIdentity | null = null;

      await store.update((draft) => {
        const at = draft.tombstones.findIndex((removed) => removed.id === id);

        // i18n: {command} is a command typed on the server.
        if (at < 0) throw new GalleyError("not-found", say({ id: "a5pw7vm0", defaultMessage: "No removed account has that id. `{command}` lists them." }, { command: `${PRODUCT.slug} accounts removed` }));
        found = removedIdentity(draft.tombstones.splice(at, 1)[0]!);
      });
      return found!;
    },

    async nameFirstOwner(issuer, subject) {
      let made: Account | null = null;

      await store.update((draft) => {
        if (hasOwner(draft)) return;
        const at = iso(now());
        const owner: StoredAccount = {
          id: newId(),
          name: "",
          email: "",
          role: "owner",
          passwordHash: null,
          passwordChangedAt: at,
          createdAt: at,
          lastSeenAt: null,
          disabled: false,
          incomplete: true,
          sessionsValidAfter: 0,
          identity: { issuer, subject },
        };

        draft.accounts.push(owner);
        spendSetupCode(draft);
        made = publicAccount(owner);
      });
      return made;
    },

    async noteSignIn(id) {
      await store.update((draft) => {
        const account = accountOf(draft, id);

        if (account) account.lastSeenAt = iso(now());
      });
    },

    async ownerPasswordIs(password) {
      for (const owner of store.read().accounts.filter((account) => account.role === "owner")) {
        if (owner.passwordHash !== null && (await verifyPassword(password, owner.passwordHash))) return true;
      }
      return false;
    },

    async createOwner(input) {
      const problem = passwordProblem(input.password);

      if (problem) throw new GalleyError("invalid", problem);
      const name = typeof input.name === "string" && input.name.trim() ? cleanName(input.name) : "";
      const email = typeof input.email === "string" && input.email.trim() ? normalizeEmail(input.email) : "";
      const hash = await hashPassword(input.password);
      let created: StoredAccount | null = null;

      await store.update((draft) => {
        if (hasOwner(draft)) throw new GalleyError("conflict", say({ id: "f86od5t2", defaultMessage: "This editor has an owner already. Sign in instead." }));
        if (email && draft.accounts.some((account) => account.email === email)) throw new GalleyError("conflict", say({ id: "dpzh10vk", defaultMessage: "Someone with that e-mail already has an account here." }));
        if (name && sharesName(draft, name, null)) throw nameTaken(name);
        const at = iso(now());

        created = { id: newId(), name, email, role: "owner", passwordHash: hash, passwordChangedAt: at, createdAt: at, lastSeenAt: null, disabled: false, incomplete: !name || !email, sessionsValidAfter: 0 };
        draft.accounts.push(created);
        // The setup link works once: its code is remembered as used, so it can never be armed again.
        spendSetupCode(draft);
      });
      return publicAccount(created!);
    },

    async completeOwner(input) {
      const name = typeof input.name === "string" && input.name.trim() ? cleanName(input.name) : "";
      const email = typeof input.email === "string" && input.email.trim() ? normalizeEmail(input.email) : "";
      let changed = false;

      await store.update((draft) => {
        // Never an owner who signs in through the provider: their name and e-mail come from it.
        const owner = draft.accounts.find((account) => account.role === "owner" && account.incomplete && account.identity === undefined);

        if (!owner) return;
        // Like an e-mail that is taken: a name someone else here has is left for the owner to choose in the app.
        if (!owner.name && name && !sharesName(draft, name, owner.id)) {
          owner.name = name;
          changed = true;
        }
        if (!owner.email && email && !draft.accounts.some((account) => account.email === email)) {
          owner.email = email;
          changed = true;
        }
        owner.incomplete = !owner.name || !owner.email;
      });
      return changed;
    },

    async invite(byId, input) {
      if (options.passwordsOff) throw new GalleyError("forbidden", say({ id: "cie0rwl5", defaultMessage: "{passwordsOff} Nobody is invited with a link: whoever may sign in there comes in." }, { passwordsOff: PASSWORDS_OFF }));
      const email = normalizeEmail(input.email);

      if ("role" in input && !ACCOUNT_ROLES.includes(input.role)) throw new GalleyError("invalid", say({ id: "h6r50je4", defaultMessage: "Choose a role: Owner, Editor or Contributor." }));
      let result: { invitation: Invitation; link: MadeLink } | null = null;

      await store.update((draft) => {
        prune(draft);
        const by = accountOf(draft, byId);

        if (!by) throw notHere();
        // The invitation says who sent it.
        if (!by.name || !by.email) throw new GalleyError("conflict", say({ id: "dcv6nk6a", defaultMessage: "Add your name and e-mail to your account first: an invitation says who sent it." }));
        if (draft.accounts.some((account) => account.email === email)) throw new GalleyError("conflict", say({ id: "dpzh10vk", defaultMessage: "Someone with that e-mail already has an account here." }));
        if (draft.links.some((link) => link.kind === "invitation" && link.email === email)) {
          throw new GalleyError("conflict", say({ id: "mzw2cnal", defaultMessage: "That e-mail has an open invitation already. Take it back first to make a new one." }));
        }
        let given: Pick<StoredLink, "role" | "customRoleId">;

        if ("role" in input) given = { role: input.role };
        else {
          const custom = customRoleIn(draft, input.customRoleId);

          given = { role: custom.base, customRoleId: custom.id };
        }
        const { stored, made } = mintLink({ kind: "invitation", email, ...given, accountId: null, createdBy: by.id, createdByName: by.name }, INVITATION_DAYS * 24 * 60 * 60_000);

        draft.links.push(stored);
        result = { invitation: publicInvitation(stored, draft.customRoles), link: made };
      });
      return result!;
    },

    async cancelInvitation(_byId, invitationId) {
      let removed: Invitation | null = null;

      await store.update((draft) => {
        prune(draft);
        const link = ID.test(invitationId) ? draft.links.find((candidate) => candidate.kind === "invitation" && candidate.id === invitationId) : undefined;

        if (!link) throw new GalleyError("not-found", say({ id: "m22vt1pk", defaultMessage: "That invitation isn't open any more: it was used, taken back or it ran out." }));
        draft.links = draft.links.filter((candidate) => candidate !== link);
        removed = publicInvitation(link, draft.customRoles);
      });
      return removed!;
    },

    async markEmailed(linkId, emailed) {
      await store.update((draft) => {
        const link = draft.links.find((candidate) => candidate.id === linkId);

        if (link) link.emailed = emailed;
      });
    },

    async change(byId, accountId, input) {
      if (input.role !== undefined && !ACCOUNT_ROLES.includes(input.role)) throw new GalleyError("invalid", say({ id: "h6r50je4", defaultMessage: "Choose a role: Owner, Editor or Contributor." }));
      const email = input.email === undefined ? undefined : normalizeEmail(input.email);
      let before: Account | null = null;
      let after: Account | null = null;
      let ended = false;

      // The token ends access, never grants it: no role, custom or not, no e-mail, never switching someone on.
      if (byId === null && (input.role !== undefined || input.customRoleId !== undefined || input.email !== undefined || input.disabled !== true)) throw new GalleyError("forbidden", TOKEN_ONLY_SWITCHES_OFF);
      await store.update((draft) => {
        const target = accountOf(draft, accountId);

        if (!target) throw notHere();
        if (target.id === byId) throw new GalleyError("conflict", ASK_ANOTHER_OWNER);
        before = heldAccount(target, draft.customRoles);
        const custom = typeof input.customRoleId === "string" ? customRoleIn(draft, input.customRoleId) : null;

        if (custom && input.role !== undefined && input.role !== custom.base) throw new GalleyError("invalid", say({ id: "nls7v4ld", defaultMessage: "Give a role or a custom role, not both. A custom role gives the role it is based on." }));
        // The provider says what their role is at every sign-in: a custom role may narrow what they see, never change it.
        if (custom && custom.base !== target.role && target.identity && options.providerConfigured) throw new GalleyError("conflict", PROVIDER_GIVES_ROLE);
        const role = custom?.base ?? input.role ?? target.role;
        // Kept only when neither a role nor a custom role was given: any other choice replaces it.
        const customRoleId = custom?.id ?? (input.role === undefined && input.customRoleId === undefined ? target.customRoleId : undefined);
        const disabled = input.disabled ?? target.disabled;

        if (target.role === "owner" && !target.disabled && (role !== "owner" || disabled) && enabledOwners(draft, target.id) === 0) {
          throw new GalleyError("conflict", LAST_OWNER);
        }
        if (email !== undefined && email !== target.email) {
          if (draft.accounts.some((account) => account.email === email && account.id !== target.id)) throw new GalleyError("conflict", say({ id: "dpzh10vk", defaultMessage: "Someone with that e-mail already has an account here." }));
          // A link made for the old e-mail would still reach whoever reads that inbox.
          dropPasswordLinks(draft, target.id);
          target.email = email;
          target.incomplete = !target.name || !target.email;
        }
        if (disabled && !target.disabled) {
          endSessions(target);
          dropPasswordLinks(draft, target.id);
          ended = true;
        }
        target.role = role;
        if (customRoleId === undefined) delete target.customRoleId;
        else target.customRoleId = customRoleId;
        target.disabled = disabled;
        after = heldAccount(target, draft.customRoles);
      });
      if (ended) store.sessionsChanged();
      return { before: before!, after: after! };
    },

    async remove(byId, accountId) {
      let removed: Account | null = null;

      await store.update((draft) => {
        const target = accountOf(draft, accountId);

        if (!target) throw notHere();
        if (target.id === byId) throw new GalleyError("conflict", ASK_ANOTHER_OWNER);
        if (byId === null && !target.disabled) throw new GalleyError("conflict", TOKEN_DELETES_ONLY_SWITCHED_OFF);
        if (target.role === "owner" && !target.disabled && enabledOwners(draft, target.id) === 0) throw new GalleyError("conflict", LAST_OWNER);
        const identity = target.identity;

        // Remembered as removed, so that subject's next sign-in at the provider is refused instead of making the account again.
        if (identity && !draft.tombstones.some((one) => one.issuer === identity.issuer && one.subject === identity.subject)) {
          if (draft.tombstones.length >= TOMBSTONES_KEPT) throw new GalleyError("conflict", REMOVED_LIST_FULL);
          draft.tombstones.push({ id: newId(), issuer: identity.issuer, subject: identity.subject, removedAt: iso(now()), removedBy: byId });
        }
        dropPasswordLinks(draft, target.id);
        draft.accounts = draft.accounts.filter((account) => account !== target);
        removed = publicAccount(target);
      });
      store.sessionsChanged();
      return removed!;
    },

    forOperator(issuer) {
      return store.read().accounts.map((account) => operatorAccount(account, issuer));
    },

    byIdentity(issuer, subject) {
      const found = store.read().accounts.find((account) => account.identity?.issuer === issuer && account.identity.subject === subject);

      return found ? operatorAccount(found, issuer) : null;
    },

    passwordLink(byId, accountId) {
      return makePasswordLink(byId, accountId, false);
    },

    async forgot(raw) {
      let email: string;

      try {
        email = normalizeEmail(raw);
      } catch {
        return null;
      }
      let result: { account: Account; link: MadeLink } | null = null;

      await store.update((draft) => {
        prune(draft);
        // Nothing for someone who signs in through the provider, or with passwords off: the same answer as for an e-mail nobody has.
        const target = options.passwordsOff ? undefined : draft.accounts.find((account) => account.email === email && !account.disabled && !(account.identity && options.providerConfigured));

        if (target) result = { account: publicAccount(target), link: passwordLinkFor(draft, target, null) };
      });
      return result;
    },

    checkLink(code) {
      const state = store.read();
      const link = linkFor(state, code, now());

      if (!link) throw new GalleyError("not-found", LINK_REFUSED);
      const kind = kindOf(state, link);

      // With passwords off, only the server's own link is a way in (the rest were dropped at start).
      if (kind === null) throw new GalleyError("not-found", LINK_REFUSED);
      if (kind === "invitation") return { kind: "invitation", email: link.email, role: link.role ?? "contributor", invitedBy: link.createdByName, expiresAt: link.expiresAt };
      return { kind, email: accountOf(state, link.accountId ?? "")?.email ?? link.email, expiresAt: link.expiresAt };
    },

    async useLink(code, input) {
      const found = linkFor(store.read(), code, now());

      if (!found) throw new GalleyError("not-found", LINK_REFUSED);
      const forProvider = (state: InstallStateFile, link: StoredLink) => link.kind === "password" && link.madeBy !== "server" && Boolean(options.providerConfigured && accountOf(state, link.accountId ?? "")?.identity);
      const kind = kindOf(store.read(), found);

      if (kind === null) throw new GalleyError("not-found", LINK_REFUSED);
      // Whoever made it: someone who signs in through the provider gets no password while one is set up.
      if (forProvider(store.read(), found)) throw new GalleyError("conflict", NO_PASSWORD_FOR_PROVIDER_ACCOUNT);
      // The server's link for them signs them in and changes nothing else: no password is asked for, or set.
      if (kind === "sign-in") return signInByLink(code);
      const name = found.kind === "invitation" ? cleanName(input.name) : null;
      const problem = passwordProblem(input.password);

      if (problem) throw new GalleyError("invalid", problem);
      const hash = await hashPassword(input.password!);
      let result: { kind: LinkPreview["kind"]; account: Account } | null = null;

      await store.update((draft) => {
        prune(draft);
        // Looked up again: it may have been used or taken back while the password was being hashed.
        const link = linkFor(draft, code, now());

        if (!link) throw new GalleyError("not-found", LINK_REFUSED);
        // A name someone here already has is not refused at the door: whoever holds a link would learn from it who is here.
        // They are let in without a name and choose one as a member, where a name that is taken is said to be.
        const nameless = link.kind === "invitation" && sharesName(draft, name!, null);

        draft.links = draft.links.filter((candidate) => candidate !== link);
        const at = iso(now());

        if (link.kind === "invitation") {
          if (draft.accounts.some((account) => account.email === link.email)) throw new GalleyError("conflict", say({ id: "fi1kgbyj", defaultMessage: "Someone with that e-mail already has an account here. Sign in instead." }));
          // Only while it holds: a pair left behind some other way (an older version, a hand edit) gives the role alone.
          const custom = customRoleOf(link, draft.customRoles);
          const created: StoredAccount = {
            id: newId(),
            name: nameless ? "" : name!,
            email: link.email,
            role: link.role ?? "contributor",
            ...(custom ? { customRoleId: custom.id } : {}),
            passwordHash: hash,
            passwordChangedAt: at,
            createdAt: at,
            lastSeenAt: null,
            disabled: false,
            incomplete: nameless,
            sessionsValidAfter: 0,
          };

          draft.accounts.push(created);
          result = { kind: "invitation", account: heldAccount(created, draft.customRoles) };
          return;
        }
        const currentKind = kindOf(draft, link);

        if (currentKind === null) throw new GalleyError("not-found", LINK_REFUSED);
        if (forProvider(draft, link) || currentKind !== link.kind) throw new GalleyError("conflict", NO_PASSWORD_FOR_PROVIDER_ACCOUNT);
        const account = accountOf(draft, link.accountId ?? "")!;

        account.passwordHash = hash;
        account.passwordChangedAt = at;
        endSessions(account);
        dropPasswordLinks(draft, account.id);
        result = { kind: "password", account: publicAccount(account) };
      });
      // A refusal inside the update still spent nothing: the store keeps the state from before a change that threw.
      if (result!.kind === "password") store.sessionsChanged();
      return result!;
    },

    async changePassword(accountId, current, next) {
      const account = accountOf(store.read(), accountId);

      if (!account) throw notHere();
      if (account.passwordHash === null) throw new GalleyError("invalid", NO_PASSWORD_TO_CHANGE);
      if (!(await verifyPassword(current, account.passwordHash))) return false;
      const problem = passwordProblem(next);

      if (problem) throw new GalleyError("invalid", problem);
      const hash = await hashPassword(next);

      await store.update((draft) => {
        const target = accountOf(draft, accountId);

        if (!target) throw notHere();
        // Checked again: it may have lost its password while the new one was being hashed.
        if (target.passwordHash === null) throw new GalleyError("invalid", NO_PASSWORD_TO_CHANGE);
        target.passwordHash = hash;
        target.passwordChangedAt = iso(now());
        endSessions(target);
        dropPasswordLinks(draft, target.id);
      });
      store.sessionsChanged();
      return true;
    },

    async updateProfile(accountId, input) {
      const current = accountOf(store.read(), accountId);

      if (!current) throw notHere();
      const name = input.name === undefined ? undefined : cleanName(input.name);
      const email = input.email === undefined ? undefined : normalizeEmail(input.email);

      if (email !== undefined && email !== current.email) {
        // Only an owner manages who signs in as whom; an account with no e-mail yet (the owner from before accounts, who signs in with a password) adds its own.
        if ((current.email !== "" || !signsInWithPassword(current)) && current.role !== "owner") throw new GalleyError("forbidden", OWN_EMAIL_REFUSAL);
        // The e-mail is where a new-password link goes: a browser left signed in mustn't be enough to change it. An account with no password has none to type.
        if (current.passwordHash === null) throw new GalleyError("invalid", NO_PASSWORD_FOR_EMAIL);
        if (typeof input.password !== "string" || input.password.length === 0) throw new GalleyError("invalid", say({ id: "n1nnvh9g", defaultMessage: "Type your current password to change your e-mail." }));
        if (!(await verifyPassword(input.password, current.passwordHash))) throw new GalleyError("invalid", WRONG_CURRENT_PASSWORD);
      }
      let updated: Account | null = null;

      let renamed = false;
      await store.update((draft) => {
        const target = accountOf(draft, accountId);

        if (!target) throw notHere();
        if (email !== undefined && email !== target.email) {
          if (draft.accounts.some((account) => account.email === email && account.id !== target.id)) throw new GalleyError("conflict", say({ id: "dpzh10vk", defaultMessage: "Someone with that e-mail already has an account here." }));
          target.email = email;
        }
        if (name !== undefined) {
          // Keeping one's own name, however it is spelt, is never a clash: accounts alike from before stay as they are until one of them changes.
          if (nameKey(name) !== nameKey(target.name) && sharesName(draft, name, target.id)) throw nameTaken(name);
          renamed = name !== target.name;
          target.name = name;
        }
        if (input.language === null) delete target.language;
        else if (input.language !== undefined) target.language = input.language;
        if (input.sidebar === null) delete target.sidebar;
        else if (input.sidebar !== undefined) target.sidebar = readSidebarPreference(input.sidebar);
        // For an account with an identity, only a name is missing: its e-mail comes from the provider or not at all.
        target.incomplete = !target.name || (!target.email && target.identity === undefined);
        updated = publicAccount(target);
      });
      // Whatever shows this person's name looks again.
      if (renamed) store.sessionsChanged();
      return updated!;
    },

    async signOut(accountId) {
      await store.update((draft) => {
        const target = accountOf(draft, accountId);

        if (!target) throw notHere();
        endSessions(target);
      });
      store.sessionsChanged();
    },

    async signOutEveryone() {
      await store.update((draft) => {
        for (const account of draft.accounts) endSessions(account);
      });
      await store.signOutEverywhere();
    },

    roles() {
      return store.customRoles();
    },

    async createRole(input) {
      const name = cleanRoleName(input.name);

      if (!(CUSTOM_ROLE_BASES as readonly string[]).includes(input.base)) throw new GalleyError("invalid", say({ id: "urnbrftc", defaultMessage: "Base a custom role on Editor or Contributor." }));
      const role: CustomRole = { id: newId(), name, base: input.base, screens: roleScreens(input.screens) };

      await store.update((draft) => {
        checkRoleNameFree(draft.customRoles, name, null);
        if (draft.customRoles.length >= CUSTOM_ROLE_LIMITS.roles) throw new GalleyError("conflict", say({ id: "wwtl6576", defaultMessage: "This editor has {roles} custom roles, as many as it keeps. Delete one first." }, { roles: CUSTOM_ROLE_LIMITS.roles }));
        draft.customRoles.push(structuredClone(role));
      });
      return role;
    },

    async changeRole(roleId, input) {
      const name = input.name === undefined ? undefined : cleanRoleName(input.name);
      const screens = input.screens === undefined ? undefined : roleScreens(input.screens);
      let result: { before: CustomRole; after: CustomRole } | null = null;

      await store.update((draft) => {
        const role = customRoleIn(draft, roleId);
        const before = structuredClone(role);

        if (name !== undefined) {
          checkRoleNameFree(draft.customRoles, name, role.id);
          role.name = name;
        }
        if (screens !== undefined) role.screens = screens;
        result = { before, after: structuredClone(role) };
      });
      return result!;
    },

    async removeRole(roleId) {
      let result: { role: CustomRole; people: number } | null = null;

      await store.update((draft) => {
        const role = customRoleIn(draft, roleId);
        let people = 0;

        draft.customRoles = draft.customRoles.filter((candidate) => candidate !== role);
        for (const account of draft.accounts) {
          if (account.customRoleId !== role.id) continue;
          delete account.customRoleId;
          people += 1;
        }
        for (const link of draft.links) if (link.customRoleId === role.id) delete link.customRoleId;
        result = { role, people };
      });
      return result!;
    },

    async rescue(given) {
      const owners = store.read().accounts.filter((account) => account.role === "owner");
      const wanted: RescueTarget = typeof given === "string" ? { email: given } : (given ?? {});
      const email = wanted.email?.trim().toLowerCase() || undefined;
      const accountId = wanted.accountId?.trim() || undefined;
      const subject = wanted.subject?.trim() || undefined;

      if (owners.length === 0) return null;
      let target: StoredAccount | undefined;

      if (email !== undefined) {
        target = owners.find((owner) => owner.email === email);
        if (!target) throw new GalleyError("invalid", english("No owner of this editor signs in with that e-mail. Check it, or leave --email out when there is only one owner."));
      } else if (accountId !== undefined) {
        target = owners.find((owner) => owner.id === accountId);
        if (!target) throw new GalleyError("invalid", english("No owner of this editor has that account id. Check it, or leave --account out when there is only one owner."));
      } else if (subject !== undefined) {
        target = owners.find((owner) => owner.identity?.subject === subject);
        if (!target) throw new GalleyError("invalid", english("No owner of this editor signs in through the identity provider with that subject. Check it, or leave --subject out when there is only one owner."));
      } else if (owners.length === 1) target = owners[0];
      else {
        // Printed on the server's console, which only someone with a shell there sees: enough to choose by.
        const listed = owners.map((owner) => `  ${owner.id}  ${owner.identity ? `subject ${owner.identity.subject}` : owner.email || "no e-mail"}  ${owner.name || "no name yet"}`).join("\n");

        throw new GalleyError("invalid", english(`This editor has ${owners.length} owners. Say which one to let back in, with --email <their e-mail>, --account <id> or --subject <subject>:\n${listed}`));
      }
      return makePasswordLink(null, target!.id, true);
    },
  };

  return people;
}
