/**
 * GALLEY_SITE_TOKEN_COMMAND: a program that prints an access key for the
 * site's repository when the editor needs one, for keys that expire.
 *
 * Read from the environment handed to the server, at start, and nowhere
 * else. The editor runs it itself (never git, never a shell): the fixed
 * argument list, from `/`, with an allowed list of environment variables, 10
 * seconds, 16 KB of output. Everything it names is checked at start and again
 * at every run: outside the data folder, and nobody but its owner (root or the
 * server's user) can change it or a folder on its way.
 *
 * The key it prints is kept in memory, one for the install, until five
 * minutes before the expiry it states (an hour at most; five minutes when it
 * states none). One run at a time; a failure is remembered for 10 seconds.
 * Nothing it prints is logged, and every key it gave is cut out of what the
 * editor writes and shows (workspace/key-shapes.ts). The values of the
 * variables it is given are cut from its error output.
 */
import { english, say, type Said } from "../messages/said";
import { readSync, openSync, closeSync, constants } from "node:fs";
import { basename, isAbsolute, resolve } from "node:path";
import { GalleyError } from "../errors";
import { runCommand } from "../workspace/exec";
import { rememberRepositoryKey } from "../workspace/key-shapes";
import { checkOwnedPath, insideDataFolder, isRunnableFile, NOT_ON_WINDOWS, realPathNearest } from "./owned-path";
import { scrubLine } from "./secrets";

export const TOKEN_COMMAND = "GALLEY_SITE_TOKEN_COMMAND";
export const TOKEN_COMMAND_ENV = "GALLEY_SITE_TOKEN_COMMAND_ENV";
export const TOKEN_COMMAND_HOME = "GALLEY_SITE_TOKEN_COMMAND_HOME";
/** The command's home folder when none is set. */
export const DEFAULT_COMMAND_HOME = "/nonexistent";
export const COMMAND_TIMEOUT_MS = 10_000;
export const COMMAND_MAX_OUTPUT = 16 * 1024;
const COMMAND_MAX_STDERR = 4 * 1024;
const MAX_ELEMENTS = 64;
const MAX_TOTAL_BYTES = 4096;
const MAX_KEY_BYTES = 8192;
const MAX_USER_BYTES = 256;
const SHEBANG_LEVELS = 4;
/** How long before its stated expiry a key stops being used. */
export const KEY_MARGIN_MS = 5 * 60_000;
/** The longest a key is kept, whatever it says. */
export const KEY_LONGEST_MS = 60 * 60_000;
/** How long a key with no stated expiry is kept. */
export const KEY_UNSTATED_MS = 5 * 60_000;
/** How long a failure is remembered: calls in that time fail at once. */
export const FAILURE_MEMORY_MS = 10_000;
/** A kept key may still serve a look while its stated expiry is at least this far. */
const STALE_FETCH_MARGIN_MS = 60_000;

/** What the person in the app is told when no key could be had. Never the program's own words. */
// i18n: Said on a hosted editor when publishing or getting the latest versions couldn't start: no access key for the site's repository could be had. The code host is where the site's repository lives (GitHub, GitLab…).
export const KEY_UNAVAILABLE = say({ id: "viih3xmx", defaultMessage: "This editor couldn't get an access key for the site's repository, so it didn't reach the code host. Your changes are safe here. Whoever runs this editor can see why in its log." });

/** Environment variables passed to the command from the handed environment, besides the named ones. */
const ALLOWED_NAMES = new Set([
  "PATH",
  "LANG",
  "TZ",
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "https_proxy",
  "http_proxy",
  "all_proxy",
  "no_proxy",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
]);

export interface TokenCommandSettings {
  /** The program and its arguments, exactly as configured. */
  argv: string[];
  /** Variables given to the program and hidden from everything else. */
  envNames: string[];
  /** The program's home folder. */
  home: string;
}

export interface TokenCommandRead {
  settings: TokenCommandSettings | null;
  /** Things the operator should hear that don't stop the start. */
  notices: string[];
}

/** A sentence for a setting that can't be used: the server doesn't start. */
function refused(message: string): GalleyError {
  return new GalleyError("invalid", english(message));
}

const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The value as configured: a JSON array of strings, or one absolute path taken whole. */
export function parseCommandValue(raw: string): string[] {
  const value = raw.trim();

  if (value.startsWith("[")) {
    let parsed: unknown;

    try {
      parsed = JSON.parse(value);
    } catch {
      throw refused(`${TOKEN_COMMAND} starts with “[” but isn't valid JSON. Give a JSON array of strings, like ["/usr/local/bin/site-token", "--site", "example"], or one absolute path.`);
    }
    if (!Array.isArray(parsed) || parsed.length === 0 || !parsed.every((element) => typeof element === "string")) {
      throw refused(`${TOKEN_COMMAND} must be a JSON array of one or more strings (the program, then its arguments), or one absolute path.`);
    }
    return parsed as string[];
  }
  return [raw.replace(/^\s+/, "").replace(/\s+$/, "")];
}

function checkElements(argv: string[]): void {
  if (argv.length > MAX_ELEMENTS) throw refused(`${TOKEN_COMMAND} has ${argv.length} elements; at most ${MAX_ELEMENTS} are allowed.`);
  if (argv.some((element) => /[\0\r\n]/.test(element))) throw refused(`${TOKEN_COMMAND} has an element with a NUL or a line break in it.`);
  if (argv.reduce((total, element) => total + Buffer.byteLength(element), 0) > MAX_TOTAL_BYTES) throw refused(`${TOKEN_COMMAND} is longer than ${MAX_TOTAL_BYTES} bytes in all.`);
}

/** The first line of a file, when it starts with `#!`: the interpreter and its arguments. Null for anything else. */
function shebangOf(path: string): string[] | null {
  let fd: number | null = null;

  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    const buffer = Buffer.alloc(256);
    const read = readSync(fd, buffer, 0, buffer.length, 0);
    const text = buffer.subarray(0, read).toString("latin1");

    if (!text.startsWith("#!")) return null;
    const line = text.slice(2).split("\n")[0] ?? "";

    return line.trim().split(/[ \t]+/).filter(Boolean);
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

interface PathProblem {
  /** The program, or the path that failed, and why. */
  message: string;
}

/**
 * What a path the command names must be: outside the data folder, and changeable by its owner alone (owned-path.ts).
 * `subject` names the path and where it is named, for a sentence. Returns a problem, or null; notes when it belongs to the server's user.
 */
function checkNamedPath(path: string, dataDir: string, subject: string, ownedByServer: { value: boolean }, options: { missingOk?: boolean } = {}): PathProblem | null {
  if (insideDataFolder(path, dataDir)) return { message: `${subject} is inside the data folder (${dataDir}), which the site's code can write` };
  const owned = checkOwnedPath(path, { missingOk: options.missingOk ?? true });

  if (!owned.ok) return { message: `${subject} ${owned.reason}` };
  if (owned.ownedByServerUser) ownedByServer.value = true;
  return null;
}

/** Of an element: the path it names, when it names one (absolute; absolute after the first `=`; or relative, existing from `/`). */
function namedPathsOf(element: string): string[] {
  const out: string[] = [];

  if (isAbsolute(element)) out.push(element);
  const eq = element.indexOf("=");

  if (eq >= 0 && isAbsolute(element.slice(eq + 1))) out.push(element.slice(eq + 1));
  if (!isAbsolute(element) && element !== "" && !element.startsWith("-")) {
    const fromRoot = resolve("/", element);

    if (realPathNearest(fromRoot).exists) out.push(fromRoot);
  }
  return out;
}

export interface ProgramCheck {
  /** The program's real path: what is run. */
  resolved: string;
  /** Something on the way belongs to the server's user. */
  ownedByServerUser: boolean;
}

/**
 * The program is an absolute path to a regular file the server's user may
 * run, and it, every path it names, its `#!` chain and its home folder are
 * outside the data folder and changeable by their owner alone. Run at start
 * and again before every run. Throws a GalleyError whose message says which
 * and why.
 */
export function checkProgram(settings: TokenCommandSettings, dataDir: string): ProgramCheck {
  const [program, ...args] = settings.argv;
  const owned = { value: false };

  if (!program || !isAbsolute(program)) throw refused(`${TOKEN_COMMAND}'s program must be an absolute path (it isn't looked up on PATH): “${(program ?? "").slice(0, 200)}”.`);
  const real = realPathNearest(program);

  if (!real.exists) throw refused(`${TOKEN_COMMAND}'s program ${program} doesn't exist.`);
  if (!isRunnableFile(real.real)) throw refused(`${TOKEN_COMMAND}'s program ${program} isn't a file this server's user may run.`);
  const programProblem = checkNamedPath(program, dataDir, `${TOKEN_COMMAND}'s program ${program}`, owned, { missingOk: false });

  if (programProblem) throw refused(`${programProblem.message}.`);
  // What runs is where the walk of the configured path ended, every link on the way checked.
  const walked = checkOwnedPath(program);

  if (!walked.ok || !walked.real) throw refused(`${TOKEN_COMMAND}'s program ${program} ${walked.reason ?? "can't be checked"}.`);
  for (const element of args) {
    for (const path of namedPathsOf(element)) {
      const problem = checkNamedPath(path, dataDir, `The path ${path} in ${TOKEN_COMMAND}'s arguments`, owned);

      if (problem) throw refused(`${problem.message}.`);
    }
  }
  // The `#!` chain: an interpreter, its arguments, and its own `#!` if it is a script, four levels at most.
  let current = walked.real;

  for (let level = 0; level < SHEBANG_LEVELS; level += 1) {
    const line = shebangOf(current);

    if (!line) break;
    const [interpreter, ...rest] = line;

    if (!interpreter || !isAbsolute(interpreter)) throw refused(`${TOKEN_COMMAND}'s program ${program} starts with a #! line whose interpreter isn't an absolute path.`);
    const interpreterReal = realPathNearest(interpreter);

    // `env` by its name, or by where a link to it leads: it looks the real interpreter up on PATH.
    if (basename(interpreter) === "env" || basename(interpreterReal.real) === "env") {
      throw refused(`${TOKEN_COMMAND}'s program ${program} starts with #!${interpreter}, which is env: it looks its interpreter up on PATH. Name the interpreter by its absolute path.`);
    }

    if (!interpreterReal.exists || !isRunnableFile(interpreterReal.real)) throw refused(`${TOKEN_COMMAND}'s program ${program} names an interpreter, ${interpreter}, that isn't a file this server's user may run.`);
    const problem = checkNamedPath(interpreter, dataDir, `The interpreter ${interpreter} on the #! line of ${TOKEN_COMMAND}'s program`, owned, { missingOk: false });

    if (problem) throw refused(`${problem.message}.`);
    for (const element of rest) {
      for (const path of namedPathsOf(element)) {
        const argumentProblem = checkNamedPath(path, dataDir, `The path ${path} on the #! line of ${TOKEN_COMMAND}'s program`, owned);

        if (argumentProblem) throw refused(`${argumentProblem.message}.`);
      }
    }
    current = interpreterReal.real;
  }
  if (shebangOf(current) && current !== walked.real) throw refused(`${TOKEN_COMMAND}'s program has a #! chain longer than ${SHEBANG_LEVELS} levels.`);
  const homeProblem = checkHome(settings.home, dataDir, owned);

  if (homeProblem) throw refused(homeProblem);
  return { resolved: walked.real, ownedByServerUser: owned.value };
}

function checkHome(home: string, dataDir: string, owned: { value: boolean }): string | null {
  if (!isAbsolute(home)) return `${TOKEN_COMMAND_HOME} must be an absolute path.`;
  const problem = checkNamedPath(home, dataDir, `${TOKEN_COMMAND_HOME} ${home}`, owned);

  return problem ? `${problem.message}.` : null;
}

/**
 * The command's settings from `env` (the environment handed to the server),
 * checked: the server doesn't start when this throws. Null when the command
 * isn't set (the companions are then ignored, and said so).
 */
export function readTokenCommand(env: NodeJS.ProcessEnv, dataDir: string, platform: NodeJS.Platform = process.platform): TokenCommandRead {
  const notices: string[] = [];
  const raw = env[TOKEN_COMMAND];
  const envRaw = env[TOKEN_COMMAND_ENV]?.trim() ?? "";
  const homeRaw = env[TOKEN_COMMAND_HOME]?.trim() ?? "";

  if (raw === undefined || raw.trim() === "") {
    if (envRaw || homeRaw) notices.push(`${envRaw ? TOKEN_COMMAND_ENV : TOKEN_COMMAND_HOME} is set, but ${TOKEN_COMMAND} isn't, so it is ignored.`);
    return { settings: null, notices };
  }
  if (platform === "win32") throw refused(`${TOKEN_COMMAND} isn't available on Windows. ${NOT_ON_WINDOWS}`);
  const argv = parseCommandValue(raw);

  checkElements(argv);
  const envNames = envRaw
    ? envRaw
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean)
    : [];

  for (const name of envNames) {
    if (!VARIABLE_NAME.test(name)) throw refused(`${TOKEN_COMMAND_ENV} names “${name.slice(0, 60)}”, which isn't a variable name.`);
    if (name === "PATH" || name === "HOME" || /^GIT_/i.test(name) || /^GALLEY_/i.test(name) || ALLOWED_NAMES.has(name) || /^LC_/.test(name) || name === "TMPDIR") {
      throw refused(`${TOKEN_COMMAND_ENV} can't name ${name}: ${/^GIT_|^GALLEY_/i.test(name) ? "git's and this editor's own variables are never handed to the program" : "the program gets it anyway, or the editor sets it"}.`);
    }
    if (env[name] === undefined) notices.push(`${TOKEN_COMMAND_ENV} names ${name}, which isn't set in the server's environment.`);
  }
  const settings: TokenCommandSettings = { argv, envNames: [...new Set(envNames)], home: homeRaw || DEFAULT_COMMAND_HOME };
  const check = checkProgram(settings, dataDir);

  if (check.ownedByServerUser) {
    notices.push("The program for the site's repository key, or a folder on its way, belongs to the server's user. If the site's code runs as that user, it can change it. Make it root's.");
  }
  return { settings, notices };
}

/** The environment the command runs with: the allowed list and the named variables from `handed`, and HOME and PYTHONNOUSERSITE set. */
export function commandEnvironment(settings: TokenCommandSettings, handed: NodeJS.ProcessEnv, dataDir: string): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};

  for (const [name, value] of Object.entries(handed)) {
    if (value === undefined) continue;
    if (ALLOWED_NAMES.has(name) || /^LC_[A-Z_]+$/.test(name)) out[name] = value;
  }
  if (out.PATH !== undefined) {
    out.PATH = out.PATH.split(":")
      .filter((entry) => entry !== "" && isAbsolute(entry) && !entry.split("/").includes("node_modules") && !insideDataFolder(entry, dataDir))
      .join(":");
  }
  const tmp = handed.TMPDIR;

  if (tmp && isAbsolute(tmp) && !insideDataFolder(tmp, dataDir)) out.TMPDIR = tmp;
  for (const name of settings.envNames) {
    const value = handed[name];

    if (value !== undefined) out[name] = value;
  }
  out.HOME = settings.home;
  out.PYTHONNOUSERSITE = "1";
  return out;
}

/** What the command is told about the repository, on its standard input, from the pinned address. */
export interface RepositoryDescription {
  protocol: "https";
  /** The host, with its port when the address has one. */
  host: string;
  /** The path as the address writes it, %-escapes kept, without the leading `/`: never a line break, and nothing to fail on. */
  path: string;
}

export function describeAddress(address: string): RepositoryDescription {
  const url = new URL(address);

  return { protocol: "https", host: url.port ? `${url.hostname}:${url.port}` : url.hostname, path: url.pathname.replace(/^\/+/, "") };
}

/** A key the editor holds for the site's repository. */
export interface RepositoryKey {
  password: string;
  /** The user name the program gave, or null for the code host's usual one. */
  username: string | null;
  /** When it runs out, in ms since 1970, when stated. */
  expiresAt: number | null;
}

type Parsed = { ok: true; key: RepositoryKey } | { ok: false; problem: string };

const PRINTABLE = /^[\x21-\x7e]+$/;

function validKey(value: string): string | null {
  if (value.length === 0) return "printed an empty key";
  if (Buffer.byteLength(value) > MAX_KEY_BYTES) return `printed a key longer than ${MAX_KEY_BYTES.toLocaleString("en")} bytes`;
  if (!PRINTABLE.test(value)) return "printed a key with a space, a control character or a character outside ASCII";
  return null;
}

/** What the program printed, read as one of the two forms. Never returns what it printed in a problem. */
export function parseCommandOutput(output: Buffer): Parsed {
  if (output.length === 0) return { ok: false, problem: "printed nothing" };
  const text = output.toString("latin1");

  if (/[^\x00-\x7f]/.test(text)) return { ok: false, problem: "printed a character outside ASCII" };
  const lines = text.split("\n");

  if (lines.some((line) => line.startsWith("password="))) {
    const fields = new Map<string, string>();

    for (const line of lines) {
      if (line === "") continue;
      const eq = line.indexOf("=");

      if (eq <= 0) return { ok: false, problem: "printed a line that isn't key=value in git's credential format" };
      const name = line.slice(0, eq);

      if (fields.has(name)) return { ok: false, problem: `printed ${name}= twice` };
      fields.set(name, line.slice(eq + 1));
    }
    const password = fields.get("password") ?? "";

    if (password === "") return { ok: false, problem: "printed an empty password=" };
    const keyProblem = validKey(password);

    if (keyProblem) return { ok: false, problem: keyProblem };
    const username = fields.get("username");

    if (username !== undefined && (username.length === 0 || Buffer.byteLength(username) > MAX_USER_BYTES || !PRINTABLE.test(username))) {
      return { ok: false, problem: "printed a user name that can't be used" };
    }
    const expiry = fields.get("password_expiry_utc");
    let expiresAt: number | null = null;

    if (expiry !== undefined) {
      if (!/^\d{1,12}$/.test(expiry)) return { ok: false, problem: "printed a password_expiry_utc that isn't a number of seconds" };
      expiresAt = Number(expiry) * 1000;
    }
    return { ok: true, key: { password, username: username ?? null, expiresAt } };
  }
  const bare = text.endsWith("\r\n") ? text.slice(0, -2) : text.endsWith("\n") ? text.slice(0, -1) : text;

  if (bare === "") return { ok: false, problem: "printed nothing" };
  if (/[\r\n]/.test(bare)) return { ok: false, problem: "printed more than one line" };
  const keyProblem = validKey(bare);

  if (keyProblem) return { ok: false, problem: keyProblem };
  return { ok: true, key: { password: bare, username: null, expiresAt: null } };
}

/**
 * The last line of the program's error output, fit for the log: scrubbed,
 * any run of 24 or more characters from `A-Za-z0-9+=_.~-` holding a letter and
 * a digit cut, at most 200 characters.
 */
export function stderrTail(stderr: string, scrub: (text: string) => string = (text) => scrubLine(text)): string {
  const last =
    stderr
      .split(/\r\n|\r|\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .pop() ?? "";
  const cut = scrub(last).replace(/[A-Za-z0-9+=_.~-]{24,}/g, (run) => (/[A-Za-z]/.test(run) && /\d/.test(run) ? "[redacted]" : run));

  return cut.length > 200 ? `${cut.slice(0, 199)}…` : cut;
}

/** What asks for a key: a look may still use a kept key whose renewal failed; a push or a copy may not. */
export type KeyPurpose = "fetch" | "push" | "copy";

export interface KeySource {
  /** A key for one call. Throws a GalleyError with the editor's own sentence when none can be had. */
  get(request: { purpose: KeyPurpose; description: RepositoryDescription; timeoutMs?: number }): Promise<RepositoryKey>;
  /** The code host refused this key: forget it if it is still the kept one. */
  forget(password: string): void;
  /** Forget whatever is kept (a restore, a stop). */
  forgetAll(): void;
  dispose(): Promise<void>;
}

export interface TokenSourceOptions {
  settings: TokenCommandSettings;
  /** The environment handed to the server: where the command's variables come from. */
  handedEnv: NodeJS.ProcessEnv;
  dataDir: string;
  /** One line for the operator's log. */
  log(line: string): void;
  /** Tests: shorter limits, another clock. */
  limits?: { timeoutMs?: number; failureMemoryMs?: number; now?: () => number };
}

export interface TokenSource extends KeySource {
  /** How many times the program was run (tests). */
  runs(): number;
}

interface Outcome {
  ok: boolean;
  key?: RepositoryKey;
  /** Kept after this run, or only for the calls that waited for it. */
  keep?: boolean;
}

export class RepositoryKeyError extends GalleyError {
  constructor(said: Said = KEY_UNAVAILABLE) {
    super("git", said, undefined, 502);
    this.name = "RepositoryKeyError";
  }
}

/** The program as one source of keys for the install. */
export function createTokenSource(options: TokenSourceOptions): TokenSource {
  const { settings } = options;
  const now = options.limits?.now ?? Date.now;
  const timeoutMs = options.limits?.timeoutMs ?? COMMAND_TIMEOUT_MS;
  const failureMemoryMs = options.limits?.failureMemoryMs ?? FAILURE_MEMORY_MS;
  const programName = basename(settings.argv[0] ?? "the program");
  const abort = new AbortController();
  let kept: (RepositoryKey & { keepUntil: number }) | null = null;
  let running: Promise<Outcome> | null = null;
  let failedUntil = 0;
  let runs = 0;
  /** What the log last said went wrong, so the same failure is said once and recovery once. */
  let said: string | null = null;
  let staleSaid = false;
  let leftRunningSaid = false;
  let disposed = false;

  // The named variables reach this program and nothing else the editor starts, so its error output is the only
  // place they can come back from. They are cut there whatever they look like, and nowhere else: a profile or
  // a region cut everywhere would also go from every file name and reply that holds the same word.
  const namedValues = settings.envNames.map((name) => options.handedEnv[name] ?? "");

  const fail = (what: string, stderr = "") => {
    const tail = stderr ? stderrTail(stderr, (text) => scrubLine(text, namedValues)) : "";
    const line = `Repository key: ${programName} ${what}${tail ? `; the last line of its error output: ${tail}` : ""}.`;

    if (line !== said) options.log(line);
    said = line;
  };

  async function runOnce(description: RepositoryDescription): Promise<Outcome> {
    runs += 1;
    let resolved: string;

    try {
      resolved = checkProgram(settings, options.dataDir).resolved;
    } catch (error) {
      fail(`wasn't run: a check failed (${error instanceof Error ? error.message : String(error)})`);
      return { ok: false };
    }
    const result = await runCommand(resolved, settings.argv.slice(1), {
      argv0: settings.argv[0]!,
      cwd: "/",
      env: commandEnvironment(settings, options.handedEnv, options.dataDir),
      timeoutMs,
      input: `protocol=${description.protocol}\nhost=${description.host}\npath=${description.path}\n\n`,
      maxStdoutBytes: COMMAND_MAX_OUTPUT,
      stopOnStdoutOverflow: true,
      maxStderrChars: COMMAND_MAX_STDERR,
      signal: abort.signal,
    });

    if (result.leftRunning && !leftRunningSaid) {
      leftRunningSaid = true;
      options.log(`Repository key: ${programName} left a process running that still held its output when it was done with; it was left running and is whoever runs this editor's to stop.`);
    }
    if (result.aborted) return { ok: false };
    if (result.spawnError) {
      fail(`couldn't be started (${result.spawnError.code ?? "error"})`);
      return { ok: false };
    }
    if (result.overflow) {
      fail(`printed more than ${COMMAND_MAX_OUTPUT / 1024} KB, so it was stopped`, result.stderr);
      return { ok: false };
    }
    if (result.timedOut) {
      fail(`didn't answer within ${Math.round(timeoutMs / 1000)} seconds, so it was stopped`, result.stderr);
      return { ok: false };
    }
    if (result.cutShort) {
      fail("ended, but something it left behind kept its output open, so what it printed may be incomplete", result.stderr);
      return { ok: false };
    }
    if (result.code !== 0) {
      fail(`exited with ${result.code}`, result.stderr);
      return { ok: false };
    }
    const parsed = parseCommandOutput(result.stdout);

    if (!parsed.ok) {
      fail(parsed.problem, result.stderr);
      return { ok: false };
    }
    const key = parsed.key;
    const at = now();

    rememberRepositoryKey(key.password);
    if (key.expiresAt !== null && key.expiresAt <= at) {
      fail("printed an expiry that has already passed", result.stderr);
      return { ok: false };
    }
    if (said !== null) options.log(`Repository key: ${programName} gives keys again.`);
    said = null;
    staleSaid = false;
    if (key.expiresAt === null) return { ok: true, key, keep: true };
    // Less than five minutes left: good for the call that asked, not kept.
    return { ok: true, key, keep: key.expiresAt - at > KEY_MARGIN_MS };
  }

  function keepUntilFor(key: RepositoryKey, at: number): number {
    if (key.expiresAt === null) return at + KEY_UNSTATED_MS;
    return Math.min(key.expiresAt - KEY_MARGIN_MS, at + KEY_LONGEST_MS);
  }

  /** The kept key, when a look may use it although it is due: its stated expiry is more than a minute away. */
  function staleForFetch(purpose: KeyPurpose): RepositoryKey | null {
    if (purpose !== "fetch" || !kept || kept.expiresAt === null) return null;
    if (kept.expiresAt - now() <= STALE_FETCH_MARGIN_MS) return null;
    if (!staleSaid) {
      staleSaid = true;
      options.log(`Repository key: ${programName} couldn't give a new key, so looks at the code host use the one it gave before, until shortly before it runs out. Publishing waits for a new one.`);
    }
    return { password: kept.password, username: kept.username, expiresAt: kept.expiresAt };
  }

  function start(description: RepositoryDescription): Promise<Outcome> {
    running ??= runOnce(description)
      .then((outcome) => {
        const at = now();

        if (outcome.ok && outcome.key && outcome.keep) kept = { ...outcome.key, keepUntil: keepUntilFor(outcome.key, at) };
        if (!outcome.ok) failedUntil = at + failureMemoryMs;
        else failedUntil = 0;
        return outcome;
      })
      .finally(() => {
        running = null;
      });
    return running;
  }

  return {
    async get(request) {
      if (disposed) throw new RepositoryKeyError();
      const at = now();

      if (kept && at < kept.keepUntil) return { password: kept.password, username: kept.username, expiresAt: kept.expiresAt };
      if (at < failedUntil) {
        const stale = staleForFetch(request.purpose);

        if (stale) return stale;
        throw new RepositoryKeyError();
      }
      const run = start(request.description);
      let timer: NodeJS.Timeout | null = null;
      const outcome = await (request.timeoutMs !== undefined
        ? Promise.race([
            run,
            new Promise<Outcome>((done) => {
              // This waiter gives up; the run goes on for the others.
              timer = setTimeout(() => done({ ok: false }), request.timeoutMs);
              timer.unref?.();
            }),
          ])
        : run).finally(() => {
        if (timer) clearTimeout(timer);
      });

      if (outcome.ok && outcome.key) return outcome.key;
      const stale = staleForFetch(request.purpose);

      if (stale) return stale;
      throw new RepositoryKeyError();
    },
    forget(password) {
      if (kept?.password === password) kept = null;
    },
    forgetAll() {
      kept = null;
    },
    async dispose() {
      disposed = true;
      kept = null;
      abort.abort();
      await running?.catch(() => undefined);
    },
    runs: () => runs,
  };
}

/** The stored key (`keys/site-token`) as a source: read at each call, never kept in memory. */
export function storedKeySource(read: () => Promise<string | null>, missing: Said): KeySource {
  return {
    async get() {
      const key = (await read().catch(() => null))?.trim() ?? "";

      if (!key) throw new RepositoryKeyError(missing);
      rememberRepositoryKey(key);
      return { password: key, username: null, expiresAt: null };
    },
    forget() {},
    forgetAll() {},
    async dispose() {},
  };
}

/** For a sentence: the program's file name, never its arguments. */
export function programLabel(settings: TokenCommandSettings): string {
  return basename(settings.argv[0] ?? "");
}


