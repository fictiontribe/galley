/**
 * Publish, version history, undoing a publish, and pulling the latest.
 *
 * Publish never force-pushes and never rewrites history. A failed push keeps
 * the commit and says why in plain words. Pull-request mode builds its commit
 * in a temporary index and never checks anything out, so the user's other
 * pending changes are never touched, stashed or put at risk.
 *
 * Versions are committed three ways:
 * - Publishing directly from Proof uses `git commit --only`: its input really
 *   is the working copy, and it runs the site's own git hooks.
 * - Pull-request mode stages the working copy into a temporary index
 *   (`treeFrom`) and commits with `commitTree`.
 * - An approved version (commit-version.ts) is built from given bytes in a
 *   temporary index the same way, and the branch is moved to it. The working
 *   copy is never written, so later edits stay pending.
 *
 * The last two run none of the site's commit hooks. Pushing either still runs
 * the site's pre-push hook: `git push` runs it on a local install, and on a
 * hosted install the editor runs it before sending the version from its own
 * copy of the repository, and sends nothing if it fails (install/copy.ts).
 */
import { randomBytes } from "node:crypto";
import { existsSync, lstatSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PRODUCT } from "../brand";
import { GalleyError, saidOf } from "../errors";
import { ALL_HELD, heldInTheWay, type HoldingRelease } from "../schedules/held";
import { isSiteSettingsPath, requireSiteSettings } from "../install/caller";
import type { ChangeOrigin, GitStatus, HistoryEntry, PublishConfig, PublishRequest, PublishResult } from "../types";
import type { PendingStatus } from "./changes";
import { GIT_NETWORK_TIMEOUT_MS, siteRemoteFor, splitNul, type Git, type GitResult, type RepoInfo } from "./git";
import { normalizeRepoPath } from "./paths";
import { deniedReason, isSecretsFile } from "./policy";
import { cutKeptKeys, cutKeyShapes } from "./key-shapes";
import { classifyPushError, compareUrl, createPullRequestWithGh, redactRemoteUrl } from "./remote";
import type { AuthorSource } from "./author";
import { tidyName } from "../install/names";
import { english, say, type Said } from "../messages/said";
import { speak } from "../messages/language";

export interface Identity {
  name: string;
  email: string;
}

/** Who a version is recorded as; `person`: who published it, when that is someone else (workspace/author.ts). */
export interface Recorded extends Identity {
  from?: AuthorSource;
  person?: Identity;
}

/** What publish needs from the workspace around it. */
export interface RepoHost {
  root: string;
  repo: Git;
  info(): Promise<RepoInfo | null>;
  /** Fresh pending statuses (full refresh of the cache). */
  statuses(): Promise<Map<string, PendingStatus>>;
  /** Who a publish is recorded as, and which setting said so (workspace/author.ts). */
  identity(): Promise<Recorded>;
  /** Refresh the status cache for these paths and tell listeners. */
  changed(paths: string[], origin: ChangeOrigin): Promise<void>;
  /** Put paths back to their HEAD version (deleting ones HEAD lacks), without emitting. `noHooks`: none of the site's hooks run. */
  restoreToHead(paths: string[], options?: { noHooks?: boolean }): Promise<string[]>;
  /** The paths scheduled releases hold now; throws, in the store's words, when they can't be read. Absent: nothing is held. */
  held?(): Promise<ReadonlyMap<string, HoldingRelease>>;
}

const NOTHING_HELD: ReadonlyMap<string, HoldingRelease> = new Map();

/** The paths held now, or nothing held when they can't be read: for wording a refusal that refuses anyway. */
async function heldForWords(host: RepoHost): Promise<ReadonlyMap<string, HoldingRelease>> {
  return (await host.held?.().catch(() => NOTHING_HELD)) ?? NOTHING_HELD;
}

const TRAILER = `${PRODUCT.commitTrailer}: 1`;
const TRAILER_LINE = new RegExp(`^${PRODUCT.commitTrailer}:\\s*\\S+\\s*$`, "m");
const PUBLISHER_LINE = new RegExp(`^${PRODUCT.publisherTrailer}: (.+)$`);
/** Any of the editor's trailers, however it is written: git reads their names in any letter case. */
const OWN_TRAILERS = new RegExp(`^[^\\S\\r\\n]*(?:${PRODUCT.commitTrailer}|${PRODUCT.publisherTrailer}|${PRODUCT.entryTrailer}|${PRODUCT.releaseTrailer})[^\\S\\r\\n]*:.*$`, "gim");
const HOOK_TIMEOUT_MS = 5 * 60_000;
/**
 * Bringing fetched versions into the files is local work with no network in
 * it, so it does not get the network's two minutes. Stopping git half-way
 * through writing a large version would leave some files new and the rest
 * old, and the new ones would then read as somebody's unpublished changes.
 * The limit is only there so that a stuck disk cannot hold the lock for ever.
 */
const BRING_IN_TIMEOUT_MS = 60 * 60_000;
/**
 * For every git command here that talks to the code host or brings its
 * versions in: git's own tidying-up, which it starts in the background
 * after a fetch or a merge and which can go on after the command (and the
 * workspace's turn) is over, beside whatever git work comes next.
 */
const NO_BACKGROUND_WORK = ["maintenance.auto=false", "gc.auto=0"];
/**
 * For looking at the code host and for bringing its versions in, on top of
 * that: the repository's own hooks are not run. A hook after a merge
 * (installing packages, say) would run with the save lock held, for as long
 * as it liked; and what a hosted editor's own round brings in, nobody asked
 * for, so nothing of the site's runs for it. The preview installs what newer
 * versions need (site/service.ts). A look changes no file, but git has a
 * hook for it too (reference-transaction, when the ref that remembers the
 * code host moves), and a look is made every few minutes, by whoever opens
 * Version history, and before a publish that then publishes nothing: none
 * of those is a moment for the site's own programs. Publishing itself still
 * runs the site's checks.
 */
export const NO_HOOKS = [...NO_BACKGROUND_WORK, "core.hooksPath=/dev/null"];
const CHUNK = 200;

export const NOT_A_REPO = say({
  id: "f286i70l",
  defaultMessage:
    "This folder isn't set up for publishing yet, so there's nowhere to publish to. Nothing was changed, and you can still edit and preview. A developer can connect it to a code host.",
});
export const DETACHED = say({
  id: "n0ah974z",
  defaultMessage:
    "The site is showing an older version right now, so there's nowhere to publish. Your edits are safe. Ask a developer to switch it back to the latest version, then try again.",
});
const DETACHED_BRING_IN = say({
  id: "xa74219u",
  defaultMessage:
    "The site is showing an older version right now, so newer versions have nowhere to go. Your edits are safe. Ask a developer to switch it back to the latest version, then try again.",
});
export const BEHIND = say({
  id: "qfx68fyd",
  defaultMessage:
    "The repository has newer versions than this copy, so nothing was published and nothing was overwritten. Your edits are safe. Get the latest versions, then publish again.",
});
const UNDO_BEHIND = say({ id: "xv2nlpz8", defaultMessage: "The repository has newer versions than this copy, so the undo is paused. Get the latest versions, then try again." });

/**
 * The newer versions change files with unpublished changes here: publishing is
 * paused, and getting the latest would be refused too. So the way on isn't
 * "get the latest", it is to discard those changes first. Each message that
 * has discarding as the way on says how Proof helps first, in the same words.
 */
export function behindWithChangesInTheWay(paths: string[]): Said {
  // i18n: {files} is up to three file names, comma-separated; {product} is the editor's name. Proof is the screen of changes waiting to be published (glossary).
  return say(
    {
      id: "ts5hkd1j",
      defaultMessage:
        "{count, plural, =1 {The repository has newer versions that change {files}, which has unpublished changes here. {product} can't join the two, so nothing was published and nothing was overwritten. Discard the change to that file (Proof shows it, so what you wrote can be copied first), get the latest versions, then make the change again.} other {The repository has newer versions that change # files with unpublished changes here ({files}). {product} can't join the two, so nothing was published and nothing was overwritten. Discard the changes to those files (Proof shows them, so what you wrote can be copied first), get the latest versions, then make the changes again.}}",
    },
    { count: paths.length, files: fileList(paths), product: PRODUCT.name }
  );
}

export const WRONG_LINE = say({
  id: "fdnb1rqf",
  defaultMessage:
    "The site is set to publish from a different copy of its history than the one open now, so nothing was published. Your edits are safe. Ask a developer to switch it back, or change where publishing goes in the site settings.",
});

/** "Publishing goes to one line of work, the site is on another": the names are for whoever fixes it. */
export function wrongLineDetail(configured: string, current: string): string {
  return `publish.branch is “${configured}”; the checkout is on “${current}”.`;
}

function wrongLine(configured: string, current: string): PublishResult {
  return failure([], WRONG_LINE, wrongLineDetail(configured, current));
}

/** A publish that didn't happen, its sentence said in the language of whoever asked. */
function failure(files: string[], error: Said, detail?: string): PublishResult {
  return { ok: false, files, pushed: false, error: speak(error), ...(detail ? { detail } : {}) };
}

/** Nothing differs from what is published: said, and marked so the app can tell it apart from a failure. */
function nothingToPublish(files: string[], error: Said): PublishResult {
  return { ...failure(files, error), reason: "nothing" };
}

/** Paths never committed by the app, whatever the user selects: secrets and installed packages. */
export function neverPublish(path: string): boolean {
  const lower = path.toLowerCase().split("/");

  return lower.includes(".git") || lower.includes("node_modules") || isSecretsFile(path);
}

function cleanIdentityPart(value: string): string {
  return value.replace(/[<>\r\n\0]/g, "").trim();
}

function identityConfig(identity: Identity): string[] {
  return [`user.name=${cleanIdentityPart(identity.name)}`, `user.email=${cleanIdentityPart(identity.email)}`];
}

function authorArg(identity: Identity): string {
  return `--author=${cleanIdentityPart(identity.name)} <${cleanIdentityPart(identity.email)}>`;
}

/**
 * A note as it may stand in a version: without lines that read as the
 * editor's own trailers (those say who published, so only the editor writes
 * them), and without control characters, which nobody sees.
 */
export function plainNote(note: string): string {
  return note
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "")
    .replace(OWN_TRAILERS, "")
    .trim();
}

/**
 * The name a version keeps for the person behind it. Only a name: the
 * repository is copied widely and its history can't be taken back, so an
 * e-mail address isn't put there for this. Someone with no name yet goes by
 * their address (withAccountAuthor); the part before the @ stands in here.
 */
function publisherName(person: Identity): string {
  const name = tidyName(person.name);

  return name.toLowerCase() === person.email.trim().toLowerCase() ? (name.split("@")[0] ?? "") : name;
}

/**
 * The message as it is committed: the note, then a last paragraph of the
 * editor's own, ending with `after` (more of the editor's trailers). The note
 * can't speak for it: any such line in it is left out, and a name is one line
 * by construction (tidyName).
 */
export function withTrailer(message: string, identity: Recorded, after: string[] = []): string {
  const { person } = identity;
  const same = person && person.name === identity.name && person.email === identity.email;
  const publisher = person && !same ? publisherName(person) : "";

  return [plainNote(message), "", TRAILER, ...(publisher ? [`${PRODUCT.publisherTrailer}: ${publisher}`] : []), ...after].join("\n");
}

/**
 * Who published a version recorded under the site's own author (null: the
 * version doesn't say), and the message without that line. Only believed
 * where `withTrailer` puts it: in the message's last paragraph, right under
 * the editor's own trailer. (The site's checks may add lines of theirs
 * around the two.)
 */
function readPublisher(body: string): { publisher: string | null; message: string } {
  const lines = body.trimEnd().split("\n");
  const own = lines.lastIndexOf(TRAILER);
  const name = tidyName(PUBLISHER_LINE.exec(lines[own + 1] ?? "")?.[1] ?? "");

  if (own < 0 || !name || lines.slice(own).some((line) => !line.trim())) return { publisher: null, message: body };
  return { publisher: name, message: lines.filter((_line, at) => at !== own + 1).join("\n") };
}

function defaultMessage(files: string[]): string {
  if (files.length === 1) {
    const path = files[0] ?? "";

    return `Update ${path.slice(path.lastIndexOf("/") + 1)}`;
  }
  return `Update ${files.length} files`;
}

async function composeMessage(
  requested: string | undefined,
  describe: ((files: string[]) => Promise<string> | string) | undefined,
  files: string[]
): Promise<string> {
  const explicit = plainNote(requested ?? "");

  if (explicit) return explicit;
  if (describe) {
    try {
      const described = (await describe(files))?.trim();

      if (described) return described;
    } catch {
      // A failing describer must not block publishing; the default is fine.
    }
  }
  return defaultMessage(files);
}

/** Run a path-taking git command in chunks so a big selection cannot exceed the argument limit. */
export async function runChunked(
  repo: Git,
  args: string[],
  paths: string[],
  options: { env?: Record<string, string>; allowFailure?: boolean; config?: string[] } = {}
): Promise<GitResult[]> {
  const results: GitResult[] = [];

  for (let i = 0; i < paths.length; i += CHUNK) {
    results.push(await repo.run([...args, "--", ...paths.slice(i, i + CHUNK)], options));
  }
  return results;
}

/**
 * Stage exactly these paths, deletions included. Files still on disk go
 * through `add -A`; files gone from disk are removed from the index with
 * `rm --cached --ignore-unmatch`, which also copes with a deletion the user
 * already staged (where `add` would fail with "did not match").
 */
async function stagePaths(repo: Git, root: string, paths: string[], index?: TemporaryIndex): Promise<void> {
  // lstat, not exists: a symlink is staged as a link even when its target is missing.
  const onDisk = (p: string) => {
    try {
      lstatSync(join(root, ...p.split("/")));
      return true;
    } catch {
      return false;
    }
  };
  const present = paths.filter(onDisk);
  const gone = paths.filter((p) => !present.includes(p));

  await runChunked(repo, ["add", "-A"], present, index);
  await runChunked(repo, ["rm", "--cached", "-r", "-q", "--ignore-unmatch"], gone, index);
}

/** How every git step on a temporary index runs: pointed at it, with none of the site's hooks. */
export interface TemporaryIndex {
  env: Record<string, string>;
  config: string[];
}

/**
 * The tree of `parent` with what `stage` puts in a temporary index on top
 * (`index` is the options for every git step on it), so the real index and
 * the files on disk are never touched.
 */
export async function treeFrom(repo: Git, parent: string, stage: (index: TemporaryIndex) => Promise<void>): Promise<string> {
  const indexFile = join(tmpdir(), `${PRODUCT.slug}-index-${randomBytes(6).toString("hex")}`);
  const index: TemporaryIndex = { env: { GIT_INDEX_FILE: indexFile }, config: NO_HOOKS };

  try {
    await repo.run(["read-tree", parent], index);
    await stage(index);
    return (await repo.run(["write-tree"], index)).text.trim();
  } finally {
    await rm(indexFile, { force: true });
    await rm(`${indexFile}.lock`, { force: true });
  }
}

/** A version of `tree` on top of `parent`, made by `author` as author and committer. Runs no hooks. */
export async function commitTree(repo: Git, tree: string, parent: string, author: Identity, message: string): Promise<string> {
  const name = cleanIdentityPart(author.name);
  const email = cleanIdentityPart(author.email);
  const made = await repo.run(["commit-tree", tree, "-p", parent, "-m", message], {
    env: { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email },
  });

  return made.text.trim();
}

export function operationInProgress(info: RepoInfo): boolean {
  return ["MERGE_HEAD", "REVERT_HEAD", "CHERRY_PICK_HEAD", "rebase-merge", "rebase-apply"].some((name) =>
    existsSync(join(info.gitDir, name))
  );
}

/** Changes staged by hand are in the way. */
export const PREPARED_OUTSIDE = say({ id: "dd0zars7", defaultMessage: "Some changes were prepared for publishing outside the app. Publish or discard them first, then try again." });

export const IN_PROGRESS =
  say({ id: "fsfiiqsd", defaultMessage: "The site's version history is in the middle of another operation that was started outside the app. Finish or cancel it there, then try again." });

function sitePath(info: RepoInfo, repoPath: string): string | null {
  if (!info.prefix) return repoPath;
  return repoPath.startsWith(info.prefix) ? repoPath.slice(info.prefix.length) || null : null;
}

function kebab(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
}

const UNSAFE_GIT_REF = /[\s\x00-\x1f\x7f]/;

function isSafeGitRef(value: string): boolean {
  return value.length > 0 && !value.startsWith("-") && !UNSAFE_GIT_REF.test(value);
}

function assertSafeGitRef(kind: "remote" | "branch", value: string): void {
  if (!isSafeGitRef(value)) {
    // i18n: When publishing, the repository's settings name a remote (where versions are sent) or a branch that git can't take. {kind} is a code: remote or branch.
    throw new GalleyError("invalid", say({ id: "gkh1mtf4", defaultMessage: "{kind, select, remote {That remote name isn't valid for git.} branch {That branch name isn't valid for git.} other {That name isn't valid for git.}}" }, { kind }), value);
  }
}

export async function remoteFor(repo: Git, config: PublishConfig): Promise<string | null> {
  if (!config.remote || !isSafeGitRef(config.remote)) return null;
  const remotes = await repo.remotes();

  return remotes.includes(config.remote) ? config.remote : null;
}

interface PushOutcome {
  pushed: boolean;
  pushError?: string;
  detail?: string;
}

export async function push(repo: Git, remote: string, source: string, target: string, options: { newBranch?: boolean; localRef?: string } = {}): Promise<PushOutcome> {
  assertSafeGitRef("remote", remote);
  assertSafeGitRef("branch", target);
  const via = siteRemoteFor(repo.root);

  if (via) {
    // A hosted install: the site's repository never talks to the code host. The version goes by its object id,
    // through the editor's own copy, after the site's pre-push hook has passed (git.ts, install/copy.ts).
    const resolved = await repo.run(["rev-parse", "-q", "--verify", `${source}^{commit}`], { allowFailure: true, readOnly: true });
    const commit = resolved.text.trim();

    if (resolved.code !== 0 || !commit) return { pushed: false, pushError: speak(classifyPushError("", false)), detail: `${source} isn't a version` };
    const info = await repo.info();
    const localRef = options.localRef ?? (source === "HEAD" ? `refs/heads/${(await repo.currentBranch()) ?? target}` : source);

    return via.push({ top: info?.topLevel ?? repo.root, remote, branch: target, commit, localRef, newBranch: options.newBranch === true });
  }
  const result = await repo.run(["push", "--", remote, `${source}:refs/heads/${target}`], {
    allowFailure: true,
    timeoutMs: GIT_NETWORK_TIMEOUT_MS,
  });

  if (result.code === 0) return { pushed: true };
  return {
    pushed: false,
    pushError: speak(classifyPushError(result.stderr, result.timedOut)),
    detail: redactRemoteUrl(result.stderr.trim()),
  };
}

/** Fetches `branch` of `remote` into `ref`: through the editor's own copy on a hosted install, else with the site's own remote. */
async function fetchInto(repo: Git, remote: string, branch: string, ref: string): Promise<{ ok: true } | { ok: false; stderr: string; timedOut: boolean; problem?: string }> {
  const via = siteRemoteFor(repo.root);

  if (via) {
    const info = await repo.info();

    return via.look({ top: info?.topLevel ?? repo.root, remote, branch, ref });
  }
  const fetched = await repo.run(["fetch", "--quiet", "--no-tags", "--", remote, `+refs/heads/${branch}:${ref}`], {
    config: NO_HOOKS,
    allowFailure: true,
    timeoutMs: GIT_NETWORK_TIMEOUT_MS,
  });

  return fetched.code === 0 ? { ok: true } : { ok: false, stderr: fetched.stderr, timedOut: fetched.timedOut };
}

/**
 * How many versions the code host has on the branch that this copy doesn't.
 * 0 when it can't tell (offline, the branch isn't there yet): the push then
 * reports whatever is wrong.
 */
export async function behindRemote(repo: Git, remote: string, branch: string): Promise<number> {
  if (!isSafeGitRef(remote) || !isSafeGitRef(branch)) return 0;
  const fetched = await fetchInto(repo, remote, branch, `refs/remotes/${remote}/${branch}`);

  if (!fetched.ok) return 0;
  const count = await repo.run(["rev-list", "--count", `HEAD..refs/remotes/${remote}/${branch}`], { allowFailure: true, readOnly: true });

  return count.code === 0 ? Number(count.text.trim()) || 0 : 0;
}

/** What the site's own checks printed, for "Technical details": with every key this editor holds, and every key shape, cut out. */
function hookFailureDetail(stdout: string, stderr: string): string {
  return cutKeyShapes(cutKeptKeys([stderr.trim(), stdout.trim()].filter(Boolean).join("\n")), "[redacted]").slice(-8000);
}

// ─────────────────────────────────────────────────────────────── publish

export async function publish(
  host: RepoHost,
  request: PublishRequest,
  config: PublishConfig,
  describe?: (files: string[]) => Promise<string> | string
): Promise<PublishResult> {
  const { repo } = host;
  const info = await host.info();

  if (!info) return failure([], NOT_A_REPO);
  const branch = await repo.currentBranch();

  if (!branch) return failure([], DETACHED);
  if (operationInProgress(info)) return failure([], IN_PROGRESS);

  const statuses = await host.statuses();
  let held: ReadonlyMap<string, HoldingRelease>;

  try {
    // Read here, under the save lock: a release sealed a moment ago holds its paths already.
    held = (await host.held?.()) ?? NOTHING_HELD;
  } catch (error) {
    return failure([], saidOf(error, english(error instanceof Error ? error.message : String(error))));
  }
  let files: string[];

  if (request.paths && request.paths.length > 0) {
    const wanted = [...new Set(request.paths.map((p) => normalizeRepoPath(p)))];
    const holding = wanted.filter((p) => held.has(p)).sort();

    if (holding.length > 0) return failure([], heldInTheWay("publish", holding, held));
    files = wanted.filter((p) => statuses.has(p));
    if (files.length === 0) return nothingToPublish([], say({ id: "t2b1jswc", defaultMessage: "None of those files have changes to publish." }));
  } else {
    files = [...statuses.keys()].filter((p) => !held.has(p));
    if (files.length === 0 && statuses.size > 0) return nothingToPublish([], ALL_HELD);
  }
  files = files.filter((p) => !neverPublish(p)).sort();
  if (files.length === 0) return nothingToPublish([], say({ id: "z08yaufl", defaultMessage: "There's nothing to publish." }));

  const identity = await host.identity();
  const message = withTrailer(await composeMessage(request.message, describe, files), identity);
  const mode = request.mode ?? config.mode;

  if (mode === "pull-request") return publishPullRequest(host, info, branch, files, message, identity, config);

  if (config.branch && config.branch !== branch) return { ...wrongLine(config.branch, branch), files };
  const head = await repo.head();
  const sendTo = config.push ? await remoteFor(repo, config) : null;

  // Publishing on top of an old copy makes a version the code host refuses, which then needs a developer to
  // combine with the newer one. Pausing first, while nothing is committed, keeps "Get the latest" a working way out —
  // unless the newer versions change a file that is changed here too: then getting the latest would be refused as
  // well, and the words must not send the person there. What was just fetched says which, with no second look.
  if (sendTo && head && (await behindRemote(repo, sendTo, branch)) > 0) {
    const inTheWay = await changedThereToo(repo, info, `refs/remotes/${sendTo}/${branch}`, statuses);

    return inTheWay.length > 0 ? { ...failure(files, behindWithChangesInTheWay(inTheWay)), behind: true, inTheWay } : { ...failure(files, BEHIND), behind: true };
  }

  await stagePaths(repo, host.root, files);
  const commit = await repo.run(
    [
      "commit", "--only", "--cleanup=whitespace", "-m", message, authorArg(identity),
      "--pathspec-from-file=-", "--pathspec-file-nul",
    ],
    { config: identityConfig(identity), input: `${files.join("\0")}\0`, allowFailure: true, timeoutMs: HOOK_TIMEOUT_MS }
  );

  if (commit.code !== 0) {
    // Leave the index the way we found it: our paths are unstaged again, the
    // files themselves are untouched.
    if (head) await runChunked(repo, ["reset", "-q", "HEAD"], files, { allowFailure: true });
    else await runChunked(repo, ["rm", "--cached", "-r", "-q", "--ignore-unmatch"], files, { allowFailure: true });
    const output = `${commit.text}\n${commit.stderr}`;

    if (/nothing to commit|no changes added to commit|nothing added to commit/i.test(output)) {
      return nothingToPublish(files, say({ id: "urwpt771", defaultMessage: "There's nothing to publish — these files match the last published version." }));
    }
    if (commit.timedOut) {
      return failure(files, say({ id: "ee5fkftm", defaultMessage: "The site's own checks took too long, so nothing was published. Try again." }), hookFailureDetail(commit.text, commit.stderr));
    }
    return failure(
      files,
      say({ id: "cn898n68", defaultMessage: "The site's own checks stopped the publish, so nothing was published. Fix what they report, then try again." }),
      hookFailureDetail(commit.text, commit.stderr)
    );
  }
  const sha = (await repo.head()) ?? undefined;

  await host.changed(files, "publish");
  const remote = await remoteFor(repo, config);

  if (!config.push || !remote) return { ok: true, commit: sha, branch, files, pushed: false };
  const pushed = await push(repo, remote, "HEAD", branch);

  return { ok: true, commit: sha, branch, files, ...pushed };
}

async function publishPullRequest(
  host: RepoHost,
  info: RepoInfo,
  currentBranch: string,
  files: string[],
  message: string,
  identity: Identity,
  config: PublishConfig
): Promise<PublishResult> {
  const { repo } = host;
  const head = await repo.head();

  if (!head) {
    // i18n: "Sent for review" and "publish directly" are the two publishing choices (glossary: Send for review, Publish directly).
    return failure(files, say({ id: "guf1clkf", defaultMessage: "The very first version of a site can't be sent for review. Publish it directly once; after that, sending for review works." }));
  }
  const remote = await remoteFor(repo, config);

  if (!remote) return failure(files, NO_CODE_HOST);
  const base = config.branch || currentBranch;
  const tree = await treeFrom(repo, head, (index) => stagePaths(repo, host.root, files, index));
  const commit = await commitTree(repo, tree, head, identity, message);
  const branchName = await reviewBranch(repo, message, commit);

  await repo.run(["branch", branchName, commit]);

  const pushed = await push(repo, remote, `refs/heads/${branchName}`, branchName, { newBranch: true });

  if (!pushed.pushed) {
    // The changes stay in the working tree, so nothing is lost; the local
    // branch is kept so a developer can push it by hand.
    return { ok: true, commit, branch: branchName, files, ...pushed };
  }
  // The changes now live on the pull-request branch; take them out of this
  // checkout so the working tree matches the branch it is on.
  await host.restoreToHead(files);
  await host.changed(files, "publish");
  const pullRequestUrl = await openPullRequest(repo, remote, base, branchName, message);

  return { ok: true, commit, branch: branchName, files, pushed: true, ...(pullRequestUrl ? { pullRequestUrl } : {}) };
}

// i18n: "Sending for review" and "publish directly" are the two publishing choices (glossary: Send for review, Publish directly).
export const NO_CODE_HOST = say({ id: "cuf0ela1", defaultMessage: "Sending for review needs the site to be connected to a code host, and this one isn't. Publish directly instead, or ask a developer to connect it." });

/** The name of the branch a version sent for review goes on, from its message's first line and its id. */
export async function reviewBranch(repo: Git, message: string, commit: string): Promise<string> {
  const named = `${PRODUCT.slug}/${kebab(message.split("\n")[0] ?? "") || "update"}-${commit.slice(0, 7)}`;
  const valid = await repo.run(["check-ref-format", "--branch", named], { allowFailure: true, readOnly: true });

  return valid.code === 0 ? named : `${PRODUCT.slug}/update-${commit.slice(0, 7)}`;
}

/**
 * Opens a pull request from `head` into `base` on the code host, titled with
 * the message's first line: through the GitHub CLI when it can, otherwise the
 * address that starts one. Undefined when there is neither.
 */
export async function openPullRequest(repo: Git, remote: string, base: string, head: string, message: string): Promise<string | undefined> {
  const remoteUrl = await remoteAddress(repo, remote);
  const lines = message.split("\n");

  return (await createPullRequestWithGh({ remoteUrl, base, head, title: lines[0] ?? "", body: lines.slice(1).join("\n").trim() })) ?? compareUrl(remoteUrl, base, head);
}

/** The code host's page for a pull request from `head` into `base`, opening none. Undefined when the host isn't recognised. */
export async function pullRequestPage(repo: Git, remote: string, base: string, head: string): Promise<string | undefined> {
  return compareUrl(await remoteAddress(repo, remote), base, head);
}

/** The pinned address on a hosted install, whatever the site wrote into its own remote. */
async function remoteAddress(repo: Git, remote: string): Promise<string> {
  return siteRemoteFor(repo.root)?.address() ?? (await repo.remoteUrl(remote)) ?? "";
}

// ─────────────────────────────────────────────────────────────── send

const NO_REMOTE_TO_SEND = say({ id: "slx6fdyj", defaultMessage: "This site isn't connected to a code host, so there's nowhere to send its versions. They're saved on this computer." });

/**
 * Sends versions that were published here but never reached the remote (a
 * publish whose push failed, or one made while pushing was off). Only the
 * push is retried: nothing is committed and the working tree is not touched.
 * "Ahead" is measured against what this computer last knew of the remote, so
 * nothing has to be fetched to find out there is nothing to send.
 */
export async function send(host: RepoHost, config: PublishConfig): Promise<PublishResult> {
  const { repo } = host;
  const info = await host.info();

  if (!info) return failure([], NOT_A_REPO);
  const branch = await repo.currentBranch();

  if (!branch) return failure([], DETACHED);
  const remote = await remoteFor(repo, config);

  if (!remote) return failure([], NO_REMOTE_TO_SEND);
  if (config.branch && config.branch !== branch) return wrongLine(config.branch, branch);
  const head = await repo.head();

  if (!head) return { ok: true, branch, files: [], pushed: true };
  // Commits on this branch that no branch of that remote has, as this computer last saw it.
  const ahead = await repo.run(["log", "-z", "--name-only", "--no-renames", "--format=%x1e", "HEAD", "--not", `--remotes=${remote}`, "--", "."], {
    readOnly: true,
    timeoutMs: 60_000,
  });
  const commits = ahead.text.split("\x1e").slice(1);

  if (commits.length === 0) return { ok: true, commit: head, branch, files: [], pushed: true };
  const files = [
    ...new Set(
      commits
        .flatMap((record) => splitNul(record.replace(/^[\0\n]+/, "")))
        .map((name) => name.replace(/^\n/, ""))
        .filter(Boolean)
        .map((name) => sitePath(info, name))
        .filter((name): name is string => name !== null)
    ),
  ].sort();

  return { ok: true, commit: head, branch, files, ...(await push(repo, remote, "HEAD", branch)) };
}

// ─────────────────────────────────────────────────────────────── history

export async function history(host: RepoHost, limit = 50): Promise<HistoryEntry[]> {
  const { repo } = host;
  const info = await host.info();

  if (!info || !(await repo.head())) return [];
  const result = await repo.run(
    [
      "log", `-n${Math.max(1, Math.min(Math.floor(limit), 1000))}`, "-z", "--name-only", "--no-renames",
      "--format=%x1e%H%x1f%h%x1f%an%x1f%ae%x1f%aI%x1f%B%x1f", "--", ".",
    ],
    { readOnly: true, timeoutMs: 60_000 }
  );
  const entries: HistoryEntry[] = [];

  for (const record of result.text.split("\x1e")) {
    if (!record.trim()) continue;
    const fields = record.split("\x1f");

    if (fields.length < 7) continue;
    const [commit = "", shortCommit = "", author = "", email = "", date = "", body = ""] = fields;
    const names = fields.slice(6).join("\x1f");
    const viaGalley = TRAILER_LINE.test(body);
    const { publisher, message: said } = readPublisher(body);
    const message = said.replace(new RegExp(`^(?:${PRODUCT.commitTrailer}|${PRODUCT.entryTrailer}|${PRODUCT.releaseTrailer}):.*$`, "gm"), "").trim();

    entries.push({
      commit,
      shortCommit,
      message,
      ...(publisher ? { author: publisher, email: "", recordedAs: { name: author, email } } : { author, email }),
      date,
      files: splitNul(names.replace(/^[\0\n]+/, ""))
        .map((name) => name.replace(/^\n/, ""))
        .filter(Boolean)
        .map((name) => sitePath(info, name))
        .filter((name): name is string => name !== null),
      viaGalley,
    });
  }
  return entries;
}

// ─────────────────────────────────────────────────────────────── revert

export async function revert(host: RepoHost, commit: string, config: PublishConfig): Promise<PublishResult> {
  const { repo } = host;
  const info = await host.info();

  if (!info) return failure([], NOT_A_REPO);
  if (typeof commit !== "string" || !/^[0-9a-f]{4,64}$/i.test(commit)) {
    throw new GalleyError("invalid", say({ id: "g4x3om3y", defaultMessage: "That version couldn't be found." }), `bad commit id: ${String(commit)}`);
  }
  const branch = await repo.currentBranch();

  if (!branch) return failure([], DETACHED);
  if (operationInProgress(info)) return failure([], IN_PROGRESS);
  if (config.branch && config.branch !== branch) {
    return wrongLine(config.branch, branch);
  }
  const resolved = await repo.run(["rev-parse", "-q", "--verify", `${commit}^{commit}`], { allowFailure: true, readOnly: true });

  if (resolved.code !== 0) throw new GalleyError("not-found", say({ id: "wxk4worf", defaultMessage: "That version couldn't be found in the site's history." }), commit);
  const full = resolved.text.trim();
  const parents = (await repo.run(["rev-list", "--parents", "-n", "1", full], { readOnly: true })).text.trim().split(" ");

  if (parents.length > 2) {
    return failure([], say({ id: "t6k328r6", defaultMessage: "That version combined two lines of work, so it can't be undone automatically. Ask a developer to undo it." }));
  }
  const touched = splitNul(
    (await repo.run(["diff-tree", "--root", "--no-commit-id", "--name-only", "-r", "-z", "--no-renames", full], { readOnly: true })).text
  )
    .map((p) => sitePath(info, p))
    .filter((p): p is string => p !== null);

  // Undoing a version that changed the settings file changes it again.
  if (touched.some(isSiteSettingsPath)) requireSiteSettings();
  const statuses = await host.statuses();
  const overlapping = touched.filter((p) => statuses.has(p));
  // An undo is a publish of its own. Made on top of an older copy it is a version the code host refuses, and this
  // copy and the repository have then gone separate ways, which takes a developer to bring together. So it looks
  // first, as a publish does, and pauses while nothing is committed and "Get the latest" still works.
  const sendTo = config.push ? await remoteFor(repo, config) : null;
  const waiting = sendTo ? (await behindRemote(repo, sendTo, branch)) > 0 : false;

  const held = overlapping.length > 0 ? await heldForWords(host) : NOTHING_HELD;
  const holding = overlapping.filter((p) => held.has(p));

  if (holding.length > 0) return failure(overlapping, heldInTheWay("undo", holding, held));
  if (overlapping.length > 0) {
    const files = fileList(overlapping);
    // Publishing those changes is a way on only while nothing newer waits: when it does, publishing is paused.
    // i18n: {files} is up to three file names, comma-separated. Proof is the screen of changes waiting to be published (glossary).
    const discardFirst = say({ id: "hh4s0s1c", defaultMessage: "Some files this would undo have unpublished changes ({files}). Discard those changes first (Proof shows them, so what you wrote can be copied first), get the latest versions, then try again." }, { files });
    // i18n: {files} is up to three file names, comma-separated.
    const publishOrDiscard = say({ id: "bd84018x", defaultMessage: "Some files this would undo have unpublished changes ({files}). Publish or discard those changes first, then try again." }, { files });

    return failure(overlapping, waiting ? discardFirst : publishOrDiscard);
  }
  const staged = await repo.run(["diff", "--cached", "--quiet"], { allowFailure: true, readOnly: true });

  if (staged.code !== 0) return failure([], PREPARED_OUTSIDE);
  if (waiting) return { ...failure(touched, UNDO_BEHIND), behind: true };
  const subject = (await repo.run(["log", "-1", "--format=%s", full], { readOnly: true })).text.trim();
  const applied = await repo.run(["revert", "--no-commit", full], { allowFailure: true });

  if (applied.code !== 0) {
    await repo.run(["revert", "--abort"], { allowFailure: true });
    return failure(
      touched,
      say({ id: "d11b9dwr", defaultMessage: "That version can't be undone automatically, because later changes edited the same lines. Nothing was changed. Edit the content back by hand instead." }),
      // git quotes the version's subject, which anyone who published could have written: no key rides along.
      hookFailureDetail("", applied.stderr)
    );
  }
  const identity = await host.identity();
  const message = withTrailer(`Undo “${subject}”\n\nThis reverts commit ${full}.`, identity);
  const committed = await repo.run(["commit", "--cleanup=whitespace", "-m", message, authorArg(identity)], {
    config: identityConfig(identity),
    allowFailure: true,
    timeoutMs: HOOK_TIMEOUT_MS,
  });

  if (committed.code !== 0) {
    await repo.run(["revert", "--abort"], { allowFailure: true });
    return failure(
      touched,
      say({ id: "xs7aburu", defaultMessage: "The site's own checks stopped the undo, so nothing was changed. Fix what they report, then try again." }),
      hookFailureDetail(committed.text, committed.stderr)
    );
  }
  const sha = (await repo.head()) ?? undefined;

  await host.changed(touched, "publish");
  if (!sendTo) return { ok: true, commit: sha, branch, files: touched, pushed: false };
  return { ok: true, commit: sha, branch, files: touched, ...(await push(repo, sendTo, "HEAD", branch)) };
}

// ─────────────────────────────────────────────────────────────── status, looking & bringing in

async function upstreamOf(repo: Git): Promise<{ remote: string; ref: string } | null> {
  const result = await repo.run(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"], {
    allowFailure: true,
    readOnly: true,
  });

  if (result.code !== 0) return null;
  const ref = result.text.trim();
  const branch = await repo.currentBranch();
  const remote = branch
    ? (await repo.run(["config", "--get", `branch.${branch}.remote`], { allowFailure: true, readOnly: true })).text.trim()
    : "";

  return ref ? { remote: remote || ref.split("/")[0] || "", ref } : null;
}

/**
 * Where this copy's versions come from: the code host's branch it follows
 * (its upstream, else the same name on the remote pull would use) and the
 * ref here that remembers what was last seen of it. Null when there is no
 * branch or nothing to follow.
 */
interface Source {
  remote: string;
  branch: string;
  ref: string;
}

async function sourceOf(repo: Git, branch: string | null): Promise<Source | null> {
  if (!branch) return null;
  const read = async (key: string) => (await repo.run(["config", "--get", key], { allowFailure: true, readOnly: true })).text.trim();
  const [remote, merge] = await Promise.all([read(`branch.${branch}.remote`), read(`branch.${branch}.merge`)]);

  if (remote && remote !== "." && merge.startsWith("refs/heads/")) {
    const name = merge.slice("refs/heads/".length);

    return { remote, branch: name, ref: `refs/remotes/${remote}/${name}` };
  }
  const remotes = await repo.remotes();
  const fallback = remotes.includes("origin") ? "origin" : remotes[0];

  return fallback ? { remote: fallback, branch, ref: `refs/remotes/${fallback}/${branch}` } : null;
}

/** What `ahead` and `behind` count against: the upstream, else what was last seen of the source, when anything was. */
async function compareRef(repo: Git, branch: string | null, upstream: { ref: string } | null): Promise<string | null> {
  if (upstream) return "@{upstream}";
  const source = await sourceOf(repo, branch);

  if (!source) return null;
  const known = await repo.run(["rev-parse", "-q", "--verify", `${source.ref}^{commit}`], { allowFailure: true, readOnly: true });

  return known.code === 0 ? source.ref : null;
}

export const SEPARATE_WAYS = say({
  id: "gwuvozb7",
  defaultMessage:
    "This copy and the repository have gone separate ways: each has published versions the other doesn't, so newer versions can't come in by themselves. Your edits are safe. Someone who knows the repository needs to bring the two together.",
});

/** Up to three file names, for a sentence. */
export function fileList(paths: string[]): string {
  const names = paths.slice(0, 3).map((p) => p.slice(p.lastIndexOf("/") + 1));

  return `${names.join(", ")}${paths.length > 3 ? ", …" : ""}`;
}

/**
 * Plain words for unpublished changes to files the newer versions change too.
 * Publishing isn't offered as a way on: it is paused while newer versions wait.
 */
function changesInTheWay(paths: string[]): Said {
  // i18n: {files} is up to three file names, comma-separated. Proof is the screen of changes waiting to be published (glossary).
  return say(
    {
      id: "u6lrc0em",
      defaultMessage:
        "{count, plural, =1 {The newer versions change {files}, which has unpublished changes here. Discard the change to that file (Proof shows it, so what you wrote can be copied first), then the newer versions can come in.} other {The newer versions change # files that have unpublished changes here ({files}). Discard the changes to those files (Proof shows them, so what you wrote can be copied first), then the newer versions can come in.}}",
    },
    { count: paths.length, files: fileList(paths) }
  );
}

/** Of the `pending` files (unpublished changes here, or a version's own), the ones the versions at `compare` change too (site-relative, sorted). */
export async function changedThereToo(repo: Git, info: RepoInfo, compare: string, pending: { has(path: string): boolean }): Promise<string[]> {
  const changed = await repo.run(["diff", "--name-only", "-z", "--no-renames", "HEAD", compare], { allowFailure: true, readOnly: true });

  return splitNul(changed.text)
    .map((p) => sitePath(info, p))
    .filter((p): p is string => p !== null && pending.has(p))
    .sort();
}

/**
 * Why newer versions can't simply move this copy forward, or undefined when
 * they can: published versions here the code host lacks, or unpublished
 * changes to files they change too (git would refuse to overwrite them).
 */
async function inTheWayOf(host: RepoHost, info: RepoInfo, compare: string, ahead: number, pending: Map<string, PendingStatus>): Promise<GitStatus["inTheWay"]> {
  if (ahead > 0) return { kind: "separate-ways", message: speak(SEPARATE_WAYS), paths: [] };
  const blocked = await changedThereToo(host.repo, info, compare, pending);

  return blocked.length > 0 ? { kind: "changes", message: speak(await blockedBy(host, blocked)), paths: blocked } : undefined;
}

/** Why newer versions can't come in over these changed files. A held one can't be discarded, so the words point to its release instead. */
async function blockedBy(host: RepoHost, paths: string[]): Promise<Said> {
  const held = await heldForWords(host);
  const holding = paths.filter((p) => held.has(p));

  return holding.length > 0 ? heldInTheWay("latest", holding, held) : changesInTheWay(paths);
}

export async function gitStatus(host: RepoHost): Promise<GitStatus> {
  const { repo } = host;
  const info = await host.info();

  if (!info) return { branch: "", detached: false, hasRemote: false, ahead: 0, behind: 0, clean: true };
  const [branch, head, remotes, upstream, statuses] = await Promise.all([
    repo.currentBranch(),
    repo.head(),
    repo.remotes(),
    upstreamOf(repo),
    host.statuses(),
  ]);
  const remote = upstream?.remote || (remotes.includes("origin") ? "origin" : remotes[0]);
  const remoteUrl = remote ? await repo.remoteUrl(remote) : null;
  const compare = head ? await compareRef(repo, branch, upstream) : null;
  let ahead = 0;
  let behind = 0;
  let inTheWay: GitStatus["inTheWay"];

  if (compare && head) {
    const counts = await repo.run(["rev-list", "--left-right", "--count", `HEAD...${compare}`], {
      allowFailure: true,
      readOnly: true,
    });
    const [a, b] = counts.text.trim().split(/\s+/);

    ahead = Number(a) || 0;
    behind = Number(b) || 0;
    if (behind > 0) inTheWay = await inTheWayOf(host, info, compare, ahead, statuses);
  }
  let lastCommit: GitStatus["lastCommit"];

  if (head) {
    const log = await repo.run(["log", "-1", "--format=%H%x1f%s%x1f%aI%x1f%an%x1f%B"], { readOnly: true });
    const [commit = "", message = "", date = "", author = "", body = ""] = log.text.trim().split("\x1f");

    lastCommit = { commit, message, date, author: readPublisher(body).publisher ?? author };
  }
  return {
    branch: branch ?? (head ? "HEAD" : ""),
    detached: branch === null,
    hasRemote: remotes.length > 0,
    ...(remote ? { remote } : {}),
    ...(remoteUrl ? { remoteUrl: redactRemoteUrl(remoteUrl) } : {}),
    ahead,
    behind,
    clean: statuses.size === 0,
    ...(lastCommit ? { lastCommit } : {}),
    author: await authorOf(host),
    ...(inTheWay ? { inTheWay } : {}),
  };
}

/** The author the next publish will record, with where it comes from (for the Publish dialog's small print). */
async function authorOf(host: RepoHost): Promise<NonNullable<GitStatus["author"]>> {
  const identity = await host.identity();

  return { name: identity.name, email: identity.email, from: identity.from ?? "default", ...(identity.person ? { person: identity.person.name } : {}) };
}

/** git refused to move the copy forward rather than overwrite something or rewrite anything: a state of the files, not a failure. */
const REFUSED_FOR_FILES = /would be overwritten|untracked working tree files would be/i;
const REFUSED_FOR_HISTORY = /Not possible to fast-forward|diverg|refusing to merge unrelated/i;

/** Why the code host couldn't be asked, said about looking and bringing in: nothing here is being sent anywhere. */
function classifyReachError(stderr: string, timedOut: boolean): Said {
  if (timedOut) return say({ id: "cxtg0yx0", defaultMessage: "Couldn't reach the code host in time. Check your connection and try again." });
  if (
    /Authentication failed|could not read Username|could not read Password|terminal prompts disabled|Permission denied|access denied|denied to|returned error: 40[13]|HTTP 40[13]|Invalid username or password|publickey/i.test(
      stderr
    )
  ) {
    return say({ id: "nv3ngd85", defaultMessage: "The code host didn't accept this copy's sign-in, so it couldn't be asked for newer versions. Check the site's connection settings." });
  }
  if (
    /Could not resolve host|unable to access|Connection refused|Connection timed out|Operation timed out|Network is unreachable|Could not read from remote repository|Connection reset|SSL|TLS/i.test(
      stderr
    )
  ) {
    return say({ id: "m15x1m6f", defaultMessage: "Couldn't reach the code host. Check your connection and try again." });
  }
  if (/does not appear to be a git repository|repository not found|not found/i.test(stderr)) {
    return say({ id: "f1ccbs13", defaultMessage: "The site's code host address doesn't point at a repository this copy can read. Check the site's connection settings." });
  }
  return say({ id: "ygy6m3su", defaultMessage: "The code host couldn't be asked for newer versions. Try again in a moment." });
}

const NOT_COMBINABLE = say({
  id: "o0uorqyc",
  defaultMessage:
    "This copy has versions that aren't on the code host yet, and the code host has newer ones, so they can't be combined automatically. Ask a developer to combine them.",
});

/** Why fetched versions couldn't be brought into the files. That step is local: the code host has no part in it. Exported for its tests. */
export function classifyPullError(stderr: string, timedOut: boolean): Said {
  if (timedOut) {
    return say({
      id: "dgqpbqgs",
      defaultMessage:
        "Bringing the newer versions in took too long and was stopped before it finished, so some files may be newer than others. Someone who knows the repository needs to look before anything is published.",
    });
  }
  if (REFUSED_FOR_FILES.test(stderr)) {
    // i18n: Proof is the screen of changes waiting to be published (glossary).
    return say({ id: "wrf0b4xa", defaultMessage: "Some files you've changed here were also changed in the latest version. Discard your changes to those files (Proof shows them, so what you wrote can be copied first), then try again." });
  }
  if (REFUSED_FOR_HISTORY.test(stderr)) return NOT_COMBINABLE;
  return say({ id: "ocp2nvrr", defaultMessage: "The newer versions couldn't be brought in. The technical details say why." });
}

/** Why a look at the code host didn't work. Exported for its tests. */
export function classifyLookError(stderr: string, timedOut: boolean): Said {
  if (/couldn't find remote ref|no such ref/i.test(stderr)) return say({ id: "gwmha7ya", defaultMessage: "The repository doesn't have the versions this copy follows yet, so there's nothing newer to look for." });
  return classifyReachError(stderr, timedOut);
}

/** One look at the code host: null when there is nothing to look at (no repository, no remote, no branch). */
export type Look = { ok: true } | { ok: false; problem: Said; detail: string };

/**
 * Asks the code host what is new: fetches the followed branch into the ref
 * that remembers it. Changes no file, the index or HEAD, so it needs no turn
 * among the saves (the workspace runs it outside its save lock). Never throws
 * for the code host's reasons: a failed look says why.
 */
export async function look(host: RepoHost): Promise<Look | null> {
  const { repo } = host;

  if (!(await host.info())) return null;
  const source = await sourceOf(repo, await repo.currentBranch());

  if (!source) return null;
  if (!isSafeGitRef(source.remote) || !isSafeGitRef(source.branch)) {
    throw new GalleyError("invalid", say({ id: "nefk8msy", defaultMessage: "That remote or branch name isn't valid for git." }));
  }
  const fetched = await fetchInto(repo, source.remote, source.branch, source.ref);

  if (fetched.ok) return { ok: true };
  return { ok: false, problem: fetched.problem ? english(fetched.problem) : classifyLookError(fetched.stderr, fetched.timedOut), detail: redactRemoteUrl(fetched.stderr.trim()) };
}

/** What the workspace does around files changing: before the copy moves forward, and after (with the files that changed, none when it didn't). */
export interface AroundBringIn {
  before(): Promise<void>;
  after(paths: string[]): Promise<void>;
}

/** What bringing versions in did. */
export interface BringIn {
  brought: number;
  paths: string[];
}

type Forward = ({ ok: true } & BringIn) | { ok: false; stderr: string; timedOut: boolean };

/**
 * Moves this copy forward to `target`, never sideways: `merge --ff-only`
 * refuses rather than overwrite an unpublished change or rewrite anything.
 * Tells the workspace's listeners which files changed. `around` runs on
 * either side of the only moment files can change, and its `after` runs
 * whatever happens.
 */
async function fastForward(host: RepoHost, info: RepoInfo, target: string, around?: AroundBringIn): Promise<Forward> {
  const { repo } = host;
  const before = await repo.head();
  let outcome: Forward = { ok: false, stderr: "", timedOut: false };

  try {
    // Inside the try: when stopping the preview throws, `after` still runs and starts it again.
    await around?.before();
    const merged = await repo.run(["merge", "--ff-only", "--no-edit", "--no-autostash", "--quiet", target], { config: NO_HOOKS, allowFailure: true, timeoutMs: BRING_IN_TIMEOUT_MS });

    if (merged.code !== 0) {
      outcome = { ok: false, stderr: merged.stderr, timedOut: merged.timedOut };
      return outcome;
    }
    const after = await repo.head();

    if (!after || after === before) {
      outcome = { ok: true, brought: 0, paths: [] };
      return outcome;
    }
    const names = before
      ? (await repo.run(["diff", "--name-only", "-z", "--no-renames", before, after], { readOnly: true })).text
      : (await repo.run(["ls-tree", "--full-tree", "-r", "-z", "--name-only", after], { readOnly: true })).text;
    const counted = await repo.run(["rev-list", "--count", before ? `${before}..${after}` : after], { allowFailure: true, readOnly: true });
    const paths = splitNul(names)
      .map((p) => sitePath(info, p))
      .filter((p): p is string => p !== null);

    outcome = { ok: true, brought: Number(counted.text.trim()) || 1, paths };
    await host.changed(paths, "external");
    return outcome;
  } finally {
    await around?.after(outcome.ok ? outcome.paths : []);
  }
}

/**
 * What there is to bring in from, or why there is nothing, in the words Get
 * latest says. Asks the code host nothing, so it is checked before the look.
 */
export async function bringInSource(host: RepoHost): Promise<{ info: RepoInfo; branch: string }> {
  const { repo } = host;
  const info = await host.info();

  if (!info) throw new GalleyError("invalid", say({ id: "gvteebfe", defaultMessage: "This folder isn't set up to keep versions, so there are no newer ones to get." }));
  const branch = await repo.currentBranch();

  if (!branch) throw new GalleyError("invalid", DETACHED_BRING_IN);
  if (operationInProgress(info)) throw new GalleyError("busy", IN_PROGRESS);
  if ((await repo.remotes()).length === 0) throw new GalleyError("invalid", say({ id: "gg1j8frn", defaultMessage: "This site isn't connected to a code host, so there are no newer versions to get." }));
  return { info, branch };
}

/** Whether a hosted editor's own round has anything to do here at all: a repository, on a branch, with nothing left half-done. */
export async function canKeepUp(host: RepoHost): Promise<boolean> {
  const info = await host.info();

  return info !== null && (await host.repo.currentBranch()) !== null && !operationInProgress(info);
}

/**
 * Get latest, after the look (`looked`, made by the caller outside the save
 * lock): move forward to what the code host has. Throws, in plain words,
 * when it can't (offline, files in the way, separate ways). `around` runs
 * only when there is something to bring in.
 */
export async function pull(host: RepoHost, looked: Look | null, options: { around?: AroundBringIn } = {}): Promise<BringIn & { status: GitStatus }> {
  const { repo } = host;
  const { info, branch } = await bringInSource(host);

  // The code host couldn't be asked: somebody else's server, not a failure of this one.
  if (looked && !looked.ok) throw new GalleyError("git", looked.problem, looked.detail, 502);
  const target = await compareRef(repo, branch, await upstreamOf(repo));
  const behind = target && (await repo.head())
    ? Number((await repo.run(["rev-list", "--count", `HEAD..${target}`], { allowFailure: true, readOnly: true })).text.trim()) || 0
    : target ? 1 : 0;

  if (!target || behind === 0) return { brought: 0, paths: [], status: await gitStatus(host) };
  const ahead = await gitStatus(host);

  // Refused before anything (the preview included) is touched, when it's already clear git would refuse.
  // A refusal is the state of the files, not a failure of the app: it answers as a conflict.
  if (ahead.inTheWay?.kind === "separate-ways") throw new GalleyError("conflict", NOT_COMBINABLE);
  if (ahead.inTheWay) throw new GalleyError("conflict", await blockedBy(host, ahead.inTheWay.paths), ahead.inTheWay.paths.join("\n"));
  const moved = await fastForward(host, info, target, options.around);

  if (!moved.ok) {
    const refused = !moved.timedOut && (REFUSED_FOR_FILES.test(moved.stderr) || REFUSED_FOR_HISTORY.test(moved.stderr));

    throw new GalleyError(refused ? "conflict" : "git", classifyPullError(moved.stderr, moved.timedOut), redactRemoteUrl(moved.stderr.trim()));
  }
  return { brought: moved.brought, paths: moved.paths, status: await gitStatus(host) };
}

/**
 * A hosted editor's own round, after a look that worked (made by the caller
 * outside the save lock): bring newer versions in only when nothing is in
 * the way. Never throws for git's reasons — what stopped it is in the status
 * (`inTheWay`), and the next round tries again.
 */
export async function catchUp(host: RepoHost, options: { around?: AroundBringIn } = {}): Promise<BringIn & { status: GitStatus }> {
  const { repo } = host;
  const info = await host.info();
  const branch = info ? await repo.currentBranch() : null;
  const status = await gitStatus(host);

  if (!info || !branch || operationInProgress(info)) return { brought: 0, paths: [], status };
  const target = await compareRef(repo, branch, await upstreamOf(repo));

  if (!target || status.behind === 0 || status.inTheWay) return { brought: 0, paths: [], status };
  const moved = await fastForward(host, info, target, options.around);

  if (moved.ok) return { brought: moved.brought, paths: moved.paths, status: await gitStatus(host) };
  // Refused all the same (a file that changed in between): said like the ones seen ahead, and left for the next round.
  const after = await gitStatus(host);
  const separate = REFUSED_FOR_HISTORY.test(moved.stderr);

  return {
    brought: 0,
    paths: [],
    status: { ...after, inTheWay: after.inTheWay ?? { kind: separate ? "separate-ways" : "changes", message: speak(separate ? SEPARATE_WAYS : classifyPullError(moved.stderr, moved.timedOut)), paths: [] } },
  };
}
