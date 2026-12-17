/**
 * Who a published version is recorded as. The most specific choice wins:
 *
 *   0. on a hosted install, the signed-in person whose request it is
 *      (`withAccountAuthor`, set by the server for the whole request and the
 *      work it starts),
 *   1. this site's own author (Site settings › Connections),
 *   2. the site repository's own git settings (`git config --local`),
 *   3. the app's author (App settings › You), when someone saved one,
 *   4. this computer's global git identity,
 *   5. a neutral "Site editor".
 *
 * One setting turns 0 and 1 around: a site's own author saved with
 * `forAccounts` is also the author of what signed-in people publish. Some
 * hosts put a version online only when its author is an account they know,
 * which a person who edits the site may not have. The person isn't lost:
 * they are kept as `person`, and publish.ts names them in the version.
 *
 * A repository that names its author on purpose (a team's shared identity,
 * a client's bot account) is honoured over the app-wide setting; the app's
 * setting still beats whatever the computer happens to be configured with.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { tidyName } from "../install/names";
import type { SettingsService, SiteService } from "../types";

export type AuthorSource = "account" | "site" | "repository" | "app" | "machine" | "default";

export interface Identity {
  name: string;
  email: string;
}

export interface ChosenAuthor extends Identity {
  from: AuthorSource;
  /** The signed-in person whose work it is, when it is recorded under the site's own author instead of theirs. */
  person?: Identity;
}

/** A site's own author, as saved. */
export interface SiteOwnAuthor extends Identity {
  /** Also the author of what signed-in people publish (hosted installs). Absent: they publish under their own names. */
  forAccounts?: boolean;
}

/** The layers that live outside the repository: the site's own author and the app's, as saved (never filled in). */
export interface AuthorLayers {
  site?: SiteOwnAuthor | null;
  app?: Identity | null;
}

export const DEFAULT_AUTHOR: Identity = { name: "Site editor", email: "site-editor@localhost" };

// A publishing name is shown beside every version it made: kept, like a person's name, without what nobody sees (install/names.ts).
const complete = (identity: Partial<Identity> | null | undefined): identity is Identity => Boolean(tidyName(identity?.name ?? "") && identity?.email?.trim());
const clean = (identity: Identity): Identity => ({ name: tidyName(identity.name), email: identity.email.trim() });

export function chooseAuthor(layers: { site?: Partial<Identity> | null; repository?: Partial<Identity> | null; app?: Partial<Identity> | null; machine?: Partial<Identity> | null }): ChosenAuthor {
  for (const from of ["site", "repository", "app", "machine"] as const) {
    const identity = layers[from];

    if (complete(identity)) return { ...clean(identity), from };
  }
  return { ...DEFAULT_AUTHOR, from: "default" };
}

/** Who a signed-in person's work is recorded as: themselves, unless the site's own author is set to stand for everyone. */
export function authorForPerson(person: Identity, site: SiteOwnAuthor | null | undefined): ChosenAuthor {
  return site?.forAccounts === true && complete(site) ? { ...clean(site), from: "site", person } : { ...person, from: "account" };
}

const accountAuthor = new AsyncLocalStorage<Identity>();

/**
 * Runs `run` as the signed-in person: everything it records in a repository
 * — a publish, undoing one, the work it starts that outlives the request —
 * carries their name and e-mail. Like the site's scope (site/scope.ts) it
 * follows the asynchronous work, so no id has to be threaded through.
 *
 * Someone with an e-mail and no name yet is still themselves: their e-mail
 * address stands in for the name, so nothing they record falls back to the
 * site's author, the repository's or the app's, which are other people's
 * names. An identity with no e-mail (the owner of an install from before
 * accounts) changes nothing, as before.
 */
export function withAccountAuthor<T>(identity: Partial<Identity> | null, run: () => T): T {
  const email = identity?.email?.trim() ?? "";

  return email ? accountAuthor.run({ name: tidyName(identity?.name ?? "") || email, email }, run) : run();
}

/** Runs `run` as nobody's work: what it records later falls back to the site's, the repository's or the app's author. */
export function withoutAccountAuthor<T>(run: () => T): T {
  return accountAuthor.exit(run);
}

/** The signed-in person whose work this is, or null outside such a request (local mode, a script's token, a timer). */
export function currentAccountAuthor(): Identity | null {
  return accountAuthor.getStore() ?? null;
}

/**
 * Who a version the app puts live on its own is recorded as, when no request
 * names one: the signed-in person, then the site repository's git author,
 * then the app's saved author, then the app itself. Publish records it as it
 * records any author (above).
 */
export async function versionAuthor(site: Pick<SiteService, "gitStatus">, settings?: Pick<SettingsService, "get">): Promise<Identity> {
  const account = currentAccountAuthor();

  if (account?.name && account.email) return { name: account.name, email: account.email };
  const git = await site.gitStatus().catch(() => null);

  if (git?.author?.name && git.author.email) return { name: git.author.name, email: git.author.email };
  const saved = await settings?.get().catch(() => null);

  if (saved?.author?.name && saved.author.email) return { name: saved.author.name, email: saved.author.email };
  return { name: "Galley", email: "galley@localhost" };
}
