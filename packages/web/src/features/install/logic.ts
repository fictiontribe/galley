/**
 * The hosted install's screens, decided without a browser: what first run
 * shows next, what a repository check means in plain words, what a
 * password needs. Copy follows brand/voice.md — "the repository", "key",
 * "version", "the server"; never commit, branch, deploy or container.
 */
import { MIN_INSTALL_PASSWORD_LENGTH, type InstallFixed, type SetupStatus, type SiteAccess, type SiteAccessCheck, type SiteConnectRequest } from "@galley/core/install/types";
import { currentIntl, message } from "@/lib/intl";

// ─────────────────────────────────────────────────────────────── first run

/** The numbered steps of first run, as the step list shows them (each label formatted where it shows). */
export const SETUP_STEPS = [
  { id: "password", label: /* i18n: First run's step list, step 1: making the owner's account. Short. */ message({ id: "t8y0kha9", defaultMessage: "Your account" }) },
  { id: "site", label: /* i18n: First run's step list, step 2: connecting the site's repository. Short. */ message({ id: "gyp1qbj8", defaultMessage: "Site" }) },
  { id: "details", label: /* i18n: First run's step list, step 3: the publishing name, live address and the assistant's key. Short. */ message({ id: "lr6g1y7p", defaultMessage: "Details" }) },
] as const;

export type SetupStepId = (typeof SETUP_STEPS)[number]["id"];

/** Why /setup can't go on, when the server refused to say where first run is. */
export type SetupBlock =
  /** Opened without the setup link and without being signed in. */
  | "no-link"
  /** The link's code was refused: used up, or not this install's. */
  | "bad-link";

/** A refusal of GET /api/setup, read as what the person should do. */
export function setupBlock(status: number, hadCode: boolean): SetupBlock | null {
  if (status !== 401 && status !== 403) return null;
  return hadCode ? "bad-link" : "no-link";
}

/** A new password's problem, or null when it will do. Typed twice: see SetupScreen's PasswordStep. */
export function passwordProblem(password: string, again: string): string | null {
  const intl = currentIntl();
  if (password.length < MIN_INSTALL_PASSWORD_LENGTH) {
    return intl.formatMessage(
      // i18n: Error under a new password (first run, Your account, an invitation, People and server) when it is too short. {count} is the fewest characters allowed (12).
      { id: "a51jue6q", defaultMessage: "Use at least {count, plural, one {# character} other {# characters}}." },
      { count: MIN_INSTALL_PASSWORD_LENGTH },
    );
  }
  // i18n: Error under a new password typed twice, when the two differ.
  if (again !== password) return intl.formatMessage({ id: "i52wkhsi", defaultMessage: "The two passwords don’t match. Type the same one twice." });
  return null;
}

/** A backup passphrase's problem, or null. It seals stored keys, so it is held to the password's length. */
export function passphraseProblem(passphrase: string, again: string): string | null {
  const intl = currentIntl();
  if (passphrase.length < MIN_INSTALL_PASSWORD_LENGTH) {
    return intl.formatMessage(
      // i18n: Error in the Download a backup dialog when the passphrase (which seals the backup file; not the sign-in password) is too short. {count} is the fewest characters allowed (12).
      { id: "kx0hjuvg", defaultMessage: "Use at least {count, plural, one {# character} other {# characters}}." },
      { count: MIN_INSTALL_PASSWORD_LENGTH },
    );
  }
  // i18n: Error in the Download a backup dialog when the passphrase (which seals the backup file; not the sign-in password) was typed differently the second time.
  if (again !== passphrase) return intl.formatMessage({ id: "hcq8tqrp", defaultMessage: "The two passphrases don’t match. Type the same one twice." });
  return null;
}

export type SiteSource = "existing" | "starter";

/** What the "Connect the site" form holds. The access token is kept apart: it never goes into storage. */
export interface SiteDraft {
  source: SiteSource;
  repository: string;
  /** The folder inside the repository that holds the site; empty: the top. */
  folder: string;
  access: "deploy-key" | "token";
  starter: string | null;
  look: string | null;
  name: string;
}

export function emptySiteDraft(): SiteDraft {
  return { source: "existing", repository: "", folder: "", access: "deploy-key", starter: null, look: null, name: "" };
}

/** The request body for check and connect. */
export function connectRequest(draft: SiteDraft, token: string): SiteConnectRequest {
  const request: SiteConnectRequest = { repository: draft.repository.trim(), access: draft.access };
  // A starter always goes to the top of an empty repository. Otherwise the folder is said every time — empty for the top — so it can't be dropped on the way.
  if (draft.source === "existing") request.folder = draft.folder.trim();
  if (draft.access === "token") request.token = token.trim();
  if (draft.source === "starter" && draft.starter) {
    request.starter = { id: draft.starter, ...(draft.look ? { look: draft.look } : {}), ...(draft.name.trim() ? { name: draft.name.trim() } : {}) };
  }
  return request;
}

/** What still stops the form from being checked or connected, or null. */
export function siteDraftProblem(draft: SiteDraft, token: string, looksLikeRepository: (address: string) => boolean): string | null {
  const intl = currentIntl();
  // i18n: Error in first run's Connect the site form when the Repository address field is empty.
  if (!draft.repository.trim()) return intl.formatMessage({ id: "vs4nygqj", defaultMessage: "Paste the repository’s address." });
  if (!looksLikeRepository(draft.repository)) {
    // i18n: Error in first run's Connect the site form when the Repository address can't be one. git@github.com:you/site.git and https://github.com/you/site are sample addresses: keep them as they are.
    return intl.formatMessage({ id: "jfstandz", defaultMessage: "That doesn’t look like a repository address. It should look like git@github.com:you/site.git or https://github.com/you/site." });
  }
  // i18n: Error in first run's Connect the site form when Start from a starter is chosen but no starter (a ready-made site) is picked.
  if (draft.source === "starter" && !draft.starter) return intl.formatMessage({ id: "u0b75mb2", defaultMessage: "Choose a starter." });
  // i18n: Error in first run's Connect the site form when the Access token field (a key made on the code host) is empty.
  if (draft.access === "token" && !token.trim()) return intl.formatMessage({ id: "xsm978tk", defaultMessage: "Paste the access token." });
  return null;
}

export type CheckTone = "success" | "warning" | "danger";

/** A repository check in plain words, with how far it lets the person go. */
export function describeCheck(check: SiteAccessCheck, source: SiteSource, access: SiteAccess): { tone: CheckTone; text: string; canConnect: boolean } {
  const intl = currentIntl();
  // The server's own message, when it has one, is already in the person's language.
  if (!check.reachable) {
    const fallback =
      access === "deploy-key"
        ? /* i18n: Result of Check in first run's Connect the site, when the repository refused this editor's own key (an SSH key the editor made). */ intl.formatMessage({
            id: "i7p92462",
            defaultMessage: "The repository didn’t answer this editor’s key. Add the key to the repository with write access, then check again.",
          })
        : /* i18n: Result of Check in first run's Connect the site, when the repository refused the access token (a key made on the code host). */ intl.formatMessage({
            id: "f9baqapo",
            defaultMessage: "The repository didn’t accept the access token. Check the address, and that the token can read and write this repository.",
          });
    return { tone: "danger", text: check.message ?? fallback, canConnect: false };
  }
  if (check.writable === false) {
    return {
      tone: "danger",
      text:
        check.message ??
        (access === "deploy-key"
          ? /* i18n: Result of Check in first run's Connect the site, when this editor's own key can read the repository but not send changes to it. */ intl.formatMessage({
              id: "d6qtzkyx",
              defaultMessage: "The repository can be read, but it won’t accept changes from this editor. Allow write access for the key, then check again.",
            })
          : /* i18n: Result of Check in first run's Connect the site, when the access token (a key made on the code host) can read the repository but not send changes to it. */ intl.formatMessage({
              id: "zgeoa762",
              defaultMessage: "The repository can be read, but the access token can’t send changes to it. Give it write access, then check again.",
            })),
      canConnect: false,
    };
  }
  if (source === "starter" && !check.empty) {
    return {
      tone: "danger",
      // i18n: Result of Check in first run's Connect the site, when Start from a starter is chosen but the repository already has a site in it. A starter is a ready-made site.
      text: intl.formatMessage({ id: "pzn26ktm", defaultMessage: "This repository already holds a site. A starter needs an empty repository — make a new one, or connect this one as it is." }),
      canConnect: false,
    };
  }
  if (source === "existing" && check.empty) {
    return {
      tone: "warning",
      // i18n: Result of Check in first run's Connect the site, when an existing site was chosen but the repository is empty. Start from a starter is the choice above, quoted as it is labelled.
      text: intl.formatMessage({ id: "qhvsfrjq", defaultMessage: "This repository is empty, so there’s no site in it to edit. To begin one, choose Start from a starter." }),
      canConnect: false,
    };
  }
  const answered =
    check.writable === null
      ? /* i18n: Result of Check in first run's Connect the site, when the repository answered but whether it takes changes can't be known until the first publish. */ intl.formatMessage({
          id: "jqkojehc",
          defaultMessage: "The repository answered. Whether it accepts changes shows the first time you publish.",
        })
      : /* i18n: Result of Check in first run's Connect the site, when the repository answered and will take changes from this editor. */ intl.formatMessage({
          id: "hcbigtcu",
          defaultMessage: "The repository answered. It will accept changes from this editor.",
        });
  return { tone: check.message ? "warning" : "success", text: check.message ?? answered, canConnect: true };
}

/** How the install reaches its repository, as a person reads it. */
export function accessWords(access: SiteAccess): string {
  const intl = currentIntl();
  // i18n: People and server, beside “Reached with”: the repository is reached with an SSH key this editor made.
  if (access === "deploy-key") return intl.formatMessage({ id: "tdd0c4xo", defaultMessage: "This editor’s own key" });
  // i18n: People and server, beside “Reached with”: the repository is reached with an access token made on the code host (GitHub, GitLab…).
  if (access === "token") return intl.formatMessage({ id: "cqi98vp2", defaultMessage: "An access token from the code host" });
  // i18n: People and server, beside “Reached with”: no repository is connected yet.
  return intl.formatMessage({ id: "e1x8qafj", defaultMessage: "Not connected yet" });
}

/** Whether something was set by whoever runs the server (and so can't be changed in the app). */
export function isFixed(fixed: InstallFixed[] | undefined, what: InstallFixed): boolean {
  return Boolean(fixed?.includes(what));
}

/** The body of PUT /api/setup/details: only what isn't fixed, only what changed (an emptied address is cleared). */
export function detailsRequest(status: Pick<SetupStatus, "fixed" | "liveUrl">, form: { name: string; email: string; liveUrl: string }): { author?: { name: string; email: string }; liveUrl?: string | null } {
  const body: { author?: { name: string; email: string }; liveUrl?: string | null } = {};
  if (!isFixed(status.fixed, "author")) body.author = { name: form.name.trim(), email: form.email.trim() };
  if (!isFixed(status.fixed, "liveUrl")) {
    const next = form.liveUrl.trim() || null;
    if (next !== (status.liveUrl ?? null)) body.liveUrl = next;
  }
  return body;
}

/** What's wrong with the details form, field by field. */
export function detailsProblems(status: Pick<SetupStatus, "fixed">, form: { name: string; email: string; liveUrl: string }): { name?: string; email?: string; liveUrl?: string } {
  const intl = currentIntl();
  const problems: { name?: string; email?: string; liveUrl?: string } = {};
  if (!isFixed(status.fixed, "author")) {
    if (!form.name.trim()) {
      problems.name = /* i18n: Error under Name in first run's A few details, when it is empty: the name versions are published under. */ intl.formatMessage({ id: "txeombag", defaultMessage: "Enter the name to publish under." });
    }
    if (!form.email.trim()) {
      problems.email = /* i18n: Error under Email in first run's A few details, when it is empty: the e-mail versions are published under. */ intl.formatMessage({ id: "hn3gr0jp", defaultMessage: "Enter the email to publish under." });
    } else if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) {
      problems.email = /* i18n: Error under Email in first run's A few details, when it isn't an e-mail address. name@example.com is a sample address: keep it as it is. */ intl.formatMessage({
        id: "yg1sy4cp",
        defaultMessage: "That email address is missing something. It should look like name@example.com.",
      });
    }
  }
  const live = form.liveUrl.trim();
  if (live && !isFixed(status.fixed, "liveUrl") && !/^https?:\/\/[^\s/]+/.test(live)) {
    problems.liveUrl = /* i18n: Error under Live address in first run's A few details. https:// and https://www.example.com are the start of a web address and a sample address: keep them as they are. */ intl.formatMessage({
      id: "afx7s2af",
      defaultMessage: "Start the address with https://, like https://www.example.com.",
    });
  }
  return problems;
}

// ─────────────────────────────────────────────────────────────── the Install page

/** The Install page's name: with accounts it is first where people are invited, so it says so. */
export function serverPageName(accounts: boolean): string {
  return accounts
    ? /* i18n: Name of a hosted editor's page for who can sign in, backups and the server's details: in the sidebar, the account menu, the palette and its heading. Glossary term. */ currentIntl().formatMessage({ id: "con0dfg6", defaultMessage: "People and server" })
    : /* i18n: Name of the same page (People and server) on a hosted editor without accounts, where it has no people: in the sidebar, the palette and its heading. Short. */ currentIntl().formatMessage({ id: "nhdf0tw1", defaultMessage: "Server" });
}

/** "site-backup-2026-11-23.bin" when the server doesn't name the file. */
export function backupFileName(disposition: string | null, slug: string, now: Date = new Date()): string {
  const match = disposition ? /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition) : null;
  if (match?.[1]) return decodeURIComponent(match[1]);
  const day = now.toISOString().slice(0, 10);
  return `${slug}-backup-${day}.bin`;
}
