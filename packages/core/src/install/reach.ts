/**
 * How a hosted install reaches its site's repository, as the server's
 * environment says at start, and nothing else: GALLEY_SITE_TOKEN_COMMAND and
 * its companions, GALLEY_MIRROR_DIR, and the address the operator gives in
 * the environment (GALLEY_SITE_REPOSITORY, GALLEY_SITE_BRANCH,
 * GALLEY_SITE_REPOSITORY_REPIN). Read from the environment handed to the
 * server only: never from the GALLEY_INSTALL_CONFIG file (which may sit where
 * the site's code can write), the install's state or a route.
 */
import { english } from "../messages/said";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { GalleyError } from "../errors";
import { MIRROR_DIR, sslVerifyOff } from "./copy";
import { checkOwnedPath, insideDataFolder } from "./owned-path";
import { readTokenCommand, TOKEN_COMMAND, TOKEN_COMMAND_ENV, TOKEN_COMMAND_HOME, type TokenCommandSettings } from "./token-command";

export const REPIN = "GALLEY_SITE_REPOSITORY_REPIN";

/** The names of this seam: hidden from the site's commands (not secrets, but where the keys come from is nobody else's business). */
export const REACH_ENV_NAMES = [TOKEN_COMMAND, TOKEN_COMMAND_ENV, TOKEN_COMMAND_HOME, MIRROR_DIR, REPIN] as const;

export interface ReachSettings {
  /** The checked command, or null. */
  command: TokenCommandSettings | null;
  /** Where the editor keeps its copy; `dir` null: nowhere outside the data folder. `problem`: set but can't be used (every call with the code host is refused). */
  mirror: { dir: string | null; fallback: boolean; problem: string | null };
  /** The values the handed environment gives (never the file's). */
  environment: { repository: string | null; branch: string | null; repin: string | null; token: string | null };
  /** The operator's GIT_CONFIG_* turn certificate checks off (said once with a stored key; refused with the command). */
  sslVerifyOff: boolean;
  notices: string[];
}

function refused(message: string): GalleyError {
  return new GalleyError("invalid", english(message));
}

const value = (env: NodeJS.ProcessEnv, name: string) => {
  const raw = env[name]?.trim();

  return raw ? raw : null;
};

/** The fallback folder for the copy: under the system's temporary folder, named after the data folder. Null when that is inside the data folder. */
export function fallbackMirrorDir(dataDir: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const base = env.TMPDIR?.trim() || tmpdir();

  if (insideDataFolder(base, dataDir)) return null;
  return join(base, `galley-copy-${createHash("sha256").update(dataDir).digest("hex").slice(0, 16)}`);
}

/**
 * The settings, checked. Throws a GalleyError with the sentence the operator
 * reads when the server can't start with them.
 */
export function readReach(env: NodeJS.ProcessEnv, dataDir: string, platform: NodeJS.Platform = process.platform): ReachSettings {
  const notices: string[] = [];
  const { settings: command, notices: commandNotices } = readTokenCommand(env, dataDir, platform);

  notices.push(...commandNotices);
  const repository = value(env, "GALLEY_SITE_REPOSITORY");
  const branch = value(env, "GALLEY_SITE_BRANCH");
  const repin = value(env, REPIN);
  const token = value(env, "GALLEY_SITE_TOKEN");
  const off = sslVerifyOff(env);

  if (command) {
    if (token) throw refused(`${TOKEN_COMMAND} and GALLEY_SITE_TOKEN are both set: one way to get a key. Unset GALLEY_SITE_TOKEN.`);
    const access = value(env, "GALLEY_SITE_ACCESS");

    if (access === "deploy-key") throw refused(`${TOKEN_COMMAND} is for access keys over HTTPS, and GALLEY_SITE_ACCESS is “deploy-key”. Use one or the other.`);
    if (!repository) throw refused(`${TOKEN_COMMAND} needs GALLEY_SITE_REPOSITORY in the server's environment, at every start: the address the key goes to is the one you give there, never one read from the data folder.`);
    if (!/^https:\/\//i.test(repository)) throw refused(`${TOKEN_COMMAND} is for access keys over HTTPS: GALLEY_SITE_REPOSITORY must be the repository's https:// address.`);
    let url: URL;

    try {
      url = new URL(repository);
    } catch {
      throw refused("GALLEY_SITE_REPOSITORY isn't a valid address.");
    }
    if (url.username || url.password) throw refused(`GALLEY_SITE_REPOSITORY has a user name or a key in it. With ${TOKEN_COMMAND} the key comes from the program: give the address alone.`);
    if (off) throw refused(`${TOKEN_COMMAND} can't be used while git's certificate checks are off (http.sslVerify=false in GIT_CONFIG_*): the key would go to whoever answers.`);
  } else if (off) {
    notices.push("git's certificate checks are off for the editor's calls with the code host (http.sslVerify=false in GIT_CONFIG_*): its access key goes to whoever answers at that address.");
  }
  if (env.GIT_SSL_NO_VERIFY !== undefined) {
    notices.push("GIT_SSL_NO_VERIFY is set, but the editor's calls with the code host don't get it, so git checks the code host's certificate there. For a certificate of your own, give its CA in GIT_SSL_CAINFO.");
  }
  // GALLEY_MIRROR_DIR: required with the command; otherwise a folder under the system's temporary folder.
  const given = value(env, MIRROR_DIR);
  let mirror: ReachSettings["mirror"];

  if (given) {
    let problem: string | null = null;

    if (!isAbsolute(given)) problem = `${MIRROR_DIR} must be an absolute path`;
    else if (insideDataFolder(given, dataDir)) problem = `${MIRROR_DIR} (${given}) is inside the data folder, which the site's code can write`;
    else {
      const owned = checkOwnedPath(given, { missingOk: true });

      if (!owned.ok) problem = `${MIRROR_DIR} (${given}) ${owned.reason}`;
    }
    if (problem && command) throw refused(`${problem}. It must be outside the data folder, and nobody but the server's user (or root) may change it or a folder on its way.`);
    if (problem) notices.push(`${problem}, so this editor won't reach the site's repository until it is fixed.`);
    mirror = { dir: given, fallback: false, problem };
  } else if (command) {
    throw refused(`${TOKEN_COMMAND} needs ${MIRROR_DIR}: a folder outside the data folder where the editor keeps its own copy of the site's repository.`);
  } else {
    const fallback = fallbackMirrorDir(dataDir, env);

    mirror = { dir: fallback, fallback: true, problem: fallback ? null : "nowhere" };
  }
  return { command, mirror, environment: { repository, branch, repin, token }, sslVerifyOff: off, notices };
}
