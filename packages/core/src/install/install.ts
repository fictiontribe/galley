/**
 * The hosted install as one engine object: its state (state.ts), its one
 * site (single-site.ts), how it reaches the site's repository (access.ts)
 * and first run — the setup code, connecting the site, the details, the
 * starting values given up front.
 *
 * Created once per server. Everything an install keeps is under its data
 * folder (`home`) and nowhere else.
 */
import { existsSync } from "node:fs";
import { readFile, realpath, rm, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { PRODUCT } from "../brand";
import { GalleyError } from "../errors";
import { createJobTracker } from "../site/jobs";
import { checkLook, scaffoldSite } from "../site/scaffold-site";
import { listStarters } from "../site/starters";
import type { EventBus, Job, SecretName, SettingsService, SiteRegistry } from "../types";
import { cloneRepository, detectPackageManager, installDependencies } from "../workspace/index";
import { currentAccountAuthor } from "../workspace/author";
import { withoutHiddenVariables } from "../workspace/command";
import { runCommand } from "../workspace/exec";
import { GIT_NETWORK_TIMEOUT_MS, registerSiteRemote, runGit, runGitAt } from "../workspace/git";
import { setCutValues } from "../workspace/key-shapes";
import { parseRemoteUrl, redactRemoteUrl } from "../workspace/remote";
import { loadSiteModel } from "../content/index";
import { normalizeRepository, redactAddress, type RepositoryAddress } from "./address";
import { tidyName } from "./names";
import { ensureDeployKey, forgetAccessToken, hasAccessToken, keysDir, readDeployKey, sshCommand, storeAccessToken, type RepositoryAccess } from "./access";
import { CopyRefusal, createEditorCopy, KEY_REFUSED, NO_KEY, NOWHERE_FOR_COPY, pinDiffers, pinForm, readRecordAddress, type EditorCopy, type Pin, type Probe } from "./copy";
import { createKeyFolder, type KeyFolder, type KeyFolderResult } from "./key-folder";
import { fallbackMirrorDir, type ReachSettings } from "./reach";
import { createTokenSource, RepositoryKeyError, storedKeySource, type KeySource, type TokenSource } from "./token-command";
import { createPeople, type PeopleService } from "./people";
import { createSingleSiteRegistry, type SingleSiteRegistry } from "./single-site";
import { hasOwner, mintSetupCode, otherIssuer, SITE_FOLDER, type InstallStore } from "./state";
import type { StartingValues } from "./starting";
import type { DeployKeyInfo, InstallFixed, InstallMeta, InstallSite, SetupHandover, SetupStatus, SiteAccessCheck, SiteConnectRequest } from "./types";
import { english, englishOf, mapStrings, type Said, sameMessage, say } from "../messages/said";
import { speak } from "../messages/language";

const SECRET_NAMES: SecretName[] = ["anthropic", "openai", "google", "cloudflare", "vercel"];
const CONNECTED_ALREADY = say({ id: "dcuavrhj", defaultMessage: "This editor already looks after a site. Each site gets an editor of its own." });
// i18n: Refusal when someone types an access key on an editor whose key is set on the server it runs on.
const FROM_THE_SERVER = say({ id: "qy9rsyot", defaultMessage: "This editor gets its access key from the server it runs on." });
// i18n: On the first-run screen, when the site was connected before but its folder is gone.
const FOLDER_MISSING = say({ id: "x0j397y5", defaultMessage: "The site's folder is missing from this editor's data folder. Restore a backup, or connect the site again." });
const COPY_REFUSED_START = "The editor's own copy of the site's repository won't be used.";
const STARTER_HAS_VERSIONS = say({ id: "qvmxtrqd", defaultMessage: "That repository already has versions in it, so a starter can't be sent to it. Use an empty repository, or connect this one as it is." });
const STARTER_NEEDS_EMPTY = say({ id: "re2sfryn", defaultMessage: "That repository already has versions in it. A starter needs an empty repository: create a new one, or connect this one as it is." });
const MAX_BRANCH = 255;

export interface InstallOptions {
  store: InstallStore;
  /** The install's registry: made with `createInstallRegistry` over the engine's full one. */
  registry: SingleSiteRegistry;
  settings: SettingsService;
  events: EventBus;
  startersDir: string;
  /** Local folders and file:// addresses as repositories (GALLEY_ALLOW_LOCAL_REPOSITORIES). Off: they'd let the editor read any repository on the server's disk. */
  allowLocalRepositories?: boolean;
  /** What the operator pinned (the address; the assistant's key from the environment). */
  fixed?: InstallFixed[];
  /** Test seam: replaces installing a starter's dependencies before its first version. */
  installDependencies?: (root: string, onLog: (line: string) => void) => Promise<void>;
  /** Plain-language notices for the operator. */
  notice?: (line: string) => void;
  /**
   * The identity provider set up for this install (GALLEY_OIDC_ISSUER), if
   * any: accounts that sign in through it get no password by any link, and
   * an install whose accounts name another issuer doesn't start.
   */
  provider?: { issuer: string; passwordsOff?: boolean } | null;
  /**
   * How the site's repository is reached (reach.ts): the repository key's
   * program, where the editor keeps its own copy, the environment's address.
   * Without it: no program, the copy under the system's temporary folder,
   * nothing from the environment.
   */
  reach?: InstallReach;
}

export interface InstallReach {
  settings: ReachSettings;
  /** The environment handed to the server: where the program's variables come from. */
  handedEnv: NodeJS.ProcessEnv;
  /** The key folder made at start (key-folder.ts); made at `start` when not given. */
  keyFolder?: KeyFolderResult;
  /** One line for the operator's log (the program's failures, the copy's refusals). Default: `notice`. */
  log?: (line: string) => void;
  /** Tests: shorter limits for the program and the copy, and the environment the copy's calls are built from. */
  limits?: { command?: { timeoutMs?: number; failureMemoryMs?: number; now?: () => number }; copy?: { maxInputSize?: number; now?: () => number; tidyEvery?: number }; copyEnv?: NodeJS.ProcessEnv };
}

export interface StartOptions {
  /**
   * `--reset-password`: the operator's way back in. With an owner: a
   * one-time new-password link for the only owner (or the owner with
   * `resetPasswordEmail`), nobody else's account touched. Without one: a
   * fresh setup link, as always.
   */
  resetPassword?: boolean;
  /** Which owner `resetPassword` is for, when there are several (`--email`). */
  resetPasswordEmail?: string;
  /** Which owner `resetPassword` is for, by account id (`--account`). */
  resetPasswordAccount?: string;
  /** Which owner `resetPassword` is for, by subject at the identity provider (`--subject`). */
  resetPasswordSubject?: string;
  /**
   * GALLEY_OIDC_OWNER: the first owner, named by their subject at the
   * install's identity provider. Used only while the install has no owner:
   * the account is made at start, with no password, and first run can
   * finish with nobody signed in.
   */
  firstOwner?: { issuer: string; subject: string };
}

export interface StartResult {
  /** The one-time setup code to print, when first run waits for it and the operator didn't supply only its hash. */
  setupCode: string | null;
  /** `resetPassword` with an owner: the new-password link's code (it goes after LINK_PATHS.password and a "#"), when it stops working, and for whom. */
  /** `signIn`: the link signs the owner in without a password (they sign in through the provider, or passwords are off). */
  passwordLink: { code: string; expiresAt: string; name: string; signIn: boolean } | null;
  notices: string[];
}

export interface Install {
  readonly home: string;
  readonly store: InstallStore;
  readonly registry: SingleSiteRegistry;
  /** The people who may sign in (people.ts). */
  readonly people: PeopleService;
  /** The site's folder (absolute). */
  siteFolder(): string;
  /** The connected site's id, else null. */
  siteId(): string | null;
  setupNeeded(): boolean;
  meta(signedIn: boolean): InstallMeta;
  site(): Promise<InstallSite>;
  status(): Promise<SetupStatus>;
  /** Applies the starting values and prepares the setup code. Call once, at start-up. */
  start(values: StartingValues, options?: StartOptions): Promise<StartResult>;
  deployKey(options?: { rotate?: boolean }): Promise<DeployKeyInfo>;
  check(request: SiteConnectRequest): Promise<SiteAccessCheck>;
  connect(request: SiteConnectRequest): Promise<Job>;
  setDetails(input: { author?: { name: string; email: string }; liveUrl?: string | null }): Promise<SetupStatus>;
  handover(input: SetupHandover): Promise<SetupStatus>;
  finish(): Promise<SetupStatus>;
  job(id: string): Job | null;
  /** Resolves when no connect is running (tests, shutdown). */
  idle(): Promise<void>;
  /** Stops the site's preview (and its processes) and closes the site; its files stay. Before a restore puts other files in their place. */
  closeSite(): Promise<void>;
  /**
   * After a restore replaced the data folder's state: stop the preview, read
   * the state again and reopen the site. Returns a sentence when the restored
   * record names another repository than the one this editor is pinned to.
   */
  reload(): Promise<Said | null>;
  /** The editor's own copy of the repository (tests, the server's start). */
  readonly copy: EditorCopy;
  dispose(): Promise<void>;
}

/** The registry a hosted server hands everything: the engine's own, narrowed to the install's one site. */
export function createInstallRegistry(inner: SiteRegistry, store: InstallStore, jobs: () => ((id: string) => Job | null) | null = () => null): SingleSiteRegistry {
  return createSingleSiteRegistry(inner, { root: () => store.connectedSiteFolder(), jobs: (id) => jobs()?.(id) ?? null });
}

function validBranch(branch: unknown): string | undefined {
  if (branch === undefined || branch === null || branch === "") return undefined;
  if (typeof branch !== "string" || branch.length > MAX_BRANCH || branch.startsWith("-") || /[\0\s~^:?*[\\]|\.\.|@\{|\/\/|^\/|\/$|\.lock$|\.$/.test(branch)) {
    throw new GalleyError("invalid", say({ id: "iqzagokx", defaultMessage: "That branch name isn't valid. Leave it empty to use the repository's own default." }));
  }
  return branch;
}

/**
 * The folder inside the repository that holds the site, as given: relative
 * to the repository's top, forward slashes, no empty, "." or ".." parts.
 * Null for the top. Whether it exists is checked after the copy.
 */
export function validFolder(folder: unknown): string | null {
  if (folder === undefined || folder === null) return null;
  const raw = typeof folder === "string" ? folder.trim().replace(/\/+$/, "") : "";

  if (typeof folder === "string" && raw === "") return null;
  const shown = typeof folder === "string" ? folder.slice(0, 100) : String(folder).slice(0, 100);

  if (!raw || raw.length > 1024 || raw.startsWith("/") || /^[A-Za-z]:/.test(raw) || raw.includes("\\") || /[\0\r\n]/.test(raw)) {
    throw new GalleyError("invalid", say({ id: "byyfm1de", defaultMessage: "The folder “{shown}” can't be used. Give it from the top of the repository with forward slashes, like apps/site." }, { shown }));
  }
  if (raw.split("/").some((part) => part === "" || part === "." || part === "..")) {
    throw new GalleyError("invalid", say({ id: "pqre9kug", defaultMessage: "The folder “{shown}” can't be used. Give it from the top of the repository, like apps/site, without “..”." }, { shown }));
  }
  if (raw.split("/").includes(".git")) throw new GalleyError("invalid", say({ id: "ejukygul", defaultMessage: "The folder “{shown}” is version history, not a site." }, { shown }));
  return raw;
}

/** After the copy: the folder exists in it, is a folder, and (links followed) stays inside it. */
async function checkFolderInside(checkout: string, folder: string): Promise<void> {
  const top = await realpath(checkout);
  let real: string;

  try {
    real = await realpath(join(checkout, ...folder.split("/")));
  } catch {
    throw new GalleyError("not-found", say({ id: "rucow0ao", defaultMessage: "The repository has no folder “{folder}”. Check its name (capitals count), or leave it empty if the site is at the top." }, { folder }));
  }
  const rel = relative(top, real);

  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) throw new GalleyError("invalid", say({ id: "uql0a933", defaultMessage: "The folder “{folder}” leads outside the repository, so it can't be used." }, { folder }));
  if (!(await stat(real)).isDirectory()) throw new GalleyError("invalid", say({ id: "q03mpn07", defaultMessage: "“{folder}” is a file in the repository, not a folder." }, { folder }));
}

function validLiveUrl(value: string): string {
  let url: URL;

  try {
    url = new URL(value.trim());
  } catch {
    throw new GalleyError("invalid", say({ id: "vjyuk3tw", defaultMessage: "The live address should be a full address, like https://www.example.com." }));
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new GalleyError("invalid", say({ id: "qwzbmfke", defaultMessage: "The live address should start with https://." }));
  if (url.username || url.password) throw new GalleyError("invalid", say({ id: "xawukhbv", defaultMessage: "The live address can't include a user name or password." }));
  return url.toString().replace(/\/$/, "");
}

function validAuthor(author: { name: string; email: string }): { name: string; email: string } {
  const name = typeof author?.name === "string" ? tidyName(author.name) : "";
  const email = typeof author?.email === "string" ? author.email.trim() : "";

  if (!name || name.length > 200) throw new GalleyError("invalid", say({ id: "zhc1wbop", defaultMessage: "Give the publishing name, up to 200 characters." }));
  if (!/^[^\s@<>]+@[^\s@<>]+$/.test(email) || email.length > 320) throw new GalleyError("invalid", say({ id: "x8tq0b9k", defaultMessage: "That e-mail address doesn't look right. It should look like name@example.com." }));
  return { name, email };
}

/** What git said, turned into what to do — for this editor, which reaches the repository with its own key or an access key. */
function accessProblem(stderr: string, access: RepositoryAccess, timedOut = false): Said {
  if (timedOut) return say({ id: "fe3mnjib", defaultMessage: "The code host took too long to answer. Check the address, then try again." });
  if (/Could not resolve host|Name or service not known|nodename nor servname|Network is unreachable|Connection refused|Connection timed out|Operation timed out/i.test(stderr)) {
    return say({ id: "iaeyy6dl", defaultMessage: "The code host couldn't be reached from this server. Check the address and the server's internet connection, then try again." });
  }
  if (/read.?only|not allowed to push|does not have write access|write access .* denied/i.test(stderr)) {
    return access === "deploy-key"
      ? say({ id: "hlqagmqj", defaultMessage: "This editor's key can read the repository but not change it. Give the key write access on the code host, then try again." })
      : say({ id: "goc3p1ri", defaultMessage: "The access key can read the repository but not change it. Use a key that may change the repository's contents." });
  }
  const denied = /Permission denied|publickey|Authentication failed|could not read Username|could not read Password|terminal prompts disabled|returned error: 40[13]|HTTP 40[13]|Invalid username or password|access denied|denied to/i.test(stderr);
  const missing = /repository not found|not found|does not exist|does not appear to be a git repository|No such file or directory/i.test(stderr);

  if (access === "deploy-key" && (denied || missing)) {
    // Code hosts answer "not found" to a key they don't know, so as not to tell a stranger the repository exists.
    return say({ id: "o8v4ui78", defaultMessage: "The repository didn't let this editor in. Add this editor's key to the repository on the code host (with write access), then try again." });
  }
  if (access === "token" && (denied || missing)) {
    return say({ id: "vb9it439", defaultMessage: "The repository didn't accept the access key, or there's no repository at that address. Check both, then try again." });
  }
  if (missing) return say({ id: "ndf9hj2s", defaultMessage: "There's no repository at that address. Check it, then try again." });
  if (denied) return say({ id: "j8duh7w9", defaultMessage: "The repository didn't let this editor in. Check its address and how this server reaches it, then try again." });
  return say({ id: "nw6p21gd", defaultMessage: "The repository couldn't be reached. Check its address, then try again." });
}

interface Remote {
  reachable: boolean;
  refs: number;
  defaultBranch: string | null;
  stderr: string;
  timedOut: boolean;
}

/** The site's environment for a git call that makes its repository: no key, helper or askpass in it. */
function gitEnvForSite(): NodeJS.ProcessEnv {
  return { ...withoutHiddenVariables(process.env), GIT_TERMINAL_PROMPT: "0", LC_ALL: "C", LANG: "C" };
}

/** `ls-remote` of a repository on the server's own disk (no key, no network). */
async function lsRemote(cwd: string, url: string, env: Record<string, string>, extra: string[] = []): Promise<Remote> {
  const result = await runGit(cwd, ["ls-remote", ...extra, "--symref", "--", url], { env, allowFailure: true, readOnly: true, timeoutMs: GIT_NETWORK_TIMEOUT_MS });
  const lines = result.text.split("\n").filter(Boolean);
  const head = lines.map((line) => /^ref: refs\/heads\/(\S+)\s+HEAD$/.exec(line)?.[1]).find(Boolean) ?? null;

  return {
    reachable: result.code === 0,
    refs: lines.filter((line) => /^[0-9a-f]{40,64}\s+refs\//.test(line)).length,
    defaultBranch: head,
    stderr: redactRemoteUrl(result.stderr),
    timedOut: result.timedOut,
  };
}

export function createInstall(options: InstallOptions): Install {
  const { store, registry, settings } = options;
  const home = store.home;
  const jobs = createJobTracker(options.events);
  const fixed = [...new Set(options.fixed ?? [])];
  let running: { id: string; done: Promise<void> } | null = null;
  let claimed = false;
  let lastJob: string | null = null;
  /** Why the last connect failed, kept as a sentence and said to whoever asks. */
  let problem: { said: Said; waiting: boolean } | null = null;
  let unregister: (() => void) | null = null;
  let autoFinish = false;
  let disposed = false;
  const notice = options.notice ?? (() => {});
  const people = createPeople(store, { providerConfigured: Boolean(options.provider), passwordsOff: Boolean(options.provider?.passwordsOff) });

  const hostOf = (repository: string | null) => (repository ? (parseRemoteUrl(repository)?.kind ?? null) : null);

  // ───────────────────────────── how the site's repository is reached

  const reach: InstallReach = options.reach ?? {
    settings: {
      command: null,
      mirror: { dir: fallbackMirrorDir(home), fallback: true, problem: null },
      environment: { repository: null, branch: null, repin: null, token: null },
      sslVerifyOff: false,
      notices: [],
    },
    handedEnv: process.env,
  };
  const operatorLog = reach.log ?? notice;
  const command = reach.settings.command;
  let keyFolder: KeyFolder | null = reach.keyFolder?.ok ? reach.keyFolder.folder : null;
  let keyFolderProblem: string | null = reach.keyFolder && !reach.keyFolder.ok ? reach.keyFolder.problem : null;
  const tokenSource: TokenSource | null = command
    ? createTokenSource({ settings: command, handedEnv: reach.handedEnv, dataDir: home, log: operatorLog, ...(reach.limits?.command ? { limits: reach.limits.command } : {}) })
    : null;
  const tokenFile = join(keysDir(home), "site-token");
  const stored: KeySource = storedKeySource(async () => {
    const text = await readFile(tokenFile, "utf8").catch(() => null);

    setCutValues("stored-key", text?.trim() ? [text.trim()] : []);
    return text;
  }, NO_KEY);
  const environmentAddress = (access: RepositoryAccess): string | null => {
    const given = reach.settings.environment.repository;

    if (!given) return null;
    try {
      return pinForm(normalizeRepository(given, access === "none" ? "token" : access, { allowLocal: options.allowLocalRepositories === true }).url);
    } catch {
      return null;
    }
  };
  const copy: EditorCopy = createEditorCopy({
    dir: reach.settings.mirror.problem === "nowhere" ? null : reach.settings.mirror.dir,
    fallback: reach.settings.mirror.fallback,
    dataDir: home,
    keys: () => tokenSource ?? stored,
    keyFolder: () => keyFolder,
    keyFolderProblem: () => keyFolderProblem,
    async sshCommand() {
      await ensureDeployKey(home, null);
      return sshCommand(home);
    },
    firstUse() {
      const record = store.read().site;
      const access: RepositoryAccess = command ? "token" : (record?.access ?? "token");
      const fromEnvironment = environmentAddress(access);

      if (fromEnvironment) return { address: fromEnvironment, branch: reach.settings.environment.branch ?? (record?.repository === fromEnvironment ? record.branch : null), from: "environment" };
      if (command || !record?.repository) return null;
      return { address: record.repository, branch: record.branch, from: "record" };
    },
    hidden: withoutHiddenVariables,
    log: operatorLog,
    ...(reach.limits?.copyEnv ? { env: reach.limits.copyEnv } : {}),
    ...(reach.limits?.copy ? { limits: reach.limits.copy } : {}),
  });

  /** A repository on the server's own disk is reached without the copy, with no key and no network; everything else only through it. */
  function usesCopy(repository: string | null | undefined): boolean {
    if (!repository) return false;
    return !(/^file:\/\//i.test(repository) || isAbsolute(repository));
  }

  /** The pin, or null; a pin that can't be read is a refusal, said by the copy at its next call. */
  function pinnedNow(): Pin | null {
    try {
      return copy.readPin();
    } catch {
      return null;
    }
  }

  /** The site's folder emptied before first run's steps are tried (again): a site-side removal, from `/`, never this process's own recursive one. */
  async function emptySite(target: string): Promise<void> {
    if (!existsSync(target)) return;
    const removed = await runCommand("/bin/rm", ["-rf", "--", target], { cwd: "/", env: { PATH: "/usr/bin:/bin" }, timeoutMs: 10 * 60_000 });

    if (removed.spawnError) await rm(target, { recursive: true, force: true });
  }

  /** git calls in the site's folder get nothing of the key: looks and pushes of a site reached over the network go through the editor's copy. */
  async function registerAccess(): Promise<void> {
    unregister?.();
    unregister = null;
    const site = store.read().site;

    if (!site || site.access === "none" || !usesCopy(site.repository)) return;
    unregister = registerSiteRemote(store.checkoutFolder(), copy.remote());
  }

  function siteId(): string | null {
    return registry.siteId();
  }

  function step(): SetupStatus["step"] {
    const state = store.read();

    if (!hasOwner(state)) return "password";
    if (!state.site?.connectedAt) return "site";
    if (!state.setup.finishedAt) return "details";
    return "done";
  }

  async function savedAuthor(): Promise<{ name: string; email: string } | null> {
    const layers = await settings.authorLayers?.().catch(() => null);

    if (layers) return layers.app ?? null;
    const current = await settings.get().catch(() => null);

    return current?.authorSaved ? current.author : null;
  }

  async function connectedSite() {
    const id = siteId();

    return id ? registry.get(id) : null;
  }

  /** The live address the site's own settings file names, when the site is connected and the file names one. It always wins. */
  async function liveUrlInFile(): Promise<string | null> {
    const site = await connectedSite().catch(() => null);
    const config = site ? await site.readConfig().catch(() => null) : null;

    return config?.urls?.production ?? null;
  }

  /** The live address in use: the site's model has it (its own file first, then this install's); before the site is connected, the one given. */
  async function currentLiveUrl(): Promise<string | null> {
    const site = await connectedSite().catch(() => null);

    if (!site) return store.read().liveUrl;
    const model = await site.model().catch(() => null);

    return model?.urls.production ?? store.read().liveUrl;
  }

  /**
   * Keeps the live address in the install's own state — never in the site's
   * files, where it would be a change nobody made, waiting to be published —
   * and has the open site read it again. The site's own settings file, when
   * it names one, still wins (the registry's `liveUrl`, site/service.ts).
   */
  async function applyLiveUrl(url: string | null): Promise<void> {
    if (store.read().liveUrl === url) return;
    await store.update((draft) => {
      draft.liveUrl = url;
    });
    const site = await connectedSite().catch(() => null);

    await site?.refresh();
  }

  async function afterConnected(): Promise<void> {
    if (autoFinish && store.hasOwner() && !store.read().setup.finishedAt) {
      await store.update((draft) => {
        draft.setup.finishedAt = new Date().toISOString();
        draft.setup.tokenSha256 = null;
      });
    }
  }

  async function site(): Promise<InstallSite> {
    const state = store.read();
    const record = state.site;
    const job = (running ? jobs.get(running.id) : null) ?? (lastJob ? jobs.get(lastJob) : null);
    const deployKey = await readDeployKey(home, record?.repository ?? null).catch(() => null);

    if (!record) {
      return { state: running ? "connecting" : "none", id: null, name: null, repository: null, folder: null, branch: null, access: "none", deployKey, job, problem: problem ? speak(problem.said) : null };
    }
    let current: InstallSite["state"];
    let name: string | null = null;
    let branch = record.branch;
    let why = problem ? speak(problem.said) : null;

    if (running) current = "connecting";
    else if (record.connectedAt) {
      if (existsSync(store.siteFolder())) {
        current = "connected";
        const summary = (await registry.list().catch(() => []))[0];

        name = summary?.name ?? null;
        branch = summary?.branch ?? branch;
        why = null;
      } else {
        current = "failed";
        why = speak(FOLDER_MISSING);
      }
    } else current = problem && !problem.waiting ? "failed" : "waiting";

    return {
      state: current,
      id: current === "connected" ? siteId() : null,
      name,
      repository: record.repository,
      folder: record.folder,
      branch,
      access: record.access,
      deployKey,
      job,
      problem: why,
    };
  }

  async function status(): Promise<SetupStatus> {
    const [installSite, author, liveUrl, inFile, assistant] = await Promise.all([
      site(),
      savedAuthor(),
      currentLiveUrl(),
      liveUrlInFile(),
      settings.get().then((current) => current.secrets.some((secret) => secret.name === "anthropic" && secret.configured), () => false),
    ]);

    return { step: step(), passwordSet: store.hasOwner(), site: installSite, author, liveUrl, assistantKey: assistant, fixed: inFile ? [...new Set([...fixed, "liveUrl" as const])] : [...fixed] };
  }

  /** The repository address, access and access key for a request, checked — nothing stored yet. */
  async function prepare(request: SiteConnectRequest): Promise<{ address: RepositoryAddress; access: "deploy-key" | "token"; token: string | null; branch: string | undefined; folder: string | null }> {
    const access = request?.access;

    if (access !== "deploy-key" && access !== "token") throw new GalleyError("invalid", say({ id: "m0ebnarc", defaultMessage: "Choose how this editor reaches the repository: its own key, or an access key." }));
    const address = normalizeRepository(request.repository, access, { allowLocal: options.allowLocalRepositories === true });
    let branch = validBranch(request.branch);
    let folder = validFolder(request.folder);

    if (folder && request.starter) throw new GalleyError("invalid", say({ id: "n02lpzsy", defaultMessage: "A starter is always sent to the top of an empty repository, so choose a starter or a folder, not both." }));
    // A site that is known and still waiting — whoever runs the server named it, or an earlier try did — keeps the
    // folder and branch it was given when the same repository is connected without saying them again. The first-run
    // screen may ask only for the repository and how to reach it, and "the folder wasn't mentioned" must never
    // turn into "the whole repository is the site". A starter is the exception: it always goes to the top.
    const waiting = store.read().site;

    if (waiting && !waiting.connectedAt && waiting.repository === redactAddress(address.url) && !request.starter) {
      if (request.folder === undefined) folder = waiting.folder;
      if (request.branch === undefined) branch = waiting.branch ?? undefined;
    }
    let token: string | null = null;

    if (command) {
      // The key comes from the server's program, and the address from its environment: nothing typed here changes either.
      const typed = typeof request.token === "string" ? request.token.trim() : "";

      if (access !== "token" || typed || address.embeddedSecret) throw new GalleyError("invalid", FROM_THE_SERVER);
      const fromEnvironment = environmentAddress("token");

      if (!fromEnvironment || pinForm(address.url) !== fromEnvironment) {
        throw new GalleyError("invalid", english("This editor's repository is set by whoever runs it (GALLEY_SITE_REPOSITORY), so another can't be connected here."));
      }
    } else if (access === "token") {
      const given = typeof request.token === "string" ? request.token.trim() : "";

      token = given || address.embeddedSecret;
      if (token !== null && (token.length > 4096 || /\s/.test(token))) throw new GalleyError("invalid", say({ id: "crim21e6", defaultMessage: "That access key doesn't look right: it's one word, with no spaces." }));
      // A restart retrying a waiting site uses the key already stored for the same repository.
      if (!token && !(store.read().site?.repository === address.url && (await hasAccessToken(home)))) {
        throw new GalleyError("invalid", say({ id: "vh37ayof", defaultMessage: "Paste the access key this editor should use for the repository." }));
      }
    }
    // A pin means "connected": no other address, not even a folder on this server, is checked or connected while one
    // exists. And a copy whose pin can't be read (missing, a link, another mode, damaged) refuses here, before anything
    // is recorded or the site's folder is emptied: it is never connected over.
    if (copy.hasState()) {
      const pinned = copy.readPin();

      if (pinned && (!usesCopy(address.url) || pinForm(address.url) !== pinned.address)) throw new CopyRefusal(pinDiffers(pinned.address, redactAddress(address.url)));
    }
    return { address, access, token, branch, folder };
  }

  async function check(request: SiteConnectRequest): Promise<SiteAccessCheck> {
    const { address, access, token } = await prepare(request);

    if (access === "deploy-key") await ensureDeployKey(home, address.url);
    if (!usesCopy(address.url)) {
      // A repository on the server's own disk: no key, no network, no copy.
      const remote = await lsRemote(home, address.url, {});

      if (!remote.reachable) return { reachable: false, writable: null, empty: false, defaultBranch: null, message: speak(accessProblem(remote.stderr, access, remote.timedOut)) };
      return { reachable: true, writable: null, empty: remote.refs === 0, defaultBranch: remote.defaultBranch, message: request.starter && remote.refs !== 0 ? speak(STARTER_NEEDS_EMPTY) : null };
    }
    // An access key not given again is the one already stored (prepare checked it's for this repository); typed, it is tried without being stored.
    const remote = await copy.probe(pinForm(address.url), { trialKey: token, allowNoRecord: true });

    if (!remote.reachable) {
      return { reachable: false, writable: null, empty: false, defaultBranch: null, message: speak(remote.unauthorised && command ? KEY_REFUSED : accessProblem(remote.stderr, access, remote.timedOut)) };
    }
    let writable: boolean | null = null;

    // Over SSH, asking for the receiving side tells whether the key may write — code hosts refuse it to a read-only key at once — and sends nothing.
    if (address.kind === "ssh") {
      const probe = await copy.probe(pinForm(address.url), { receivePack: true, allowNoRecord: true });

      writable = probe.reachable ? true : /read.?only|not allowed|does not have write access|denied/i.test(probe.stderr) ? false : null;
    }
    const empty = remote.refs === 0;
    const message = writable === false ? accessProblem("read only", access) : request.starter && !empty ? STARTER_NEEDS_EMPTY : null;

    return { reachable: true, writable, empty, defaultBranch: remote.defaultBranch, message: message ? speak(message) : null };
  }

  /** What the code host said, as first run says it: the copy's own sentences as they are, git's read for this editor's way in. */
  function probeProblem(probe: Probe, access: RepositoryAccess): Said {
    if (probe.unauthorised && command) return KEY_REFUSED;
    return accessProblem(probe.stderr, access, probe.timedOut);
  }

  async function starterDir(starter: NonNullable<SiteConnectRequest["starter"]>): Promise<string> {
    const found = (await listStarters(options.startersDir)).find((candidate) => candidate.id === starter.id);

    if (!found) throw new GalleyError("not-found", say({ id: "b2e1ea2m", defaultMessage: "That starter couldn't be found." }), String(starter.id).slice(0, 100));
    const dir = join(options.startersDir, found.id);

    await checkLook(dir, starter.look);
    return dir;
  }

  async function installStarterDependencies(root: string, onLog: (line: string) => void): Promise<void> {
    if (options.installDependencies) return options.installDependencies(root, onLog);
    if (!existsSync(join(root, "package.json"))) return;
    const model = await loadSiteModel(root).catch(() => null);

    await installDependencies(root, model?.packageManager ?? detectPackageManager(root), onLog, model?.environment);
  }

  /** The site's folder for a new connection: always `<home>/site`, and never anything outside it. */
  function freshTarget(): string {
    const target = join(home, SITE_FOLDER);

    if (relative(resolve(home), resolve(target)) !== SITE_FOLDER) throw new GalleyError("internal", say({ id: "lqd9ns91", defaultMessage: "The site's folder isn't where it should be." }));
    return target;
  }

  async function sendStarter(target: string, url: string, access: RepositoryAccess, starter: NonNullable<SiteConnectRequest["starter"]>, requestedBranch: string | undefined, update: (detail: Said, progress?: number) => void): Promise<void> {
    const dir = await starterDir(starter);
    const viaCopy = usesCopy(url);

    // i18n: A progress line while a starter (a ready-made site to begin from) is sent to the site's repository on first run.
    update(say({ id: "kyyqu3v2", defaultMessage: "Checking the repository is empty" }), 0.05);
    let pin: Pin | null = null;

    if (viaCopy) {
      // In the editor's copy, through the pin (written first at first use).
      const made = await copy.ensure({ address: pinForm(url), branch: requestedBranch ?? "main", allowNoRecord: true });

      if (made.probe && !made.probe.reachable) throw new GalleyError("git", probeProblem(made.probe, access));
      if (made.probe && made.probe.refs > 0) throw new GalleyError("conflict", STARTER_HAS_VERSIONS);
      pin = made.pin;
    } else {
      const remote = await lsRemote(home, url, {});

      if (!remote.reachable) throw new GalleyError("git", accessProblem(remote.stderr, access, remote.timedOut));
      if (remote.refs > 0) throw new GalleyError("conflict", STARTER_HAS_VERSIONS);
    }
    const name = starter.name?.trim() || (parseRemoteUrl(url)?.path.split("/").pop() ?? "Site");

    // i18n: A starter is a ready-made site to begin from.
    update(say({ id: "eagov5sw", defaultMessage: "Copying the starter" }), 0.15);
    await scaffoldSite({
      starterDir: dir,
      targetDir: target,
      name,
      ...(starter.look ? { look: starter.look } : {}),
      // i18n: A starter is a ready-made site to begin from. {size} is its download size, such as 2.4 MB.
      onDownload: (size) => update(say({ id: "p83vsce3", defaultMessage: "Downloading the starter ({size})" }, { size }), 0.1),
      // The owner who sent it from first run, like every other version a person records; started unattended, the install's own name.
      author: currentAccountAuthor() ?? (await savedAuthor()),
      beforeFirstVersion: async (root) => {
        update(say({ id: "cl0h0v6b", defaultMessage: "Installing the site's dependencies" }), 0.3);
        try {
          await installStarterDependencies(root, () => undefined);
        } catch (error) {
          // The preview installs on its first start, so the site still works.
          notice(`The starter's dependencies couldn't be installed before its first version: ${error instanceof GalleyError ? error.message : "an unexpected problem"}. The preview will try again when it starts.`);
        }
      },
    });
    const branch = pin?.branch ?? requestedBranch ?? "main";

    if (branch !== "main") await runGit(target, ["branch", "-m", "main", branch]);
    await runGit(target, ["remote", "add", "origin", pin?.address ?? url]);
    // i18n: A progress line while a starter (a ready-made site to begin from) is sent to the site's repository: its first recorded version goes up.
    update(say({ id: "f1rk6gn8", defaultMessage: "Sending the first version" }), 0.8);
    if (!pin) {
      const pushed = await runGit(target, ["push", "-u", "origin", `${branch}:refs/heads/${branch}`], { allowFailure: true, timeoutMs: GIT_NETWORK_TIMEOUT_MS });

      if (pushed.code !== 0) throw new GalleyError("git", accessProblem(pushed.stderr, access, pushed.timedOut));
      return;
    }
    // Out as a publish goes: the site's pre-push hook, the hand-over into the copy, the push by object id with a lease saying the branch doesn't exist yet.
    const head = (await runGit(target, ["rev-parse", "HEAD"], { readOnly: true })).text.trim();
    const pushed = await copy.remote().push({ top: target, remote: "origin", branch, commit: head, localRef: `refs/heads/${branch}`, newBranch: true, review: false });

    if (!pushed.pushed) throw new GalleyError("git", pushed.pushError ? english(pushed.pushError) : say({ id: "eq6aqm7a", defaultMessage: "The starter couldn't be sent to the repository." }));
    await runGitAt(target, ["config", `branch.${branch}.remote`, "origin"]);
    await runGitAt(target, ["config", `branch.${branch}.merge`, `refs/heads/${branch}`]);
  }

  /**
   * First run from the editor's copy: the copy made (through the pin) and
   * fetched with the key, then the site's repository made from it with no
   * key: `git init`, its `origin`, the copy's record handed over as a pack,
   * the branch and its upstream set, and checked out; as a clone would leave
   * it. The site's steps are tried once more, after emptying its folder, when
   * they fail.
   */
  async function copySite(target: string, url: string, access: RepositoryAccess, branch: string | undefined, update: (detail: Said, progress?: number) => void): Promise<void> {
    // i18n: The first progress line while the site is copied from its repository on first run: reaching the code host.
    update(say({ id: "ov3yjg2y", defaultMessage: "Connecting" }), 0.02);
    const made = await copy.ensure({ address: pinForm(url), branch: branch ?? null, allowNoRecord: true });

    if (made.probe && !made.probe.reachable) throw new GalleyError("git", probeProblem(made.probe, access));
    const pin = made.pin;
    const followed = pin.branch ?? branch ?? "main";

    // i18n: A progress line while the site is copied from its repository on first run.
    update(say({ id: "e1o070e1", defaultMessage: "Copying the site" }), 0.6);
    for (let attempt = 0; ; attempt += 1) {
      try {
        const init = await runCommand("git", ["init", "-q", `--initial-branch=${followed}`, `--object-format=${pin.objectFormat}`, target], { cwd: "/", env: gitEnvForSite(), timeoutMs: 60_000 });

        if (init.code !== 0) throw new GalleyError("git", say({ id: "xcmo5817", defaultMessage: "The site's folder couldn't be set up for its versions." }), init.stderr.trim());
        await runGitAt(target, ["remote", "add", "origin", pin.address]);
        const record = await copy.handOut(target, followed, `refs/remotes/origin/${followed}`);

        await runGitAt(target, ["config", `branch.${followed}.remote`, "origin"]);
        await runGitAt(target, ["config", `branch.${followed}.merge`, `refs/heads/${followed}`]);
        if (record) {
          await runGitAt(target, ["update-ref", `refs/heads/${followed}`, record]);
          await runGitAt(target, ["checkout", "-q", "-f", followed], { timeoutMs: 30 * 60_000 });
        }
        return;
      } catch (error) {
        if (attempt >= 1 || error instanceof CopyRefusal || error instanceof RepositoryKeyError) throw error;
        await emptySite(target);
      }
    }
  }

  async function connect(request: SiteConnectRequest): Promise<Job> {
    if (disposed) throw new GalleyError("busy", say({ id: "aemcbfeb", defaultMessage: "This editor is shutting down." }));
    if (store.read().site?.connectedAt) throw new GalleyError("conflict", CONNECTED_ALREADY);
    if (running || claimed) throw new GalleyError("busy", say({ id: "aprmmcat", defaultMessage: "The site is being connected right now. Wait for that to finish." }));
    // Claimed before the first await, so two requests at once can't both start.
    claimed = true;
    try {
      return await startConnect(request);
    } finally {
      claimed = false;
    }
  }

  async function startConnect(request: SiteConnectRequest): Promise<Job> {
    const { address, access, token, branch, folder } = await prepare(request);
    const starter = request.starter
      ? { id: String(request.starter.id ?? ""), ...(request.starter.look ? { look: String(request.starter.look) } : {}), ...(request.starter.name ? { name: String(request.starter.name).slice(0, 100) } : {}) }
      : null;

    if (starter) await starterDir(starter);
    if (access === "deploy-key") {
      await ensureDeployKey(home, address.url);
      await forgetAccessToken(home);
    } else if (token !== null && !command) {
      await storeAccessToken(home, token);
    }
    await store.update((draft) => {
      draft.site = { root: SITE_FOLDER, folder, repository: redactAddress(address.url), branch: branch ?? null, access, connectedAt: null, starter };
    });
    await registerAccess();
    problem = null;
    const target = freshTarget();
    const label = starter
      ? /* i18n: The label of the first-run job that sends a starter (a ready-made site to begin from) to the site's repository. */ say({ id: "tgx0an78", defaultMessage: "Sending the starter to the repository" })
      : /* i18n: The label of the first-run job that copies the site from its repository. */ say({ id: "sbjuodfm", defaultMessage: "Copying the site from its repository" });
    const job = jobs.start("setup", speak(label));
    const update = (detail: Said, progress?: number) => job.update({ detail: speak(detail), ...(progress !== undefined ? { progress } : {}) });

    lastJob = job.id;
    const done = (async () => {
      try {
        // Whatever a failed attempt left behind — only ever this folder.
        await emptySite(target);
        if (starter) await sendStarter(target, address.url, access, starter, branch, update);
        else if (usesCopy(address.url)) await copySite(target, address.url, access, branch, update);
        // git's progress, in workspace/scaffold.ts's words, already said in the person's language.
        else await cloneRepository({ url: address.url, directory: target, ...(branch ? { branch } : {}) }, (detail, progress) => job.update({ detail, ...(progress !== undefined ? { progress } : {}) }));
        // The whole repository is copied; the site is the folder inside it.
        if (folder) await checkFolderInside(target, folder);
        update(say({ id: "flvjh1xy", defaultMessage: "Opening the site" }), 0.95);
        const opened = await registry.admit(folder ? join(target, ...folder.split("/")) : target);
        const current = (await runGit(target, ["symbolic-ref", "-q", "--short", "HEAD"], { allowFailure: true, readOnly: true })).text.trim();

        await store.update((draft) => {
          if (!draft.site) return;
          draft.site.connectedAt = new Date().toISOString();
          draft.site.starter = null;
          draft.site.branch = current || draft.site.branch;
        });
        await afterConnected().catch((error: unknown) => notice(`The site is connected, but first run couldn't be finished by itself: ${error instanceof GalleyError ? error.message : "an unexpected problem"}.`));
        // i18n: The last line of the first-run job, once the site is copied (or the starter sent) and open.
        const connected = say({ id: "qv2n4huh", defaultMessage: "The site is connected." });

        job.finish("done", { siteId: opened.id, progress: 1, detail: speak(connected) });
      } catch (error) {
        await emptySite(target).catch(() => undefined);
        // git's own words (the download's) are read again for this editor's way in; other refusals are already plain.
        const said =
          error instanceof CopyRefusal || error instanceof RepositoryKeyError
            ? error.said
            : error instanceof GalleyError && error.code === "git" && error.detail
            ? accessProblem(error.detail, access)
            : error instanceof GalleyError && error.code !== "internal"
              ? error.said
              : say({ id: "m4v3urc8", defaultMessage: "The site couldn't be connected because of an unexpected problem. Try again." });
        // A key the code host doesn't know yet is a step still to take, not a failure.
        const waiting = access === "deploy-key" && sameMessage(said, accessProblem("Permission denied", "deploy-key"));

        problem = { said, waiting };
        job.finish("error", { detail: speak(said) });
      } finally {
        running = null;
      }
    })();

    running = { id: job.id, done };
    return job.snapshot();
  }

  async function setDetails(input: { author?: { name: string; email: string }; liveUrl?: string | null }): Promise<SetupStatus> {
    if (input.author !== undefined) await settings.update({ author: validAuthor(input.author) });
    if (input.liveUrl !== undefined) await applyLiveUrl(input.liveUrl === null || input.liveUrl.trim() === "" ? null : validLiveUrl(input.liveUrl));
    return status();
  }

  async function setKeys(keys: Partial<Record<SecretName, string>>): Promise<void> {
    for (const name of SECRET_NAMES) {
      const value = keys[name];

      if (typeof value !== "string" || !value.trim()) continue;
      const current = await settings.get().catch(() => null);

      // A key the environment pins can't be replaced from the app; the pinned one stays in use.
      if (current?.secrets.some((secret) => secret.name === name && secret.source === "env")) continue;
      await settings.setSecret(name, value);
    }
  }

  async function handover(input: SetupHandover): Promise<SetupStatus> {
    const secrets = [input.site?.token, ...Object.values(input.keys ?? {})].filter((value): value is string => typeof value === "string" && value.length > 0);

    try {
      if (input.author) await settings.update({ author: validAuthor(input.author) });
      if (input.keys) await setKeys(input.keys);
      if (input.liveUrl !== undefined) await applyLiveUrl(input.liveUrl ? validLiveUrl(input.liveUrl) : null);
      if (input.site) {
        const recorded = store.read().site;

        if (recorded?.connectedAt) {
          // Handing over the site this editor already has changes nothing; any other is a second site.
          const given = normalizeRepository(input.site.repository, recorded.access, { allowLocal: options.allowLocalRepositories === true });

          if (redactAddress(given.url) !== recorded.repository) throw new GalleyError("conflict", CONNECTED_ALREADY);
        } else if (!running) {
          const access = input.site.access ?? (input.site.token ? "token" : "deploy-key");

          await connect({ repository: input.site.repository, access, ...(input.site.branch ? { branch: input.site.branch } : {}), ...(input.site.folder ? { folder: input.site.folder } : {}), ...(input.site.token ? { token: input.site.token } : {}) });
        }
      }
    } catch (error) {
      throw scrubbed(error, secrets);
    }
    return status();
  }

  async function finish(): Promise<SetupStatus> {
    if (!store.hasOwner()) throw new GalleyError("conflict", say({ id: "tvxd8vas", defaultMessage: "Create the owner's account first." }));
    if (!store.read().site?.connectedAt) throw new GalleyError("conflict", say({ id: "c9w16vnf", defaultMessage: "Connect the site first." }));
    if (!store.read().setup.finishedAt) {
      await store.update((draft) => {
        draft.setup.finishedAt = new Date().toISOString();
        draft.setup.tokenSha256 = null;
      });
    }
    return status();
  }

  /** The record against the pin, said when they differ: at start, and after a restore. Rewritten to the pin with GALLEY_SITE_REPOSITORY_REPIN=<pin>. */
  async function compareRecord(notices: string[], atStart: boolean): Promise<Said | null> {
    const pinned = pinnedNow();
    const recorded = store.read().site;

    if (!pinned || !recorded || !usesCopy(recorded.repository ?? pinned.address)) return null;
    const record = readRecordAddress(home);
    const agrees = record.kind === "address" && record.address === pinned.address;
    const repin = atStart ? reach.settings.environment.repin : null;

    if (agrees) {
      if (repin) notices.push(`The install's record and the pinned address (${pinned.address}) agree: remove GALLEY_SITE_REPOSITORY_REPIN.`);
      return null;
    }
    const shown = record.kind === "address" ? record.address : null;

    if (repin && repin === pinned.address) {
      await store.update((draft) => {
        if (draft.site) draft.site.repository = pinned.address;
      });
      notices.push(`The install's record named ${shown ?? "no repository"}; it was rewritten to the pinned address, ${pinned.address}, as GALLEY_SITE_REPOSITORY_REPIN asks. While it is set, a backup of another site put back is accepted at the next start: remove it once used.`);
      return null;
    }
    const sentence = pinDiffers(pinned.address, shown);

    notices.push(englishOf(sentence));
    if (repin) notices.push(`GALLEY_SITE_REPOSITORY_REPIN is ${repin}, which isn't the pinned address, so it changed nothing.`);
    return sentence;
  }

  /**
   * Start-up for the site's repository: the key folder; the rules of the
   * repository key's program (a deploy-key site refused, a stored key
   * removed); a fixed key from the environment for a site that has none; the
   * pin moved by GALLEY_SITE_REPOSITORY in the environment (never the file's);
   * the record compared with the pin before anything connects.
   */
  async function prepareReach(notices: string[]): Promise<void> {
    notices.push(...reach.settings.notices);
    if (!reach.keyFolder) {
      const made = await createKeyFolder(home);

      reach.keyFolder = made;
      keyFolder = made.ok ? made.folder : null;
      keyFolderProblem = made.ok ? null : made.problem;
    }
    const recorded = store.read().site;
    const network = usesCopy(recorded?.repository) || (command !== null);

    if (keyFolderProblem && network && recorded?.access !== "deploy-key") {
      notices.push(`This editor has nowhere safe to hand git its access key (${keyFolderProblem}), so it won't reach the site's repository with one until it is started again with such a folder (/dev/shm, or a temporary folder outside the data folder).`);
    }
    if (command && recorded?.connectedAt && recorded.access === "deploy-key") {
      throw new GalleyError("invalid", english("GALLEY_SITE_TOKEN_COMMAND is for access keys over HTTPS, and this install's site is connected with the editor's own deploy key. Unset GALLEY_SITE_TOKEN_COMMAND, or connect the site again with an access key."));
    }
    if (command && (await hasAccessToken(home))) {
      await forgetAccessToken(home);
      notices.push("The stored access key was removed: the key now comes from GALLEY_SITE_TOKEN_COMMAND. Revoke the old key at your code host. Backups made before today still hold it.");
    }
    if (!command && recorded?.repository && recorded.connectedAt && recorded.access === "token" && usesCopy(recorded.repository) && !(await hasAccessToken(home))) {
      // Back to a fixed key: from the environment only, never the starting-values file (which may sit where the site's code can write).
      const fromEnvironment = reach.settings.environment.token;

      if (fromEnvironment) {
        await storeAccessToken(home, fromEnvironment);
        notices.push("GALLEY_SITE_TOKEN from the server's environment is now the site's stored access key.");
      } else {
        notices.push(`The site's repository needs an access key, and none is set (neither GALLEY_SITE_TOKEN_COMMAND nor a stored key). ${englishOf(NO_KEY)} Editing, previewing and publishing here go on; set GALLEY_SITE_TOKEN or GALLEY_SITE_TOKEN_COMMAND and start it again to reach the code host.`);
      }
    }
    if (network && reach.settings.mirror.problem === "nowhere") notices.push(englishOf(NOWHERE_FOR_COPY));
    else if (network && reach.settings.mirror.fallback && reach.settings.mirror.dir) {
      notices.push(
        `This editor keeps its own copy of the site's repository in ${reach.settings.mirror.dir}, under the system's temporary folder. It is made again, with the address it is pinned to, whenever that folder is cleared (each time trusting GALLEY_SITE_REPOSITORY or, without it, the install's record), and another user of this server can block it by making that folder first. Set GALLEY_MIRROR_DIR to a folder outside the data folder to avoid both.`
      );
    }
    await copy.atStart();
    // Only the environment moves the pin, and the record with it.
    const pinned = pinnedNow();
    const access: RepositoryAccess = command ? "token" : (recorded?.access ?? "token");
    const fromEnvironment = environmentAddress(access);
    const branchFromEnvironment = reach.settings.environment.branch;

    if (pinned && fromEnvironment && usesCopy(fromEnvironment) && (fromEnvironment !== pinned.address || (branchFromEnvironment && branchFromEnvironment !== pinned.branch))) {
      await copy.movePin({ address: fromEnvironment, branch: branchFromEnvironment ?? pinned.branch });
      if (recorded) {
        await store.update((draft) => {
          if (!draft.site) return;
          draft.site.repository = fromEnvironment;
          if (branchFromEnvironment) draft.site.branch = branchFromEnvironment;
        });
      }
      notices.push(fromEnvironment !== pinned.address ? `The editor's repository moved from ${pinned.address} to ${fromEnvironment}, as GALLEY_SITE_REPOSITORY says.` : `The editor now follows the branch ${branchFromEnvironment}, as GALLEY_SITE_BRANCH says.`);
    } else if (!pinned && fromEnvironment && recorded?.repository && recorded.connectedAt && usesCopy(recorded.repository) && fromEnvironment !== recorded.repository && !copy.hasState()) {
      // No pin yet: first use pins the environment's address, and the record follows it now.
      await store.update((draft) => {
        if (!draft.site) return;
        draft.site.repository = fromEnvironment;
        if (branchFromEnvironment) draft.site.branch = branchFromEnvironment;
      });
      notices.push(`The editor's repository moved from ${recorded.repository} to ${fromEnvironment}, as GALLEY_SITE_REPOSITORY says.`);
    }
    if (copy.hasState() && !pinned && recorded?.repository && usesCopy(recorded.repository)) {
      notices.push(`${COPY_REFUSED_START} Its pinned address is missing, and it is never taken again from the data folder: remove ${copy.dir ?? "GALLEY_MIRROR_DIR"}/state, with GALLEY_SITE_REPOSITORY set, to have both made again.`);
    }
    await compareRecord(notices, true);
  }

  async function start(values: StartingValues, startOptions: StartOptions = {}): Promise<StartResult> {
    const notices: string[] = [];
    let passwordLink: StartResult["passwordLink"] = null;
    const issuer = options.provider?.issuer;

    // Identities and removed accounts are kept by issuer: under another one, every removed person would be let back in and everyone else made again.
    if (issuer !== undefined) {
      const other = otherIssuer(store.read(), issuer);

      if (other !== undefined) {
        throw new GalleyError(
          "invalid",
          english(`GALLEY_OIDC_ISSUER is “${issuer}”, but this install has accounts, or removed accounts, from another identity provider: “${other}”. Starting would make those people new accounts and let the removed ones back in. Set GALLEY_OIDC_ISSUER back to “${other}”, or move them to the new issuer with the server stopped: \`${PRODUCT.slug} accounts rekey --from ${other} --to ${issuer}\`.`)
        );
      }
    }

    // With the provider set up again, an account linked to it that was given a password while it wasn't loses that password.
    if (issuer !== undefined) {
      const dropped = await people.dropProviderAccountPasswords();

      if (dropped > 0) {
        notices.push(
          `${dropped === 1 ? "An account that signs in through the identity provider had a password" : `${dropped} accounts that sign in through the identity provider had passwords`}, given while no provider was set up. ${dropped === 1 ? "It was" : "They were"} taken off, with any open new-password links, and ${dropped === 1 ? "that account's sessions" : "those accounts' sessions"} ended: they sign in through the provider again.`
        );
      }
    }
    const passwordsOff = Boolean(options.provider?.passwordsOff);

    // Passwords off (GALLEY_OIDC_ONLY): kept from the first such start; every open link without the server's mark stops working.
    if (passwordsOff) {
      if (values.password && !store.hasOwner()) {
        throw new GalleyError("invalid", english("GALLEY_PASSWORD (or the starting-values file's password) can't choose the first owner with GALLEY_OIDC_ONLY: passwords are off. Name the first owner with GALLEY_OIDC_OWNER instead."));
      }
      const { dropped } = await store.turnPasswordsOff();

      if (dropped > 0) notices.push(`Passwords are off (GALLEY_OIDC_ONLY), so the ${dropped === 1 ? "open invitation or new-password link stopped" : `${dropped} open invitations and new-password links stopped`} working.`);
      if (!store.hasOwner() && !startOptions.firstOwner) {
        notices.push("Passwords are off (GALLEY_OIDC_ONLY) and this install has no owner yet, so nobody can finish setting it up. Name the first owner by their subject at the identity provider with GALLEY_OIDC_OWNER, and start the server again.");
      }
    }
    if (startOptions.resetPassword) {
      // A first owner is chosen through the setup link, never put straight back from GALLEY_PASSWORD.
      await store.markSeeded(["password"]);
      const rescued = await people.rescue({
        ...(startOptions.resetPasswordEmail !== undefined ? { email: startOptions.resetPasswordEmail } : {}),
        ...(startOptions.resetPasswordAccount !== undefined ? { accountId: startOptions.resetPasswordAccount } : {}),
        ...(startOptions.resetPasswordSubject !== undefined ? { subject: startOptions.resetPasswordSubject } : {}),
      });

      if (rescued) passwordLink = { code: rescued.link.code, expiresAt: rescued.link.expiresAt, name: rescued.account.name, signIn: people.checkLink(rescued.link.code).kind === "sign-in" };
    }
    // The first owner named by their subject at the provider: made now, with no password, while there's no owner.
    if (startOptions.firstOwner && store.hasOwner()) {
      notices.push("GALLEY_OIDC_OWNER is ignored: this install has an owner already. It is read only while there is none.");
    } else if (startOptions.firstOwner) {
      if (values.password) {
        throw new GalleyError("invalid", english("GALLEY_PASSWORD (or the starting-values file's password) and GALLEY_OIDC_OWNER would both decide who this install's first owner is. Unset one of them."));
      }
      await people.nameFirstOwner(startOptions.firstOwner.issuer, startOptions.firstOwner.subject);
      await store.markSeeded(["password"]);
      notices.push("The first owner is the account GALLEY_OIDC_OWNER names; they sign in through the identity provider.");
    }
    // The first owner's password: a starting value, used once, only while there's no owner. Never with passwords off.
    if (values.password && passwordsOff) {
      notices.push("GALLEY_PASSWORD is ignored: passwords are off on this editor (GALLEY_OIDC_ONLY).");
    } else if (values.password) {
      if (!store.hasOwner() && !store.isSeeded("password")) {
        await people.createOwner({ password: values.password, ...(values.owner ?? {}) });
        await store.markSeeded(["password", ...(values.owner ? ["owner"] : [])]);
      } else if (store.hasOwner() && !(await people.ownerPasswordIs(values.password))) {
        notices.push(`GALLEY_PASSWORD no longer matches the password chosen in the app, so it's ignored. Everyone signs in with their own password; an owner who can't gets back in with \`${PRODUCT.slug} serve --reset-password\`.`);
      } else if (!store.hasOwner()) {
        notices.push("GALLEY_PASSWORD is ignored: it set this install's first password once already. Choose the owner's password through the setup link.");
      }
    }
    // The owner's name and e-mail: filled in once, while the owner (carried over from a single password) has none.
    // Never for an owner named at the provider: those come from it.
    if (values.owner && startOptions.firstOwner) {
      notices.push("GALLEY_OWNER_NAME and GALLEY_OWNER_EMAIL are ignored with GALLEY_OIDC_OWNER: the owner's name and e-mail come from the identity provider.");
    } else if (values.owner && !store.isSeeded("owner")) {
      if (store.hasOwner()) {
        await people.completeOwner(values.owner);
        await store.markSeeded(["owner"]);
      } else {
        notices.push("GALLEY_OWNER_NAME and GALLEY_OWNER_EMAIL are used with GALLEY_PASSWORD only; without it, the owner chooses them through the setup link.");
      }
    }
    let setupCode: string | null = null;

    if (!store.hasOwner()) {
      // A code that was used once stays dead: after a password reset the operator's environment may
      // still carry it (or its hash), and arming it again would let an old link choose the new password.
      const supplied = values.setupToken ? { plain: values.setupToken } : values.setupTokenSha256 ? { sha256: values.setupTokenSha256 } : null;
      const spent = supplied !== null && store.setupCodeSpent(supplied);

      if (spent) notices.push("The setup code this server was started with has been used already, so it is ignored and a new one-time setup link was made.");
      if (values.setupToken && !spent) {
        await store.setSetupCode({ plain: values.setupToken });
        setupCode = values.setupToken;
      } else if (values.setupTokenSha256 && !spent) {
        await store.setSetupCode({ sha256: values.setupTokenSha256 });
      } else {
        setupCode = mintSetupCode();
        await store.setSetupCode({ plain: setupCode });
      }
    }
    if (values.author && !store.isSeeded("author")) {
      if (!(await savedAuthor())) await settings.update({ author: validAuthor(values.author) });
      await store.markSeeded(["author"]);
    }
    if (values.keys) {
      for (const name of SECRET_NAMES) {
        const value = values.keys[name];
        const seed = `key:${name}`;

        if (!value || store.isSeeded(seed)) continue;
        const current = await settings.get();

        if (!current.secrets.some((secret) => secret.name === name && secret.configured)) {
          try {
            await settings.setSecret(name, value);
          } catch (error) {
            throw scrubbed(error, [value]);
          }
        }
        await store.markSeeded([seed]);
      }
    }
    await prepareReach(notices);
    await registerAccess();
    const recorded = store.read().site;

    // First run finishes by itself when the first owner, the site and the publishing name are all given: by a password or by the provider's subject.
    autoFinish = Boolean((values.password || startOptions.firstOwner) && values.site && values.author);
    if (values.site && !store.isSeeded("site") && !recorded) {
      const { site: given } = values;

      await connect({ repository: given.repository, access: given.access, ...(given.branch ? { branch: given.branch } : {}), ...(given.folder ? { folder: given.folder } : {}), ...(given.token ? { token: given.token } : {}), ...(given.starter ? { starter: given.starter } : {}) });
      await store.markSeeded(["site"]);
    } else if (recorded && !recorded.connectedAt && recorded.repository && recorded.access !== "none") {
      // Waiting from an earlier start (the key wasn't on the code host yet): try again.
      await connect({ repository: recorded.repository, access: recorded.access, ...(recorded.branch ? { branch: recorded.branch } : {}), ...(recorded.folder ? { folder: recorded.folder } : {}), ...(recorded.starter ? { starter: recorded.starter } : {}) }).catch((error: unknown) => {
        notices.push(`The site couldn't be connected yet: ${error instanceof GalleyError ? error.message : "an unexpected problem"}`);
      });
    } else if (recorded?.connectedAt) {
      // An adopted site whose record the old list kept under another id (or lost) is put back in the list.
      const id = siteId();

      if (id && existsSync(store.siteFolder()) && (await registry.list()).length === 0) await registry.get(id);
      await afterConnected();
    }
    if (values.site && recorded?.repository && (store.isSeeded("site") || recorded.connectedAt)) {
      const given = (() => {
        try {
          return redactAddress(normalizeRepository(values.site!.repository, values.site!.access, { allowLocal: options.allowLocalRepositories === true }).url);
        } catch {
          return values.site!.repository;
        }
      })();

      if (given !== recorded.repository) notices.push(`GALLEY_SITE_REPOSITORY is ignored: this install already looks after ${recorded.repository}. Each site gets an editor of its own.`);
    }
    if (values.liveUrl && !store.isSeeded("liveUrl")) {
      await applyLiveUrl(validLiveUrl(values.liveUrl));
      await store.markSeeded(["liveUrl"]);
    }
    return { setupCode, passwordLink, notices };
  }

  const install: Install = {
    home,
    store,
    copy,
    registry,
    people,
    siteFolder: () => store.siteFolder(),
    siteId,
    setupNeeded: () => step() !== "done",
    meta: (signedIn) => ({ singleSite: true, setupNeeded: step() !== "done", passwordSet: store.hasOwner(), siteId: signedIn ? siteId() : null, signInWith: people.signInWith() }),
    site,
    status,
    start,
    async deployKey(keyOptions = {}) {
      return ensureDeployKey(home, store.read().site?.repository ?? null, keyOptions);
    },
    check,
    connect,
    setDetails,
    handover,
    finish,
    job: (id) => jobs.get(id),
    async idle() {
      while (running) await running.done;
    },
    async closeSite() {
      const id = siteId();
      const open = id ? await registry.get(id).catch(() => null) : null;

      // The preview first: its dev server runs from the site's folder, and its last status should still reach the editor.
      await open?.preview().stop().catch(() => undefined);
      await registry.release().catch(() => undefined);
    },
    async reload() {
      await install.idle();
      await install.closeSite();
      await store.reload();
      problem = null;
      // A restored install starts with no key in memory, and its record is compared with the pin before anything reaches the code host.
      tokenSource?.forgetAll();
      const said: string[] = [];
      const differs = await compareRecord(said, false);

      for (const line of said) notice(line);
      await registerAccess();
      const folder = store.connectedSiteFolder();

      if (folder && (await stat(folder).then((info) => info.isDirectory(), () => false))) await registry.admit(folder);
      return differs;
    },
    async dispose() {
      disposed = true;
      await install.idle().catch(() => undefined);
      unregister?.();
      unregister = null;
      jobs.dispose();
      await tokenSource?.dispose();
      await copy.dispose();
      await keyFolder?.dispose();
    },
  };

  return install;
}

/** An error with every given secret cut out of its message and detail. */
function scrubbed(error: unknown, secrets: string[]): unknown {
  if (secrets.length === 0) return error;
  const scrub = (text: string | undefined) => secrets.reduce((out, secret) => out?.split(secret).join("[redacted]"), text);

  if (error instanceof GalleyError) return new GalleyError(error.code, mapStrings(error.said, (text) => scrub(text)!), scrub(error.detail));
  return new Error(scrub(error instanceof Error ? error.message : String(error)));
}
