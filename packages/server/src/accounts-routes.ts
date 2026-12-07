/**
 * People on a hosted install over HTTP: your own account, the People list,
 * invitations, and the one-time links that let someone in (/api/account,
 * /api/people/*, /api/auth/link*, /api/auth/forgot), and the sign-in with an
 * e-mail and a password. Hosted mode only — in local mode every route here
 * answers 404, because one person on their own computer has no accounts.
 *
 * Who may call what is decided before a handler runs, from the one table in
 * core (install/route-access.ts). Nothing secret ever comes back: a link is
 * told once, to the owner who made it, and only its hash is kept. A link or
 * a code never reaches the log; neither does an e-mail address.
 */
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import type { ApiRouteKey } from "@galley/core/api";
import type { MailMessage, MailTransport } from "@galley/core/forms";
import {
  emailChangedEmail,
  invitationEmail,
  LINK_PATHS,
  LINK_REFUSED,
  MAX_COLLECTION_IDS,
  MAX_INSTALL_PASSWORD_LENGTH,
  MAX_SAVED_SIDEBAR_MODES,
  normalizeSidebarPolicy,
  NO_PASSWORD_TO_CHANGE,
  PASSWORDS_OFF,
  passwordLinkEmail,
  ROLE_DESCRIPTION_MAX,
  ROLE_NAME_MAX,
  ROLE_NAMES,
  SAVED_MODE_NAME_MAX,
  SIDEBAR_ITEM_IDS,
  SIDEBAR_PRESET_IDS,
  SIDEBAR_PRESET_LIST,
  WRONG_CURRENT_PASSWORD,
  roleMay,
  signsInWithPassword,
  type Account,
  type AccountSession,
  type Install,
  type LinkPreview,
} from "@galley/core/install";
import type { ServerEvent } from "@galley/core/types";
import {
  clientAddress,
  clientKeyOf,
  EMAIL_LOGIN_WINDOW_MS,
  FORGOT_CLIENT_LIMIT,
  FORGOT_CLIENT_WINDOW_MS,
  FORGOT_EMAIL_LIMIT,
  FORGOT_EMAIL_WINDOW_MS,
  isLoopbackHost,
  KNOWN_BROWSER_MAX_AGE_S,
  LoginLimiter,
  readKnownBrowser,
  requestProtocol,
  readSession,
  requestSession,
  sessionRunning,
  signKnownBrowser,
  type SessionLife,
} from "./auth";
import { realClock, SignInGate, type Outcome, type Ticket } from "./sign-in-gate";
import { GalleyError, say } from "@galley/core";
import { recipientLanguage, type Said } from "@galley/core/messages";
import { accountLanguage } from "./language";
import { AuthError, forbidden, invalid, notFound, RateLimitError } from "./errors";
import { MAX_STREAMS_PER_ACCOUNT, type StreamAccess, type StreamLimits } from "./events";
import type { RouteContext, RouteTable } from "./routes";
import * as v from "./validate";
import { audit, callerOf, named, NEEDS_A_PERSON, personOf } from "./who";

export type AccountsRouteKey = Extract<
  ApiRouteKey,
  | "GET /api/account"
  | "PATCH /api/account"
  | "POST /api/account/password"
  | "PATCH /api/account/sidebar"
  | "POST /api/account/identity/remove"
  | "GET /api/people"
  | "GET /api/people/by-identity"
  | "POST /api/people/invitations"
  | "DELETE /api/people/invitations/:invitationId"
  | "PATCH /api/people/:accountId"
  | "DELETE /api/people/:accountId"
  | "DELETE /api/people/tombstones/:removedId"
  | "POST /api/people/:accountId/password-link"
  | "POST /api/people/:accountId/sign-out"
  | "POST /api/people/sign-out"
  | "GET /api/roles"
  | "POST /api/roles"
  | "PATCH /api/roles/:roleId"
  | "DELETE /api/roles/:roleId"
  | "POST /api/auth/link/check"
  | "POST /api/auth/link"
  | "POST /api/auth/forgot"
>;

/** Too many attempts from one address (or one network). */
export const TOO_MANY_SIGN_INS = say({ id: "dtd34b0b", defaultMessage: "Too many sign-in attempts. Wait a minute, then try again." });
/** Too many wrong attempts for one e-mail from one address. The same for an e-mail nobody has. */
export const TOO_MANY_FOR_EMAIL = say({ id: "o29rycsv", defaultMessage: "Too many sign-in attempts for that e-mail. Wait {minutes, plural, one {# minute} other {# minutes}}, then try again." }, { minutes: EMAIL_LOGIN_WINDOW_MS / 60_000 });
/** Too many attempts for one e-mail waiting their turn, from anywhere. The same for an e-mail nobody has. */
export const EMAIL_BUSY = say({
  id: "vissv9kv",
  defaultMessage:
    "That e-mail has more sign-in attempts waiting than can be checked right now. Wait a minute, then try again. A browser you have signed in on before isn't held up, and a one-time link always works.",
});
/** More sign-ins being checked across the whole editor than it takes at once. */
export const SIGN_INS_BUSY = say({ id: "vrmq94ex", defaultMessage: "This editor is checking a lot of sign-ins right now. Wait a moment, then try again." });
/** A password check other than signing in (your own current password), refused for its address. */
export const TOO_MANY_ATTEMPTS = say({ id: "dd05yxg0", defaultMessage: "Too many attempts. Wait a minute, then try again." });
/** The key the owner who has no e-mail yet is counted under: nothing typed into the e-mail field can be it. */
const NO_EMAIL = "\u0000(no e-mail)";

// i18n: Sign-in refused for the owner who has no e-mail yet, who signs in with a password alone.
const PASSWORD_REFUSED = say({ id: "a2tpblke", defaultMessage: "That password isn't right. Check it and try again." });
/** The same sentence for an unknown e-mail, a wrong password and a switched-off account. */
export const SIGN_IN_REFUSED = say({ id: "g7df9wwb", defaultMessage: "That e-mail and password don't match an account here. Check them and try again." });
/** How long an owner's request waits for the mail server before answering without it (`emailed: false`). */
export const MAIL_WAIT_MS = 15_000;

const ok = { ok: true } as const;
const password = z.string().min(1, "it can't be empty").max(MAX_INSTALL_PASSWORD_LENGTH);
const email = z.string().trim().min(1, "it can't be empty").max(320);
const name = z.string().max(400);
const role = z.enum(["owner", "editor", "contributor"]);
const sidebarItem = z.enum(SIDEBAR_ITEM_IDS);
const sidebarPresetOrCustom = z.enum([...SIDEBAR_PRESET_IDS, "custom"]);
const sidebarPolicyBody = z.object({
  preset: sidebarPresetOrCustom.optional(),
  allowedItems: z.array(sidebarItem).max(SIDEBAR_ITEM_IDS.length).optional(),
  defaultOrder: z.array(sidebarItem).max(SIDEBAR_ITEM_IDS.length).optional(),
  defaultHidden: z.array(sidebarItem).max(SIDEBAR_ITEM_IDS.length).optional(),
  allowedCollections: z.array(z.string().max(200)).max(MAX_COLLECTION_IDS).nullable().optional(),
  allowCustomizeSidebar: z.boolean().optional(),
});
const savedSidebarModeBody = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(SAVED_MODE_NAME_MAX),
  order: z.array(sidebarItem).max(SIDEBAR_ITEM_IDS.length),
  hidden: z.array(sidebarItem).max(SIDEBAR_ITEM_IDS.length),
  collectionOrder: z.array(z.string().max(200)).max(MAX_COLLECTION_IDS).optional(),
  hiddenCollections: z.array(z.string().max(200)).max(MAX_COLLECTION_IDS).optional(),
});
const sidebarPreferenceBody = z
  .object({
    mode: z.string().min(1).max(64),
    order: z.array(sidebarItem).max(SIDEBAR_ITEM_IDS.length),
    hidden: z.array(sidebarItem).max(SIDEBAR_ITEM_IDS.length),
    collectionOrder: z.array(z.string().max(200)).max(MAX_COLLECTION_IDS).optional(),
    hiddenCollections: z.array(z.string().max(200)).max(MAX_COLLECTION_IDS).optional(),
    savedModes: z.array(savedSidebarModeBody).max(MAX_SAVED_SIDEBAR_MODES).optional(),
  })
  .strict();
const createRoleBody = z
  .object({
    name: z.string().min(1).max(ROLE_NAME_MAX * 2),
    description: z.string().max(ROLE_DESCRIPTION_MAX * 2).optional(),
    baseRole: role,
    sidebar: sidebarPolicyBody,
  })
  .strict();
const updateRoleBody = z
  .object({
    name: z.string().min(1).max(ROLE_NAME_MAX * 2).optional(),
    description: z.string().max(ROLE_DESCRIPTION_MAX * 2).optional(),
    baseRole: role.optional(),
    sidebar: sidebarPolicyBody.optional(),
  })
  .strict()
  .refine(
    (value) => value.name !== undefined || value.description !== undefined || value.baseRole !== undefined || value.sidebar !== undefined,
    "give a name, description, base access level, or sidebar layout to update"
  );
const roleIdString = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
// Any string up to the size of an address is a code to look up: a mangled or over-long one gets the same 404 as any other that can't be used, never a different answer.
const code = z.string().max(4096);
const loginBody = z.object({ password, email: z.string().max(320).optional() });
const profileBody = z.object({ name: name.optional(), email: email.optional(), password: password.optional(), language: v.appLanguage.nullable().optional() }).strict();
const passwordBody = z.object({ current: password, next: password }).strict();
const inviteBody = z
  .object({
    email,
    role,
    customRoleId: roleIdString.nullable().optional(),
    customRoleName: z.string().max(ROLE_NAME_MAX).nullable().optional(),
    sidebarPolicy: sidebarPolicyBody.nullable().optional(),
  })
  .strict();
const changeBody = z
  .object({
    role: role.optional(),
    disabled: z.boolean().optional(),
    email: email.optional(),
    customRoleId: roleIdString.nullable().optional(),
    customRoleName: z.string().max(ROLE_NAME_MAX).nullable().optional(),
    sidebarPolicy: sidebarPolicyBody.nullable().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.role !== undefined ||
      value.disabled !== undefined ||
      value.email !== undefined ||
      value.customRoleId !== undefined ||
      value.customRoleName !== undefined ||
      value.sidebarPolicy !== undefined,
    "give a role, an e-mail, or whether the account is switched off"
  );
const checkBody = z.object({ code }).strict();
// No password for a link that signs someone in without one (`serve --reset-password`, for an account that signs in through the provider, or with passwords off).
const useBody = z.object({ code, password: password.optional(), name: name.optional() }).strict();
const forgotBody = z.object({ email: z.string().max(320) }).strict();
const ID = /^[A-Za-z0-9_-]{1,64}$/;

function notHere(): never {
  throw notFound(say({ id: "ziaj2kqz", defaultMessage: "This app isn't a hosted install, so there are no accounts here." }));
}

function installOf(ctx: RouteContext): Install {
  if (ctx.options.mode !== "hosted" || !ctx.options.install) notHere();
  return ctx.options.install;
}

/** A route's id parameter, or a plain refusal (never a crash on a strange value). */
/** How the server's access token is named in the log, where a people change otherwise names the owner who made it. */
const BY_TOKEN = "The server's access token";
/** A browser's sign-in asking for what only the server's access token may ask. */
export const TOKEN_ONLY_LOOKUP = say({ id: "mjn7g592", defaultMessage: "Only the server's access token looks an account up by its identity." });
/** The lookup on an install with no identity provider. */
export const NO_IDENTITY_PROVIDER = say({ id: "z5ig59ga", defaultMessage: "This editor has no identity provider set up, so no account has an identity at one." });

/** The identity provider people sign in through, when one is set up. */
function providerOf(ctx: RouteContext): { issuer: string } | null {
  const provider = ctx.options.mode === "hosted" ? (ctx.options.oidc ?? null) : null;

  return provider ? { issuer: provider.config.issuer } : null;
}

/**
 * Who is changing someone on a people route: the signed-in person (an owner,
 * by the level check), or null for the server's access token where the
 * route takes it — on every install (`always`), or only where an identity
 * provider is set up (`with-provider`). Anywhere else the token is refused
 * as it always was. The token only ever ends access or looks; never grants.
 */
function ownerOrToken(c: Context, ctx: RouteContext, takesToken: "always" | "with-provider"): Account | null {
  if (callerOf(c, ctx)?.kind === "token") {
    if (takesToken === "always" || providerOf(ctx)) return null;
    throw forbidden(NEEDS_A_PERSON);
  }
  return personOf(c, ctx).account;
}

/** With passwords off (GALLEY_OIDC_ONLY): the sentence a password route answers. */
export function passwordsOffRefusal(ctx: RouteContext): GalleyError | null {
  const provider = ctx.options.mode === "hosted" ? (ctx.options.oidc ?? null) : null;

  return provider?.config.passwordsOff ? forbidden(say({ id: "ictmusli", defaultMessage: "{passwordsOff} Sign in with {name}." }, { passwordsOff: PASSWORDS_OFF, name: provider.config.name })) : null;
}

function idParam(c: Context, param: string): string {
  const value = c.req.param(param) ?? "";

  if (!ID.test(value)) throw notFound(say({ id: "dfs0uovj", defaultMessage: "That person isn't on this editor any more. Reload the list." }));
  return value;
}

interface Limits {
  /** Every password check: per client, per e-mail, and the checks themselves (sign-in-gate.ts). */
  gate: SignInGate;
  /** "Forgot my password" per client (every request counts). */
  forgotClient: LoginLimiter;
  /** New-password e-mails per address asked for (every request counts, known or not). */
  forgotEmail: LoginLimiter;
}

const limitsByApp = new WeakMap<RouteContext, Limits>();

function limitsOf(ctx: RouteContext): Limits {
  let limits = limitsByApp.get(ctx);

  if (!limits) {
    limits = {
      gate: new SignInGate(ctx.options.signInClock ?? realClock, ctx.limiter),
      forgotClient: new LoginLimiter(FORGOT_CLIENT_LIMIT, FORGOT_CLIENT_WINDOW_MS),
      forgotEmail: new LoginLimiter(FORGOT_EMAIL_LIMIT, FORGOT_EMAIL_WINDOW_MS),
    };
    limitsByApp.set(ctx, limits);
  }
  return limits;
}

/** The sign-in gate of this app (tests: to watch it). */
export function signInGateOf(ctx: RouteContext): SignInGate {
  return limitsOf(ctx).gate;
}

/**
 * Signs this browser in as `accountId`: a fresh cookie, issued after that
 * person's and the install's last "sign out everywhere", ending and started
 * as `life` says (a new password session by default; a session given again
 * keeps its kind and its end) — the cookie lasts as long as the session.
 * Beside a password session, a fresh known-browser cookie for that account
 * (never a session: see auth.ts).
 */
export function signInAs(c: Context, ctx: RouteContext, accountId: string, life: SessionLife = {}): void {
  const value = ctx.session.issue?.(accountId, life);
  const session = value ? readSession(ctx.session.key, value) : null;

  if (!value || !session) throw new AuthError(say({ id: "icnjx0og", defaultMessage: "Sign in to continue." }));
  const secure = ctx.session.secure === true || requestProtocol(c, Boolean(ctx.options.trustProxy)) === "https";

  setCookie(c, ctx.session.cookieName, value, { httpOnly: true, sameSite: "Strict", path: "/", secure, maxAge: Math.max(1, Math.floor((session.expiresAt - Date.now()) / 1000)) });
  const install = ctx.options.mode === "hosted" ? ctx.options.install : null;

  // The known browser softens the password limits: only a password sign-in has any use for it.
  if (install && ctx.session.knownCookieName && session.kind === "password") {
    const known = signKnownBrowser(ctx.session.key, accountId, install.store.nextIssuedAt(Date.now(), accountId));

    setCookie(c, ctx.session.knownCookieName, known, { httpOnly: true, sameSite: "Strict", path: "/", secure, maxAge: KNOWN_BROWSER_MAX_AGE_S });
  }
}

/**
 * The id of this browser's known-browser cookie when it counts for a
 * sign-in to `email` (null: the owner who has no e-mail yet): correctly
 * signed, not too old, for the account that e-mail belongs to, which is
 * still there, switched on and signs in with a password, and issued after
 * that person's and the install's last "sign out everywhere". Anything else:
 * null — exactly as if there were no cookie, so the answer is the same for
 * an e-mail nobody has.
 */
function knownBrowserFor(c: Context, ctx: RouteContext, install: Install, email: string | null): string | null {
  const name = ctx.session.knownCookieName;
  const known = name ? readKnownBrowser(ctx.session.key, getCookie(c, name)) : null;

  if (!known) return null;
  const account = install.store.account(known.accountId);

  if (!account || account.disabled || !signsInWithPassword(account) || account.email !== (email ?? "")) return null;
  return install.store.sessionValid({ id: known.id, issuedAt: known.issuedAt, accountId: known.accountId }) ? known.id : null;
}

/** A password check refused before it ran: the sentence for why. */
function refusalFor(refused: Exclude<Outcome<unknown>["refused"], null>): Said {
  return refused === "client" ? TOO_MANY_SIGN_INS : refused === "pair" ? TOO_MANY_FOR_EMAIL : refused === "email" ? EMAIL_BUSY : SIGN_INS_BUSY;
}

/** Reserves one password check for this request's client, before anything is awaited; a plain refusal past its limits. */
function reserveCheck(c: Context, ctx: RouteContext, message: Said, what: string): Ticket {
  const ticket = limitsOf(ctx).gate.reserve(clientKeyOf(c, Boolean(ctx.options.trustProxy)));

  if (!ticket) {
    audit(ctx, `${what} from ${clientAddress(c, Boolean(ctx.options.trustProxy))} was refused: too many attempts.`);
    throw new RateLimitError(message);
  }
  return ticket;
}

function signOutHere(c: Context, ctx: RouteContext): void {
  deleteCookie(c, ctx.session.cookieName, { path: "/", ...(ctx.session.secure ? { secure: true } : {}) });
}

/** Said when a link would have to be made without the editor's public address, from anywhere but this computer. */
export const NEEDS_PUBLIC_ADDRESS =
  say({ id: "uaglmzsr", defaultMessage: "Links can't be made yet: this editor doesn't know its public address. Set the editor's public address (GALLEY_PUBLIC_URL), start it again, then make the link." });

/** Links go out by e-mail only when there is outgoing mail AND the public address they are built from. */
export function linksAreEmailed(ctx: RouteContext): boolean {
  return Boolean(ctx.options.mailer && ctx.options.publicOrigin);
}

/**
 * The address a link shown to the signed-in owner starts with: always the
 * editor's public address when one is set. Without it, only a trial on one
 * computer gets a link, built from a loopback name the request came in on
 * (and its Host header names the same); anywhere else making one is refused.
 */
function shownLinkAddress(c: Context, ctx: RouteContext): string {
  if (ctx.options.publicOrigin) return ctx.options.publicOrigin;
  const url = new URL(c.req.url);
  const header = (c.req.header("host") ?? "").trim().toLowerCase();

  if (isLoopbackHost(url.hostname) && header === url.host.toLowerCase()) return `${requestProtocol(c, Boolean(ctx.options.trustProxy))}://${url.host}`;
  throw new GalleyError("unconfigured", NEEDS_PUBLIC_ADDRESS);
}

/** `<address>/join#<code>`: the code in the fragment, which never leaves the browser (no server log, no proxy sees it). */
function linkUrl(address: string, kind: LinkPreview["kind"], secret: string): string {
  return `${address}${LINK_PATHS[kind]}#${secret}`;
}

/**
 * Sends one e-mail when the server has outgoing mail, without ever failing
 * the request: a failure (or a mail server that doesn't answer in time) is
 * logged — what kind of e-mail and the mail server's error code, never the
 * address, the link or the mail server's own words, which can quote both.
 */
/**
 * Where this server e-mails, the address an account had is told its e-mail
 * changed (no link, not the new address): someone who has the password and
 * changes the address first is noticed before anything else is sent there.
 */
function tellOldAddress(c: Context, ctx: RouteContext, old: string, account: Account): void {
  if (!old) return;
  void deliver(ctx, emailChangedEmail({ to: old, product: ctx.options.brand.productName, address: ctx.options.publicOrigin ?? new URL(c.req.url).origin }, recipientLanguage(accountLanguage(ctx, account.id))), `the notice to ${named(account)}'s previous address that their e-mail changed`);
}

/** Sends one message where this server e-mails links (outgoing e-mail and its public address); false when it doesn't, or it failed (logged). */
export function deliverMail(ctx: RouteContext, message: MailMessage, what: string): Promise<boolean> {
  return deliver(ctx, message, what);
}

async function deliver(ctx: RouteContext, message: MailMessage, what: string): Promise<boolean> {
  const mailer: MailTransport | null | undefined = ctx.options.mailer;

  if (!mailer || !linksAreEmailed(ctx)) return false;
  let timer: NodeJS.Timeout | undefined;

  try {
    const sent = await Promise.race([
      mailer.send(message).then(() => true),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), MAIL_WAIT_MS);
        timer.unref?.();
      }),
    ]);

    if (!sent) audit(ctx, `The e-mail with ${what} wasn't sent in time (the mail server didn't answer within ${MAIL_WAIT_MS / 1000} s). The link was still given to the owner.`);
    return sent;
  } catch (error) {
    const reason = error as { code?: unknown; responseCode?: unknown };
    const said = [typeof reason.code === "string" ? reason.code : null, typeof reason.responseCode === "number" ? `reply ${reason.responseCode}` : null].filter(Boolean).join(", ");

    audit(ctx, `The e-mail with ${what} couldn't be sent${said ? ` (${said})` : ""}. Check GALLEY_SMTP_URL and GALLEY_MAIL_FROM. The link was still given to the owner.`);
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** GET /api/meta on a hosted install: who is signed in, and what the sign-in page should offer. */
export function accountsMeta(c: Context, ctx: RouteContext): { account?: AccountSession; passwordEmail: boolean } {
  const install = installOf(ctx);
  const caller = callerOf(c, ctx);
  const found = caller?.kind === "person" ? install.people.session(caller.account.id) : null;
  // How this browser's session was started: the app offers what fits it (a recovery session can take the provider off).
  const account = found && caller?.kind === "person" && caller.session.kind ? { ...found, sessionKind: caller.session.kind } : found;

  return { ...(account ? { account } : {}), passwordEmail: linksAreEmailed(ctx) };
}

/**
 * POST /api/auth/login on a hosted install: an e-mail and a password (or the
 * password alone, for the one owner who has no e-mail yet). The same answer,
 * in about the same time, whatever was wrong.
 */
export async function signInWithAccount(c: Context, ctx: RouteContext): Promise<typeof ok> {
  const off = passwordsOffRefusal(ctx);

  if (off) throw off;
  const install = installOf(ctx);
  const client = clientAddress(c, Boolean(ctx.options.trustProxy));
  const ticket = reserveCheck(c, ctx, TOO_MANY_SIGN_INS, "A sign-in");

  try {
    const body = await v.body(c, loginBody);
    const address = body.email === undefined ? null : body.email.trim().toLowerCase();
    // The owner who has no e-mail yet is held to the same limits, under a key no e-mail can be.
    const key = address ?? NO_EMAIL;
    const outcome = await limitsOf(ctx).gate.signIn(ticket, key, knownBrowserFor(c, ctx, install, address), () => install.people.verify(address, body.password), (result) => !result.ok);

    if (outcome.refused !== null) {
      audit(ctx, `A sign-in from ${client} was refused: ${outcome.refused === "busy" ? "too many sign-ins being checked at once" : outcome.refused === "email" ? "too many attempts waiting for that e-mail" : "too many attempts"}.`);
      throw new RateLimitError(refusalFor(outcome.refused));
    }
    const result = outcome.value;

    if (!result.ok) {
      audit(
        ctx,
        result.reason === "disabled"
          ? `A sign-in to ${named(result.account!)} from ${client} was refused: the account is switched off.`
          : result.reason === "no-password"
            ? `A sign-in to ${named(result.account!)} from ${client} failed: the account has no password.`
            : result.reason === "wrong"
              ? `A sign-in to ${named(result.account!)} from ${client} failed: wrong password.`
              : `A sign-in from ${client} failed: no account has that e-mail.`
      );
      throw new AuthError(address === null ? PASSWORD_REFUSED : SIGN_IN_REFUSED);
    }
    signInAs(c, ctx, result.account.id);
    await install.people.noteSignIn(result.account.id).catch((error: unknown) => audit(ctx, `When ${named(result.account)} last signed in couldn't be saved: ${error instanceof Error ? error.message : String(error)}`));
    audit(ctx, `Signed in: ${named(result.account)}, from ${client}.`);
    return ok;
  } finally {
    ticket.release();
  }
}

/**
 * POST /api/auth/logout on a hosted install: this browser out. A sign-out is
 * written down only for a session that still counts — correctly signed,
 * unexpired, not ended already, its account there and switched on — and
 * only until it would have run out anyway.
 */
export async function signOutThisBrowser(c: Context, ctx: RouteContext): Promise<typeof ok> {
  const install = installOf(ctx);
  const session = requestSession(c, ctx.session);

  if (session?.accountId) await install.store.endSession({ id: session.id, issuedAt: session.issuedAt, expiresAt: session.expiresAt, accountId: session.accountId });
  signOutHere(c, ctx);
  return ok;
}

/**
 * The signed-in person's own password, typed to confirm something (linking
 * their account to the identity provider): checked through the sign-in gate
 * as a password change is — per client, per e-mail, slowed after failures —
 * and a wrong one is logged. Throws the gate's refusal when it is busy.
 */
export async function ownPasswordThroughGate(c: Context, ctx: RouteContext, account: Account, password: string, what: string): Promise<boolean> {
  const install = installOf(ctx);
  const ticket = reserveCheck(c, ctx, TOO_MANY_ATTEMPTS, `${what} for ${named(account)}`);
  let matches: boolean;

  try {
    const address = account.email || null;
    const outcome = await limitsOf(ctx).gate.checkPassword(ticket, address ?? NO_EMAIL, knownBrowserFor(c, ctx, install, address), () => install.people.passwordIs(account.id, password), (done) => !done);

    if (outcome.refused !== null) throw new RateLimitError(refusalFor(outcome.refused));
    matches = outcome.value;
  } finally {
    ticket.release();
  }
  if (!matches) audit(ctx, `${what} for ${named(account)} from ${clientAddress(c, Boolean(ctx.options.trustProxy))} was refused: the current password was wrong.`);
  return matches;
}

/**
 * POST /api/account/identity/remove: from a recovery session (`serve
 * --reset-password`) on an account that signs in through the provider, with
 * passwords on — the account stops signing in through the provider and signs
 * in with the password chosen here. The way to put a wrong link right from
 * the app; on the server it is `galley accounts link --replace`.
 */
export async function removeOwnIdentity(c: Context, ctx: RouteContext): Promise<typeof ok> {
  const install = installOf(ctx);
  const { account, session } = personOf(c, ctx);
  const off = passwordsOffRefusal(ctx);

  if (off) throw off;
  if (session.kind !== "recovery") throw forbidden(say({ id: "kb6mo5tp", defaultMessage: "Only the sign-in link `serve --reset-password` makes can take the identity provider off an account here. Ask whoever runs the server." }));
  const body = await v.body(c, z.object({ password }).strict());
  const { removed } = await install.people.removeIdentity(account.id, body.password);

  // A security event: who, and which subject they no longer sign in as.
  audit(ctx, `Security: ${named(account)} took subject ${removed.subject} at ${removed.issuer} off their account from a recovery session (from ${clientAddress(c, Boolean(ctx.options.trustProxy))}) and chose a password; every other session of theirs ended.`);
  signInAs(c, ctx, account.id, { kind: "recovery", expiresAt: session.expiresAt });
  return ok;
}

/** POST /api/account/password, and its older name POST /api/install/password: change your own password. */
export async function changeOwnPassword(c: Context, ctx: RouteContext): Promise<typeof ok> {
  const install = installOf(ctx);
  const { account, session } = personOf(c, ctx);
  const client = clientAddress(c, Boolean(ctx.options.trustProxy));

  // No password to check, so none of the password limits are touched.
  if (install.store.account(account.id)?.passwordHash === null) throw new GalleyError("invalid", NO_PASSWORD_TO_CHANGE);
  const ticket = reserveCheck(c, ctx, TOO_MANY_ATTEMPTS, `A password change for ${named(account)}`);
  let changed: boolean;

  try {
    const body = await v.body(c, passwordBody);
    const address = account.email || null;
    const outcome = await limitsOf(ctx).gate.checkPassword(ticket, address ?? NO_EMAIL, knownBrowserFor(c, ctx, install, address), () => install.people.changePassword(account.id, body.current, body.next), (done) => !done);

    if (outcome.refused !== null) throw new RateLimitError(refusalFor(outcome.refused));
    changed = outcome.value;
  } finally {
    ticket.release();
  }
  if (!changed) {
    audit(ctx, `A password change for ${named(account)} from ${client} was refused: the current password was wrong.`);
    // 400, not 401: the session is fine, only the typed password is wrong.
    throw invalid(say({ id: "htt783v7", defaultMessage: "That isn't the current password." }));
  }
  audit(ctx, `${named(account)} changed their password (from ${client}); their other browsers were signed out.`);
  // Every other browser of theirs is signed out; this one gets a fresh cookie for the same session: its kind and its end stay.
  try {
    signInAs(c, ctx, account.id, { kind: session.kind ?? "password", expiresAt: session.expiresAt });
  } catch (error) {
    // The session reached its end while the password was being changed: this browser is signed out with the rest.
    audit(ctx, `This browser of ${named(account)} wasn't signed in again after the password change: its session had ended.`);
    throw error;
  }
  return ok;
}

/** POST /api/auth/logout-all: the signed-in person, out of every browser. The operator's token signs everyone out, as it always did. */
export async function signOutEverywhere(c: Context, ctx: RouteContext): Promise<typeof ok> {
  const install = installOf(ctx);
  const caller = callerOf(c, ctx);

  if (caller?.kind === "person") {
    await install.people.signOut(caller.account.id);
    audit(ctx, `${named(caller.account)} signed out everywhere.`);
  } else {
    await install.people.signOutEveryone();
    audit(ctx, "Everyone was signed out (with the server's access token).");
  }
  signOutHere(c, ctx);
  return ok;
}

/**
 * GET /api/events for a signed-in person: what visitors sent through the
 * site's forms rides on "forms.submission" — for someone who may not read
 * the inbox only the fact that the inbox changed is passed on, never the
 * submission itself. The stream is held to the test a request is held to,
 * for as long as it is open: it ends when the person is signed out (that
 * browser, everywhere, or everyone at once, as putting a backup back does),
 * switched off or removed, and when the sign-in reaches its end. The browser
 * that started a restore follows its job by asking (`GET /api/jobs/:jobId`,
 * which it may for a while after being signed out), not on this stream.
 * Nothing else on the bus carries a submission's content or a key.
 */
export function eventAccess(c: Context, ctx: RouteContext): StreamAccess | undefined {
  const install = ctx.options.mode === "hosted" ? ctx.options.install : null;
  const caller = install ? callerOf(c, ctx) : null;

  if (!install || caller?.kind !== "person") return undefined;
  const { session } = caller;
  const current = () => {
    if (ctx.session.revoked.has(session.id)) return null;
    // As a request's cookie is read: not past its own end, and not from before everyone was last signed out at once.
    if (!sessionRunning(session) || !install.store.sessionValid(session)) return null;
    const account = install.store.account(caller.account.id);

    return account && !account.disabled && session.issuedAt > account.sessionsValidAfter ? account : null;
  };

  return {
    live: () => current() !== null,
    filter(event: ServerEvent) {
      const account = current();

      if (!account) return null;
      if (event.type === "forms.submission" && !roleMay(account.role, "publish")) {
        const { submission: _left, ...rest } = event;

        return rest;
      }
      return event;
    },
    onChange: (listener) => install.store.onSessionsChanged(listener),
  };
}

/** What a signed-in person is told when their account has every stream it may have open. */
export const TOO_MANY_WINDOWS = `Too many windows of the editor are open on this account: ${MAX_STREAMS_PER_ACCOUNT} is the limit. Close one of the others, and this one connects again.`;
/** The same for whoever holds the operator's token. */
export const TOO_MANY_TOKEN_STREAMS = `Too many event streams are open with this access token: ${MAX_STREAMS_PER_ACCOUNT} is the limit. Close one of the others first.`;

/**
 * GET /api/events on a hosted install: each signed-in account may hold so
 * many streams open, and the operator's token counts as one identity. Local
 * mode and the desktop app are one person on one computer: not counted.
 */
export function streamLimits(c: Context, ctx: RouteContext): StreamLimits {
  if (ctx.options.mode !== "hosted") return {};
  const caller = callerOf(c, ctx);

  if (caller?.kind === "person") return { owner: `account:${caller.account.id}`, refusal: TOO_MANY_WINDOWS };
  return caller?.kind === "token" ? { owner: "operator", refusal: TOO_MANY_TOKEN_STREAMS } : {};
}

export const accountsRoutes: Pick<RouteTable, AccountsRouteKey> = {
  // ── the signed-in person ───────────────────────────────────────────────
  "GET /api/account": async (c, ctx) => {
    const install = installOf(ctx);
    const session = install.people.session(personOf(c, ctx).account.id);

    if (!session) throw new AuthError(say({ id: "icnjx0og", defaultMessage: "Sign in to continue." }));
    return session;
  },

  "PATCH /api/account": async (c, ctx) => {
    const install = installOf(ctx);
    const { account } = personOf(c, ctx);
    const client = clientAddress(c, Boolean(ctx.options.trustProxy));
    const body = await v.body(c, profileBody);
    // The current password typed to change an e-mail goes through the same limits and the same checking as changing the password itself.
    // An account with no password has none to check: the change is refused without touching the limits.
    const checksPassword = body.email !== undefined && body.password !== undefined && install.store.account(account.id)?.passwordHash !== null;
    const ticket = checksPassword ? reserveCheck(c, ctx, TOO_MANY_ATTEMPTS, `An e-mail change for ${named(account)}`) : null;
    let updated: Awaited<ReturnType<Install["people"]["updateProfile"]>>;

    try {
      const update = () =>
        install.people.updateProfile(account.id, body).then(
          (value) => ({ ok: true as const, value }),
          (error: unknown) => ({ ok: false as const, error })
        );
      const address = account.email || null;
      const outcome = ticket ? await limitsOf(ctx).gate.checkPassword(ticket, address ?? NO_EMAIL, knownBrowserFor(c, ctx, install, address), update, (done) => !done.ok && done.error instanceof GalleyError && done.error.says(WRONG_CURRENT_PASSWORD)) : { refused: null, value: await update() };

      if (outcome.refused !== null) throw new RateLimitError(refusalFor(outcome.refused));
      if (!outcome.value.ok) {
        const { error } = outcome.value;

        if (error instanceof GalleyError && error.says(WRONG_CURRENT_PASSWORD)) audit(ctx, `An e-mail change for ${named(account)} from ${client} was refused: the current password was wrong.`);
        throw error;
      }
      updated = outcome.value.value;
    } finally {
      ticket?.release();
    }

    if (body.email !== undefined && updated.email !== account.email) {
      audit(ctx, `${named(updated)} changed the e-mail they sign in with.`);
      tellOldAddress(c, ctx, account.email, updated);
    }
    if (updated.name !== account.name) audit(ctx, `${named(account)} is now called ${updated.name}.`);
    return install.people.session(updated.id)!;
  },

  "POST /api/account/password": changeOwnPassword,
  "PATCH /api/account/sidebar": async (c, ctx) => {
    const install = installOf(ctx);
    const { account } = personOf(c, ctx);
    const body = await v.body(c, sidebarPreferenceBody);

    return install.people.setSidebarPreference(account.id, body);
  },
  "POST /api/account/identity/remove": removeOwnIdentity,

  // ── people ─────────────────────────────────────────────────────────────
  "GET /api/people": async (c, ctx) => {
    const install = installOf(ctx);
    const by = ownerOrToken(c, ctx, "with-provider");

    if (by) {
      // The removed list, newest first, with who removed each by name (never an e-mail).
      const removed = install.people
        .removed()
        .map((one) => ({ id: one.id, subject: one.subject, removedAt: one.removedAt, removedBy: one.removedBy ? (install.people.get(one.removedBy)?.name ?? null) || null : null }))
        .reverse();

      return { ...install.people.list(), removed, emailAvailable: linksAreEmailed(ctx) };
    }
    // The token, where a provider is set up: enough to bring a list kept elsewhere back in step. No names, no e-mails, no invitations.
    const accounts = install.people.forOperator(providerOf(ctx)!.issuer);

    audit(ctx, `${BY_TOKEN} read the list of people (${accounts.length} ${accounts.length === 1 ? "account" : "accounts"}).`);
    return c.json({ accounts });
  },

  "GET /api/people/by-identity": async (c, ctx) => {
    const install = installOf(ctx);
    const provider = providerOf(ctx);

    if (callerOf(c, ctx)?.kind !== "token") {
      personOf(c, ctx);
      throw forbidden(TOKEN_ONLY_LOOKUP);
    }
    if (!provider) throw notFound(NO_IDENTITY_PROVIDER);
    const subject = c.req.query("subject") ?? "";

    if (subject.length === 0 || subject.length > 255) throw invalid(say({ id: "jcutcivz", defaultMessage: "Give the subject to look up: ?subject='<'the provider's subject>, at most 255 characters." }));
    const found = install.people.byIdentity(provider.issuer, subject);
    const account = found ? install.people.get(found.id) : null;

    audit(ctx, `${BY_TOKEN} looked an account up by its identity: ${account ? named(account) : "no account has it"}.`);
    if (!found) throw notFound(say({ id: "r334xzc1", defaultMessage: "No account here has that identity." }));
    return { id: found.id, role: found.role, disabled: found.disabled };
  },

  "POST /api/people/invitations": async (c, ctx) => {
    const install = installOf(ctx);
    const { account: by } = personOf(c, ctx);
    const body = await v.body(c, inviteBody);
    // Decided before anything is made: without an address to build it from, no invitation is left half-made.
    const address = shownLinkAddress(c, ctx);
    const { sidebarPolicy, ...inviteRest } = body;
    const { invitation, link } = await install.people.invite(by.id, {
      ...inviteRest,
      ...(sidebarPolicy !== undefined ? { sidebarPolicy: sidebarPolicy === null ? null : normalizeSidebarPolicy(sidebarPolicy) } : {}),
    });
    const url = linkUrl(address, "invitation", link.code);
    const emailed = await deliver(
      ctx,
      // The invitee has no account yet: the install's default, else the inviting person's language.
      invitationEmail({ to: invitation.email, product: ctx.options.brand.productName, address, invitedBy: by.name, role: invitation.role, url, expiresAt: link.expiresAt }, recipientLanguage(null)),
      `an invitation from ${named(by)}`
    );

    if (emailed) await install.people.markEmailed(link.id, true);
    audit(ctx, `${named(by)} invited a new ${ROLE_NAMES[invitation.role]}${emailed ? "; the link was e-mailed" : ""}.`);
    return { invitation: { ...invitation, emailed }, link: { url, expiresAt: link.expiresAt, emailed } };
  },

  "DELETE /api/people/invitations/:invitationId": async (c, ctx) => {
    const install = installOf(ctx);
    const { account: by } = personOf(c, ctx);
    const id = c.req.param("invitationId") ?? "";

    if (!ID.test(id)) throw notFound(say({ id: "m22vt1pk", defaultMessage: "That invitation isn't open any more: it was used, taken back or it ran out." }));
    const taken = await install.people.cancelInvitation(by.id, id);

    audit(ctx, `${named(by)} took back an invitation for a new ${ROLE_NAMES[taken.role]}.`);
    return ok;
  },

  "PATCH /api/people/:accountId": async (c, ctx) => {
    const install = installOf(ctx);
    const by = ownerOrToken(c, ctx, "with-provider");
    const who = by ? named(by) : BY_TOKEN;
    const target = idParam(c, "accountId");
    const body = await v.body(c, changeBody);
    const provider = ctx.options.mode === "hosted" ? (ctx.options.oidc ?? null) : null;

    const viaProvider = Boolean(provider && install.store.account(target)?.identity?.issuer === provider.config.issuer);

    // Where someone signs in through the provider, it is authoritative for their role and their e-mail: it sets both at every sign-in.
    if (by && body.role !== undefined && viaProvider) {
      throw new GalleyError("conflict", say({ id: "atgtqdtf", defaultMessage: "This person's role is set at {name}, where they sign in, and comes with each sign-in. Change it there." }, { name: provider!.config.name }));
    }
    if (by && body.email !== undefined && viaProvider) {
      throw new GalleyError("conflict", say({ id: "tgdpl7i8", defaultMessage: "This person's e-mail comes from {name}, where they sign in, with each sign-in. Change it there." }, { name: provider!.config.name }));
    }
    const { sidebarPolicy, ...changeRest } = body;
    const { before, after } = await install.people.change(by?.id ?? null, target, {
      ...changeRest,
      ...(sidebarPolicy !== undefined ? { sidebarPolicy: sidebarPolicy === null ? null : normalizeSidebarPolicy(sidebarPolicy) } : {}),
    });

    if (before.email !== after.email) {
      audit(ctx, `${who} changed the e-mail ${named(after)} signs in with; their open links stopped working.`);
      tellOldAddress(c, ctx, before.email, after);
    }
    if (before.role !== after.role) audit(ctx, `${who} changed the role of ${named(before)} to ${ROLE_NAMES[after.role]}.`);
    if (before.disabled !== after.disabled) audit(ctx, after.disabled ? `${who} switched off ${named(after)}; they were signed out.` : `${who} switched ${named(after)} back on.`);
    if (by) return after;
    // The token is never shown a name or an e-mail.
    return c.json(install.people.forOperator(providerOf(ctx)!.issuer).find((account) => account.id === after.id)!);
  },

  "DELETE /api/people/:accountId": async (c, ctx) => {
    const install = installOf(ctx);
    const by = ownerOrToken(c, ctx, "with-provider");
    const target = idParam(c, "accountId");
    const provider = ctx.options.mode === "hosted" ? (ctx.options.oidc ?? null) : null;
    const stored = install.store.account(target);

    // Someone who signs in through the provider is removed by switching them off; deleting is the second step, for an account already off.
    if (by && provider && stored?.identity?.issuer === provider.config.issuer && !stored.disabled) {
      throw new GalleyError("conflict", say({ id: "t4qim5bw", defaultMessage: "Switch this person off first: someone who signs in through {name} is removed by switching them off, and deleted after that." }, { name: provider.config.name }));
    }
    const removed = await install.people.remove(by?.id ?? null, target);

    audit(ctx, `${by ? named(by) : BY_TOKEN} removed ${named(removed)}; they were signed out.`);
    return ok;
  },

  "DELETE /api/people/tombstones/:removedId": async (c, ctx) => {
    const install = installOf(ctx);
    const { account: by } = personOf(c, ctx);
    const id = c.req.param("removedId") ?? "";

    if (!ID.test(id)) throw notFound(say({ id: "hvbhihl7", defaultMessage: "That person isn't on the list of removed people any more. Reload the list." }));
    const taken = await install.people.unremove(id);

    audit(ctx, `${named(by)} let subject ${taken.subject} at ${taken.issuer} back: it may sign in again (as a new account) or be linked.`);
    return ok;
  },

  "POST /api/people/:accountId/password-link": async (c, ctx) => {
    const install = installOf(ctx);
    const { account: by } = personOf(c, ctx);
    const target = idParam(c, "accountId");
    const address = shownLinkAddress(c, ctx);
    const made = await install.people.passwordLink(by.id, target);
    const url = linkUrl(address, "password", made.link.code);
    const emailed = made.account.email
      ? await deliver(
          ctx,
          passwordLinkEmail({ to: made.account.email, product: ctx.options.brand.productName, address, url, expiresAt: made.link.expiresAt, ...(by.name ? { madeBy: by.name } : {}) }, recipientLanguage(accountLanguage(ctx, made.account.id))),
          `a new-password link for ${named(made.account)}`
        )
      : false;

    if (emailed) await install.people.markEmailed(made.link.id, true);
    audit(ctx, `${named(by)} made a new-password link for ${named(made.account)}${emailed ? "; it was e-mailed to them and not shown" : "; it couldn't be e-mailed, so it was shown to them to pass on"}.`);
    // A link that signs in as someone else stays with them: once it is in their inbox, it isn't handed to the asker too.
    return { url: emailed ? null : url, expiresAt: made.link.expiresAt, emailed };
  },

  "POST /api/people/:accountId/sign-out": async (c, ctx) => {
    const install = installOf(ctx);
    // Less than signing everyone out, which the token could always do.
    const by = ownerOrToken(c, ctx, "always");
    const target = idParam(c, "accountId");
    const account = install.people.get(target);

    if (!account) throw notFound(say({ id: "dfs0uovj", defaultMessage: "That person isn't on this editor any more. Reload the list." }));
    await install.people.signOut(target);
    if (target === by?.id) signOutHere(c, ctx);
    audit(ctx, `${by ? named(by) : BY_TOKEN} signed ${target === by?.id ? "themselves" : named(account)} out everywhere.`);
    return ok;
  },

  "POST /api/people/sign-out": async (c, ctx) => {
    const install = installOf(ctx);
    const { account: by } = personOf(c, ctx);

    await install.people.signOutEveryone();
    signOutHere(c, ctx);
    audit(ctx, `${named(by)} signed everyone out.`);
    return ok;
  },

  // ── custom roles ───────────────────────────────────────────────────────
  "GET /api/roles": async (_c, ctx) => {
    const install = installOf(ctx);

    return { roles: install.people.listRoles(), presets: SIDEBAR_PRESET_LIST };
  },

  "POST /api/roles": async (c, ctx) => {
    const install = installOf(ctx);
    const by = ownerOrToken(c, ctx, "always");
    const body = await v.body(c, createRoleBody);
    const created = await install.people.createRole(by?.id ?? null, body);

    audit(ctx, `${by ? named(by) : BY_TOKEN} created custom role “${created.name}” (${ROLE_NAMES[created.baseRole]}).`);
    return created;
  },

  "PATCH /api/roles/:roleId": async (c, ctx) => {
    const install = installOf(ctx);
    const by = ownerOrToken(c, ctx, "always");
    const roleId = c.req.param("roleId") ?? "";

    if (!ID.test(roleId)) throw notFound(say({ id: "bleh8syh", defaultMessage: "That custom role isn't on this editor any more. Reload the list." }));
    const body = await v.body(c, updateRoleBody);
    const updated = await install.people.updateRole(by?.id ?? null, roleId, body);

    audit(ctx, `${by ? named(by) : BY_TOKEN} updated custom role “${updated.name}” (${ROLE_NAMES[updated.baseRole]}).`);
    return updated;
  },

  "DELETE /api/roles/:roleId": async (c, ctx) => {
    const install = installOf(ctx);
    const by = ownerOrToken(c, ctx, "always");
    const roleId = c.req.param("roleId") ?? "";

    if (!ID.test(roleId)) throw notFound(say({ id: "bleh8syh", defaultMessage: "That custom role isn't on this editor any more. Reload the list." }));
    const existing = install.people.listRoles().find((candidate) => candidate.id === roleId);

    await install.people.deleteRole(by?.id ?? null, roleId);
    audit(ctx, `${by ? named(by) : BY_TOKEN} deleted custom role${existing ? ` “${existing.name}”` : ""}.`);
    return ok;
  },

  // ── one-time links: the code is the proof ──────────────────────────────
  "POST /api/auth/link/check": async (c, ctx) => {
    const install = installOf(ctx);
    const client = clientAddress(c, Boolean(ctx.options.trustProxy));
    const key = clientKeyOf(c, Boolean(ctx.options.trustProxy));

    if (ctx.limiter.blocked(key)) throw new RateLimitError(TOO_MANY_ATTEMPTS);
    const body = await v.body(c, checkBody);

    // Asked again after the body is read: from here to the failure being counted nothing is awaited.
    if (ctx.limiter.blocked(key)) throw new RateLimitError(TOO_MANY_ATTEMPTS);
    try {
      return install.people.checkLink(body.code);
    } catch (error) {
      if (error instanceof GalleyError && error.says(LINK_REFUSED)) {
        ctx.limiter.fail(key);
        audit(ctx, `A one-time link opened from ${client} was refused.`);
      }
      throw error;
    }
  },

  "POST /api/auth/link": async (c, ctx) => {
    const install = installOf(ctx);
    const client = clientAddress(c, Boolean(ctx.options.trustProxy));
    const key = clientKeyOf(c, Boolean(ctx.options.trustProxy));

    if (ctx.limiter.blocked(key)) throw new RateLimitError(TOO_MANY_ATTEMPTS);
    const body = await v.body(c, useBody);

    if (ctx.limiter.blocked(key)) throw new RateLimitError(TOO_MANY_ATTEMPTS);
    let used: Awaited<ReturnType<Install["people"]["useLink"]>>;

    try {
      used = await install.people.useLink(body.code, { password: body.password, ...(body.name !== undefined ? { name: body.name } : {}) });
    } catch (error) {
      if (error instanceof GalleyError && error.says(LINK_REFUSED)) {
        ctx.limiter.fail(key);
        audit(ctx, `A one-time link used from ${client} was refused.`);
      }
      throw error;
    }
    const provider = ctx.options.mode === "hosted" ? (ctx.options.oidc ?? null) : null;

    // The server's way back in, without a password: a recovery session as long as one through the provider, and nothing else changed.
    if (used.kind === "sign-in") signInAs(c, ctx, used.account.id, { kind: "recovery", lastsMs: (provider?.config.sessionHours ?? 12) * 60 * 60_000 });
    else signInAs(c, ctx, used.account.id);
    await install.people.noteSignIn(used.account.id).catch(() => undefined);
    audit(
      ctx,
      used.kind === "invitation"
        ? `${named(used.account)} accepted an invitation and signed in (from ${client}).`
        : used.kind === "sign-in"
          ? `${named(used.account)} signed in with the link \`serve --reset-password\` made (from ${client}), without a password.`
          : `${named(used.account)} chose a new password through a one-time link (from ${client}); their other browsers were signed out.`
    );
    return ok;
  },

  "POST /api/auth/forgot": async (c, ctx) => {
    const install = installOf(ctx);
    const off = passwordsOffRefusal(ctx);

    if (off) throw off;
    const client = clientKeyOf(c, Boolean(ctx.options.trustProxy));
    const limits = limitsOf(ctx);

    if (limits.forgotClient.blocked(client)) throw new RateLimitError(say({ id: "w5uoic4b", defaultMessage: "Too many requests. Wait {minutes, plural, one {# minute} other {# minutes}}, then try again." }, { minutes: FORGOT_CLIENT_WINDOW_MS / 60_000 }));
    limits.forgotClient.fail(client);
    const body = await v.body(c, forgotBody);
    const emailAvailable = linksAreEmailed(ctx);

    if (emailAvailable) {
      const address = body.email.trim().toLowerCase();
      // Only ever the configured address: nothing this request says about itself goes into a link.
      const editor = ctx.options.publicOrigin!;
      const url = (secret: string) => linkUrl(editor, "password", secret);

      // In the background: the answer is the same, and as quick, whether or not the address has an account.
      void (async () => {
        if (limits.forgotEmail.blocked(address)) return;
        limits.forgotEmail.fail(address);
        const made = await install.people.forgot(address);

        if (!made) return;
        const sent = await deliver(
          ctx,
          passwordLinkEmail({ to: made.account.email, product: ctx.options.brand.productName, address: editor, url: url(made.link.code), expiresAt: made.link.expiresAt }, recipientLanguage(accountLanguage(ctx, made.account.id))),
          `a new-password link ${named(made.account)} asked for`
        );

        await install.people.markEmailed(made.link.id, sent);
        audit(ctx, `${named(made.account)} asked for a new-password link${sent ? "; it was e-mailed" : ", but the e-mail couldn't be sent"}.`);
      })().catch((error: unknown) => audit(ctx, `A new-password link someone asked for couldn't be made: ${error instanceof Error ? error.message : String(error)}`));
    }
    return { ok: true, emailAvailable };
  },
};
