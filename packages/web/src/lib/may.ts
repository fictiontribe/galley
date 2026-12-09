/**
 * "May this person do that?" — answered from the one table the server
 * enforces (`@galley/core/install/route-access`), never from a list of our
 * own. Screens hide what the signed-in person can't use rather than offer it
 * and be refused.
 *
 * Local mode, the desktop app, and a hosted server from before accounts have
 * no `meta.account`: one person, everything allowed, every screen exactly as
 * before.
 */
import { useCallback } from "react";
import type { ApiRouteKey } from "@galley/core/api";
import type { MetaInfo } from "@galley/core/types";
import { roleMay, type AccessLevel, type AccountRole, type AccountSession } from "@galley/core/install/accounts";
import { BUILD_MODE_LEVEL, SITE_SETTINGS_LEVEL, roleMayCall } from "@galley/core/install/route-access";
import { currentIntl, message, type Descriptor } from "./intl";
import { useMeta } from "./stores/meta";

/** The signed-in person on a hosted install with accounts; null everywhere else. */
export function accountOf(meta: MetaInfo | null | undefined): AccountSession | null {
  return meta?.mode === "hosted" && meta.account ? meta.account : null;
}

/** Whether the signed-in person may call `route`. Always true where there are no accounts. */
export function mayCall(meta: MetaInfo | null | undefined, route: ApiRouteKey): boolean {
  const account = accountOf(meta);
  return account ? roleMayCall(account.role, route) : true;
}

/** `may(route)` for the person signed in now; re-renders when who that is changes. */
export function useMay(): (route: ApiRouteKey) => boolean {
  const role = useMeta((s) => accountOf(s.meta)?.role ?? null);
  return useCallback((route: ApiRouteKey) => (role ? roleMayCall(role, route) : true), [role]);
}

/**
 * Whether the signed-in person has `level`. For what a route can't say by
 * itself — what a request asks for: build mode (`BUILD_MODE_LEVEL`), the
 * site's settings file whichever way it is written (`SITE_SETTINGS_LEVEL`).
 * Always true where there are no accounts.
 */
export function mayLevel(meta: MetaInfo | null | undefined, level: AccessLevel): boolean {
  const account = accountOf(meta);
  return account ? roleMay(account.role, level) : true;
}

/** `mayLevel(level)` for the person signed in now; re-renders when who that is changes. */
export function useMayLevel(): (level: AccessLevel) => boolean {
  const role = useMeta((s) => accountOf(s.meta)?.role ?? null);
  return useCallback((level: AccessLevel) => (role ? roleMay(role, level) : true), [role]);
}

/** Whether this person may have the assistant (or anything else) change the site's code and design. Whether the site allows it is the site's own setting, asked separately. */
export function useMayBuild(): boolean {
  return useMayLevel()(BUILD_MODE_LEVEL);
}

/** Whether this person may change the site's settings file, by any screen. */
export function useMaySiteSettings(): boolean {
  return useMayLevel()(SITE_SETTINGS_LEVEL);
}

/**
 * Whether the signed-in person's custom role shows the screen `id`
 * (app/nav.ts). Always true without one, and everywhere without accounts.
 * Only what the app shows them: what they may do is `useMay`'s.
 */
export function useShows(): (id: string) => boolean {
  const screens = useMeta((s) => accountOf(s.meta)?.customRole?.screens ?? null);
  return useCallback((id: string) => screens === null || screens.includes(id), [screens]);
}

/** The signed-in person on a hosted install with accounts, or null. */
export function useAccount(): AccountSession | null {
  return useMeta((s) => accountOf(s.meta));
}

/** What each built-in role is for, in one line: People's role menu, invitations, Your account, the role dialog. */
export const ROLE_LINES: Record<AccountRole, Descriptor> = {
  /* i18n: What the Owner role may do, in one line under its name (People's role menu, an invitation, Your account). Owner is a
     role name. "The server page" is the hosted editor's People and server page. */
  owner: message({ id: "z1lj2v4w", defaultMessage: "Everything, including the people who can sign in, stored keys, backups and the server page." }),
  /* i18n: What the Editor role may do, in one line under its name (People's role menu, an invitation, Your account, the role
     dialog). Editor is a role name (not the app); Proof and the inbox are screens of the app. */
  editor: message({ id: "oucu1miu", defaultMessage: "Edits the site, checks changes in Proof, publishes, and reads the inbox." }),
  /* i18n: What the Contributor role may do, in one line under its name (People's role menu, an invitation, Your account, the
     role dialog). Contributor, editor and owner are role names; Proof is a screen of the app. */
  contributor: message({ id: "v3glqrfq", defaultMessage: "Edits the site and sees changes in Proof. An editor or owner publishes them." }),
};

/** A built-in role's name on its own (a label, a menu choice), in the language showing. In a sentence, select on the role code there instead. */
export function roleName(role: AccountRole): string {
  return currentIntl().formatMessage(
    /* i18n: A built-in role's name on its own: People's role menu and list, an invitation, Your account. Owner, Editor and
       Contributor are role names (glossary terms); Editor is the role, not the app. */
    { id: "fqd1ggxg", defaultMessage: "{role, select, owner {Owner} editor {Editor} other {Contributor}}" },
    { role },
  );
}
