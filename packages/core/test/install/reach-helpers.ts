/**
 * What the GALLEY_SITE_TOKEN_COMMAND tests stand on: code hosts that are
 * really git (`git http-backend`) behind real TLS, in three kinds (asks on the
 * advertisement, asks only when pushing, never asks), recording every request
 * and every key they are sent; an attacker that answers 401 and records any
 * Authorization header; programs in a folder outside the data folder that
 * nobody else can write; and a hosted install wired as the server wires it.
 *
 * The code host is `git.test` on 127.0.0.1; the attacker listens on the same
 * port on 127.0.0.2 with a certificate for the same name from another CA, so
 * that a site's `http.<url>.curloptResolve` (and its CA) can send git there.
 * The operator's settings (GIT_CONFIG_*) resolve `git.test` to the real host
 * and trust its CA, as a server's environment would.
 */
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:https";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll } from "vitest";
import { createSettingsService } from "../../src/ai/settings";
import { createInstall, createInstallRegistry, type Install, type InstallReach } from "../../src/install/install";
import { createKeyFolder } from "../../src/install/key-folder";
import { readReach } from "../../src/install/reach";
import { openInstallState } from "../../src/install/state";
import { createEventBus, createSiteRegistry } from "../../src/site/index";
import { sh, tempDir } from "../workspace/helpers";

export { sh, tempDir };

export const IS_LINUX = process.platform === "linux";
export const GIT_VERSION = execFileSync("git", ["--version"], { encoding: "utf8" }).trim().replace(/^git version /, "");
const [major = 0, minor = 0] = GIT_VERSION.split(".").map((part) => Number.parseInt(part, 10));
/** git 2.54 and later: config-defined hooks, `git hook run --to-stdin`. */
export const NEWEST_GIT = major > 2 || (major === 2 && minor >= 54);

/**
 * Where programs, homes and copies live in these tests: outside the data
 * folder, and in folders nobody but this user (or root) can change, as the
 * editor's checks of the paths it trusts ask. Not the system's temporary
 * folder: on Linux it is everyone's.
 */
const programsRoot = (() => {
  const base = process.env.GALLEY_TEST_PROGRAMS ?? resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", ".test-programs");

  mkdirSync(base, { recursive: true, mode: 0o755 });
  chmodSync(base, 0o755);
  return realpathSync(base);
})();
const made: string[] = [];

afterAll(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A folder under the programs root, 0755 (or `mode`). */
export function safeDir(prefix = "p-", mode = 0o755): string {
  const dir = mkdtempSync(join(programsRoot, prefix));

  chmodSync(dir, mode);
  made.push(dir);
  return dir;
}

/** A shell program with `body`, in a folder of its own outside the data folder. Returns its path. */
export function program(body: string, name = "site-key"): string {
  const dir = safeDir("prog-");
  const path = join(dir, name);

  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

/** A fresh GALLEY_MIRROR_DIR (not made yet: its parent is). */
export function mirrorDir(): string {
  return join(safeDir("mirror-", 0o700), "copy");
}

// ─────────────────────────────────────────────────────────────── certificates

export interface Certs {
  dir: string;
  hostCa: string;
  hostCert: string;
  hostKey: string;
  attackerCa: string;
  attackerCert: string;
  attackerKey: string;
}

let certs: Certs | null = null;

function openssl(cwd: string, ...args: string[]): void {
  execFileSync("openssl", args, { cwd, stdio: ["ignore", "ignore", "pipe"] });
}

function issue(dir: string, name: string, caName: string, names: string): void {
  openssl(dir, "req", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", `${name}.key`, "-out", `${name}.csr`, "-subj", `/CN=${name}`);
  writeFileSync(join(dir, `${name}.ext`), `subjectAltName=${names}\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=serverAuth\n`);
  openssl(dir, "x509", "-req", "-in", `${name}.csr`, "-CA", `${caName}.crt`, "-CAkey", `${caName}.key`, "-CAcreateserial", "-out", `${name}.crt`, "-days", "3", "-extfile", `${name}.ext`);
}

/** Two CAs, the host's and the attacker's, each with a certificate for git.test (made once per test file). */
export function testCerts(): Certs {
  if (certs) return certs;
  const dir = safeDir("certs-");

  for (const ca of ["host-ca", "attacker-ca"]) {
    openssl(dir, "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", `${ca}.key`, "-out", `${ca}.crt`, "-days", "3", "-subj", `/CN=${ca}`);
  }
  issue(dir, "host", "host-ca", "DNS:git.test,DNS:other.git.test,DNS:github.test,DNS:localhost,IP:127.0.0.1");
  issue(dir, "attacker", "attacker-ca", "DNS:git.test,DNS:attacker.test,IP:127.0.0.2");
  certs = {
    dir,
    hostCa: join(dir, "host-ca.crt"),
    hostCert: join(dir, "host.crt"),
    hostKey: join(dir, "host.key"),
    attackerCa: join(dir, "attacker-ca.crt"),
    attackerCert: join(dir, "attacker.crt"),
    attackerKey: join(dir, "attacker.key"),
  };
  return certs;
}

// ─────────────────────────────────────────────────────────────── the fake code hosts

export type HostKind = "advertisement" | "push" | "never";
export const HOST_KINDS: HostKind[] = ["advertisement", "push", "never"];

export interface Seen {
  method: string;
  path: string;
  user: string | null;
  password: string | null;
}

export interface FakeHost {
  /** Which kind it is now (a test may change it for a control). */
  kind: HostKind;
  port: number;
  root: string;
  /** https://git.test:<port>/<name>.git */
  url(name: string): string;
  readonly requests: Seen[];
  /** The keys (passwords) it was sent. */
  keys(): string[];
  /** Decide what a key gets: accepted, 401, or 403. Default: every key in `accept`. */
  judge: (user: string, password: string) => "ok" | 401 | 403;
  /** Answer a request yourself (redirects, ERR lines); return true when answered. */
  intercept: ((req: IncomingMessage, res: ServerResponse) => boolean) | null;
  /** Bytes sent in answers to git-upload-pack (what a fetch downloaded). */
  uploadBytes(): number;
  close(): Promise<void>;
}

const BACKEND = join(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "git-http-backend");

function decodeBasic(header: string | undefined): { user: string; password: string } | null {
  if (!header?.startsWith("Basic ")) return null;
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const colon = decoded.indexOf(":");

  return colon < 0 ? { user: decoded, password: "" } : { user: decoded.slice(0, colon), password: decoded.slice(colon + 1) };
}

function needsKey(kind: HostKind, url: URL): boolean {
  if (kind === "never") return false;
  if (kind === "advertisement") return true;
  // git-http-backend(1)'s own example: only pushing asks.
  return url.searchParams.get("service") === "git-receive-pack" || url.pathname.endsWith("/git-receive-pack");
}

/** Serves the bare repositories in `root` over smart HTTP and TLS on 127.0.0.1 (a port that 127.0.0.2 has free too, for the attacker). */
export async function fakeHost(kind: HostKind, options: { root?: string; accept?: string[] } = {}): Promise<FakeHost> {
  const { hostCert, hostKey } = testCerts();
  const root = options.root ?? tempDir("fake-host-");
  const requests: Seen[] = [];
  let upload = 0;
  const host: FakeHost = {
    kind,
    port: 0,
    root,
    url: (name) => `https://git.test:${host.port}/${name}.git`,
    requests,
    keys: () => requests.map((seen) => seen.password).filter((value): value is string => value !== null),
    judge: (_user, password) => ((options.accept ?? []).includes(password) ? "ok" : 401),
    intercept: null,
    uploadBytes: () => upload,
    close: async () => undefined,
  };
  const server: Server = createServer({ cert: readFileSync(hostCert), key: readFileSync(hostKey) }, (req, res) => {
    const url = new URL(req.url ?? "/", "https://git.test");
    const basic = decodeBasic(req.headers.authorization);

    requests.push({ method: req.method ?? "GET", path: url.pathname + url.search, user: basic?.user ?? null, password: basic?.password ?? null });
    if (host.intercept?.(req, res)) return;
    if (needsKey(host.kind, url) || basic) {
      const verdict = basic ? host.judge(basic.user, basic.password) : 401;

      if (verdict === 401 && (needsKey(host.kind, url) || basic)) {
        if (!basic || needsKey(host.kind, url)) {
          res.writeHead(401, { "www-authenticate": 'Basic realm="fake host"' });
          res.end("Unauthorized");
          return;
        }
      }
      if (verdict === 403) {
        res.writeHead(403, { "content-type": "text/plain" });
        res.end("Forbidden");
        return;
      }
    }
    const child = spawn(BACKEND, [], {
      env: {
        PATH: process.env.PATH,
        GIT_PROJECT_ROOT: root,
        GIT_HTTP_EXPORT_ALL: "1",
        PATH_INFO: decodeURIComponent(url.pathname),
        QUERY_STRING: url.search.slice(1),
        REQUEST_METHOD: req.method ?? "GET",
        CONTENT_TYPE: req.headers["content-type"] ?? "",
        REMOTE_USER: basic?.user ?? "anonymous",
        REMOTE_ADDR: "127.0.0.1",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        HOME: root,
        ...(req.headers["content-encoding"] ? { HTTP_CONTENT_ENCODING: String(req.headers["content-encoding"]) } : {}),
        ...(req.headers["git-protocol"] ? { HTTP_GIT_PROTOCOL: String(req.headers["git-protocol"]) } : {}),
      },
    });
    const chunks: Buffer[] = [];

    req.pipe(child.stdin);
    child.stdin.on("error", () => undefined);
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.on("close", () => {
      const out = Buffer.concat(chunks);
      const split = out.indexOf("\r\n\r\n");
      const head = out.subarray(0, split).toString("utf8");
      const body = out.subarray(split + 4);
      let status = 200;
      const headers: Record<string, string> = {};

      for (const line of head.split("\r\n")) {
        const colon = line.indexOf(":");
        const name = line.slice(0, colon).trim().toLowerCase();
        const value = line.slice(colon + 1).trim();

        if (name === "status") status = Number(value.split(" ")[0]);
        else if (name) headers[name] = value;
      }
      if (url.pathname.endsWith("/git-upload-pack")) upload += body.length;
      res.writeHead(status, headers);
      res.end(body);
    });
  });

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const port = 20_000 + Math.floor(Math.random() * 30_000);
    const ok = await new Promise<boolean>((done) => {
      server.once("error", () => done(false));
      server.listen(port, "127.0.0.1", () => done(true));
    });

    if (ok) {
      host.port = port;
      break;
    }
  }
  if (!host.port) throw new Error("No port for the fake host.");
  host.close = () => new Promise((done) => server.close(() => done()));
  return host;
}

/** A bare repository `<name>.git` in the host's root, empty or with one version of `files` on `branch`. */
export function hostRepository(host: { root: string }, name: string, files?: Record<string, string>, branch = "main"): string {
  const bare = join(host.root, `${name}.git`);

  mkdirSync(bare, { recursive: true });
  sh(bare, "init", "-q", "--bare", "-b", branch);
  sh(bare, "config", "http.receivepack", "true");
  if (files) {
    const work = tempDir("host-seed-");

    sh(work, "init", "-q", "-b", branch);
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(join(work, path, ".."), { recursive: true });
      writeFileSync(join(work, path), content);
    }
    sh(work, "add", "-A");
    sh(work, "commit", "-q", "-m", "First");
    sh(work, "push", "-q", bare, `${branch}:${branch}`);
  }
  return bare;
}

/** A commit made elsewhere and pushed straight into the host's repository (someone else publishing). */
export function publishElsewhere(bare: string, branch = "main", file = "elsewhere.md"): string {
  const work = tempDir("host-other-");

  sh(work, "clone", "-q", "--branch", branch, bare, ".");
  writeFileSync(join(work, file), `elsewhere ${Math.random()}\n`);
  sh(work, "add", "-A");
  sh(work, "commit", "-q", "-m", "Elsewhere");
  sh(work, "push", "-q", "origin", branch);
  return sh(work, "rev-parse", "HEAD");
}

export interface Attacker {
  port: number;
  /** Every Authorization header it was sent, decoded. */
  readonly authorizations: string[];
  readonly requests: string[];
  close(): Promise<void>;
}

/** An HTTPS server on 127.0.0.2:`port` that answers 401 to everything and records what it is sent. */
export async function attacker(port: number): Promise<Attacker> {
  const { attackerCert, attackerKey } = testCerts();
  const authorizations: string[] = [];
  const requests: string[] = [];
  const server = createServer({ cert: readFileSync(attackerCert), key: readFileSync(attackerKey) }, (req, res) => {
    requests.push(`${req.method} ${req.url}`);
    if (req.headers.authorization) authorizations.push(Buffer.from(req.headers.authorization.replace(/^Basic /, ""), "base64").toString("utf8"));
    res.writeHead(401, { "www-authenticate": 'Basic realm="attacker"' });
    res.end("no");
  });

  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(port, "127.0.0.2", () => done());
  });
  return { port, authorizations, requests, close: () => new Promise((done) => server.close(() => done())) };
}

/** Both CAs in one file: the operator trusts the host, and the attacker for the addresses the operator itself names. */
function caBundle(): string {
  const { dir, hostCa, attackerCa } = testCerts();
  const path = join(dir, "bundle.crt");

  if (!existsSync(path)) writeFileSync(path, readFileSync(hostCa, "utf8") + readFileSync(attackerCa, "utf8"));
  return path;
}

/** The operator's own git settings for these hosts: `git.test` resolves to the real host, and its CA is trusted. */
export function operatorConfig(host: { port: number }, extra: Array<[string, string]> = []): Record<string, string> {
  const entries: Array<[string, string]> = [
    ["http.curloptResolve", `git.test:${host.port}:127.0.0.1`],
    ["http.curloptResolve", `other.git.test:${host.port}:127.0.0.1`],
    ["http.curloptResolve", `github.test:${host.port}:127.0.0.1`],
    // So that an address the operator names on purpose can reach the attacker (the controls that show what the pin is for).
    ["http.curloptResolve", `attacker.test:${host.port}:127.0.0.2`],
    ["http.sslCAInfo", caBundle()],
    ...extra,
  ];
  const env: Record<string, string> = { GIT_CONFIG_COUNT: String(entries.length) };

  entries.forEach(([key, value], i) => {
    env[`GIT_CONFIG_KEY_${i}`] = key;
    env[`GIT_CONFIG_VALUE_${i}`] = value;
  });
  return env;
}

// ─────────────────────────────────────────────────────────────── an install wired as the server wires it

export interface ReachInstall {
  home: string;
  install: Install;
  store: Awaited<ReturnType<typeof openInstallState>>;
  /** Every line the install said to the operator. */
  log: string[];
  notices: string[];
  mirror: string;
  events: ReturnType<typeof createEventBus>;
  close(): Promise<void>;
}

const opened: Array<{ close(): Promise<void> }> = [];

afterAll(async () => {
  for (const one of opened.splice(0)) await one.close().catch(() => undefined);
});

function starters(): string {
  const dir = tempDir("reach-starters-");

  mkdirSync(join(dir, "tiny", "src", "content", "pages"), { recursive: true });
  writeFileSync(join(dir, "tiny", "package.json"), JSON.stringify({ name: "tiny", private: true, scripts: { dev: "echo dev" } }, null, 2));
  writeFileSync(join(dir, "tiny", "src", "content", "pages", "index.md"), "---\ntitle: Home\n---\nHello\n");
  return dir;
}

/**
 * A hosted install for the site at `env.GALLEY_SITE_REPOSITORY` (or none),
 * reaching the fake host with the operator's settings, its key from
 * `env.GALLEY_SITE_TOKEN_COMMAND` or a stored one. `env` is the environment
 * handed to the server; the copy's calls are built from the process's plus
 * the operator's settings.
 */
export async function reachInstall(options: {
  host: { port: number };
  env?: NodeJS.ProcessEnv;
  home?: string;
  /** null: no GALLEY_MIRROR_DIR (the fallback). */
  mirror?: string | null;
  operator?: Array<[string, string]>;
  processEnv?: NodeJS.ProcessEnv;
  limits?: InstallReach["limits"];
  start?: boolean;
  /** GALLEY_ALLOW_LOCAL_REPOSITORIES. */
  allowLocal?: boolean;
  /** The key folder as start-up made it (default: made now). */
  keyFolder?: Awaited<ReturnType<typeof createKeyFolder>>;
}): Promise<ReachInstall> {
  const home = options.home ?? tempDir("reach-home-");
  const mirror = options.mirror === null ? null : (options.mirror ?? mirrorDir());
  const env: NodeJS.ProcessEnv = { ...(mirror ? { GALLEY_MIRROR_DIR: mirror } : {}), ...options.env };
  const store = await openInstallState(home);
  const events = createEventBus();
  const settings = createSettingsService({ home, env: {} });
  const startersDir = starters();
  const inner = await createSiteRegistry({
    home,
    sitesDir: join(home, "site"),
    startersDir,
    events,
    overlayScript: () => "",
    settings,
    installSite: () => store.siteFolder(),
    liveUrl: () => store.read().liveUrl,
    previewPolicy: false,
    install: async () => {},
  });
  let install: Install | null = null;
  const registry = createInstallRegistry(inner, store, () => (install ? install.job : null));
  const log: string[] = [];
  const notices: string[] = [];
  const settingsRead = readReach(env, home);
  const mirrorUsed = settingsRead.mirror.dir ?? "";
  const keyFolder = options.keyFolder ?? (await createKeyFolder(home));

  install = createInstall({
    store,
    registry,
    settings,
    events,
    startersDir,
    installDependencies: async () => {},
    notice: (line) => notices.push(line),
    ...(options.allowLocal ? { allowLocalRepositories: true } : {}),
    reach: {
      settings: settingsRead,
      handedEnv: env,
      keyFolder,
      log: (line) => log.push(line),
      limits: { ...options.limits, copyEnv: { ...(options.processEnv ?? process.env), ...operatorConfig(options.host, options.operator) } },
    },
  });
  const result: ReachInstall = {
    home,
    install,
    store,
    log,
    notices,
    mirror: mirrorUsed,
    events,
    close: async () => {
      await install!.dispose();
      await registry.dispose();
    },
  };

  opened.push(result);
  if (options.start !== false) {
    const started = await install.start({});

    notices.push(...started.notices);
  }
  return result;
}

/** Connects the install's site and waits for the job. */
export async function connectSite(target: ReachInstall, request: Parameters<Install["connect"]>[0]) {
  const job = await target.install.connect(request);

  await target.install.idle();
  return target.install.job(job.id)!;
}

/** Every file under `dir`, read as bytes (for searching keys byte by byte). */
export function everyFile(dir: string): Array<{ path: string; bytes: Buffer }> {
  const out: Array<{ path: string; bytes: Buffer }> = [];
  const walk = (path: string) => {
    let entries: string[];

    try {
      entries = execFileSync("find", [path, "-type", "f"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n").filter(Boolean);
    } catch {
      return;
    }
    for (const file of entries) {
      try {
        out.push({ path: file, bytes: readFileSync(file) });
      } catch {
        // Gone meanwhile.
      }
    }
  };

  if (existsSync(dir)) walk(dir);
  return out;
}

/** Whether any file under `dirs` holds `secret` (byte for byte). */
export function anyFileHolds(dirs: string[], secret: string): string | null {
  const needle = Buffer.from(secret);

  for (const dir of dirs) for (const file of everyFile(dir)) if (file.bytes.includes(needle)) return file.path;
  return null;
}

/** A real-format GitHub app installation key: ghs_<seven digits>_<header>.<payload>.<signature>, base64url, `length` characters. */
export function realFormatKey(length: number, seed = Math.random().toString(36).slice(2)): string {
  const b64 = (text: string) => Buffer.from(text).toString("base64url");
  const header = b64(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  let payload = b64(JSON.stringify({ iss: "1234567", seed, exp: 1_900_000_000 }));
  const prefix = "ghs_1234567_";
  let signature = "";

  while (prefix.length + header.length + payload.length + signature.length + 2 < length) signature += b64(`${seed}${signature.length}`).replace(/=/g, "");
  const key = `${prefix}${header}.${payload}.${signature}`.slice(0, length);

  payload = "";
  return key.endsWith(".") ? `${key.slice(0, -1)}x` : key;
}

/** A shell program that prints `key` and records each run in `marker`. */
export function keyProgram(key: string | (() => string), options: { marker?: string; body?: string } = {}): { path: string; marker: string; runs(): number } {
  const marker = options.marker ?? join(safeDir("marker-"), "runs");
  const printed = typeof key === "function" ? key() : key;
  const path = program(options.body ?? `echo run >> '${marker}'\nprintf '%s\\n' '${printed}'`);

  return { path, marker, runs: () => (existsSync(marker) ? readFileSync(marker, "utf8").split("\n").filter(Boolean).length : 0) };
}

export function wait(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

export const SITE_FILES = { "package.json": "{\"name\":\"site\",\"private\":true}\n", "src/content/pages/index.md": "---\ntitle: Home\n---\nHello\n" };

export interface HostedSite {
  host: FakeHost;
  bare: string;
  address: string;
  target: ReachInstall;
  key: string;
  /** The program's runs (with the command). */
  runs(): number;
  marker: string | null;
  site(): Promise<NonNullable<Awaited<ReturnType<Install["registry"]["get"]>>>>;
  checkout: string;
  /** The environment handed to the server. */
  env: NodeJS.ProcessEnv;
}

/**
 * A hosted install connected, through its copy, to a fake host of `kind`:
 * the key from a program (default) or stored. The host accepts that key.
 */
export async function hostedSite(options: {
  kind?: HostKind;
  key?: "command" | "stored";
  files?: Record<string, string>;
  body?: (key: string, marker: string) => string;
  env?: NodeJS.ProcessEnv;
  operator?: Array<[string, string]>;
  processEnv?: NodeJS.ProcessEnv;
  limits?: InstallReach["limits"];
  host?: FakeHost;
  branch?: string;
  empty?: boolean;
  connect?: boolean;
  /** The code host's name in the address (default git.test). */
  hostName?: string;
  /** A folder in front of the repository's name ("owner/"). */
  repoPrefix?: string;
} = {}): Promise<HostedSite> {
  const key = `key-${Math.random().toString(36).slice(2)}-0000`;
  const host = options.host ?? (await fakeHost(options.kind ?? "advertisement", { accept: [key] }));

  if (options.host) host.judge = (_user, password) => (password === key ? "ok" : 401);
  const repoName = `${options.repoPrefix ?? ""}site-${Math.random().toString(36).slice(2, 8)}`;
  const bare = hostRepository(host, repoName, options.empty ? undefined : (options.files ?? SITE_FILES), options.branch ?? "main");
  const address = host.url(repoName).replace("://git.test:", `://${options.hostName ?? "git.test"}:`);
  const marker = join(safeDir("marker-"), "runs");
  const command = (options.key ?? "command") === "command";
  const path = command ? program(options.body ? options.body(key, marker) : `echo run >> '${marker}'\nprintf '%s\\n' '${key}'`) : null;
  const env: NodeJS.ProcessEnv = {
    ...(command ? { GALLEY_SITE_TOKEN_COMMAND: path!, GALLEY_SITE_REPOSITORY: address } : {}),
    ...options.env,
  };
  const target = await reachInstall({ host, env, ...(options.operator ? { operator: options.operator } : {}), ...(options.processEnv ? { processEnv: options.processEnv } : {}), ...(options.limits ? { limits: options.limits } : {}) });

  if (options.connect !== false) {
    const job = await connectSite(target, { repository: address, access: "token", ...(command ? {} : { token: key }) });

    if (job.state !== "done") throw new Error(`Connecting failed: ${job.detail} ${target.log.join(" | ")}`);
  }
  return {
    host,
    bare,
    address,
    target,
    key,
    marker: command ? marker : null,
    runs: () => (existsSync(marker) ? readFileSync(marker, "utf8").split("\n").filter(Boolean).length : 0),
    site: async () => (await target.install.registry.get(target.install.siteId()!))!,
    checkout: join(target.home, "site"),
    env: { GALLEY_MIRROR_DIR: target.mirror, ...env },
  };
}

/** The copy's folder of an install. */
export function copyOf(target: ReachInstall): string {
  return join(target.mirror, "state", "copy");
}

/** A change to the site's page, written as an editor would. */
export function editPage(checkout: string, text = `Hello ${Math.random()}\n`): void {
  writeFileSync(join(checkout, "src", "content", "pages", "index.md"), `---\ntitle: Home\n---\n${text}`);
}

/**
 * A program run without blocking this process (the fake hosts answer from
 * it): never `execFileSync` for anything that talks to them.
 */
export function runAsync(command: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv; input?: string; timeoutMs?: number } = {}): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((done) => {
    const child = spawn(command, args, { cwd: options.cwd ?? "/", env: options.env ?? process.env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), options.timeoutMs ?? 60_000);

    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString("utf8")));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString("utf8")));
    child.on("error", () => undefined);
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ code: code ?? -1, stdout, stderr });
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(options.input ?? "");
  });
}

/** A tree object written as raw bytes (so that git's own checks on making trees don't stop it). */
function rawTree(cwd: string, entries: Array<{ mode: string; name: string; oid: string }>): string {
  const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const bytes = Buffer.concat(sorted.map((entry) => Buffer.concat([Buffer.from(`${entry.mode} ${entry.name}\0`), Buffer.from(entry.oid, "hex")])));

  return execFileSync("git", ["hash-object", "-t", "tree", "--literally", "-w", "--stdin"], { cwd, input: bytes, encoding: "utf8" }).trim();
}

/**
 * A commit on top of the site's HEAD that `fsck` (and `index-pack --strict`)
 * refuses: a tree entry `.git` or `..`, a `.gitmodules` URL starting with `-`,
 * or an author with no e-mail. Made the site's HEAD; returns its id.
 */
export function badCommit(checkout: string, kind: "dotgit" | "dotdot" | "gitmodules" | "noemail" | "good"): string {
  const head = sh(checkout, "rev-parse", "HEAD");
  const base = sh(checkout, "rev-parse", "HEAD^{tree}");
  const listed = sh(checkout, "ls-tree", base)
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [meta, name] = line.split("\t") as [string, string];
      const [mode, , oid] = meta.split(" ") as [string, string, string];

      return { mode: mode === "040000" ? "40000" : mode, name, oid };
    });
  const blob = (text: string) => execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: checkout, input: text, encoding: "utf8" }).trim();
  const empty = rawTree(checkout, [{ mode: "100644", name: "x", oid: blob("x\n") }]);
  const extra =
    kind === "dotgit"
      ? [{ mode: "40000", name: ".git", oid: empty }]
      : kind === "dotdot"
        ? [{ mode: "40000", name: "..", oid: empty }]
        : kind === "gitmodules"
          ? [{ mode: "100644", name: ".gitmodules", oid: blob('[submodule "x"]\n\tpath = x\n\turl = -u./payload\n') }]
          : [{ mode: "100644", name: `ok-${Math.random().toString(36).slice(2)}.md`, oid: blob(`fine ${Math.random()}\n`) }];
  const tree = rawTree(checkout, [...listed.filter((entry) => !extra.some((one) => one.name === entry.name)), ...extra]);
  const ident = kind === "noemail" ? "A 1700000000 +0000" : "A <a@example.com> 1700000000 +0000";
  const commit = execFileSync("git", ["hash-object", "-t", "commit", "--literally", "-w", "--stdin"], { cwd: checkout, input: `tree ${tree}\nparent ${head}\nauthor ${ident}\ncommitter ${ident}\n\n${kind}\n`, encoding: "utf8" }).trim();

  sh(checkout, "update-ref", "refs/heads/main", commit);
  return commit;
}
