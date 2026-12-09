/**
 * The editor's own copy of the site's repository (GALLEY_MIRROR_DIR): the
 * only place a hosted editor reaches its code host from.
 *
 *   <GALLEY_MIRROR_DIR>/
 *     state/          0700, made in one rename at first use
 *       pin           the pinned address, followed branch and object format, 0600
 *       copy/         a bare repository
 *     home/           empty, 0700: HOME of every git call in the copy
 *     .staging-*      a state/ in the making; .aside-*: a copy set aside
 *
 * Every git call in the copy runs with GIT_DIR and its working folder the
 * copy, no system or global settings, an empty HOME of the editor's, and a
 * `config` the editor writes again just before the call, from a fixed text
 * with no includes; and is refused when the copy isn't as the editor left it
 * (a planted file, a link, another owner, a pin that disagrees with the
 * install's record). A call with the code host goes only to the pinned
 * address, with the key handed to git for that call only (key-folder.ts).
 *
 * The site's repository and the copy never start a git process in each
 * other: versions cross as a pack on a pipe this process holds
 * (`pack-objects` on one side, `index-pack` on the other; into the copy also
 * `--strict --max-input-size`, into a quarantine), and the one named ref is
 * then set by object id.
 */
import { speak } from "../messages/language";
import { randomBytes } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync, utimesSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { GalleyError } from "../errors";
import { killTree, runCommand, spawnOptions, type RunResult } from "../workspace/exec";
import { runGitAt, gitEnv, type SitePush, type SiteRemote, type SiteRemoteLook } from "../workspace/git";
import { classifyPushError, parseRemoteUrl, redactRemoteUrl } from "../workspace/remote";
import { tokenUserName, redactAddress } from "./address";
import { inputFolderWithoutKeys, NOWHERE_SAFE, writeExclusive, type KeyFolder } from "./key-folder";
import { checkOwnedPath, insideDataFolder, NOT_ON_WINDOWS, ownPrivateFolderProblem, serverUid } from "./owned-path";
import { runPrePush } from "./prepush";
import { describeAddress, KEY_UNAVAILABLE, RepositoryKeyError, type KeyPurpose, type KeySource } from "./token-command";
import { english, englishOf, say, type Said } from "../messages/said";

export const MIRROR_DIR = "GALLEY_MIRROR_DIR";

// ─────────────────────────────────────────────────────────────── sentences

// i18n: Said on a hosted editor when publishing or getting the latest versions is refused: its own copy of the site's repository was changed by something else. The code host is where the repository lives (GitHub, GitLab…).
export const COPY_REFUSED = say({ id: "b59lpeqz", defaultMessage: "This editor's own copy of the repository isn't as it left it, so it didn't reach the code host. Whoever runs it can see why in its log." });
// i18n: Said on a hosted editor when it has no folder for its own copy of the site's repository. GALLEY_MIRROR_DIR is a setting's name: keep it as written.
export const NOWHERE_FOR_COPY = say({ id: "q126uky4", defaultMessage: "This editor has nowhere outside its data folder to keep its copy of the repository. Whoever runs it can set GALLEY_MIRROR_DIR." });
// i18n: Said on a hosted editor when no access key for the site's repository is set.
export const NO_KEY = say({ id: "aap4dwnm", defaultMessage: "This editor has no access key for the site's repository." });
export const KEY_REFUSED = say({ id: "q3a28dkg", defaultMessage: "The code host didn't accept the access key this editor was given." });
export const HANDOVER_MISMATCH = say({ id: "zubyh996", defaultMessage: "The site's version history didn't take the code host's versions as expected, so nothing was changed." });
export const VERSION_REFUSED = say({
  id: "ckg7nwp7",
  defaultMessage:
    "The version to publish is damaged in the site's version history, so nothing was sent to the code host. It's saved here. A developer needs to look at the site's version history.",
});
export const PRE_PUSH_STOPPED = say({
  id: "rz4pqdo0",
  defaultMessage:
    "The site's own checks stopped the version from being sent, so nothing reached the code host. It's saved here. Fix what they report, then publish again.",
});
export const BEHIND_AT_PUSH = say({
  id: "qfx68fyd",
  defaultMessage:
    "The repository has newer versions than this copy, so nothing was published and nothing was overwritten. Your edits are safe. Get the latest versions, then publish again.",
});

/** What every refused call says when the install's record in the data folder names another address than the pin. */
export function pinDiffers(pinned: string, record: string | null): Said {
  /* i18n: Said on a hosted editor when publishing or getting the latest versions is refused: the repository address it
     was set up with and the one in its data folder differ. {pinned} and {record} are repository addresses.
     GALLEY_SITE_REPOSITORY_REPIN and GALLEY_SITE_REPOSITORY are settings' names: keep them as written. */
  if (record) return say({ id: "j5u0wrbm", defaultMessage: "This editor is pinned to {pinned}, but the record in its data folder, which the site's code can write, now names {record}. Nothing was sent to either. If {pinned} is right, start it once with GALLEY_SITE_REPOSITORY_REPIN={pinned}. If the repository really moved, set GALLEY_SITE_REPOSITORY to its new address yourself; don't copy that address from here." }, { pinned, record });
  /* i18n: Said on a hosted editor when publishing or getting the latest versions is refused: the record of its
     repository address in its data folder is gone or unreadable. {pinned} is a repository address.
     GALLEY_SITE_REPOSITORY_REPIN and GALLEY_SITE_REPOSITORY are settings' names: keep them as written. */
  return say({ id: "e8pp4914", defaultMessage: "This editor is pinned to {pinned}, but the record in its data folder, which the site's code can write, now names no repository, or can't be read. Nothing was sent to either. If {pinned} is right, start it once with GALLEY_SITE_REPOSITORY_REPIN={pinned}. If the repository really moved, set GALLEY_SITE_REPOSITORY to its new address yourself; don't copy anything from here." }, { pinned });
}

// ─────────────────────────────────────────────────────────────── the fixed settings

/** The copy's `config`, in full, written again before every git call in it. */
export function fixedConfig(objectFormat: ObjectFormat): string {
  return [
    "[core]",
    `\trepositoryformatversion = ${objectFormat === "sha256" ? 1 : 0}`,
    "\tbare = true",
    "\thooksPath = /dev/null",
    "\tfsmonitor = false",
    ...(objectFormat === "sha256" ? ["[extensions]", "\tobjectformat = sha256"] : []),
    "[transfer]",
    "\tfsckObjects = true",
    "\tbundleURI = false",
    "[fetch]",
    "\tfsckObjects = true",
    "\trecurseSubmodules = false",
    "\twriteCommitGraph = false",
    "[receive]",
    "\tfsckObjects = true",
    "[uploadpack]",
    "\tallowFilter = false",
    "[gc]",
    "\tauto = 0",
    "[maintenance]",
    "\tauto = false",
    "[credential]",
    "\thelper =",
    "",
  ].join("\n");
}

/** 4 GiB: twice the largest push a common code host accepts. */
export const MAX_INPUT_SIZE = 4 * 1024 * 1024 * 1024;
const LOCAL_TIMEOUT_MS = 5 * 60_000;
const NETWORK_TIMEOUT_MS = 120_000;
const COPY_TIMEOUT_MS = 30 * 60_000;
const HOUR_MS = 60 * 60_000;
const TIDY_EVERY = 50;

export type ObjectFormat = "sha1" | "sha256";

export interface Pin {
  address: string;
  /** The followed branch; null only while first use hasn't learned it. */
  branch: string | null;
  objectFormat: ObjectFormat;
}

/** A failure of the copy the editor didn't leave it in: every call with the code host is refused. */
export class CopyRefusal extends GalleyError {
  constructor(said: Said, detail?: string) {
    super("git", said, detail, 502);
    this.name = "CopyRefusal";
  }
}

/** A local call in the copy that failed in a way the editor doesn't expect: the copy's own check decides whether it is damaged. */
class Unexpected extends Error {
  constructor(
    readonly what: string,
    readonly stderr: string,
    readonly network = false
  ) {
    super(`git ${what} failed unexpectedly`);
  }
}

/** Exactly 40 (or, for SHA-256, 64) lower-case hexadecimal digits: nothing else is passed on as a version. */
export function isObjectId(value: string, format: ObjectFormat): boolean {
  return format === "sha256" ? /^[0-9a-f]{64}$/.test(value) : /^[0-9a-f]{40}$/.test(value);
}

function zeros(format: ObjectFormat): string {
  return "0".repeat(format === "sha256" ? 64 : 40);
}

// ─────────────────────────────────────────────────────────────── the pin and the record

function readPinFile(path: string): Pin {
  const info = lstatSync(path);

  if (info.isSymbolicLink() || !info.isFile()) throw new Error("the pin isn't a file");
  if (info.uid !== serverUid()) throw new Error("the pin belongs to another user");
  if ((info.mode & 0o777) !== 0o600) throw new Error(`the pin has mode ${(info.mode & 0o777).toString(8)}, not 600`);
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));

  try {
    const buffer = Buffer.alloc(8192);
    const read = readSync(fd, buffer, 0, buffer.length, 0);
    const parsed = JSON.parse(buffer.subarray(0, read).toString("utf8")) as Partial<Pin>;

    if (typeof parsed.address !== "string" || !parsed.address) throw new Error("the pin names no address");
    if (parsed.branch !== null && typeof parsed.branch !== "string") throw new Error("the pin's branch can't be read");
    return { address: parsed.address, branch: parsed.branch ?? null, objectFormat: parsed.objectFormat === "sha256" ? "sha256" : "sha1" };
  } finally {
    closeSync(fd);
  }
}

async function writePinFile(path: string, pin: Pin): Promise<void> {
  const beside = `${path}.${randomBytes(6).toString("hex")}`;

  await writeExclusive(beside, `${JSON.stringify({ address: pin.address, branch: pin.branch, objectFormat: pin.objectFormat })}\n`, 0o600);
  await rename(beside, path);
}

export type RecordRead = { kind: "none" } | { kind: "address"; address: string } | { kind: "unreadable" };

/**
 * The repository the install's record (`install.json`) names, read without
 * following a link or waiting on a FIFO: a regular file of at most 1 MB.
 * Anything else counts as "can't be read", which differs from any pin.
 */
export function readRecordAddress(dataDir: string): RecordRead {
  const path = join(dataDir, "install.json");
  let fd: number;

  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? { kind: "none" } : { kind: "unreadable" };
  }
  try {
    const info = fstatSync(fd);

    if (!info.isFile() || info.size > 1024 * 1024) return { kind: "unreadable" };
    const buffer = Buffer.alloc(info.size);
    let read = 0;

    while (read < info.size) {
      const got = readSync(fd, buffer, read, info.size - read, read);

      if (got === 0) break;
      read += got;
    }
    const parsed = JSON.parse(buffer.subarray(0, read).toString("utf8")) as { site?: { repository?: unknown } | null };
    const repository = parsed?.site?.repository;

    return typeof repository === "string" && repository ? { kind: "address", address: repository } : { kind: "none" };
  } catch {
    return { kind: "unreadable" };
  } finally {
    closeSync(fd);
  }
}

/** The address as the pin and the record keep it: credentials cut, as `normalizeRepository` leaves it. */
export function pinForm(address: string): string {
  return redactAddress(address);
}

/** Whether `address` may be pinned: https with no user name, or an SSH address with no user name or one of `[A-Za-z0-9._-]+` not starting with `-`. */
export function pinnableAddressProblem(address: string): string | null {
  if (/^https:\/\//i.test(address)) {
    let url: URL;

    try {
      url = new URL(address);
    } catch {
      return "isn't an address";
    }
    if (url.username || url.password) return "has a user name or a key in it";
    return null;
  }
  const ssh = /^ssh:\/\/(?:([^@/]*)@)?[^@/:]+(?::\d+)?\/\S+$/i.exec(address) ?? /^(?:([^@/:]*)@)?[^@/:\s]{2,}:(?!\/\/)\S+$/.exec(address);

  if (!ssh) return "isn't an https:// or SSH address";
  const user = ssh[1];

  if (user !== undefined && !/^[A-Za-z0-9._-]+$/.test(user)) return "has a user name that can't be used";
  if (user?.startsWith("-")) return "has a user name that can't be used";
  return null;
}

function isHttps(address: string): boolean {
  return /^https:\/\//i.test(address);
}

// ─────────────────────────────────────────────────────────────── the environment

/** Names never passed into a call in the copy: a parent's `-c` settings, tracing, other ways of asking for a key, anything that names a repository or an object store. */
const REMOVED = new Set([
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG",
  "GIT_CONFIG_SYSTEM",
  "GIT_CURL_VERBOSE",
  "GIT_TRACE_REDACT",
  "GIT_SSL_NO_VERIFY",
  "GIT_ASKPASS",
  "SSH_ASKPASS",
  "GIT_SSH",
  "GIT_SSH_COMMAND",
  "GIT_SSH_VARIANT",
  "GIT_TEMPLATE_DIR",
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_NAMESPACE",
  "GIT_CEILING_DIRECTORIES",
  "GIT_DISCOVERY_ACROSS_FILESYSTEM",
  "GIT_QUARANTINE_PATH",
  "GIT_REPLACE_REF_BASE",
  "GIT_SHALLOW_FILE",
  "GIT_ALLOW_PROTOCOL",
  "GIT_PROTOCOL_FROM_USER",
  "GIT_EXTERNAL_DIFF",
  "GIT_PROXY_COMMAND",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "GIT_OPTIONAL_LOCKS",
]);

/** The operator's GIT_CONFIG_COUNT entries, in order; a broken count is taken as none (git would refuse the call). */
function operatorConfig(env: NodeJS.ProcessEnv): Array<[string, string]> {
  const count = Number(env.GIT_CONFIG_COUNT ?? "0");

  if (!Number.isInteger(count) || count <= 0) return [];
  const out: Array<[string, string]> = [];

  for (let i = 0; i < count; i += 1) {
    const key = env[`GIT_CONFIG_KEY_${i}`];

    if (key === undefined) return [];
    out.push([key, env[`GIT_CONFIG_VALUE_${i}`] ?? ""]);
  }
  return out;
}

/**
 * The environment of a call in the copy: the process's, minus the names
 * hidden from the site's commands and the ones above; GIT_DIR and the working
 * folder the copy, no system or global settings, no replace objects, HOME an
 * empty folder of the editor's, PATH without anything empty, relative or
 * inside the data folder; then the operator's GIT_CONFIG_* and, after them,
 * `config` (the editor's helper entries for a call with the code host).
 */
export function copyEnvironment(input: {
  base: NodeJS.ProcessEnv;
  hidden: (env: NodeJS.ProcessEnv) => NodeJS.ProcessEnv;
  gitDir: string;
  home: string;
  dataDir: string;
  protocol: "file" | "https" | "ssh";
  config?: Array<[string, string]>;
  extra?: Record<string, string>;
}): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};

  for (const [name, value] of Object.entries(input.hidden(input.base))) {
    if (value === undefined || REMOVED.has(name) || name.startsWith("GIT_TRACE") || /^GIT_CONFIG_(KEY|VALUE)_\d+$/.test(name) || name === "GIT_CONFIG_COUNT") continue;
    out[name] = value;
  }
  if (out.GIT_EXEC_PATH && (!isAbsolute(out.GIT_EXEC_PATH) || insideDataFolder(out.GIT_EXEC_PATH, input.dataDir))) delete out.GIT_EXEC_PATH;
  out.PATH = (out.PATH ?? "")
    .split(":")
    .filter((entry) => entry !== "" && isAbsolute(entry) && !insideDataFolder(entry, input.dataDir))
    .join(":");
  const entries = [...operatorConfig(input.base), ...(input.config ?? [])];

  entries.forEach(([key, value], i) => {
    out[`GIT_CONFIG_KEY_${i}`] = key;
    out[`GIT_CONFIG_VALUE_${i}`] = value;
  });
  if (entries.length > 0) out.GIT_CONFIG_COUNT = String(entries.length);
  return {
    ...out,
    GIT_DIR: input.gitDir,
    GIT_CEILING_DIRECTORIES: dirname(input.gitDir),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_NO_REPLACE_OBJECTS: "1",
    HOME: input.home,
    GIT_ASKPASS: "",
    GIT_TERMINAL_PROMPT: "0",
    GIT_ALLOW_PROTOCOL: input.protocol,
    GIT_PAGER: "cat",
    LC_ALL: "C",
    LANG: "C",
    ...input.extra,
  };
}

/** The operator's `http.sslVerify=false` (in GIT_CONFIG_*): a server that turned off checking who it talks to. Not GIT_SSL_NO_VERIFY, which no call in the copy gets. */
export function sslVerifyOff(env: NodeJS.ProcessEnv): boolean {
  return operatorConfig(env).some(([key, value]) => /^http\.(.*\.)?sslverify$/i.test(key) && /^(|false|no|off|0)$/i.test(value.trim()));
}

// ─────────────────────────────────────────────────────────────── the copy

export interface EditorCopyOptions {
  /** GALLEY_MIRROR_DIR, or the fallback; null: nowhere outside the data folder. */
  dir: string | null;
  /** The fallback under the system's temporary folder (its parent may be root's and sticky). */
  fallback: boolean;
  dataDir: string;
  /** Where keys for an https address come from, now; null: none. */
  keys(): KeySource | null;
  /** The key folder, or why there is none. */
  keyFolder(): KeyFolder | null;
  keyFolderProblem(): string | null;
  /** GIT_SSH_COMMAND for the install's deploy key. */
  sshCommand(): Promise<string>;
  /** The address (and branch) to pin at first use when nothing connects: the environment's, or the record's (trusted on first use). */
  firstUse(): { address: string; branch: string | null; from: "environment" | "record" } | null;
  /** What the site's commands must not see (command.ts). */
  hidden(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
  log(line: string): void;
  /** The process's environment the calls are built from. Default: process.env. */
  env?: NodeJS.ProcessEnv;
  /** Tests: the platform to behave as. */
  platform?: NodeJS.Platform;
  limits?: { maxInputSize?: number; now?: () => number; tidyEvery?: number };
}

interface Place {
  /** state/, or a staging folder. */
  root: string;
  copy: string;
  pinPath: string;
  staging: boolean;
}

export interface Probe {
  reachable: boolean;
  refs: number;
  defaultBranch: string | null;
  objectFormat: ObjectFormat;
  stderr: string;
  timedOut: boolean;
  unauthorised: boolean;
}

export interface EditorCopy {
  readonly dir: string | null;
  /** The pin, read and checked; null when there is none. Throws a CopyRefusal when it can't be read. */
  readPin(): Pin | null;
  /** The state folder exists (a pin, or a copy without its pin). */
  hasState(): boolean;
  /** Start-up: leftovers removed, the copy tidied, the pin's times touched. */
  atStart(): Promise<void>;
  /**
   * The pinned copy, made at first use when there is none: the pin written
   * (from `address`, else the first-use address) before the first call with
   * the code host, the default branch asked when none is given, the copy
   * seeded from `seedFrom` and fetched. Returns the pin and what the code
   * host said of the repository (refs, default branch).
   */
  ensure(input?: { address?: string; branch?: string | null; seedFrom?: string | null; trialKey?: string | null; allowNoRecord?: boolean; fetch?: boolean }): Promise<{ pin: Pin; probe: Probe | null }>;
  /** `ls-remote` of `address` with the key, before or without a pin (the check route): through a staging folder of its own, removed after. */
  probe(address: string, options?: { trialKey?: string | null; receivePack?: boolean; allowNoRecord?: boolean }): Promise<Probe>;
  /** The copy's record of `branch` on the code host, or null. */
  record(branch: string): Promise<string | null>;
  /** First run's site side: the site's `ref` set to the copy's record of `branch`, by a pack on a pipe. */
  handOut(top: string, branch: string, ref: string): Promise<string | null>;
  /** Moves the pin (only the environment does). */
  movePin(pin: { address: string; branch: string | null }): Promise<void>;
  /** The site remote for the site's repository (git.ts). */
  remote(): SiteRemote;
  dispose(): Promise<void>;
  /** Tests: transfers counted since start. */
  transfers(): number;
}

/** Tests: what the copy ran, for the record. */
export type CopyEvent = { kind: "git"; args: string[]; network: boolean } | { kind: "fsck"; ok: boolean } | { kind: "remake"; reason: string };

let copyListener: ((event: CopyEvent) => void) | null = null;

/** Tests only: hear every call the copy makes. */
export function listenToCopy(listener: ((event: CopyEvent) => void) | null): void {
  copyListener = listener;
}

export function createEditorCopy(options: EditorCopyOptions): EditorCopy {
  const { dir, dataDir } = options;
  const baseEnv = () => options.env ?? process.env;
  const now = options.limits?.now ?? Date.now;
  const maxInputSize = options.limits?.maxInputSize ?? MAX_INPUT_SIZE;
  const tidyEvery = options.limits?.tidyEvery ?? TIDY_EVERY;
  const home = dir ? join(dir, "home") : "";
  const stateDir = dir ? join(dir, "state") : "";
  const state: Place = { root: stateDir, copy: join(stateDir, "copy"), pinPath: join(stateDir, "pin"), staging: false };
  let chain: Promise<unknown> = Promise.resolve();
  let transfers = 0;
  let lastRemake = -Infinity;
  /** A missing copy that couldn't be made again: calls fail with this, without trying, for an hour. */
  let missingFailed: { at: number; error: unknown } | null = null;
  let lastNetworkFsck = -Infinity;
  const said = new Set<string>();
  /** Branches whose records the copy keeps: the followed one, and those the editor pushed or fetched this run. */
  const known = new Set<string>();
  let outgoing: string | null = null;
  /** The quarantine of the hand-over in progress, the one `objects/incoming-*` allowed. */
  let quarantine: string | null = null;

  const sayOnce = (key: string, line: string) => {
    if (said.has(key)) return;
    said.add(key);
    options.log(line);
  };

  function locked<T>(task: () => Promise<T>): Promise<T> {
    const run = chain.then(task, task);

    chain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  function requireDir(): string {
    // Every check of the copy rests on owners and modes, which Windows doesn't keep: said plainly, before anything else.
    // Whoever runs the editor reads this one: it is about where it runs.
    if ((options.platform ?? process.platform) === "win32") throw new CopyRefusal(english(NOT_ON_WINDOWS));
    if (!dir) throw new CopyRefusal(NOWHERE_FOR_COPY);
    return dir;
  }

  /** GALLEY_MIRROR_DIR itself: outside the data folder, nobody else can change it or a folder on its way; made 0700 when missing, with home/. */
  async function prepareDir(): Promise<void> {
    const base = requireDir();

    if (insideDataFolder(base, dataDir)) throw new CopyRefusal(NOWHERE_FOR_COPY, `${base} is inside the data folder`);
    const owned = checkOwnedPath(base, { missingOk: true, stickyParentOk: options.fallback });

    if (!owned.ok) refuse(`${MIRROR_DIR} (${base}) ${owned.reason}`);
    if (!existsSync(base)) await mkdir(base, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => (error.code === "EEXIST" ? undefined : Promise.reject(error)));
    const baseProblem = ownPrivateFolderProblem(base);

    if (baseProblem) refuse(`${MIRROR_DIR} (${base}) ${baseProblem}`);
    if (!existsSync(home)) await mkdir(home, { mode: 0o700 });
  }

  function refuse(why: string, message: Said = COPY_REFUSED): never {
    options.log(`The editor's copy of the repository was refused: ${why}. Nothing was sent to the code host.`);
    throw new CopyRefusal(message, why);
  }

  /** The checks before every git call in the copy. Returns the pin. */
  function checkPlace(place: Place, input: { allowNoRecord?: boolean; pinOnly?: boolean } = {}): Pin {
    const base = requireDir();
    const owned = checkOwnedPath(base, { stickyParentOk: options.fallback });

    if (!owned.ok) refuse(`${MIRROR_DIR} (${base}) ${owned.reason}`);
    if (insideDataFolder(base, dataDir)) refuse(`${MIRROR_DIR} (${base}) is inside the data folder`, NOWHERE_FOR_COPY);
    for (const [label, path] of [
      [MIRROR_DIR, base],
      [place.staging ? "the staging folder" : "state/", place.root],
      ["home/", home],
    ] as const) {
      const problem = ownPrivateFolderProblem(path);

      if (problem) refuse(`${label} (${path}) ${problem}`);
    }
    if (readdirSync(home).length > 0) refuse(`home/ (${home}) isn't empty`);
    let pin: Pin;

    try {
      pin = readPinFile(place.pinPath);
    } catch (error) {
      refuse(existsSync(place.pinPath) || isLink(place.pinPath) ? `${(error as Error).message}` : "its pinned address is missing (a copy without its pin is never re-pinned: remove state/, with GALLEY_SITE_REPOSITORY set, to start again)");
    }
    if (!input.pinOnly) {
      const copyProblem = ownPrivateFolderProblem(place.copy);

      if (copyProblem) refuse(`the copy (${place.copy}) ${copyProblem}`);
      for (const name of ["objects/info/alternates", "objects/info/http-alternates", "commondir", "config.worktree", "gitdir", "info/grafts", "shallow", "refs/replace", "hooks"]) {
        if (existsSync(join(place.copy, name)) || isLink(join(place.copy, name))) refuse(`the copy holds ${name}, which the editor never writes`);
      }
      const packed = join(place.copy, "packed-refs");

      if (existsSync(packed) && /\srefs\/replace\//.test(readFileSync(packed, "utf8"))) refuse("the copy holds refs/replace/ in packed-refs");
      for (const name of readdirSafe(join(place.copy, "objects"))) {
        if (name.startsWith("incoming-") && join(place.copy, "objects", name) !== quarantine) refuse(`the copy holds objects/${name} outside a hand-over`);
      }
      const head = readFileSafe(join(place.copy, "HEAD"));

      if (pin.branch !== null && head !== `ref: refs/heads/${pin.branch}\n`) refuse(`the copy's HEAD names ${JSON.stringify(head.trim().slice(0, 120))}, not refs/heads/${pin.branch}`);
    }
    if (!place.staging) {
      const record = readRecordAddress(dataDir);

      if (!(record.kind === "none" && input.allowNoRecord) && !(record.kind === "address" && record.address === pin.address)) {
        const shown = record.kind === "address" ? record.address : null;

        sayOnce(`differs:${pin.address}:${shown ?? "-"}`, englishOf(pinDiffers(pin.address, shown)));
        throw new CopyRefusal(pinDiffers(pin.address, shown));
      }
    }
    return pin;
  }

  async function writeConfig(copyDir: string, format: ObjectFormat): Promise<void> {
    const beside = join(copyDir, `config.${randomBytes(6).toString("hex")}`);

    await writeExclusive(beside, fixedConfig(format), 0o600);
    await rename(beside, join(copyDir, "config"));
  }

  interface CopyCall {
    args: string[];
    place: Place;
    pin: Pin;
    protocol?: "file" | "https" | "ssh";
    config?: Array<[string, string]>;
    extra?: Record<string, string>;
    input?: string;
    timeoutMs?: number;
    /** A folder that isn't the copy (first use's empty `copy-probe/`). */
    gitDir?: string;
    skipChecks?: boolean;
    network?: boolean;
  }

  /** One git call in the copy, after its checks and with its settings written again. */
  async function copyGit(call: CopyCall): Promise<RunResult> {
    const gitDir = call.gitDir ?? call.place.copy;

    if (!call.skipChecks) checkPlace(call.place, { pinOnly: call.gitDir !== undefined, allowNoRecord: true });
    if (call.gitDir === undefined) await writeConfig(gitDir, call.pin.objectFormat);
    copyListener?.({ kind: "git", args: call.args, network: call.network === true });
    const result = await runCommand("git", call.args, {
      cwd: gitDir,
      env: copyEnvironment({ base: baseEnv(), hidden: options.hidden, gitDir, home, dataDir, protocol: call.protocol ?? "file", ...(call.config ? { config: call.config } : {}), ...(call.extra ? { extra: call.extra } : {}) }),
      timeoutMs: call.timeoutMs ?? LOCAL_TIMEOUT_MS,
      ...(call.input !== undefined ? { input: call.input } : {}),
    });

    if (result.spawnError) throw new GalleyError("unconfigured", say({ id: "esylm99u", defaultMessage: "Git isn't installed on this server." }), result.spawnError.message);
    return result;
  }

  /** A local call that must work: anything else is unexpected, and the copy's own check decides why. */
  async function mustGit(call: CopyCall): Promise<string> {
    const result = await copyGit(call);

    if (result.code !== 0) throw new Unexpected(call.args[0] ?? "git", result.stderr);
    return result.stdout.toString("utf8");
  }

  interface Keyed {
    result: RunResult;
    unauthorised: boolean;
    forbidden: boolean;
  }

  /**
   * A call with the code host, to the pinned address only. For an https
   * address: a key from the source, handed to git for this call only; a
   * refusal (the helper's `erase` mark) forgets the key and tries once more
   * with a fresh one. For SSH: the install's own key.
   */
  async function keyed(call: CopyCall & { purpose: KeyPurpose; trialKey?: string | null; retry?: boolean }): Promise<Keyed> {
    const { pin } = call;

    if (!isHttps(pin.address)) {
      const result = await copyGit({ ...call, protocol: "ssh", extra: { ...call.extra, GIT_SSH_COMMAND: await options.sshCommand() }, network: true });

      return { result, unauthorised: false, forbidden: false };
    }
    const folder = options.keyFolder();

    if (!folder) {
      sayOnce("no-key-folder", `Repository: ${englishOf(NOWHERE_SAFE)} ${options.keyFolderProblem() ?? ""}`.trim());
      throw new RepositoryKeyError(NOWHERE_SAFE);
    }
    const source: KeySource | null = call.trialKey
      ? { get: async () => ({ password: call.trialKey!, username: null, expiresAt: null }), forget() {}, forgetAll() {}, async dispose() {} }
      : options.keys();

    if (!source) throw new RepositoryKeyError(NO_KEY);
    const description = describeAddress(pin.address);
    const hostKind = parseRemoteUrl(pin.address)?.kind ?? null;
    let last: Keyed | null = null;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const key = await source.get({ purpose: call.purpose, description, timeoutMs: call.timeoutMs ?? NETWORK_TIMEOUT_MS });
      const credential = await folder.prepare({ protocol: "https", host: description.host, username: key.username ?? tokenUserName(hostKind), password: key.password });
      let result: RunResult;
      let refused: boolean;

      try {
        result = await copyGit({ ...call, protocol: "https", config: credential.config, network: true });
      } finally {
        refused = credential.refused();
        await credential.dispose();
      }
      if (result.code === 0) {
        noticeRedirect(pin, result.stderr);
        return { result, unauthorised: false, forbidden: false };
      }
      if (refused) {
        source.forget(key.password);
        last = { result, unauthorised: true, forbidden: false };
        if (call.trialKey || call.retry === false) break;
        continue;
      }
      if (/returned error: 403|HTTP 403|denied to|Permission .*denied|access denied/i.test(result.stderr)) {
        source.forget(key.password);
        return { result, unauthorised: false, forbidden: true };
      }
      return { result, unauthorised: false, forbidden: false };
    }
    return last!;
  }

  /** A same-host redirect that worked: said once, with the new address. Read only from git's own first `warning: redirecting to ` line. */
  function noticeRedirect(pin: Pin, stderr: string): void {
    const line = stderr.split("\n").find((text) => text.startsWith("warning: redirecting to "));

    if (!line) return;
    const target = line.slice("warning: redirecting to ".length).trim();
    let to: URL;
    let from: URL;

    try {
      to = new URL(target);
      from = new URL(pin.address);
    } catch {
      return;
    }
    if (to.protocol !== "https:" || to.hostname !== from.hostname || to.port !== from.port) return;
    const shown = redactRemoteUrl(target);

    sayOnce(`redirect:${shown}`, `The code host redirected ${pin.address} to ${shown}; set GALLEY_SITE_REPOSITORY to the new address.`);
  }

  // ───────────────────────────── making it

  async function initCopy(copyDir: string, pin: Pin): Promise<void> {
    await mkdir(copyDir, { mode: 0o700 });
    const branch = pin.branch ?? "main";
    const init = await runCommand("git", ["init", "-q", "--bare", "--template=", `--initial-branch=${branch}`, `--object-format=${pin.objectFormat}`, copyDir], {
      cwd: dirname(copyDir),
      env: copyEnvironment({ base: baseEnv(), hidden: options.hidden, gitDir: copyDir, home, dataDir, protocol: "file", extra: { GIT_DIR: copyDir } }),
      timeoutMs: LOCAL_TIMEOUT_MS,
    });

    copyListener?.({ kind: "git", args: ["init", "--bare", "--template=", `--initial-branch=${branch}`], network: false });
    if (init.code !== 0) throw new Unexpected("init", init.stderr);
    await writeConfig(copyDir, pin.objectFormat);
    // `git init --template=` makes no hooks/ and no info/; anything else it made that the checks refuse goes.
    for (const name of ["hooks", "info", "description"]) await rm(join(copyDir, name), { recursive: true, force: true });
  }

  async function siteFormat(top: string): Promise<ObjectFormat | null> {
    const result = await runGitAt(top, ["rev-parse", "--show-object-format"], { allowFailure: true, readOnly: true });

    if (result.code !== 0) return null;
    return result.text.trim() === "sha256" ? "sha256" : "sha1";
  }

  async function siteRepositoryAt(top: string | null | undefined): Promise<string | null> {
    if (!top || !existsSync(top)) return null;
    const result = await runGitAt(top, ["rev-parse", "--show-toplevel"], { allowFailure: true, readOnly: true });

    return result.code === 0 ? result.text.trim() || top : null;
  }

  /** Seeding: the site's HEAD and `refs/remotes/*` tips, packed into the copy's quarantine and named `refs/galley/seed/<n>`. Nothing the site says is trusted. */
  async function seed(place: Place, pin: Pin, top: string): Promise<void> {
    const tips = new Set<string>();
    const head = await runGitAt(top, ["rev-parse", "-q", "--verify", "HEAD^{commit}"], { allowFailure: true, readOnly: true });

    if (head.code === 0) tips.add(head.text.trim());
    const remotes = await runGitAt(top, ["for-each-ref", "--format=%(objectname)", "refs/remotes/"], { allowFailure: true, readOnly: true });

    for (const line of remotes.text.split("\n")) tips.add(line.trim());
    const valid = [...tips].filter((tip) => isObjectId(tip, pin.objectFormat));

    if (valid.length === 0) return;
    const handed = await handIn(place, pin, top, valid, null);

    if (!handed.ok) {
      options.log(`The editor's copy of the repository wasn't seeded from the site's own versions (${handed.tooBig ? "they are larger than the hand-over limit" : "they couldn't be handed over"}); the first fetch downloads them instead.`);
      return;
    }
    let n = 0;

    for (const tip of valid) {
      const type = await copyGit({ args: ["cat-file", "-t", tip], place, pin });

      if (type.code === 0 && type.stdout.toString("utf8").trim() === "commit") {
        await mustGit({ args: ["update-ref", `refs/galley/seed/${n}`, tip, ""], place, pin });
        n += 1;
      }
    }
  }

  /** The followed branch fetched from the code host into the copy's record. A branch the code host doesn't have isn't an error here (an empty repository). */
  async function fetchBranch(place: Place, pin: Pin, branch: string, purpose: KeyPurpose, timeoutMs = NETWORK_TIMEOUT_MS, trialKey?: string | null): Promise<Keyed & { missing: boolean }> {
    const fetched = await keyed({
      // Not --quiet: git says a redirect only when it isn't (noticeRedirect reads it).
      args: ["fetch", "--no-progress", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--", pin.address, `+refs/heads/${branch}:refs/heads/${branch}`],
      place,
      pin,
      purpose,
      timeoutMs,
      ...(trialKey ? { trialKey } : {}),
    });
    const missing = fetched.result.code !== 0 && /couldn't find remote ref|no such ref/i.test(fetched.result.stderr);

    if (fetched.result.code === 0) {
      transfers += 1;
      known.add(branch);
    }
    if (missing) {
      // The code host no longer has it: the record goes too.
      await copyGit({ args: ["update-ref", "-d", `refs/heads/${branch}`], place, pin });
    }
    if (fetched.result.code === 0 || missing) await pruneRefs(place, pin);
    return { ...fetched, missing };
  }

  /** Refs the editor didn't name go, said once. */
  async function pruneRefs(place: Place, pin: Pin): Promise<void> {
    const listed = await copyGit({ args: ["for-each-ref", "--format=%(refname)"], place, pin });

    for (const ref of listed.stdout.toString("utf8").split("\n").filter(Boolean)) {
      const head = ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : null;

      if (head !== null && (known.has(head) || head === pin.branch)) continue;
      if (ref.startsWith("refs/galley/seed/")) continue;
      if (outgoing !== null && ref === `refs/galley/outgoing/${outgoing}`) continue;
      await copyGit({ args: ["update-ref", "-d", ref], place, pin });
      sayOnce(`pruned:${ref}`, `The editor's copy of the repository held ${ref}, which it didn't make; it was removed.`);
    }
  }

  async function removeSeeds(place: Place, pin: Pin): Promise<void> {
    const listed = await copyGit({ args: ["for-each-ref", "--format=%(refname)", "refs/galley/seed/"], place, pin });

    for (const ref of listed.stdout.toString("utf8").split("\n").filter(Boolean)) await copyGit({ args: ["update-ref", "-d", ref], place, pin });
  }

  /** ls-remote --symref of the pinned address, with the key, in `probeDir` (an empty folder: no repository is needed). */
  async function lsRemote(place: Place, pin: Pin, probeDir: string, extra: string[], trialKey?: string | null): Promise<Probe> {
    const listed = await keyed({ args: ["ls-remote", ...extra, "--symref", "--", pin.address], place, pin, purpose: "copy", gitDir: probeDir, timeoutMs: NETWORK_TIMEOUT_MS, ...(trialKey ? { trialKey } : {}) });
    const text = listed.result.stdout.toString("utf8");
    const lines = text.split("\n").filter(Boolean);
    const head = lines.map((line) => /^ref: refs\/heads\/(\S+)\s+HEAD$/.exec(line)?.[1]).find(Boolean) ?? null;
    const refs = lines.filter((line) => /^[0-9a-f]{40,64}\s+refs\//.test(line));

    return {
      reachable: listed.result.code === 0,
      refs: refs.length,
      defaultBranch: head,
      objectFormat: refs.some((line) => /^[0-9a-f]{64}\s/.test(line)) ? "sha256" : "sha1",
      stderr: redactRemoteUrl(listed.result.stderr),
      timedOut: listed.result.timedOut,
      unauthorised: listed.unauthorised,
    };
  }

  async function checkBranchName(name: string): Promise<boolean> {
    if (!name || name.startsWith("-") || name === "@" || name.startsWith("refs/") || /[\0\s]/.test(name)) return false;
    const empty = await mkdtemp(join(requireDir(), ".staging-branch-"));

    try {
      const result = await runCommand("git", ["check-ref-format", "--branch", name], {
        cwd: empty,
        env: { ...options.hidden(baseEnv()), GIT_CEILING_DIRECTORIES: dirname(empty), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", LC_ALL: "C" },
        timeoutMs: 30_000,
      });

      return result.code === 0 && result.stdout.toString("utf8").trim() === name;
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  }

  /**
   * First use: only an empty folder (no state/). The pin is written into a
   * staging folder before the first call with the code host; the copy is
   * made, seeded and fetched there; the staging folder becomes state/ in one
   * rename.
   */
  async function firstUse(input: { address: string; branch: string | null; seedFrom: string | null; trialKey?: string | null; fetch?: boolean }): Promise<{ pin: Pin; probe: Probe | null }> {
    const base = requireDir();
    const problem = pinnableAddressProblem(input.address);

    if (problem) refuse(`the address to pin ${problem}`);
    if (options.fallback) {
      sayOnce(
        "fallback",
        `The editor keeps its own copy of the site's repository in ${base}, under the system's temporary folder. It is made again, with the address it is pinned to, whenever that folder is cleared (each time trusting GALLEY_SITE_REPOSITORY or, without it, the install's record), and another user of this server can block it by making that folder first. Set GALLEY_MIRROR_DIR to a folder outside the data folder to avoid both.`
      );
    }
    if (input.branch !== null && !(await checkBranchName(input.branch))) refuse(`the branch to follow isn't a valid branch name`);
    const staging = await mkdtemp(join(base, ".staging-"));
    const place: Place = { root: staging, copy: join(staging, "copy"), pinPath: join(staging, "pin"), staging: true };
    const top = await siteRepositoryAt(input.seedFrom);
    let pin: Pin = { address: input.address, branch: input.branch, objectFormat: (top ? await siteFormat(top) : null) ?? "sha1" };

    try {
      await writePinFile(place.pinPath, pin);
      let probe: Probe | null = null;

      if (pin.branch === null || !top) {
        const probeDir = join(staging, "copy-probe");

        await mkdir(probeDir, { mode: 0o700 });
        probe = await lsRemote(place, pin, probeDir, [], input.trialKey);
        await rm(probeDir, { recursive: true, force: true });
        if (!probe.reachable) {
          await rm(staging, { recursive: true, force: true });
          return { pin, probe };
        }
        pin = { ...pin, branch: pin.branch ?? probe.defaultBranch ?? "main", objectFormat: top ? pin.objectFormat : probe.objectFormat };
        await writePinFile(place.pinPath, pin);
      }
      if (!(await checkBranchName(pin.branch!))) refuse("the code host's default branch isn't a valid branch name");
      known.add(pin.branch!);
      await initCopy(place.copy, pin);
      if (top) await seed(place, pin, top);
      if (input.fetch !== false) {
        const fetched = await fetchBranch(place, pin, pin.branch!, "copy", COPY_TIMEOUT_MS, input.trialKey);

        if (fetched.result.code !== 0 && !fetched.missing) {
          await rm(staging, { recursive: true, force: true });
          return { pin, probe: { reachable: false, refs: 0, defaultBranch: null, objectFormat: pin.objectFormat, stderr: redactRemoteUrl(fetched.result.stderr), timedOut: fetched.result.timedOut, unauthorised: fetched.unauthorised } };
        }
        await removeSeeds(place, pin);
      }
      checkPlace(place, { allowNoRecord: true });
      await rename(staging, stateDir);
      options.log(`The editor made its own copy of the site's repository in ${base} (${shownSize(folderBytes(stateDir))}), pinned to ${pin.address}, following ${pin.branch}.`);
      return { pin, probe };
    } catch (error) {
      await rm(staging, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  /** The copy made again from the pin, in state/.copy-<random>, renamed to state/copy at the end. */
  async function remakeCopy(pin: Pin, seedFrom: string | null): Promise<void> {
    const fresh = join(stateDir, `.copy-${randomBytes(6).toString("hex")}`);
    const place: Place = { ...state, copy: fresh };

    try {
      await initCopy(fresh, pin);
      const top = await siteRepositoryAt(seedFrom);

      if (top) await seed(place, pin, top);
      const fetched = await fetchBranch(place, pin, pin.branch!, "copy", COPY_TIMEOUT_MS);

      if (fetched.result.code !== 0 && !fetched.missing) throw new GalleyError("git", say({ id: "gqsvzt6j", defaultMessage: "The editor's copy of the repository couldn't be made again from the code host." }), redactRemoteUrl(fetched.result.stderr.trim()));
      await removeSeeds(place, pin);
      await rename(fresh, state.copy);
    } catch (error) {
      await rm(fresh, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  /** The copy is ready for a call: first use when there is no state/, the copy made again when only it is missing (at most once an hour while that fails), every check passed. */
  async function ready(input: { seedFrom?: string | null; allowNoRecord?: boolean } = {}): Promise<{ place: Place; pin: Pin }> {
    await prepareDir();
    if (!existsSync(stateDir) && !isLink(stateDir)) {
      const first = options.firstUse();

      if (!first) throw new CopyRefusal(COPY_REFUSED, "no address to pin");
      if (first.from === "record") sayOnce(`trusted:${first.address}`, `The editor's copy of the repository is pinned to ${first.address}, taken from the install's record (trusted on first use). Only GALLEY_SITE_REPOSITORY in the server's environment changes it from now on.`);
      const made = await firstUse({ address: first.address, branch: first.branch, seedFrom: input.seedFrom ?? null });

      if (!existsSync(stateDir)) throw new GalleyError("git", say({ id: "w68ojbgq", defaultMessage: "The code host couldn't be reached to make the editor's copy of the repository." }), made.probe?.stderr);
    }
    const pin = checkPlace(state, { pinOnly: true, ...(input.allowNoRecord ? { allowNoRecord: true } : {}) });

    if (!existsSync(state.copy) && !isLink(state.copy)) {
      if (missingFailed && now() - missingFailed.at < HOUR_MS) throw missingFailed.error;
      sayOnce(`missing:${pin.address}`, `The editor's copy of the repository was missing, so it is made again from the pinned address, ${pin.address}.`);
      known.add(pin.branch!);
      try {
        await remakeCopy(pin, input.seedFrom ?? null);
      } catch (error) {
        missingFailed = { at: now(), error };
        options.log(`The editor's copy of the repository couldn't be made again (${error instanceof Error ? error.message : String(error)}). It is tried again in an hour, or when the editor next starts.`);
        throw error;
      }
      missingFailed = null;
      copyListener?.({ kind: "remake", reason: "missing" });
    }
    checkPlace(state, input.allowNoRecord ? { allowNoRecord: true } : {});
    known.add(pin.branch!);
    return { place: state, pin };
  }

  /** The copy's own check: a full fsck. */
  async function sound(place: Place, pin: Pin): Promise<boolean> {
    const result = await copyGit({ args: ["fsck", "--no-dangling", "--no-progress"], place, pin, timeoutMs: COPY_TIMEOUT_MS });

    copyListener?.({ kind: "fsck", ok: result.code === 0 });
    return result.code === 0;
  }

  /**
   * Runs `op` against a ready copy. A call that failed unexpectedly has the
   * copy checked (fsck); a damaged copy is set aside, made again from the pin
   * (once an hour at most), and `op` tried once more.
   */
  async function guarded<T>(input: { seedFrom?: string | null }, op: (place: Place, pin: Pin) => Promise<T>): Promise<T> {
    const { place, pin } = await ready(input);

    try {
      return await op(place, pin);
    } catch (error) {
      if (!(error instanceof Unexpected)) throw error;
      if (error.network) {
        if (now() - lastNetworkFsck < HOUR_MS) throw error;
        lastNetworkFsck = now();
      }
      if (await sound(place, pin)) throw error;
      if (now() - lastRemake < HOUR_MS) {
        refuse("it was found damaged again within the hour, so it wasn't made again; remove state/copy/ to have it made again");
      }
      lastRemake = now();
      const aside = join(requireDir(), `.aside-${randomBytes(6).toString("hex")}`);

      options.log(`The editor's copy of the repository was found damaged (git fsck), so it was set aside and is made again from the pinned address, ${pin.address}.`);
      copyListener?.({ kind: "remake", reason: "damaged" });
      await rename(state.copy, aside);
      try {
        await remakeCopy(pin, input.seedFrom ?? null);
      } finally {
        // Deleted once the new copy has fetched (or failed to): it is never used again.
        await rm(aside, { recursive: true, force: true }).catch(() => undefined);
      }
      const again = await ready(input);

      return op(again.place, again.pin);
    }
  }

  // ───────────────────────────── the hand-over

  interface Side {
    args: string[];
    cwd: string;
    env: NodeJS.ProcessEnv;
  }

  /** A pack from `producer`'s standard output into `consumer`'s standard input, through a pipe this process holds, counted. */
  function pipePack(producer: Side & { input: string }, consumer: Side, limit: number, timeoutMs = COPY_TIMEOUT_MS): Promise<{ ok: boolean; tooBig: boolean; producerCode: number; consumerCode: number; consumerOut: string; stderr: string; timedOut: boolean }> {
    return new Promise((resolve) => {
      let bytes = 0;
      let tooBig = false;
      let timedOut = false;
      let stderr = "";
      let consumerOut = "";
      const codes: { producer: number | null; consumer: number | null } = { producer: null, consumer: null };
      const children: ChildProcess[] = [];
      let finished = false;
      const stopAll = () => {
        for (const child of children) killTree(child, "SIGKILL");
      };
      const spawnSide = (side: Side) => spawn("git", side.args, spawnOptions(side.cwd, side.env));
      const make = spawnSide(producer);
      const take = spawnSide(consumer);

      children.push(make, take);
      const timer = setTimeout(() => {
        timedOut = true;
        stopAll();
      }, timeoutMs);

      timer.unref?.();
      const done = () => {
        if (finished || codes.producer === null || codes.consumer === null) return;
        finished = true;
        clearTimeout(timer);
        resolve({ ok: !tooBig && !timedOut && codes.producer === 0 && codes.consumer === 0, tooBig, producerCode: codes.producer, consumerCode: codes.consumer, consumerOut, stderr: stderr.slice(-8000), timedOut });
      };

      make.on("error", () => {
        codes.producer = -1;
        stopAll();
        done();
      });
      take.on("error", () => {
        codes.consumer = -1;
        stopAll();
        done();
      });
      make.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString("utf8")));
      take.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString("utf8")));
      take.stdout?.on("data", (chunk: Buffer) => (consumerOut += chunk.toString("utf8")));
      take.stdin?.on("error", () => undefined);
      make.stdin?.on("error", () => undefined);
      make.stdout?.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > limit) {
          tooBig = true;
          stopAll();
          return;
        }
        if (!take.stdin?.write(chunk)) make.stdout?.pause();
      });
      take.stdin?.on("drain", () => make.stdout?.resume());
      make.stdout?.on("end", () => take.stdin?.end());
      make.on("close", (code) => {
        codes.producer = code ?? -1;
        if (code !== 0) stopAll();
        done();
      });
      take.on("close", (code) => {
        codes.consumer = code ?? -1;
        if (code !== 0) stopAll();
        done();
      });
      make.stdin?.end(producer.input);
    });
  }

  /** A site-side git process: from `/`, the repository named with `-C`, the site's own environment, hooks off. */
  function siteSide(top: string, args: string[], extra: Record<string, string> = {}): Side {
    return { args: ["-C", top, "-c", "core.hooksPath=/dev/null", ...args], cwd: "/", env: gitEnv({ GIT_NO_REPLACE_OBJECTS: "1", ...extra }) };
  }

  function copySide(place: Place, pin: Pin, args: string[], extra: Record<string, string> = {}): Side {
    return { args, cwd: place.copy, env: copyEnvironment({ base: baseEnv(), hidden: options.hidden, gitDir: place.copy, home, dataDir, protocol: "file", extra }) };
  }

  /**
   * Into the copy: a pack of `tips` (and `^base`) from the site's repository,
   * received by `index-pack --strict --max-input-size` into a quarantine
   * inside the copy; moved in only when it passed and every tip is a commit.
   * A failed hand-over leaves nothing in the copy.
   */
  async function handIn(place: Place, pin: Pin, top: string, tips: string[], base: string | null): Promise<{ ok: boolean; tooBig: boolean; detail: string }> {
    for (const tip of [...tips, ...(base ? [base] : [])]) if (!isObjectId(tip, pin.objectFormat)) return { ok: false, tooBig: false, detail: "not an object id" };
    const siteHasBase = base ? (await runGitAt(top, ["cat-file", "-e", `${base}^{commit}`], { allowFailure: true, readOnly: true })).code === 0 : false;
    const room = await mkdtemp(join(place.copy, "objects", "incoming-"));

    quarantine = room;
    try {
      await mkdir(join(room, "pack"));
      checkPlace(place, { allowNoRecord: true });
      await writeConfig(place.copy, pin.objectFormat);
      const quarantined = { GIT_OBJECT_DIRECTORY: room, GIT_ALTERNATE_OBJECT_DIRECTORIES: join(place.copy, "objects") };

      copyListener?.({ kind: "git", args: ["index-pack", "--stdin", "--fix-thin", "--strict"], network: false });
      const piped = await pipePack(
        { ...siteSide(top, ["pack-objects", "--stdout", "--thin", "--revs", "-q"]), input: `${tips.join("\n")}\n${siteHasBase ? `^${base}\n` : ""}` },
        copySide(place, pin, ["index-pack", "--stdin", "--fix-thin", "--strict", `--max-input-size=${maxInputSize}`], quarantined),
        maxInputSize
      );

      if (!piped.ok) return { ok: false, tooBig: piped.tooBig || /pack exceeds maximum allowed size/i.test(piped.stderr), detail: piped.stderr.trim() };
      for (const tip of tips) {
        const type = await copyGit({ args: ["cat-file", "-t", tip], place, pin, extra: quarantined });

        if (type.code !== 0 || (tips.length === 1 && type.stdout.toString("utf8").trim() !== "commit")) return { ok: false, tooBig: false, detail: `${tip} isn't a commit` };
      }
      const packs = await readdir(join(room, "pack"));
      const order = (name: string) => (name.endsWith(".idx") ? 2 : name.endsWith(".pack") ? 0 : 1);

      for (const name of packs.filter((file) => file.startsWith("pack-")).sort((a, b) => order(a) - order(b))) {
        await rename(join(room, "pack", name), join(place.copy, "objects", "pack", name));
      }
      transfers += 1;
      return { ok: true, tooBig: false, detail: "" };
    } finally {
      quarantine = null;
      await rm(room, { recursive: true, force: true });
    }
  }

  /**
   * Out of the copy: the copy's record of `branch` handed to the site's
   * `ref`, as a pack of `<record> ^<the site's tip>` when the copy has that
   * tip (else the whole branch; once more whole when the site's index-pack
   * can't complete a thin pack). Then checked.
   */
  async function handOutTo(place: Place, pin: Pin, top: string, branch: string, ref: string): Promise<string | null> {
    const record = await recordOf(place, pin, branch);

    if (record === null) return null;
    const read = await runGitAt(top, ["rev-parse", "-q", "--verify", ref], { allowFailure: true, readOnly: true });
    const siteTip = read.code === 0 && isObjectId(read.text.trim(), pin.objectFormat) ? read.text.trim() : null;
    const siteHas = (await runGitAt(top, ["cat-file", "-e", `${record}^{commit}`], { allowFailure: true, readOnly: true })).code === 0;

    if (!siteHas) {
      const withBase = siteTip !== null && siteTip !== record && (await copyGit({ args: ["cat-file", "-e", siteTip], place, pin })).code === 0;
      const send = async (base: string | null) => {
        checkPlace(place, { allowNoRecord: true });
        await writeConfig(place.copy, pin.objectFormat);
        copyListener?.({ kind: "git", args: ["pack-objects", "--stdout", "--thin", "--revs"], network: false });
        return pipePack({ ...copySide(place, pin, ["pack-objects", "--stdout", "--thin", "--revs", "-q"]), input: `${record}\n${base ? `^${base}\n` : ""}` }, siteSide(top, ["index-pack", "--stdin", "--fix-thin"]), Number.MAX_SAFE_INTEGER);
      };
      let piped = await send(withBase ? siteTip : null);

      if (!piped.ok && withBase) piped = await send(null);
      if (!piped.ok) throw new Unexpected("pack-objects", piped.stderr);
      transfers += 1;
    }
    const set = await runGitAt(top, ["update-ref", ref, record], { allowFailure: true });

    if (set.code !== 0) throw new GalleyError("git", HANDOVER_MISMATCH, set.stderr.trim());
    const after = await runGitAt(top, ["rev-parse", "-q", "--verify", ref], { allowFailure: true, readOnly: true });

    if (after.text.trim() !== record) {
      options.log(`The site's ${ref} is ${after.text.trim().slice(0, 64) || "missing"} after the hand-over, not the copy's record ${record}.`);
      throw new GalleyError("git", HANDOVER_MISMATCH, `${ref}: ${after.text.trim()} ≠ ${record}`);
    }
    return record;
  }

  async function recordOf(place: Place, pin: Pin, branch: string): Promise<string | null> {
    const read = await copyGit({ args: ["rev-parse", "-q", "--verify", `refs/heads/${branch}`], place, pin });
    const value = read.stdout.toString("utf8").trim();

    if (read.code !== 0) return null;
    if (!isObjectId(value, pin.objectFormat)) throw new Unexpected("rev-parse", `the record of ${branch} isn't an object id`);
    return value;
  }

  async function tidyIfDue(place: Place, pin: Pin): Promise<void> {
    if (transfers === 0 || transfers % tidyEvery !== 0) return;
    await copyGit({ args: ["gc", "--quiet", "--prune=now"], place, pin, timeoutMs: COPY_TIMEOUT_MS });
  }

  // ───────────────────────────── the site remote

  async function look(input: { top: string; remote: string; branch: string; ref: string }): Promise<SiteRemoteLook> {
    try {
      return await locked(() =>
        guarded({ seedFrom: input.top }, async (place, pin) => {
          if (!(await checkBranchName(input.branch))) return { ok: false, stderr: "", timedOut: false, problem: speak(say({ id: "de0fjxle", defaultMessage: "That branch name isn't valid for git." })) };
          known.add(input.branch);
          const fetched = await fetchBranch(place, pin, input.branch, "fetch");

          if (fetched.result.code !== 0) {
            if (fetched.unauthorised) return { ok: false, stderr: redactRemoteUrl(fetched.result.stderr), timedOut: false, problem: speak(KEY_REFUSED) };
            if (!fetched.missing && !fetched.forbidden && !fetched.result.timedOut) throw new Unexpected("fetch", fetched.result.stderr, true);
            return { ok: false, stderr: redactRemoteUrl(fetched.result.stderr), timedOut: fetched.result.timedOut };
          }
          await handOutTo(place, pin, input.top, input.branch, input.ref);
          await tidyIfDue(place, pin);
          return { ok: true } as const;
        })
      );
    } catch (error) {
      return lookFailure(error);
    }
  }

  function lookFailure(error: unknown): SiteRemoteLook {
    if (error instanceof Unexpected) return { ok: false, stderr: redactRemoteUrl(error.stderr), timedOut: false };
    if (error instanceof GalleyError) return { ok: false, stderr: redactRemoteUrl(error.detail ?? ""), timedOut: false, problem: speak(error.said) };
    throw error;
  }

  async function push(input: { top: string; remote: string; branch: string; commit: string; localRef: string; newBranch: boolean; review?: boolean }): Promise<SitePush> {
    try {
      // Phase 1, under the copy's lock: the record the hook is told about, and the lease will carry.
      const before = await locked(() =>
        guarded({ seedFrom: input.top }, async (place, pin) => {
          if (!(await checkBranchName(input.branch))) throw new GalleyError("invalid", say({ id: "de0fjxle", defaultMessage: "That branch name isn't valid for git." }));
          if (!isObjectId(input.commit, pin.objectFormat)) throw new GalleyError("invalid", say({ id: "k4zolrry", defaultMessage: "That version isn't one the site's version history has." }));
          known.add(input.branch);
          if (input.newBranch) return { pin, record: null as string | null };
          let record = await recordOf(place, pin, input.branch);

          if (record === null) {
            const fetched = await fetchBranch(place, pin, input.branch, "push");

            if (fetched.result.code !== 0 && !fetched.missing) {
              if (fetched.unauthorised) return { pin, record: null, failed: { pushed: false, pushError: speak(KEY_REFUSED) } as SitePush };
              return { pin, record: null, failed: { pushed: false, pushError: speak(classifyPushError(fetched.result.stderr, fetched.result.timedOut)), detail: redactRemoteUrl(fetched.result.stderr.trim()) } as SitePush };
            }
            record = await recordOf(place, pin, input.branch);
          }
          return { pin, record };
        })
      );

      if ("failed" in before && before.failed) return before.failed;
      const { pin, record } = before;
      // Phase 2, with no lock held (looks go on): the site's pre-push hook, with no key in reach.
      const hook = await runPrePush({
        top: input.top,
        remote: input.remote,
        address: pin.address,
        lines: [{ localRef: input.localRef, localOid: input.commit, remoteRef: `refs/heads/${input.branch}`, remoteOid: record ?? zeros(pin.objectFormat) }],
        // The input file needs a folder outside the data folder, never a key: without a key folder (a deploy key's install), one of its own.
        inputBase: () => options.keyFolder()?.inputFolder() ?? inputFolderWithoutKeys(dataDir, baseEnv()),
      });

      if (!hook.ok) return { pushed: false, pushError: speak(PRE_PUSH_STOPPED), ...(hook.output ? { detail: redactRemoteUrl(hook.output) } : {}) };
      // Phase 3, under the lock again: into the copy, checked, then out by object id with the lease on what the hook was told.
      return await locked(() =>
        guarded({ seedFrom: input.top }, async (place, current) => {
          if (current.address !== pin.address) throw new CopyRefusal(COPY_REFUSED, "the pin moved during a publish");
          const id = randomBytes(8).toString("hex");
          const outgoingRef = `refs/galley/outgoing/${id}`;
          const handed = await handIn(place, current, input.top, [input.commit], record);

          if (!handed.ok) {
            options.log(`A version wasn't taken into the editor's copy of the repository: ${handed.tooBig ? "it is larger than the hand-over limit" : (handed.detail.split("\n").find((line) => /error|fatal/i.test(line)) ?? handed.detail).slice(0, 300)}`);
            return { pushed: false, pushError: speak(VERSION_REFUSED), ...(handed.detail ? { detail: redactRemoteUrl(handed.detail).slice(-2000) } : {}) };
          }
          outgoing = id;
          try {
            await mustGit({ args: ["update-ref", outgoingRef, input.commit, ""], place, pin: current });
            const named = await mustGit({ args: ["cat-file", "-t", outgoingRef], place, pin: current });

            if (named.trim() !== "commit") return { pushed: false, pushError: speak(VERSION_REFUSED) };
            if (record !== null) {
              const ancestry = await copyGit({ args: ["merge-base", "--is-ancestor", record, input.commit], place, pin: current });

              if (ancestry.code === 1) return { pushed: false, pushError: speak(BEHIND_AT_PUSH) };
              if (ancestry.code !== 0) throw new Unexpected("merge-base", ancestry.stderr);
            }
            const pushed = await keyed({
              args: ["push", "--no-progress", "--no-verify", `--force-with-lease=refs/heads/${input.branch}:${record ?? ""}`, "--", current.address, `${input.commit}:refs/heads/${input.branch}`],
              place,
              pin: current,
              purpose: "push",
              timeoutMs: NETWORK_TIMEOUT_MS,
            });

            if (pushed.result.code !== 0) {
              if (pushed.unauthorised) return { pushed: false, pushError: speak(KEY_REFUSED), detail: redactRemoteUrl(pushed.result.stderr.trim()) };
              const refusedByHost = /\[rejected\]|stale info|non-fast-forward|fetch first|protected branch|declined|denied|returned error: 4\d\d/i.test(pushed.result.stderr);

              if (!refusedByHost && !pushed.result.timedOut && !pushed.forbidden) throw new Unexpected("push", pushed.result.stderr, true);
              return { pushed: false, pushError: speak(classifyPushError(pushed.result.stderr, pushed.result.timedOut)), detail: redactRemoteUrl(pushed.result.stderr.trim()) };
            }
            transfers += 1;
            // The code host has exactly the pushed version now.
            await copyGit({ args: ["update-ref", `refs/heads/${input.branch}`, input.commit, record ?? ""], place, pin: current });
            if (input.review ?? input.newBranch) {
              // A review branch is kept only while it is pushed.
              await copyGit({ args: ["update-ref", "-d", `refs/heads/${input.branch}`], place, pin: current });
              known.delete(input.branch);
              await runGitAt(input.top, ["update-ref", `refs/remotes/${input.remote}/${input.branch}`, input.commit], { allowFailure: true });
            } else {
              // Pushed already: a failure here must never send it again. The next look brings the site's record up.
              await handOutTo(place, current, input.top, input.branch, `refs/remotes/${input.remote}/${input.branch}`).catch((error: unknown) =>
                options.log(`After a publish, the site's record of the code host couldn't be brought up to date: ${error instanceof Error ? error.message : String(error)}. The next look does it.`)
              );
            }
            await tidyIfDue(place, current);
            return { pushed: true };
          } finally {
            outgoing = null;
            await copyGit({ args: ["update-ref", "-d", outgoingRef], place, pin: current }).catch(() => undefined);
          }
        })
      );
    } catch (error) {
      if (error instanceof Unexpected) return { pushed: false, pushError: speak(classifyPushError(error.stderr, false)), detail: redactRemoteUrl(error.stderr.trim()) };
      if (error instanceof GalleyError) return { pushed: false, pushError: speak(error.said), ...(error.detail ? { detail: redactRemoteUrl(error.detail) } : {}) };
      throw error;
    }
  }

  const copy: EditorCopy = {
    dir,
    readPin() {
      if (!dir || (!existsSync(stateDir) && !isLink(stateDir))) return null;
      const why = (reason: string): never => {
        sayOnce(`pin:${reason}`, `The editor's copy of the repository was refused: ${reason}. Nothing was sent to the code host.`);
        throw new CopyRefusal(COPY_REFUSED, reason);
      };

      if (!existsSync(state.pinPath) && !isLink(state.pinPath)) why("its pinned address is missing (a copy without its pin is never re-pinned: remove state/, with GALLEY_SITE_REPOSITORY set, to start again)");
      try {
        return readPinFile(state.pinPath);
      } catch (error) {
        return why((error as Error).message);
      }
    },
    hasState: () => Boolean(dir) && (existsSync(stateDir) || isLink(stateDir)),
    async atStart() {
      if (!dir || !existsSync(dir)) return;
      for (const name of readdirSafe(dir)) {
        if (name.startsWith(".staging-") || name.startsWith(".aside-")) await rm(join(dir, name), { recursive: true, force: true });
      }
      for (const name of readdirSafe(stateDir)) if (name.startsWith(".copy-")) await rm(join(stateDir, name), { recursive: true, force: true });
      if (!existsSync(state.copy) || !existsSync(state.pinPath)) return;
      try {
        utimesSync(state.pinPath, new Date(), new Date());
      } catch {
        // Only a courtesy to an ageing cleaner.
      }
      await locked(async () => {
        try {
          const pin = checkPlace(state, { allowNoRecord: true, pinOnly: true });

          for (const name of readdirSafe(join(state.copy, "objects"))) if (name.startsWith("incoming-")) await rm(join(state.copy, "objects", name), { recursive: true, force: true });
          checkPlace(state, { allowNoRecord: true });
          const listed = await copyGit({ args: ["for-each-ref", "--format=%(refname)", "refs/galley/"], place: state, pin });

          for (const ref of listed.stdout.toString("utf8").split("\n").filter(Boolean)) await copyGit({ args: ["update-ref", "-d", ref], place: state, pin });
          await copyGit({ args: ["gc", "--quiet", "--prune=now"], place: state, pin, timeoutMs: COPY_TIMEOUT_MS });
        } catch {
          // A copy that isn't as it was left is said at its first call.
        }
      });
    },
    ensure(input = {}) {
      return locked(async () => {
        await prepareDir();
        if (!existsSync(stateDir) && !isLink(stateDir)) {
          const first = input.address !== undefined ? { address: input.address, branch: input.branch ?? null } : options.firstUse();

          if (!first) throw new CopyRefusal(COPY_REFUSED, "no address to pin");
          return firstUse({ address: first.address, branch: first.branch, seedFrom: input.seedFrom ?? null, ...(input.trialKey ? { trialKey: input.trialKey } : {}), ...(input.fetch === false ? { fetch: false } : {}) });
        }
        const { place, pin } = await ready({ ...(input.seedFrom ? { seedFrom: input.seedFrom } : {}), allowNoRecord: input.allowNoRecord ?? true });

        if (input.address !== undefined && input.address !== pin.address) throw new CopyRefusal(pinDiffers(pin.address, input.address));
        const probeDir = await mkdtemp(join(requireDir(), ".staging-probe-"));
        let probe: Probe;

        try {
          probe = await lsRemote(place, pin, probeDir, [], input.trialKey);
        } finally {
          await rm(probeDir, { recursive: true, force: true });
        }
        if (probe.reachable && input.fetch !== false) {
          const fetched = await fetchBranch(place, pin, pin.branch!, "copy", COPY_TIMEOUT_MS, input.trialKey);

          if (fetched.result.code !== 0 && !fetched.missing) {
            return { pin, probe: { ...probe, reachable: false, stderr: redactRemoteUrl(fetched.result.stderr), timedOut: fetched.result.timedOut, unauthorised: fetched.unauthorised } };
          }
        }
        return { pin, probe };
      });
    },
    probe(address, probeOptions = {}) {
      return locked(async () => {
        await prepareDir();
        let pin: Pin;

        if (existsSync(stateDir) || isLink(stateDir)) {
          pin = checkPlace(state, { pinOnly: true, allowNoRecord: probeOptions.allowNoRecord ?? true });
          if (address !== pin.address) throw new CopyRefusal(pinDiffers(pin.address, address));
        } else {
          const problem = pinnableAddressProblem(address);

          if (problem) throw new GalleyError("invalid", say({ id: "ylo2y1ds", defaultMessage: "That doesn't look like a repository address this editor can use." }), problem);
          pin = { address, branch: null, objectFormat: "sha1" };
        }
        // A staging folder of its own, its pin written before the call; removed after.
        const staging = await mkdtemp(join(requireDir(), ".staging-"));
        const place: Place = { root: staging, copy: join(staging, "copy"), pinPath: join(staging, "pin"), staging: true };

        try {
          await writePinFile(place.pinPath, pin);
          const probeDir = join(staging, "copy-probe");

          await mkdir(probeDir, { mode: 0o700 });
          return await lsRemote(place, pin, probeDir, probeOptions.receivePack ? ["--upload-pack=git-receive-pack"] : [], probeOptions.trialKey);
        } finally {
          await rm(staging, { recursive: true, force: true });
        }
      });
    },
    record(branch) {
      return locked(async () => {
        const { place, pin } = await ready({ allowNoRecord: true });

        return recordOf(place, pin, branch);
      });
    },
    handOut(top, branch, ref) {
      return locked(async () => {
        const { place, pin } = await ready({ allowNoRecord: true });

        return handOutTo(place, pin, top, branch, ref);
      });
    },
    movePin(next) {
      return locked(async () => {
        await prepareDir();
        const current = checkPlace(state, { pinOnly: true, allowNoRecord: true });
        const problem = pinnableAddressProblem(next.address);

        if (problem) throw new CopyRefusal(COPY_REFUSED, `the address to pin ${problem}`);
        const branch = next.branch ?? current.branch;

        if (branch !== null && !(await checkBranchName(branch))) throw new CopyRefusal(COPY_REFUSED, "the branch to follow isn't a valid branch name");
        await writePinFile(state.pinPath, { address: next.address, branch, objectFormat: current.objectFormat });
        if (branch !== current.branch && existsSync(state.copy)) {
          await writeFileHead(state.copy, branch!);
        }
      });
    },
    remote() {
      return {
        address: () => {
          try {
            return copy.readPin()?.address ?? null;
          } catch {
            return null;
          }
        },
        look,
        push,
      };
    },
    async dispose() {
      await chain.catch(() => undefined);
    },
    transfers: () => transfers,
  };

  return copy;
}

async function writeFileHead(copyDir: string, branch: string): Promise<void> {
  const beside = join(copyDir, `HEAD.${randomBytes(6).toString("hex")}`);

  await writeExclusive(beside, `ref: refs/heads/${branch}\n`, 0o644);
  await rename(beside, join(copyDir, "HEAD"));
}

/** The bytes of every file under `path`, links not followed. */
function folderBytes(path: string): number {
  let total = 0;

  for (const name of readdirSafe(path)) {
    const child = join(path, name);

    try {
      const info = lstatSync(child);

      if (info.isDirectory()) total += folderBytes(child);
      else if (info.isFile()) total += info.size;
    } catch {
      // Gone meanwhile.
    }
  }
  return total;
}

function shownSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

function readdirSafe(path: string): string[] {
  try {
    return readdirSync(path);
  } catch {
    return [];
  }
}

function readFileSafe(path: string): string {
  try {
    const info = lstatSync(path);

    if (!info.isFile()) return "";
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

export { KEY_UNAVAILABLE };
