/**
 * Accounts on a hosted install: who may sign in, and what each person may do.
 *
 * A hosted install has people, not one shared password. Each person signs in
 * with their own e-mail and password, their publishes carry their own name,
 * and an owner decides who is let in and as what.
 *
 * Contract only (types and the rules both sides agree on): it crosses the
 * HTTP boundary, so nothing here may carry a password, a hash, or a link's
 * code — a one-time link is told once, to the owner who made it.
 *
 * The desktop app and the local command line have no accounts: one person,
 * one computer, everything allowed.
 */
import type { AppLanguage } from "../app-language";

/**
 * owner       — everything: the people, the keys, backups, the Install page, the site's settings.
 * editor      — changes the site and publishes it; reads the inbox; no keys, people or Install page.
 * contributor — changes the site and sees Proof, but cannot publish, undo a publish or put the site online.
 */
export type AccountRole = "owner" | "editor" | "contributor";

export const ACCOUNT_ROLES: AccountRole[] = ["owner", "editor", "contributor"];

/** The roles as a person reads them (the People list, an invitation's e-mail). */
export const ROLE_NAMES: Record<AccountRole, string> = { owner: "Owner", editor: "Editor", contributor: "Contributor" };

/**
 * What a request needs. Every route has exactly one level (route-access.ts
 * keeps the table; adding a route without a level is a type error there).
 * The levels nest: whoever may publish may edit, whoever may manage may publish.
 *
 *  - "edit":    any signed-in person — reading the site, and anything that only
 *               changes the draft (the working copy): content, media, files, the
 *               assistant. Nothing here reaches the live site by itself.
 *  - "publish": what changes the live site or the repository — Publish, undo a
 *               publish, send, get the latest, put the site online — and reading
 *               what visitors sent through the site's forms (the inbox).
 *  - "manage":  the install itself — people, stored keys, the repository's
 *               access, backups and restore, the site's settings, plugins,
 *               where the site is hosted, app-wide settings.
 *
 * These levels keep people out of each other's way and out of trouble; they
 * are not a wall against someone who means harm. The preview runs the site's
 * own code on this server, so anyone who can change the draft can change what
 * runs here. An account is for a person the owner would trust with the
 * site's repository (docs/cloud-install.md says so too).
 */
export type AccessLevel = "edit" | "publish" | "manage";

/** The levels each role has. The one place this is decided. */
export const ROLE_ACCESS: Record<AccountRole, AccessLevel[]> = {
  owner: ["edit", "publish", "manage"],
  editor: ["edit", "publish"],
  contributor: ["edit"],
};

export function roleMay(role: AccountRole, level: AccessLevel): boolean {
  return ROLE_ACCESS[role].includes(level);
}

/**
 * What a custom role is built on. Never "owner": a custom role never reaches
 * the manage level, so none can manage people or roles, and an owner's view
 * of the install is never narrowed.
 */
export const CUSTOM_ROLE_BASES = ["editor", "contributor"] as const satisfies readonly AccountRole[];
export type CustomRoleBase = (typeof CUSTOM_ROLE_BASES)[number];

/**
 * A role an owner names: a built-in role's rights, and the site's screens it
 * shows. What its people may do is `base`'s, read from `Account.role` like
 * everyone's: nothing reads a custom role to decide a right. `screens` decides
 * only what the app shows them (the sidebar, the command palette, a screen's
 * address). `base` is fixed when the role is made, so no edit of a role ever
 * changes anyone's rights.
 */
export interface CustomRole {
  id: string;
  /** 1–60 characters; not a built-in role's name; no other custom role here has it, whatever the case. */
  name: string;
  base: CustomRoleBase;
  /**
   * The screens it shows, by the web app's screen ids (app/nav.ts), checked
   * here by shape only. A screen the app gains later stays out until an owner
   * adds it. Site home, Proof and the site's collections are always shown.
   */
  screens: string[];
}

export const CUSTOM_ROLE_LIMITS = { roles: 20, name: 60, screens: 32 } as const;

/** A screen's id as a custom role or a sidebar names it. */
export const SCREEN_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** An account's id. The other ids install.json keeps (custom roles, links) take the same shape, safe in an address and a file name. */
export const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The custom role this person (or invitation) holds, or null. It holds only
 * while the role exists and its base is their role: a pair left behind by a
 * role changed some other way (the identity provider, an older version, a
 * hand edit) reads as none, and they see every screen their role may use.
 */
export function customRoleOf(holder: { role: AccountRole | null; customRoleId?: string | null }, roles: readonly CustomRole[]): CustomRole | null {
  if (!holder.customRoleId) return null;
  const role = roles.find((candidate) => candidate.id === holder.customRoleId);
  return role && role.base === holder.role ? role : null;
}

/**
 * A row of the site's sidebar a person arranges: a screen's id, or one
 * collection (`collectionRowKey`). Checked by shape only, so keys an older or
 * newer app wrote never fail a request or a start; a key the app doesn't know
 * is ignored where the sidebar is shown.
 */
export const SIDEBAR_KEY = /^(?:[a-z][a-z0-9-]{0,31}|c:[0-9a-f]{8})$/;

/**
 * A collection's row key: `c:` and eight hex digits of a hash of its id.
 * A collection's id can be any text ("case studies", "café"), so the key
 * keeps the same short shape for every one, and a preference stays small
 * however the site names its collections.
 */
export function collectionRowKey(collectionId: string): string {
  let hash = 0x811c9dc5;
  for (let at = 0; at < collectionId.length; at += 1) hash = Math.imul(hash ^ collectionId.charCodeAt(at), 0x01000193) >>> 0;
  return `c:${hash.toString(16).padStart(8, "0")}`;
}

/**
 * What a name a person types may not hold: control characters (a tab or a
 * line break is only a space), half a surrogate pair, and the controls that
 * reorder text.
 */
export const UNSAFE_NAME = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\p{Cs}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;

/** `size`: the most a whole preference takes, as JSON, so nobody's sidebar weighs on the state every request copies. */
export const SIDEBAR_LIMITS = { keys: 100, views: 10, viewName: 40, size: 16_000 } as const;

/** The sidebar's rows in a person's order, and the ones they hid. A row not in `order` keeps its own place. */
export interface SidebarLayout {
  order: string[];
  hidden: string[];
}

/** A layout saved under a name: one of a person's own sidebar views. */
export interface SidebarView extends SidebarLayout {
  name: string;
}

/** The sidebar view showing: one of the app's own (by id), one the person saved (by name), or the one they arranged by hand. */
export type SidebarShowing = { kind: "built-in"; id: string } | { kind: "saved"; name: string } | { kind: "custom" };

/**
 * One person's sidebar: the view showing, the arrangement they made by hand
 * (choosing another view never loses it), and the views they saved. On a
 * hosted install with accounts it is kept on their account; elsewhere in the
 * browser. Theirs alone: People never shows it.
 */
export interface SidebarPreference {
  showing: SidebarShowing;
  custom: SidebarLayout;
  saved: SidebarView[];
}

/** Every screen, in the app's order: the sidebar before anyone arranges it. */
export const DEFAULT_SIDEBAR: SidebarPreference = { showing: { kind: "built-in", id: "everything" }, custom: { order: [], hidden: [] }, saved: [] };

/** A saved view's name as kept: spaces tidied; null when nothing readable is left or it is too long. */
export function sidebarViewName(raw: string): string | null {
  if (UNSAFE_NAME.test(raw)) return null;
  const name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  return name && [...name].length <= SIDEBAR_LIMITS.viewName ? name : null;
}

/** Whether two saved views' names are one name to a reader: compatibility forms and case aside. */
export function sameViewName(a: string, b: string): boolean {
  return a.normalize("NFKC").toLowerCase() === b.normalize("NFKC").toLowerCase();
}

function sidebarKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const keys = raw.filter((key): key is string => typeof key === "string" && SIDEBAR_KEY.test(key));
  return [...new Set(keys)].slice(0, SIDEBAR_LIMITS.keys);
}

function sidebarLayout(raw: unknown): SidebarLayout {
  const layout = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  return { order: sidebarKeys(layout.order), hidden: sidebarKeys(layout.hidden) };
}

/**
 * A kept preference (install.json, the browser's storage, or one about to be
 * sent) read as far as it holds: what doesn't read is dropped, the limits are
 * applied, and a view showing that isn't there any more reads as the default.
 * What it returns always passes the server's checks. Never throws.
 */
export function readSidebarPreference(raw: unknown): SidebarPreference {
  if (typeof raw !== "object" || raw === null) return DEFAULT_SIDEBAR;
  const value = raw as Record<string, unknown>;
  const saved: SidebarView[] = [];
  for (const view of Array.isArray(value.saved) ? value.saved : []) {
    const name = typeof view === "object" && view !== null && typeof (view as Record<string, unknown>).name === "string" ? sidebarViewName((view as { name: string }).name) : null;
    if (!name || saved.some((other) => sameViewName(other.name, name)) || saved.length >= SIDEBAR_LIMITS.views) continue;
    saved.push({ name, ...sidebarLayout(view) });
  }
  const showing = typeof value.showing === "object" && value.showing !== null ? (value.showing as Record<string, unknown>) : {};
  const shown: SidebarShowing | null =
    showing.kind === "custom"
      ? { kind: "custom" }
      : showing.kind === "built-in" && typeof showing.id === "string" && SCREEN_ID.test(showing.id)
        ? { kind: "built-in", id: showing.id }
        : showing.kind === "saved" && typeof showing.name === "string" && saved.some((view) => view.name === showing.name)
          ? { kind: "saved", name: showing.name }
          : null;
  const read: SidebarPreference = { showing: shown ?? DEFAULT_SIDEBAR.showing, custom: sidebarLayout(value.custom), saved };
  // The last saved views go until the whole fits SIDEBAR_LIMITS.size; the person's own arrangement always fits by itself.
  while (read.saved.length > 0 && JSON.stringify(read).length > SIDEBAR_LIMITS.size) {
    const dropped = read.saved.pop()!;
    if (read.showing.kind === "saved" && read.showing.name === dropped.name) read.showing = DEFAULT_SIDEBAR.showing;
  }
  return read;
}

/**
 * Whether the account still has to choose a name: it has an e-mail and no
 * name (it accepted an invitation with a name someone here already has, or
 * its name held nothing a reader can see). Until it has one it can't
 * publish, and what it would record carries its e-mail in the name's place.
 * The owner of an install from before accounts, who has neither, is asked
 * for both in their own time and is not held up; that exception is only for
 * an account with a password and no identity at a provider. An account that
 * signs in through a provider is held without a name whatever its e-mail.
 */
export function needsName(account: { name: string; email: string; passwordHash?: string | null; identity?: unknown }): boolean {
  if (account.name) return false;
  return Boolean(account.email) || account.passwordHash === null || account.identity !== undefined;
}

/** A person who may sign in. */
export interface Account {
  id: string;
  name: string;
  /**
   * Lower-case. Empty only for the owner of an install that was set up
   * before accounts existed, until they add it (see `incomplete`).
   */
  email: string;
  role: AccountRole;
  createdAt: string;
  /** When they last signed in. */
  lastSeenAt: string | null;
  /** Switched off by an owner: can't sign in; what they published keeps their name. */
  disabled: boolean;
  /** No name or e-mail yet (an owner carried over from the single password): the app asks for them once. */
  incomplete?: boolean;
  /** Their custom role's id, while they hold it (`customRoleOf`). Their rights are still `role`'s, its base. */
  customRoleId?: string;
}

/** The signed-in person, as GET /api/meta tells the app. */
export interface AccountSession extends Account {
  /** What this person may do, worked out from the role. */
  access: AccessLevel[];
  /** The custom role they hold: the screens the app shows them. Absent: every screen their role may use. */
  customRole?: CustomRole;
  /** Their own sidebar. Null: none kept yet, the default. */
  sidebar: SidebarPreference | null;
  /** They sign in through the identity provider: they have no password here, and their e-mail and role come from it. */
  viaProvider?: true;
  /** How this browser's session was started (GET /api/meta, for the signed-in person only). */
  sessionKind?: "password" | "provider" | "recovery";
  /** The language they chose for the editor's own screens. Null: none chosen, the app follows the browser. Theirs alone: People never shows it. */
  language: AppLanguage | null;
}

/** An invitation that hasn't been taken up yet. */
export interface Invitation {
  id: string;
  email: string;
  role: AccountRole;
  /** The custom role it gives, while that role is there (`role` is its base). */
  customRoleId?: string;
  /** The owner who made it, by name. */
  invitedBy: string;
  createdAt: string;
  expiresAt: string;
  /** Whether the server e-mailed the link (outgoing e-mail is set up). */
  emailed: boolean;
}

/**
 * A link that lets one person in once: an invitation, or choosing a new
 * password. Told only at the moment it is made, to the owner who made it;
 * the server keeps only its hash.
 */
export interface OneTimeLink {
  /**
   * The link, to copy and send. Null when it isn't shown: a new-password
   * link for someone else that the server has e-mailed to them. Only the
   * person it is for should hold a link that signs in as them.
   */
  url: string | null;
  expiresAt: string;
  /** The server also e-mailed it to the person. */
  emailed: boolean;
}

/**
 * An account as the server's access token is shown it, only where an
 * identity provider is set up: never a name or an e-mail.
 */
export interface OperatorAccount {
  id: string;
  role: AccountRole;
  /** Switched off: can't sign in. */
  disabled: boolean;
  /** Its subject at the install's identity provider; null when it signs in some other way. */
  subject: string | null;
}

/** A link to the identity provider waiting for the person to confirm it: whom the provider signed in. */
export interface PendingLinkView {
  /** The provider's name for the button and the page. */
  provider: string;
  /** Only an e-mail the provider confirmed; null otherwise (the page says so). */
  email: string | null;
  /** The provider's name for the person. */
  name: string | null;
  subject: string;
  /** The role the provider gives them, which Connect sets. */
  role: AccountRole;
  /** They are the last owner who can sign in here: Connect keeps them an owner whatever the provider says. */
  keepsOwner: boolean;
  /** When it can no longer be confirmed. */
  expiresAt: string;
}

/** GET /api/people with the server's access token, where an identity provider is set up. */
export interface OperatorPeople {
  accounts: OperatorAccount[];
}

/** Someone in the People list, as owners see them. */
export interface PeopleAccount extends Account {
  /** Their subject at the identity provider, when they sign in through it. Owners alone see it. */
  subject?: string;
}

/** Someone removed who signed in through the identity provider, as owners see them in People: their subject can't sign in again until an owner lets them back. */
export interface RemovedPerson {
  id: string;
  subject: string;
  removedAt: string;
  /** The owner who removed them, by name; null: the server's access token, the server, or an owner no longer here. */
  removedBy: string | null;
}

/** The People list on the Install page. */
export interface People {
  accounts: PeopleAccount[];
  /** Removed people who signed in through the identity provider, most recent first. */
  removed: RemovedPerson[];
  invitations: Invitation[];
  /** The custom roles owners made here, in the order they were made. */
  roles: CustomRole[];
  /**
   * This server e-mails links: outgoing e-mail is set up AND the editor's
   * public address is set (a link is only ever built from that address).
   * Invitations are then e-mailed and people can ask for a new password themselves.
   */
  emailAvailable: boolean;
}

/** What an invitation or a new-password link is for, shown before the person types anything. Nothing here identifies the install. */
export interface LinkPreview {
  /**
   * `sign-in`: a link `serve --reset-password` made, for someone who signs in
   * through the identity provider, or for anyone while passwords are off: it
   * asks for no password and sets none.
   */
  kind: "invitation" | "password" | "sign-in";
  email: string;
  /** Invitations only. */
  role?: AccountRole;
  invitedBy?: string;
  expiresAt: string;
}

/**
 * The pages a one-time link opens. The code rides in the address's fragment
 * (`/join#<code>`): a fragment never leaves the browser, so the code reaches
 * no server log and no proxy on the way. The page sends it in a request body.
 */
export const LINK_PATHS: Record<LinkPreview["kind"], string> = { invitation: "/join", password: "/new-password", "sign-in": "/new-password" };

/** How long an invitation stays good. */
export const INVITATION_DAYS = 7;
/** How long a new-password link stays good. */
export const PASSWORD_LINK_MINUTES = 60;
