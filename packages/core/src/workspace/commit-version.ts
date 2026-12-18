/**
 * Putting an approved version live: given bytes for given paths become the
 * next version on the site's branch, and the working copy is never written,
 * so edits made after the approval stay pending, even one that brought a file
 * back to the published version. A site that sends its changes for review
 * gets the version on a branch of its own, with a pull request
 * (`proposeVersion`).
 *
 * `prepareVersion` builds the version and moves no ref. `landVersion` sends
 * it to the code host first, then moves the branch only if it is still where
 * the version was built, then points the real index at the version for those
 * paths alone. A push that fails moves nothing. Each file names the published
 * file it was made against (`base`): a path published again since then is
 * refused, never overwritten, and a path that already has the version's file
 * is left as it is. So running the same version again converges: once its
 * bytes are live the build changes nothing, a version the code host already
 * took from a run that stopped is landed here as it is, and landing finishes
 * whatever else a run left (the push, the branch, the index).
 */
import { existsSync } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PRODUCT } from "../brand";
import { GalleyError } from "../errors";
import { speak } from "../messages/language";
import { say, type Said } from "../messages/said";
import type { PublishConfig, PublishResult } from "../types";
import { git, INDEX_LOCKED, splitNul, type Git, type RepoInfo } from "./git";
import { normalizeRepoPath } from "./paths";
import {
  BEHIND,
  behindRemote,
  behindWithChangesInTheWay,
  changedThereToo,
  commitTree,
  DETACHED,
  fileList,
  IN_PROGRESS,
  neverPublish,
  NO_CODE_HOST,
  NO_HOOKS,
  NOT_A_REPO,
  openPullRequest,
  operationInProgress,
  pullRequestPage,
  PREPARED_OUTSIDE,
  push,
  remoteFor,
  reviewBranch,
  runChunked,
  SEPARATE_WAYS,
  treeFrom,
  withTrailer,
  WRONG_LINE,
  wrongLineDetail,
  plainNote,
  type Identity,
  type Recorded,
  type RepoHost,
  type TemporaryIndex,
} from "./publish";

/**
 * One file of a version. `path` is site-relative; `bytes` are the file as it
 * would be on disk. `base` is the file id the path had in the published
 * version when the version was made (lowercase hex, as git writes it), null
 * when the path wasn't there: a path published again since then is never
 * overwritten.
 */
export type VersionFile = { path: string; base: string | null; bytes: Uint8Array } | { path: string; base: string | null; deleted: true };

export interface CommitVersionInput {
  files: VersionFile[];
  /** Recorded as both author and committer. `person`, when someone else, is named in the publisher trailer, as Publish does. */
  author: Recorded;
  message: string;
  /** The entry the version is of (site-relative), recorded in a trailer. */
  entry?: string;
  /** The entries that go live with it, a group of posts, each recorded in a trailer of its own after `entry`'s. */
  together?: string[];
  /** The scheduled release the version is of (its id), recorded in a trailer: run again, it finds the review branch it sent. */
  release?: string;
}

/**
 * A version as the workspace takes it: `author` is the person putting it
 * live, recorded as Publish records them (under the site's own author for
 * everyone when one is set, workspace/author.ts).
 */
export type VersionRequest = Omit<CommitVersionInput, "author"> & { author: Identity };

/**
 * Put live: `unchanged` when every path already had the version's bytes;
 * `pushed` when the code host has it (false when the site has no remote or
 * pushing is off). `index` is "stale" when this copy couldn't take the
 * version (its index, or its branch after the code host took it): running
 * the same version again finishes it. `detail` says why.
 *
 * On a site that sends for review, `sentForReview`: the version went to
 * the code host on a branch of its own (`branch`), with a pull request
 * (`pullRequestUrl`, when there is an address for it), and nothing moved
 * here.
 *
 * Not put live, nothing changed: "behind" when the code host has versions
 * this copy lacks (said as separate ways when this copy has some the code
 * host lacks too); "moved" when the branch moved while publishing, or when
 * files of the version were published again after it was made (`inTheWay`
 * names them); "refused" for a version that can't be published as given;
 * "unsent" when the push failed, in the push's own words.
 */
export type CommitVersionResult =
  | { ok: true; commit: string; branch: string; files: string[]; unchanged: boolean; index: "set" | "stale"; pushed: boolean; detail?: string; sentForReview?: true; pullRequestUrl?: string }
  | { ok: false; reason: "behind" | "moved" | "refused" | "unsent"; sentence: string; detail?: string; inTheWay?: string[] };

type Refusal = Extract<CommitVersionResult, { ok: false }>;

/**
 * A version built on `parent` and not yet live here. `commit` is `parent`
 * when the version changes nothing, and the code host's tip when a run that
 * stopped had already sent it there.
 */
export interface PreparedVersion {
  ok: true;
  branch: string;
  parent: string;
  commit: string;
  /** Site-relative, sorted. */
  files: string[];
  /** The scheduled release the version is of, as its trailer names it. */
  release?: string;
  /** The entry the version is of, as its trailer names it. */
  entry?: string;
  /** The entries that go with it, a group of posts, as their trailers name them. */
  together?: string[];
}

/** A version file placed in the repository: `top` is its path from the top level; `bytes` null for a deletion. */
interface Placed {
  path: string;
  top: string;
  bytes: Uint8Array | null;
  base: string | null;
}

/** What a tree has at one path. */
interface Entry {
  mode: string;
  id: string;
}

const NEVER_PUBLISHED = say({ id: "dnxysh4u", defaultMessage: "This site has never been published, so this version can't go live on its own yet. Publish the site once, then try again." });
const CANT_PUBLISH = say({ id: "twxrg55k", defaultMessage: "This version couldn't be published, so nothing was changed. The technical details say why." });
// i18n: Version history is the app's name for the site's saved versions (glossary).
const MOVED = say({ id: "rbwmfc41", defaultMessage: "The site's version history changed while this version was being published, so nothing was published. Try again." });
// i18n: The code host is where the site's published versions are kept, such as GitHub. Said when sending a version there failed before anything changed on this computer.
const NOT_SENT = say({ id: "w6sqbk0d", defaultMessage: "This version didn't reach the code host, so nothing was published. The technical details say why." });

function publishedAgain(paths: string[]): Said {
  // i18n: {files} is up to three file names, comma-separated.
  return say(
    {
      id: "l0dozhhy",
      defaultMessage:
        "{count, plural, =1 {{files} was published again after this version was made. Publishing this version would undo that, so nothing was published.} other {# files were published again after this version was made ({files}). Publishing this version would undo that, so nothing was published.}}",
    },
    { count: paths.length, files: fileList(paths) }
  );
}

const CONTROL = /[\x00-\x1f\x7f]/;
const FILE_MODES = new Set(["100644", "100755"]);
const LOWER_HEX = /^[0-9a-f]+$/;

function refusal(reason: Refusal["reason"], said: Said, detail?: string): Refusal {
  return { ok: false, reason, sentence: speak(said), ...(detail ? { detail } : {}) };
}

/** The version's files placed under the repository's top level, or why they can't be. `idLength` is the repository's file id length. */
function place(files: VersionFile[], prefix: string, idLength: number): Placed[] | string {
  if (files.length === 0) return "the version has no files";
  const placed: Placed[] = [];
  // Keyed without case: the scratch folder is often on a disk that ignores it, where two such paths are one file.
  const seen = new Map<string, string>();

  for (const file of files) {
    let path: string;

    try {
      path = normalizeRepoPath(file.path);
    } catch {
      return `not a path inside the site: ${JSON.stringify(file.path)}`;
    }
    if (!path) return `not a path inside the site: ${JSON.stringify(file.path)}`;
    if (neverPublish(path)) return `never published: ${path}`;
    const before = seen.get(path.toLowerCase());

    if (before !== undefined) return before === path ? `named twice: ${path}` : `named twice in different case: ${before}, ${path}`;
    if (file.base !== null && (typeof file.base !== "string" || file.base.length !== idLength || !LOWER_HEX.test(file.base))) {
      return `not a file id of this repository: ${JSON.stringify(file.base)} as the base of ${path}`;
    }
    seen.set(path.toLowerCase(), path);
    placed.push({ path, top: `${prefix}${path}`, bytes: "deleted" in file ? null : file.bytes, base: file.base });
  }
  return placed.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** The trailer line naming the scheduled release `id`. */
function releaseLine(id: string): string {
  return `${PRODUCT.releaseTrailer}: ${id}`;
}

/** The entry for its trailer: a path inside the site with nothing in it that could start another trailer. */
function cleanEntry(entry: string): string | null {
  if (CONTROL.test(entry)) return null;
  try {
    return normalizeRepoPath(entry) || null;
  } catch {
    return null;
  }
}

/** What `treeish` has at exactly these top-level paths (mode "040000" for a folder). */
async function entriesAt(repo: Git, treeish: string, tops: string[]): Promise<Map<string, Entry>> {
  const entries = new Map<string, Entry>();

  for (const listed of await runChunked(repo, ["ls-tree", "-z", "--full-tree", treeish], tops)) {
    for (const line of splitNul(listed.text)) {
      const tab = line.indexOf("\t");
      const [mode = "", , id = ""] = line.slice(0, tab).split(" ");

      entries.set(line.slice(tab + 1), { mode, id });
    }
  }
  return entries;
}

/**
 * Stages the version's bytes the way `git add` stages files from disk: they
 * are written into a scratch folder laid out like the repository's top level
 * and added from there into the temporary index, so the repository's clean
 * filters and line-ending rules apply (from the index's .gitattributes, as
 * the scratch folder has only the version's own files). Ignore rules don't:
 * every path is named, and `neverPublish` says what is never committed.
 */
async function stageBytes(info: RepoInfo, files: Placed[], head: Map<string, Entry>, index: TemporaryIndex): Promise<void> {
  const scratch = await mkdtemp(join(tmpdir(), `${PRODUCT.slug}-version-`));

  try {
    for (const file of files) {
      if (file.bytes === null) continue;
      const at = join(scratch, ...file.top.split("/"));

      await mkdir(dirname(at), { recursive: true });
      await writeFile(at, file.bytes);
      if (head.get(file.top)?.mode === "100755") await chmod(at, 0o755);
    }
    await runChunked(git(scratch), ["--git-dir", info.gitDir, "--work-tree", scratch, "add", "-A", "-f"], files.map((file) => file.top), index);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/**
 * Why a deletion can't be made as named where git takes names without letter
 * case (core.ignorecase): `parent` has the path in other case, which an exact
 * lookup misses, so the deletion would report success and delete nothing.
 */
async function caseVariant(repo: Git, info: RepoInfo, parent: string, deletions: Placed[]): Promise<string | null> {
  if (deletions.length === 0) return null;
  const ignoresCase = await repo.run(["config", "--type=bool", "--get", "core.ignorecase"], { allowFailure: true, readOnly: true });

  if (ignoresCase.text.trim() !== "true") return null;
  const listed = await repo.run(["ls-tree", "-r", "-t", "-z", "--name-only", "--full-tree", parent, ...(info.prefix ? ["--", info.prefix] : [])], { readOnly: true });
  const byCase = new Map(splitNul(listed.text).map((top) => [top.toLowerCase(), top]));

  for (const file of deletions) {
    const named = byCase.get(file.top.toLowerCase());

    if (named !== undefined) return `${file.path} is ${named.slice(info.prefix.length)} in the published version, in other letter case`;
  }
  return null;
}

/**
 * Changes staged by hand that setting the version's index entries would drop,
 * said for "Technical details": a version path the real index holds as a
 * folder, or a folder of a version file that it holds as a file. A file the
 * published version has there too isn't staged by hand: building refuses
 * that version itself.
 */
async function stagedInTheWay(repo: Git, info: RepoInfo, parent: string, files: Placed[]): Promise<string | null> {
  const folders = new Map<string, string>();

  for (const file of files) {
    if (file.bytes === null) continue;
    const parts = file.path.split("/");

    for (let end = 1; end < parts.length; end += 1) folders.set(parts.slice(0, end).join("/"), file.path);
  }
  const published = await entriesAt(repo, parent, [...folders.keys()].map((folder) => `${info.prefix}${folder}`));

  for (const listed of await runChunked(repo, ["ls-files", "-z"], [...files.map((file) => file.path), ...folders.keys()])) {
    for (const name of splitNul(listed.text)) {
      const file = files.find((candidate) => name.startsWith(`${candidate.path}/`));

      if (file) return `${file.path} is a folder in the index, with ${name} staged in it`;
      const under = folders.get(name);

      if (under !== undefined && !FILE_MODES.has(published.get(`${info.prefix}${name}`)?.mode ?? "")) return `${name} is a file in the index, where the version has ${under}`;
    }
  }
  return null;
}

/** The file id `commit` has at each of these site-relative paths: null where it has none, and everywhere when there is no commit. */
export async function idsAt(repo: Git, commit: string | null, paths: string[]): Promise<Map<string, string | null>> {
  const info = await repo.info();
  const ids = new Map<string, string | null>(paths.map((path) => [path, null]));

  if (!info || !commit || paths.length === 0) return ids;
  const entries = await entriesAt(repo, commit, paths.map((path) => `${info.prefix}${path}`));

  for (const path of paths) ids.set(path, entries.get(`${info.prefix}${path}`)?.id ?? null);
  return ids;
}

/** The file id `HEAD` has at each of these site-relative paths, null where it has none. */
export async function headIds(repo: Git, paths: string[]): Promise<Map<string, string | null>> {
  return idsAt(repo, await repo.head(), paths);
}

/**
 * The file id each working file under `root` would have once added, through
 * the site's clean filters and line-ending rules: null where there is no
 * file. A path that is a folder or a link has no id here at all.
 */
export async function workingIds(repo: Git, root: string, paths: string[]): Promise<Map<string, string | null>> {
  const ids = new Map<string, string | null>();
  const files: string[] = [];

  for (const path of paths) {
    const kind = await lstat(join(root, ...path.split("/"))).catch(() => null);

    if (!kind) ids.set(path, null);
    else if (kind.isFile()) files.push(path);
  }
  for (let start = 0; start < files.length; start += 200) {
    const chunk = files.slice(start, start + 200);
    // Absolute: git reads these from the top level, not from where it runs.
    const hashed = await repo.run(["hash-object", "--stdin-paths"], { input: chunk.map((path) => `${join(root, ...path.split("/"))}\n`).join(""), readOnly: true });
    const lines = hashed.text.trim().split("\n");

    chunk.forEach((path, at) => ids.set(path, lines[at] ?? null));
  }
  return ids;
}

/** The file id these bytes would have at `path` (site-relative), through the site's clean filters and line-ending rules. */
export async function bytesId(repo: Git, path: string, bytes: Uint8Array): Promise<string> {
  return (await repo.run(["hash-object", "--stdin", `--path=${path}`], { input: bytes, readOnly: true })).text.trim();
}

/** Why building failed, for "Technical details"; null for a failure that isn't the version's or git's, which is thrown on. */
function buildProblem(error: unknown): string | null {
  if (error instanceof GalleyError) return error.detail ?? error.message;
  if (error instanceof Error && "code" in error) return error.message;
  return null;
}

/**
 * Builds the version on the branch's current tip and moves no ref. On a site
 * that sends for review, as Send for review does, from whichever branch is
 * checked out, and whether or not the code host has newer versions: a review
 * branch is often behind once others are merged.
 */
export async function prepareVersion(host: RepoHost, config: PublishConfig, input: CommitVersionInput): Promise<PreparedVersion | Refusal> {
  const { repo } = host;
  const review = config.mode === "pull-request";
  const info = await host.info();

  if (!info) return refusal("refused", NOT_A_REPO);
  const branch = await repo.currentBranch();

  if (!branch) return refusal("refused", DETACHED);
  if (operationInProgress(info)) return refusal("refused", IN_PROGRESS);
  if (review && !(await remoteFor(repo, config))) return refusal("refused", NO_CODE_HOST);
  if (!review && config.branch && config.branch !== branch) return refusal("refused", WRONG_LINE, wrongLineDetail(config.branch, branch));
  const parent = await repo.head();

  if (!parent) return refusal("refused", NEVER_PUBLISHED);
  const files = place(input.files, info.prefix, parent.length);

  if (typeof files === "string") return refusal("refused", CANT_PUBLISH, files);
  const entry = input.entry === undefined ? null : cleanEntry(input.entry);

  if (input.entry !== undefined && entry === null) return refusal("refused", CANT_PUBLISH, `not a clean entry path: ${JSON.stringify(input.entry)}`);
  const together = (input.together ?? []).map(cleanEntry);

  if (together.some((item) => item === null)) return refusal("refused", CANT_PUBLISH, `not a clean entry path: ${JSON.stringify(input.together)}`);
  if (input.release !== undefined && (CONTROL.test(input.release) || !input.release.trim())) return refusal("refused", CANT_PUBLISH, `not a clean release id: ${JSON.stringify(input.release)}`);
  if (!plainNote(input.message)) return refusal("refused", CANT_PUBLISH, "the version has no message");
  if (existsSync(join(info.gitDir, "index.lock"))) return refusal("refused", INDEX_LOCKED, join(info.gitDir, "index.lock"));
  const sendTo = config.push && !review ? await remoteFor(repo, config) : null;
  // What was last seen of the code host's branch, when it has versions this copy lacks (the look just made says so).
  const newer = sendTo && (await behindRemote(repo, sendTo, branch)) > 0 ? `refs/remotes/${sendTo}/${branch}` : null;

  if (newer && (await repo.run(["rev-list", "--count", `${newer}..${parent}`], { readOnly: true })).text.trim() !== "0") return refusal("behind", SEPARATE_WAYS);
  const head = await entriesAt(repo, parent, files.map((file) => file.top));
  const linked = files.find((file) => head.get(file.top)?.mode === "120000" || head.get(file.top)?.mode === "160000");

  if (linked) return refusal("refused", CANT_PUBLISH, `${linked.path} is a symbolic link or a submodule in the published version`);
  const folder = files.find((file) => head.get(file.top)?.mode === "040000");

  if (folder) return refusal("refused", CANT_PUBLISH, `${folder.path} is a folder in the published version`);
  const variant = await caseVariant(repo, info, parent, files.filter((file) => file.bytes === null && !head.has(file.top)));

  if (variant) return refusal("refused", CANT_PUBLISH, variant);
  const stagedUnder = await stagedInTheWay(repo, info, parent, files);

  if (stagedUnder) return refusal("refused", PREPARED_OUTSIDE, stagedUnder);
  // A deletion of a path the published version doesn't have is already true.
  const staged = files.filter((file) => file.bytes !== null || head.has(file.top));
  const parentTree = (await repo.run(["rev-parse", "--verify", `${parent}^{tree}`], { readOnly: true })).text.trim();

  try {
    const tree = staged.length === 0 ? parentTree : await treeFrom(repo, parent, (index) => stageBytes(info, staged, head, index));
    const asked = new Set(files.map((file) => file.top));
    const changed = splitNul((await repo.run(["diff-tree", "-r", "-z", "--name-only", "--no-renames", parent, tree], { readOnly: true })).text);
    const stray = changed.filter((top) => !asked.has(top));

    // A file replacing a folder, or a folder replacing a file, changes more than the version names.
    if (stray.length > 0) return refusal("refused", CANT_PUBLISH, `the version would also change ${stray.slice(0, 5).join(", ")}`);
    const built = await entriesAt(repo, tree, files.map((file) => file.top));
    // On a case-insensitive repository git keeps the name it already has, so a case variant would not be there as named.
    const missing = files.filter((file) => file.bytes !== null && !FILE_MODES.has(built.get(file.top)?.mode ?? ""));

    if (missing.length > 0) return refusal("refused", CANT_PUBLISH, `not in the built version under the name given: ${missing.slice(0, 5).map((file) => file.path).join(", ")}`);
    const left = files.filter((file) => file.bytes === null && built.has(file.top));

    if (left.length > 0) return refusal("refused", CANT_PUBLISH, `still in the built version: ${left.slice(0, 5).map((file) => file.path).join(", ")}`);
    // A path is already live when it has the version's own file, and the version applies where it still has the base.
    const publishedSince = files
      .filter((file) => {
        const was = head.get(file.top)?.id ?? null;

        return was !== (built.get(file.top)?.id ?? null) && was !== file.base;
      })
      .map((file) => file.path);

    if (publishedSince.length > 0) return { ...refusal("moved", publishedAgain(publishedSince)), inTheWay: publishedSince };
    const paths = files.map((file) => file.path);

    if (newer) {
      const sent = tree === parentTree ? null : await sentAlready(repo, newer, parent, tree);

      if (sent) return { ok: true, branch, parent, commit: sent, files: paths };
      const inTheWay = await changedThereToo(repo, info, newer, new Set(paths));

      return inTheWay.length > 0 ? { ...refusal("behind", behindWithChangesInTheWay(inTheWay)), inTheWay } : refusal("behind", BEHIND);
    }
    if (tree === parentTree) return { ok: true, branch, parent, commit: parent, files: paths };
    const message = withTrailer(input.message, input.author, [...[entry, ...together].flatMap((item) => (item ? [`${PRODUCT.entryTrailer}: ${item}`] : [])), ...(input.release !== undefined ? [releaseLine(input.release)] : [])]);

    return {
      ok: true,
      branch,
      parent,
      commit: await commitTree(repo, tree, parent, input.author, message),
      files: paths,
      ...(input.release !== undefined ? { release: input.release } : {}),
      ...(entry ? { entry } : {}),
      ...(together.length > 0 ? { together: together as string[] } : {}),
    };
  } catch (error) {
    const problem = buildProblem(error);

    if (problem === null) throw error;
    return refusal("refused", CANT_PUBLISH, problem);
  }
}

/**
 * The code host's tip at `newer` when it is this version already: one version
 * on top of `parent` with the version's tree, sent by a run that stopped
 * before it moved the branch here.
 */
async function sentAlready(repo: Git, newer: string, parent: string, tree: string): Promise<string | null> {
  const listed = await repo.run(["rev-list", "--parents", "-n", "1", newer], { allowFailure: true, readOnly: true });
  const [tip, ...parents] = listed.text.trim().split(" ");

  if (listed.code !== 0 || !tip || parents.length !== 1 || parents[0] !== parent) return null;
  const its = await repo.run(["rev-parse", "--verify", `${tip}^{tree}`], { allowFailure: true, readOnly: true });

  return its.code === 0 && its.text.trim() === tree ? tip : null;
}

async function checkedOut(repo: Git, ref: string): Promise<boolean> {
  const on = await repo.run(["symbolic-ref", "-q", "HEAD"], { allowFailure: true, readOnly: true });

  return on.code === 0 && on.text.trim() === ref;
}

/**
 * Points the real index at the landed version, for its paths alone, while
 * the checkout is still on its branch at it: a switch or a move meanwhile
 * would put the version into another branch's index, so it is left alone.
 */
export async function pointIndex(repo: Git, info: RepoInfo, branch: string, commit: string, files: string[]): Promise<{ index: "set" | "stale"; problem?: string }> {
  const ref = `refs/heads/${branch}`;

  if (!(await checkedOut(repo, ref)) || (await tipOf(repo, ref)) !== commit) return { index: "stale", problem: `the checkout is no longer on ${branch} at ${commit}, so the index was left alone` };
  // Exactly the version's entries, from the commit itself (the zero id with mode 0 takes one out): a pathspec would reach under a folder of the same name.
  const tops = files.map((file) => `${info.prefix}${file}`);
  const inCommit = await entriesAt(repo, commit, tops);
  const entries = tops.map((top) => {
    const entry = inCommit.get(top);

    return entry ? `${entry.mode} ${entry.id}\t${top}` : `0 ${"0".repeat(commit.length)}\t${top}`;
  });
  const set = await repo.run(["update-index", "-z", "--index-info"], { input: `${entries.join("\0")}\0`, config: NO_HOOKS, allowFailure: true });

  return set.code === 0 ? { index: "set" } : { index: "stale", problem: set.stderr.trim() };
}

async function tipOf(repo: Git, ref: string): Promise<string | null> {
  const resolved = await repo.run(["rev-parse", "-q", "--verify", `${ref}^{commit}`], { allowFailure: true, readOnly: true });

  return resolved.code === 0 ? resolved.text.trim() : null;
}

/**
 * Makes a prepared version live: the code host takes it first, then the
 * branch moves, only from the tip it was built on, and the real index takes
 * the version for its paths alone. A push that fails (the site's pre-push
 * hook included) moves nothing here. Also finishes a version that is already
 * live, because it changed nothing (`commit` is `parent`) or because a run
 * stopped part way: a push the code host lacks is sent, the branch is moved,
 * the index is set.
 */
export async function landVersion(host: RepoHost, config: PublishConfig, version: PreparedVersion): Promise<CommitVersionResult> {
  const { repo } = host;
  const { branch, parent, commit, files } = version;
  const info = await host.info();

  if (!info) return refusal("refused", NOT_A_REPO);
  const ref = `refs/heads/${branch}`;
  const unchanged = commit === parent;

  if (!(await checkedOut(repo, ref))) return refusal("moved", MOVED, `the checkout is no longer on ${branch}`);
  const tip = await tipOf(repo, ref);

  if (tip !== parent && tip !== commit) return refusal("moved", MOVED, `${branch} moved from ${parent} to ${tip ?? "nothing"}`);
  const sendTo = config.push ? await remoteFor(repo, config) : null;

  if (sendTo) {
    const there = await repo.run(["merge-base", "--is-ancestor", commit, `refs/remotes/${sendTo}/${branch}`], { allowFailure: true, readOnly: true });

    if (there.code !== 0) {
      // The version itself, by its id: the branch here hasn't moved, so the site's pre-push hook is told what is sent.
      const sent = await push(repo, sendTo, commit, branch);

      // Not the push's own sentence, in the result or its details: it says the version is saved here, as it is after a publish. Here nothing moved.
      if (!sent.pushed) return refusal("unsent", NOT_SENT, sent.detail);
    }
  }
  if (tip !== commit) {
    const updated = await repo.run(["update-ref", "-m", `${PRODUCT.slug}: publish a version`, ref, commit, parent], { config: NO_HOOKS, allowFailure: true });
    const now = updated.code === 0 ? commit : await tipOf(repo, ref);

    if (now !== commit) {
      const why = now === parent ? updated.stderr.trim() : `${branch} moved from ${parent} to ${now ?? "nothing"}`;

      if (!sendTo) return now === parent ? refusal("refused", CANT_PUBLISH, why) : refusal("moved", MOVED, why);
      // The code host has it: running the same version again brings the branch here up to it.
      return { ok: true, commit, branch, files, unchanged, index: "stale", pushed: true, detail: why };
    }
  }
  // The version is live from here on: a problem with the index is reported, never thrown.
  const { index, problem } = await pointIndex(repo, info, branch, commit, files);

  await host.changed(files, "publish");
  return { ok: true, commit, branch, files, unchanged, index, pushed: sendTo !== null, ...(problem ? { detail: problem } : {}) };
}

/**
 * Sends a prepared version for review: a branch of its own, made with none
 * of the site's hooks, pushed to the code host, and a pull request for it.
 * A version a run that stopped sent already goes on its branch as it is,
 * with nothing sent or opened again. The site's own branch and the index
 * stay as they are. Each working file still exactly as sent goes back to
 * the published one, with no hooks, as Send for review takes a sent change
 * out of this copy: its bytes are in the pull request, and left here they
 * would be sent again. A file changed since stays. A version of one entry,
 * or of a group of posts, puts back only each post's own file, and leaves
 * the media it sent in this copy, where another post may use it. Says why
 * it couldn't; never throws once sent.
 */
export async function proposeVersion(host: RepoHost, config: PublishConfig, version: PreparedVersion): Promise<CommitVersionResult> {
  const { repo } = host;
  const { branch, parent, commit, files } = version;

  // Its files are in the published version already: there is nothing to review.
  if (commit === parent) return { ok: true, commit, branch, files, unchanged: true, index: "set", pushed: false, sentForReview: true };
  const [info, remote] = await Promise.all([host.info(), remoteFor(repo, config)]);

  if (!info) return refusal("refused", NOT_A_REPO);
  if (!remote) return refusal("refused", NO_CODE_HOST);
  const base = config.branch || branch;
  const sent = (await sentForReviewAlready(repo, remote, base, version)) ?? (await sendForReview(repo, remote, base, commit));

  if (!sent.ok) return sent;
  // A version of one entry, or of a group, puts back only each post's own file: a new image it uses may be another post's too.
  const own = new Set([version.entry, ...(version.together ?? [])]);
  const unsent = await sentBack(host, info, sent.commit, version.entry === undefined ? files : files.filter((path) => own.has(path)));

  await host.changed(files, "publish");
  return { ok: true, commit: sent.commit, branch: sent.branch, files, unchanged: false, index: "set", pushed: true, sentForReview: true, ...(sent.pullRequestUrl ? { pullRequestUrl: sent.pullRequestUrl } : {}), ...(unsent ? { detail: unsent } : {}) };
}

/** A version on a review branch on the code host: `pullRequestUrl` when there is an address for its pull request. */
type SentForReview = { ok: true; branch: string; commit: string; pullRequestUrl?: string };

/** Makes the review branch, with no hooks, pushes it, and opens the pull request. */
async function sendForReview(repo: Git, remote: string, base: string, commit: string): Promise<SentForReview | Refusal> {
  const message = (await repo.run(["show", "-s", "--format=%B", commit], { readOnly: true })).text;
  const review = await reviewBranch(repo, message, commit);
  const made = await repo.run(["branch", "-f", review, commit], { config: NO_HOOKS, allowFailure: true });

  if (made.code !== 0) return refusal("refused", CANT_PUBLISH, made.stderr.trim());
  const sent = await push(repo, remote, `refs/heads/${review}`, review, { newBranch: true });

  if (!sent.pushed) return refusal("unsent", NOT_SENT, sent.detail);
  const pullRequestUrl = await openPullRequest(repo, remote, base, review, message);

  return { ok: true, branch: review, commit, ...(pullRequestUrl ? { pullRequestUrl } : {}) };
}

/**
 * The app's own review branch the code host has with this version already,
 * sent by a run of the same scheduled release that stopped before it was
 * recorded: its tip has the version's tree on the version's parent, and the
 * trailer naming that release (a note can't write one). Read from this
 * copy's remote-tracking refs, which every push brings up (a hosted
 * install's too, whose repository never talks to the code host itself).
 * Null when there is none, and for a version of no release.
 */
async function sentForReviewAlready(repo: Git, remote: string, base: string, version: PreparedVersion): Promise<SentForReview | null> {
  if (version.release === undefined) return null;
  const own = releaseLine(version.release);
  const tracking = `refs/remotes/${remote}/`;
  const [tree, listed] = await Promise.all([
    repo.run(["rev-parse", "--verify", `${version.commit}^{tree}`], { readOnly: true }),
    repo.run(["for-each-ref", "--sort=-committerdate", "--format=%(refname)%00%(objectname)%00%(tree)%00%(parent)%00%(contents)%1e", `${tracking}${PRODUCT.slug}/`], { readOnly: true }),
  ]);
  const found = listed.text
    .split("\x1e")
    .map((record) => record.replace(/^\n/, "").split("\0"))
    .find(([, , its, parents, message = ""]) => its === tree.text.trim() && parents === version.parent && message.split("\n").includes(own));

  if (!found?.[0] || !found[1]) return null;
  const branch = found[0].slice(tracking.length);
  const pullRequestUrl = await pullRequestPage(repo, remote, base, branch);

  return { ok: true, branch, commit: found[1], ...(pullRequestUrl ? { pullRequestUrl } : {}) };
}

/** Puts the working files still at the version sent for review back to the published version, with none of the site's hooks. Says why it couldn't; never throws. */
async function sentBack(host: RepoHost, info: RepoInfo, commit: string, paths: string[]): Promise<string | null> {
  try {
    const [working, sent] = await Promise.all([workingIds(host.repo, host.root, paths), entriesAt(host.repo, commit, paths.map((path) => `${info.prefix}${path}`))]);
    const still = paths.filter((path) => working.get(path) === (sent.get(`${info.prefix}${path}`)?.id ?? null));

    if (still.length > 0) await host.restoreToHead(still, { noHooks: true });
    return null;
  } catch (error) {
    return `the working files still at the version sent for review weren't put back to the published version: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** Builds the version and makes it live, or sends it for review on a site that sends its changes for review. */
export async function commitVersion(host: RepoHost, config: PublishConfig, input: CommitVersionInput): Promise<CommitVersionResult> {
  const prepared = await prepareVersion(host, config, input);

  if (!prepared.ok) return prepared;
  return config.mode === "pull-request" ? proposeVersion(host, config, prepared) : landVersion(host, config, prepared);
}

/** A version put live, as a publish reports it to what runs after one (deploying, the media store). */
export function asPublishResult(result: Extract<CommitVersionResult, { ok: true }>): PublishResult {
  return { ok: true, commit: result.commit, branch: result.branch, files: result.files, pushed: result.pushed, ...(result.pullRequestUrl ? { pullRequestUrl: result.pullRequestUrl } : {}) };
}
