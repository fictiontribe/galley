/**
 * How the install reaches its site's repository, kept in `<home>/keys/`
 * (0700):
 *
 *   deploy_key, deploy_key.pub   the install's own ed25519 key (private half 0600)
 *   known_hosts                  code hosts' keys, accepted on first use
 *   site-token                   an access key, when one is used instead (0600)
 *
 * The private key and the access key never leave this folder: not in a
 * route's answer, a job, an error, a log, the repository address,
 * `.git/config` or any process's arguments. git is given them only for calls
 * in the editor's own copy of the repository (copy.ts): GIT_SSH_COMMAND for
 * the key, and for the access key a credential helper written for one call in
 * memory outside the data folder (key-folder.ts). An access key can also come
 * from a program instead of this folder (token-command.ts). The site's own
 * commands, and every git call in the site's folder, never see any of it.
 */
import { createHash, randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PRODUCT } from "../brand";
import { GalleyError } from "../errors";
import { runCommand } from "../workspace/exec";
import { deployKeyPage } from "./address";
import type { DeployKeyInfo } from "./types";
import { say } from "../messages/said";

export const KEYS_DIR = "keys";
const PRIVATE_KEY = "deploy_key";
const KNOWN_HOSTS = "known_hosts";
const TOKEN_FILE = "site-token";

export function keysDir(home: string): string {
  return join(home, KEYS_DIR);
}

export async function ensureKeysDir(home: string): Promise<string> {
  const dir = keysDir(home);

  await mkdir(dir, { recursive: true, mode: 0o700 });
  // A folder made earlier with a looser umask is tightened.
  await chmod(dir, 0o700);
  return dir;
}

/** Written beside the target and renamed into place, so a crash never leaves half a key. */
async function writePrivate(path: string, content: string, mode = 0o600): Promise<void> {
  const temp = `${path}.${randomBytes(6).toString("hex")}.tmp`;

  await writeFile(temp, content, { mode });
  await chmod(temp, mode);
  try {
    await rename(temp, path);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

/** "SHA256:…" — the fingerprint code hosts list beside a key: SHA-256 of the key blob, base64 without padding. */
export function fingerprintOf(publicKey: string): string {
  const blob = publicKey.trim().split(/\s+/)[1] ?? "";

  return `SHA256:${createHash("sha256").update(Buffer.from(blob, "base64")).digest("base64").replace(/=+$/, "")}`;
}

/** The public half of the install's key, or null when none has been made yet. */
export async function readDeployKey(home: string, repository: string | null): Promise<DeployKeyInfo | null> {
  const publicKey = await readFile(join(keysDir(home), `${PRIVATE_KEY}.pub`), "utf8").catch(() => null);
  const privateExists = await stat(join(keysDir(home), PRIVATE_KEY)).then((info) => info.isFile(), () => false);

  if (!publicKey?.trim() || !privateExists) return null;
  const line = publicKey.trim().split(/\r?\n/)[0]!;
  const addUrl = deployKeyPage(repository);

  return { publicKey: line, fingerprint: fingerprintOf(line), ...(addUrl ? { addUrl } : {}) };
}

/**
 * Makes the install's key when there is none (or replaces both halves when
 * `rotate`). ssh-keygen gets an argument array, never a shell string; a
 * missing tool is a plain error.
 */
export async function ensureDeployKey(home: string, repository: string | null, options: { rotate?: boolean } = {}): Promise<DeployKeyInfo> {
  if (!options.rotate) {
    const existing = await readDeployKey(home, repository);

    if (existing) return existing;
  }
  const dir = await ensureKeysDir(home);
  const staging = join(dir, `.new-${randomBytes(6).toString("hex")}`);
  const result = await runCommand("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", `${PRODUCT.slug}-editor`, "-f", staging], {
    cwd: dir,
    timeoutMs: 30_000,
  });

  try {
    if (result.spawnError?.code === "ENOENT") {
      throw new GalleyError(
        "unconfigured",
        say({ id: "h0mulyiu", defaultMessage: "This editor can't make its own key because ssh-keygen isn't installed on the server. Install OpenSSH (the openssh-client package), or connect with an access key instead." })
      );
    }
    if (result.spawnError || result.code !== 0) {
      throw new GalleyError("internal", say({ id: "htxsrdnz", defaultMessage: "This editor couldn't make its own key. Try again, or connect with an access key instead." }), result.stderr.trim().slice(-500) || result.spawnError?.message);
    }
    // Moved into place, never read into this process. The private half goes
    // last: until it lands, the pair is incomplete and readDeployKey says so.
    await chmod(staging, 0o600);
    await chmod(`${staging}.pub`, 0o644);
    await rename(`${staging}.pub`, join(dir, `${PRIVATE_KEY}.pub`));
    await rename(staging, join(dir, PRIVATE_KEY));
  } finally {
    await rm(staging, { force: true });
    await rm(`${staging}.pub`, { force: true });
  }
  const info = await readDeployKey(home, repository);

  if (!info) throw new GalleyError("internal", say({ id: "htxsrdnz", defaultMessage: "This editor couldn't make its own key. Try again, or connect with an access key instead." }));
  return info;
}

export async function storeAccessToken(home: string, token: string): Promise<void> {
  const dir = await ensureKeysDir(home);

  await writePrivate(join(dir, TOKEN_FILE), `${token}\n`);
}

export async function forgetAccessToken(home: string): Promise<void> {
  await rm(join(keysDir(home), TOKEN_FILE), { force: true });
}

export async function hasAccessToken(home: string): Promise<boolean> {
  return stat(join(keysDir(home), TOKEN_FILE)).then((info) => info.isFile() && info.size > 1, () => false);
}

/** Single-quoted for a POSIX shell: the one place a path goes through one (GIT_SSH_COMMAND is run by sh). */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** GIT_SSH_COMMAND for the install's key: only that key, no agent, no prompts, host keys accepted on first use and kept in the keys folder. */
export function sshCommand(home: string): string {
  const dir = keysDir(home);

  return [
    "ssh",
    "-F", "/dev/null",
    "-i", shellQuote(join(dir, PRIVATE_KEY)),
    "-o", "IdentitiesOnly=yes",
    "-o", "IdentityAgent=none",
    "-o", "BatchMode=yes",
    "-o", "StrictHostKeyChecking=accept-new",
    "-o", `UserKnownHostsFile=${shellQuote(join(dir, KNOWN_HOSTS))}`,
    "-o", "ConnectTimeout=20",
  ].join(" ");
}

export type RepositoryAccess = "deploy-key" | "token" | "none";
