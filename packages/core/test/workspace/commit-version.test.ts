import { existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { commitVersion, landVersion, prepareVersion, type CommitVersionInput, type PreparedVersion, type VersionFile } from "../../src/workspace/commit-version";
import { git, registerSiteRemote, type Git } from "../../src/workspace/git";
import { createWorkspace } from "../../src/workspace/index";
import { history, type RepoHost } from "../../src/workspace/publish";
import { BUILD_MODE_REFUSAL, SITE_SETTINGS_REFUSAL, withCaller } from "../../src/install/caller";
import { englishOf } from "../../src/messages/said";
import { addBareRemote, cleanupAll, makeRepo, PUBLISH, sh, tempDir, WRITABLE, writeTree } from "./helpers";

/** Real git processes one after another; see publish.test.ts. */
const GIT_HEAVY = { timeout: 120_000 };
const AUTHOR = { name: "Rae Reviewer", email: "rae@example.org" };
const bytes = (text: string) => new TextEncoder().encode(text);

/** The file id `path` has in `root`'s published version, or null: what a version made now records as its base. */
function baseOf(root: string, path: string): string | null {
  try {
    return sh(root, "rev-parse", "-q", "--verify", `HEAD:./${path}`);
  } catch {
    return null;
  }
}

/** A version file with these bytes, made against `root`'s published version as it is now. */
const put = (root: string, path: string, text: string): VersionFile => ({ path, bytes: bytes(text), base: baseOf(root, path) });
/** A deletion made against `root`'s published version as it is now. */
const drop = (root: string, path: string): VersionFile => ({ path, deleted: true, base: baseOf(root, path) });
const PAST = new Date("2020-01-02T03:04:05Z");
/** `git status --porcelain` lines, sorted; the branch line comes first so no line loses its leading space to trimming. */
const status = (root: string) => sh(root, "status", "--porcelain", "--branch").split("\n").slice(1).sort();

/** `repo`, with every run of `command` exiting 1 and saying nothing. */
function silentlyFailing(repo: Git, command: string): Git {
  return {
    root: repo.root,
    run: (args, options) => (args[0] === command ? Promise.resolve({ code: 1, stdout: Buffer.alloc(0), text: "", stderr: "", timedOut: false }) : repo.run(args, options)),
    isRepository: () => repo.isRepository(),
    info: () => repo.info(),
    currentBranch: () => repo.currentBranch(),
    head: () => repo.head(),
    remotes: () => repo.remotes(),
    remoteUrl: (remote) => repo.remoteUrl(remote),
  };
}

/** The workspace's side of a version, recording what it was told changed. */
function hostFor(root: string, repo: Git = git(root)): RepoHost & { told: string[][] } {
  const told: string[][] = [];

  return {
    root,
    repo,
    info: () => repo.info(),
    statuses: async () => new Map(),
    identity: async () => AUTHOR,
    changed: async (paths) => {
      told.push(paths);
    },
    restoreToHead: async () => [],
    told,
  };
}

function version(files: CommitVersionInput["files"], extra: Partial<CommitVersionInput> = {}): CommitVersionInput {
  return { files, author: AUTHOR, message: "Publish the approved post", ...extra };
}

async function prepared(host: RepoHost, input: CommitVersionInput): Promise<PreparedVersion> {
  const result = await prepareVersion(host, PUBLISH, input);

  if (!result.ok) throw new Error(`not prepared: ${result.sentence} ${result.detail ?? ""}`);
  return result;
}

afterEach(() => cleanupAll());

describe("commitVersion", GIT_HEAVY, () => {
  it("puts the approved bytes live and leaves a later edit pending, untouched", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const bare = addBareRemote(root);
    const post = join(root, "src/content/post.md");

    writeFileSync(post, "approved\nlater edit\n");
    utimesSync(post, PAST, PAST);
    const host = hostFor(root);
    const result = await commitVersion(host, PUBLISH, version([put(root, "src/content/post.md", "approved\n")]));

    expect(result).toMatchObject({ ok: true, branch: "main", files: ["src/content/post.md"], unchanged: false, pushed: true });
    if (!result.ok) return;
    expect(sh(root, "rev-parse", "HEAD")).toBe(result.commit);
    expect(sh(root, "show", "HEAD:src/content/post.md")).toBe("approved");
    expect(sh(bare, "rev-parse", "main")).toBe(result.commit);
    expect(readFileSync(post, "utf8")).toBe("approved\nlater edit\n");
    expect(statSync(post).mtime.getTime()).toBe(PAST.getTime());
    expect(status(root)).toEqual([" M src/content/post.md"]);
    expect(sh(root, "diff", "--", "src/content/post.md")).toContain("+later edit");
    expect(host.told).toEqual([["src/content/post.md"]]);
  });

  it("leaves other pending work alone, staged entries included", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n", "src/content/staged.md": "s\n", "src/content/edited.md": "e\n" });

    addBareRemote(root);
    writeFileSync(join(root, "src/content/staged.md"), "staged by hand\n");
    sh(root, "add", "src/content/staged.md");
    writeFileSync(join(root, "src/content/edited.md"), "edited\n");
    writeTree(root, { "src/content/new.md": "new\n" });
    const stagedEntry = sh(root, "ls-files", "-s", "src/content/staged.md");
    const result = await commitVersion(hostFor(root), PUBLISH, version([put(root, "src/content/post.md", "approved\n")]));

    expect(result).toMatchObject({ ok: true, pushed: true });
    expect(sh(root, "show", "--name-only", "--format=", "HEAD")).toBe("src/content/post.md");
    expect(sh(root, "ls-files", "-s", "src/content/staged.md")).toBe(stagedEntry);
    expect(status(root)).toEqual([" M src/content/edited.md", " M src/content/post.md", "?? src/content/new.md", "M  src/content/staged.md"]);
  });

  it("refuses a version whose file was published again after it was made, and changes nothing", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n", "src/content/other.md": "o\n" });
    const bare = addBareRemote(root);
    const host = hostFor(root);
    const approved = version([put(root, "src/content/post.md", "approved\n"), put(root, "src/content/other.md", "o\n")]);

    writeFileSync(join(root, "src/content/post.md"), "newer\n");
    sh(root, "commit", "-q", "-am", "A newer publish");
    sh(root, "push", "-q", "origin", "main");
    const newer = sh(root, "rev-parse", "HEAD");
    const result = await commitVersion(host, PUBLISH, approved);

    expect(result).toMatchObject({ ok: false, reason: "moved", inTheWay: ["src/content/post.md"], sentence: expect.stringContaining("post.md was published again") });
    expect(sh(root, "rev-parse", "HEAD")).toBe(newer);
    expect(sh(bare, "rev-parse", "main")).toBe(newer);
    expect(sh(root, "show", "HEAD:src/content/post.md")).toBe("newer");
    expect(status(root)).toEqual([]);
    expect(host.told).toEqual([]);
  });

  it("runs the same version twice to the same end: the second run changes nothing", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n", "src/content/gone.md": "g\n" });
    const bare = addBareRemote(root);
    const host = hostFor(root);
    const input = version([put(root, "src/content/post.md", "approved\n"), drop(root, "src/content/gone.md")]);
    const first = await commitVersion(host, PUBLISH, input);
    const second = await commitVersion(host, PUBLISH, input);

    expect(first).toMatchObject({ ok: true, unchanged: false });
    if (!first.ok) return;
    expect(second).toMatchObject({ ok: true, unchanged: true, commit: first.commit, index: "set", pushed: true });
    expect(sh(root, "rev-list", "--count", "HEAD")).toBe("2");
    expect(sh(bare, "rev-parse", "main")).toBe(first.commit);
  });

  it("keeps a newer publish of another file made after the version", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n", "src/content/other.md": "o\n" });
    const host = hostFor(root);
    const approved = version([put(root, "src/content/post.md", "approved\n")]);

    addBareRemote(root);
    writeFileSync(join(root, "src/content/other.md"), "newer\n");
    sh(root, "commit", "-q", "-am", "A newer publish of another file");
    sh(root, "push", "-q", "origin", "main");
    expect(await commitVersion(host, PUBLISH, approved)).toMatchObject({ ok: true, unchanged: false, pushed: true });
    expect(sh(root, "show", "HEAD:src/content/post.md")).toBe("approved");
    expect(sh(root, "show", "HEAD:src/content/other.md")).toBe("newer");
  });

  it("refuses to land when the branch moved or was switched after the version was built", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n", "src/content/other.md": "o\n" });
    const bare = addBareRemote(root);
    const host = hostFor(root);
    const input = version([put(root, "src/content/post.md", "approved\n")]);
    const remoteBefore = sh(bare, "rev-parse", "main");
    const built = await prepared(host, input);

    writeFileSync(join(root, "src/content/other.md"), "someone else\n");
    sh(root, "commit", "-q", "-am", "Someone else");
    const someoneElse = sh(root, "rev-parse", "HEAD");

    expect(await landVersion(host, PUBLISH, built)).toMatchObject({ ok: false, reason: "moved" });
    expect(sh(root, "rev-parse", "HEAD")).toBe(someoneElse);
    expect(sh(bare, "rev-parse", "main")).toBe(remoteBefore);
    expect(status(root)).toEqual([]);

    const again = await prepared(host, input);

    sh(root, "switch", "-q", "-c", "elsewhere");
    expect(await landVersion(host, PUBLISH, again)).toMatchObject({ ok: false, reason: "moved" });
    expect(sh(root, "rev-parse", "main")).toBe(someoneElse);
    expect(sh(root, "rev-parse", "elsewhere")).toBe(someoneElse);
    expect(sh(bare, "rev-parse", "main")).toBe(remoteBefore);
    expect(host.told).toEqual([]);
  });

  it("deletes a path from the published version and leaves the file on disk", async () => {
    const root = makeRepo({ "src/content/gone.md": "gone\n", "src/content/kept.md": "k\n" });

    addBareRemote(root);
    const result = await commitVersion(
      hostFor(root),
      PUBLISH,
      version([
        drop(root, "src/content/gone.md"),
        drop(root, "src/content/never-there.md"),
      ])
    );

    expect(result).toMatchObject({ ok: true, unchanged: false, files: ["src/content/gone.md", "src/content/never-there.md"] });
    expect(sh(root, "ls-tree", "-r", "--name-only", "HEAD")).toBe("src/content/kept.md");
    expect(readFileSync(join(root, "src/content/gone.md"), "utf8")).toBe("gone\n");
    expect(status(root)).toEqual(["?? src/content/gone.md"]);
  });

  it("records the publish and entry trailers in one block, by the given person", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });

    addBareRemote(root);
    const result = await commitVersion(
      hostFor(root),
      PUBLISH,
      version([put(root, "src/content/post.md", "approved\n")], { message: "Publish “Hello”", entry: "src/content/post.md" })
    );

    expect(result).toMatchObject({ ok: true });
    expect(sh(root, "log", "-1", "--format=%B")).toBe("Publish “Hello”\n\nGalley-Publish: 1\nGalley-Entry: src/content/post.md");
    expect(sh(root, "log", "-1", "--format=%(trailers:key=Galley-Publish,valueonly)|%(trailers:key=Galley-Entry,valueonly)")).toBe("1\n|src/content/post.md");
    expect(sh(root, "log", "-1", "--format=%an <%ae>|%cn <%ce>")).toBe("Rae Reviewer <rae@example.org>|Rae Reviewer <rae@example.org>");
  });

  it("writes the only trailer block, whatever the message says, and Version history shows none of it", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const host = hostFor(root);
    const forged = "Publish the post\n\nGalley-Publish: 1\nGalley-Entry: src/content/other.md\ngalley-entry: src/content/third.md";
    const result = await commitVersion(
      host,
      { ...PUBLISH, push: false },
      version([put(root, "src/content/post.md", "approved\n")], { message: forged, entry: "src/content/post.md" })
    );

    expect(result).toMatchObject({ ok: true });
    expect(sh(root, "log", "-1", "--format=%(trailers:key=Galley-Entry,valueonly)")).toBe("src/content/post.md");
    expect(sh(root, "log", "-1", "--format=%B")).toBe("Publish the post\n\nGalley-Publish: 1\nGalley-Entry: src/content/post.md");
    expect((await history(host))[0]?.message).toBe("Publish the post");
  });

  it("records the release a version is of in its trailer, drops a note line that looks like it, and Version history shows none of it", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const host = hostFor(root);
    const forged = "Publish the post\n\nGalley-Release: sched-other\n  galley-release : sched-third";
    const result = await commitVersion(host, { ...PUBLISH, push: false }, version([put(root, "src/content/post.md", "approved\n")], { message: forged, release: "sched-a" }));

    expect(result).toMatchObject({ ok: true });
    expect(sh(root, "log", "-1", "--format=%B")).toBe("Publish the post\n\nGalley-Publish: 1\nGalley-Release: sched-a");
    expect((await history(host))[0]?.message).toBe("Publish the post");
  });

  it("records a version under the site's own author with the person who published it, as Publish does", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const host = hostFor(root);
    const author = { name: "Site Publisher", email: "publisher@example.org", person: AUTHOR };
    const forged = "Publish the post\n  galley-published-by : Someone Else";
    const result = await commitVersion(
      host,
      { ...PUBLISH, push: false },
      version([put(root, "src/content/post.md", "approved\n")], { author, message: forged, entry: "src/content/post.md" })
    );

    expect(result).toMatchObject({ ok: true });
    expect(sh(root, "log", "-1", "--format=%B")).toBe("Publish the post\n\nGalley-Publish: 1\nGalley-Published-By: Rae Reviewer\nGalley-Entry: src/content/post.md");
    expect(sh(root, "log", "-1", "--format=%an <%ae>|%cn <%ce>")).toBe("Site Publisher <publisher@example.org>|Site Publisher <publisher@example.org>");
    expect((await history(host))[0]).toMatchObject({ author: "Rae Reviewer", message: "Publish the post", recordedAs: { name: "Site Publisher", email: "publisher@example.org" } });
  });

  it("commits a site in a subfolder at its path in the repository, through the folder's attribute filter", async () => {
    const repo = makeRepo({ "apps/site/.gitattributes": "*.md filter=shout\n", "apps/site/src/content/a.md": "a\n", "other/x.md": "x\n" }, { commit: false });

    sh(repo, "config", "filter.shout.clean", "tr a-z A-Z");
    sh(repo, "config", "filter.shout.smudge", "cat");
    sh(repo, "add", "-A");
    sh(repo, "commit", "-q", "-m", "Initial");
    const root = join(repo, "apps/site");
    const result = await commitVersion(hostFor(root), { ...PUBLISH, push: false }, version([put(root, "src/content/a.md", "hello\n")]));

    expect(result).toMatchObject({ ok: true, files: ["src/content/a.md"], pushed: false, index: "set" });
    expect(sh(repo, "show", "--name-only", "--format=", "HEAD")).toBe("apps/site/src/content/a.md");
    expect(status(repo)).toEqual([" M apps/site/src/content/a.md"]);
    expect(sh(repo, "cat-file", "-p", "HEAD:apps/site/src/content/a.md")).toBe("HELLO");
    expect(readFileSync(join(root, "src/content/a.md"), "utf8")).toBe("a\n");
  });

  it("refuses a file in place of a folder, a folder in place of a file, and a case variant, and moves nothing", async () => {
    const root = makeRepo({ "src/content/blog/post.md": "p\n", "src/content/about.md": "a\n" });

    sh(root, "config", "core.ignorecase", "true");
    const head = sh(root, "rev-parse", "HEAD");
    const host = hostFor(root);
    const noPush = { ...PUBLISH, push: false };

    for (const file of [
      put(root, "src/content/blog", "a file now\n"),
      put(root, "src/content/about.md/inner.md", "a folder now\n"),
      put(root, "src/content/About.md", "case variant\n"),
    ]) {
      const result = await commitVersion(host, noPush, version([file]));

      expect(result, file.path).toMatchObject({ ok: false, reason: "refused" });
    }
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
    expect(status(root)).toEqual([]);
  });

  it("refuses to delete a folder of the published version and keeps what is staged in it", async () => {
    const root = makeRepo({ "src/content/blog/post.md": "p\n", "src/content/blog/draft.md": "d\n" });
    const head = sh(root, "rev-parse", "HEAD");

    writeFileSync(join(root, "src/content/blog/draft.md"), "staged by hand\n");
    sh(root, "add", "src/content/blog/draft.md");
    const result = await commitVersion(hostFor(root), { ...PUBLISH, push: false }, version([drop(root, "src/content/blog")]));

    expect(result).toMatchObject({ ok: false, reason: "refused", detail: expect.stringContaining("is a folder") });
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
    expect(status(root)).toEqual(["M  src/content/blog/draft.md"]);
  });

  it("refuses to delete a path the published version has in other letter case, where the repository ignores case", async () => {
    const root = makeRepo({ "src/content/About.md": "a\n", "src/content/blog/Post.md": "p\n" });

    sh(root, "config", "core.ignorecase", "true");
    const head = sh(root, "rev-parse", "HEAD");
    const host = hostFor(root);

    for (const [path, named] of [
      ["src/content/about.md", "src/content/About.md"],
      ["src/content/Blog/Post.md", "src/content/blog/Post.md"],
    ] as const) {
      const result = await commitVersion(host, { ...PUBLISH, push: false }, version([drop(root, path)]));

      expect(result, path).toMatchObject({ ok: false, reason: "refused", detail: expect.stringContaining(named) });
    }
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
    expect(status(root)).toEqual([]);
  });

  it("refuses a version path that is a folder of changes prepared outside the app, and keeps them", async () => {
    const root = makeRepo({ "src/content/notes": "a file\n", "src/content/post.md": "p\n" });
    const head = sh(root, "rev-parse", "HEAD");

    rmSync(join(root, "src/content/notes"));
    writeTree(root, { "src/content/notes/draft.md": "staged by hand\n" });
    sh(root, "rm", "-q", "--cached", "src/content/notes");
    sh(root, "add", "src/content/notes/draft.md");
    const before = status(root);

    for (const file of [drop(root, "src/content/notes"), put(root, "src/content/notes", "a file again\n")]) {
      expect(await commitVersion(hostFor(root), { ...PUBLISH, push: false }, version([file])), "deleted" in file ? "deleted" : "written").toMatchObject({
        ok: false,
        reason: "refused",
        sentence: expect.stringContaining("prepared for publishing outside the app"),
        detail: expect.stringContaining("src/content/notes/draft.md"),
      });
    }
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
    expect(status(root)).toEqual(before);
  });

  it("refuses a version path under a folder the index holds as a file prepared outside the app, and keeps it", async () => {
    const root = makeRepo({ "src/content/post.md": "p\n" });
    const head = sh(root, "rev-parse", "HEAD");

    writeTree(root, { "src/content/notes": "staged by hand\n" });
    sh(root, "add", "src/content/notes");
    const before = status(root);
    const entry = sh(root, "ls-files", "-s", "src/content/notes");
    const result = await commitVersion(hostFor(root), { ...PUBLISH, push: false }, version([put(root, "src/content/notes/draft.md", "approved\n")]));

    expect(result).toMatchObject({
      ok: false,
      reason: "refused",
      sentence: expect.stringContaining("prepared for publishing outside the app"),
      detail: expect.stringContaining("src/content/notes"),
    });
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
    expect(sh(root, "ls-files", "-s", "src/content/notes")).toBe(entry);
    expect(status(root)).toEqual(before);
  });

  it("sets only the version's own entries in the index, never what is staged under a folder of the same name", async () => {
    const root = makeRepo({ "src/content/notes": "a file\n", "src/content/post.md": "p\n" });
    const host = hostFor(root);
    const built = await prepared(host, version([drop(root, "src/content/notes")]));

    rmSync(join(root, "src/content/notes"));
    writeTree(root, { "src/content/notes/draft.md": "staged by hand\n" });
    sh(root, "rm", "-q", "--cached", "src/content/notes");
    sh(root, "add", "src/content/notes/draft.md");
    const staged = sh(root, "ls-files", "-s", "src/content/notes/draft.md");

    expect(await landVersion(host, PUBLISH, built)).toMatchObject({ ok: true, unchanged: false, index: "set" });
    expect(sh(root, "ls-tree", "-r", "--name-only", "HEAD")).toBe("src/content/post.md");
    expect(sh(root, "ls-files", "-s", "src/content/notes/draft.md")).toBe(staged);
    expect(status(root)).toEqual(["A  src/content/notes/draft.md"]);
  });

  it("refuses version paths that differ only in case, on a case-sensitive repository", async () => {
    const root = makeRepo({ "src/content/About.md": "a\n", "src/content/post.md": "p\n" });

    sh(root, "config", "core.ignorecase", "false");
    const head = sh(root, "rev-parse", "HEAD");
    const host = hostFor(root);
    const collisions: VersionFile[][] = [
      [
        drop(root, "src/content/About.md"),
        put(root, "src/content/about.md", "renamed\n"),
      ],
      [
        put(root, "src/content/Post.md", "capital\n"),
        put(root, "src/content/post.md", "lower\n"),
      ],
    ];

    for (const files of collisions) {
      expect(await commitVersion(host, { ...PUBLISH, push: false }, version(files)), files[0]?.path).toMatchObject({ ok: false, reason: "refused" });
    }
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
    expect(status(root)).toEqual([]);
  });

  it("commits a path the repository ignores, wherever the rule lives", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n", ".gitignore": "src/content/ignored.md\n" });

    writeFileSync(join(root, ".git/info/exclude"), "src/content/excluded.md\n");
    const result = await commitVersion(
      hostFor(root),
      { ...PUBLISH, push: false },
      version([
        put(root, "src/content/excluded.md", "e\n"),
        put(root, "src/content/ignored.md", "i\n"),
      ])
    );

    expect(result).toMatchObject({ ok: true, unchanged: false });
    expect(sh(root, "show", "--name-only", "--format=", "HEAD").split("\n")).toEqual(["src/content/excluded.md", "src/content/ignored.md"]);
  });

  it("converges when run again after a stale index: no second version, and the index is set", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const bare = addBareRemote(root);
    const host = hostFor(root);
    const input = version([put(root, "src/content/post.md", "approved\n")]);
    const lock = join(root, ".git/index.lock");

    writeFileSync(join(root, "src/content/post.md"), "approved\nlater edit\n");
    const built = await prepared(host, input);

    writeFileSync(lock, "");
    const first = await landVersion(host, PUBLISH, built);

    rmSync(lock);
    expect(first).toMatchObject({ ok: true, unchanged: false, index: "stale", detail: expect.stringContaining("index.lock"), pushed: true });
    expect(status(root)).toEqual(["MM src/content/post.md"]);
    const second = await commitVersion(host, PUBLISH, input);

    expect(second).toMatchObject({ ok: true, unchanged: true, index: "set", pushed: true, commit: built.commit });
    expect(sh(root, "rev-list", "--count", "HEAD")).toBe("2");
    expect(sh(bare, "rev-parse", "main")).toBe(built.commit);
    expect(status(root)).toEqual([" M src/content/post.md"]);
  });

  it("moves nothing when the code host refuses the version, and lands it once it takes it", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const bare = addBareRemote(root);
    const host = hostFor(root);
    const input = version([put(root, "src/content/post.md", "approved\n")]);
    const head = sh(root, "rev-parse", "HEAD");
    const refuse = join(bare, "hooks/pre-receive");

    writeFileSync(join(root, "src/content/post.md"), "approved\nlater edit\n");
    mkdirSync(join(bare, "hooks"), { recursive: true });
    writeFileSync(refuse, "#!/bin/sh\necho 'not today' >&2\nexit 1\n", { mode: 0o755 });
    const entry = sh(root, "ls-files", "-s", "src/content/post.md");
    const refused = await commitVersion(host, PUBLISH, input);

    expect(refused).toMatchObject({ ok: false, reason: "unsent", sentence: expect.stringContaining("nothing was published"), detail: expect.stringContaining("not today") });
    // Nothing moved here, so the sentence can't say the version is saved on this computer, as a failed push after a publish does.
    expect(refused.ok ? "" : refused.sentence).not.toMatch(/saved/i);
    expect(refused.ok ? "" : refused.detail).not.toMatch(/saved/i);
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
    expect(sh(bare, "rev-parse", "main")).toBe(head);
    expect(sh(root, "ls-files", "-s", "src/content/post.md")).toBe(entry);
    expect(status(root)).toEqual([" M src/content/post.md"]);
    expect(host.told).toEqual([]);
    rmSync(refuse);
    const landed = await commitVersion(host, PUBLISH, input);

    expect(landed).toMatchObject({ ok: true, unchanged: false, index: "set", pushed: true });
    if (!landed.ok) return;
    expect(sh(root, "rev-parse", "HEAD")).toBe(landed.commit);
    expect(sh(bare, "rev-parse", "main")).toBe(landed.commit);
  });

  it("runs the site's pre-push hook before the branch moves, telling it the version itself", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const log = join(tempDir("ws-hooks-"), "pre-push.log");
    const head = sh(root, "rev-parse", "HEAD");

    addBareRemote(root);
    mkdirSync(join(root, ".git/hooks"), { recursive: true });
    writeFileSync(join(root, ".git/hooks/pre-push"), `#!/bin/sh\ngit rev-parse refs/heads/main >> "${log}"\ncat >> "${log}"\n`, { mode: 0o755 });
    const result = await commitVersion(hostFor(root), PUBLISH, version([put(root, "src/content/post.md", "approved\n")]));

    expect(result).toMatchObject({ ok: true, pushed: true });
    if (!result.ok) return;
    expect(readFileSync(log, "utf8").trim().split("\n")).toEqual([head, `${result.commit} ${result.commit} refs/heads/main ${head}`]);
  });

  it("moves nothing when the site's pre-push hook refuses, and never says the version is saved here", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const bare = addBareRemote(root);
    const head = sh(root, "rev-parse", "HEAD");

    mkdirSync(join(root, ".git/hooks"), { recursive: true });
    writeFileSync(join(root, ".git/hooks/pre-push"), "#!/bin/sh\necho 'checks failed' >&2\nexit 1\n", { mode: 0o755 });
    const result = await commitVersion(hostFor(root), PUBLISH, version([put(root, "src/content/post.md", "approved\n")]));

    expect(result).toMatchObject({ ok: false, reason: "unsent", detail: expect.stringContaining("checks failed") });
    if (result.ok) return;
    expect(`${result.sentence}\n${result.detail ?? ""}`).not.toMatch(/saved/i);
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
    expect(sh(bare, "rev-parse", "main")).toBe(head);
  });

  it("leaves the index alone when the checkout switched branches while the version was landing", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });

    addBareRemote(root);
    mkdirSync(join(root, ".git/hooks"), { recursive: true });
    writeFileSync(join(root, ".git/hooks/pre-push"), "#!/bin/sh\ncat > /dev/null\ngit switch -q -c elsewhere\n", { mode: 0o755 });
    const result = await commitVersion(hostFor(root), PUBLISH, version([put(root, "src/content/post.md", "approved\n")]));

    expect(result).toMatchObject({ ok: true, pushed: true, index: "stale", detail: expect.stringContaining("main") });
    if (!result.ok) return;
    expect(sh(root, "symbolic-ref", "--short", "HEAD")).toBe("elsewhere");
    expect(sh(root, "rev-parse", "main")).toBe(result.commit);
    expect(status(root)).toEqual([]);
  });

  it("tells a hosted install's push the version itself, before the branch moves", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const head = sh(root, "rev-parse", "HEAD");
    const asked: Array<{ localRef: string; commit: string; branchThen: string }> = [];

    addBareRemote(root);
    const unregister = registerSiteRemote(root, {
      address: () => null,
      look: async () => ({ ok: false, stderr: "", timedOut: false }),
      push: async (input) => {
        asked.push({ localRef: input.localRef, commit: input.commit, branchThen: sh(root, "rev-parse", "refs/heads/main") });
        return { pushed: true };
      },
    });

    try {
      const result = await commitVersion(hostFor(root), PUBLISH, version([put(root, "src/content/post.md", "approved\n")]));

      expect(result).toMatchObject({ ok: true, pushed: true });
      if (!result.ok) return;
      expect(asked).toEqual([{ localRef: result.commit, commit: result.commit, branchThen: head }]);
      expect(sh(root, "rev-parse", "HEAD")).toBe(result.commit);
    } finally {
      unregister();
    }
  });

  it("finishes a version the code host took from a run that stopped before moving the branch", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const bare = addBareRemote(root);
    const host = hostFor(root);
    const input = version([put(root, "src/content/post.md", "approved\n")]);
    const built = await prepared(host, input);

    sh(root, "push", "-q", "origin", `${built.commit}:refs/heads/main`);
    expect(sh(root, "rev-parse", "HEAD")).toBe(built.parent);
    expect(await commitVersion(host, PUBLISH, input)).toMatchObject({ ok: true, commit: built.commit, unchanged: false, index: "set", pushed: true });
    expect(sh(root, "rev-parse", "HEAD")).toBe(built.commit);
    expect(sh(bare, "rev-parse", "main")).toBe(built.commit);
    expect(status(root)).toEqual([" M src/content/post.md"]);
  });

  it("refuses with separate ways when this copy and the code host each have versions the other lacks", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n", "src/content/other.md": "o\n", "src/content/third.md": "t\n" });
    const bare = addBareRemote(root);
    const theirs = tempDir("ws-theirs-");
    const input = version([put(root, "src/content/post.md", "approved\n")]);

    sh(theirs, "clone", "-q", bare, ".");
    writeFileSync(join(theirs, "src/content/third.md"), "theirs\n");
    sh(theirs, "commit", "-q", "-am", "Theirs");
    sh(theirs, "push", "-q", "origin", "main");
    writeFileSync(join(root, "src/content/other.md"), "never sent\n");
    sh(root, "commit", "-q", "-am", "Never sent");
    const head = sh(root, "rev-parse", "HEAD");

    expect(await commitVersion(hostFor(root), PUBLISH, input)).toMatchObject({ ok: false, reason: "behind", sentence: expect.stringContaining("gone separate ways") });
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
  });

  it("sends earlier versions that never reached the code host along with the version", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n", "src/content/other.md": "o\n" });
    const bare = addBareRemote(root);

    writeFileSync(join(root, "src/content/other.md"), "never sent\n");
    sh(root, "commit", "-q", "-am", "Never sent");
    const unsent = sh(root, "rev-parse", "HEAD");
    const result = await commitVersion(hostFor(root), PUBLISH, version([put(root, "src/content/post.md", "approved\n")]));

    expect(result).toMatchObject({ ok: true, pushed: true });
    if (!result.ok) return;
    expect(sh(bare, "rev-parse", "main")).toBe(result.commit);
    expect(sh(bare, "rev-parse", "main^")).toBe(unsent);
  });

  it("reports the index stale when setting it fails without a word, and the next run sets it", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const input = version([put(root, "src/content/post.md", "approved\n")]);
    const noPush = { ...PUBLISH, push: false };
    const stale = await commitVersion(hostFor(root, silentlyFailing(git(root), "update-index")), noPush, input);

    expect(stale).toMatchObject({ ok: true, unchanged: false, index: "stale" });
    expect(status(root)).toEqual(["M  src/content/post.md"]);
    expect(await commitVersion(hostFor(root), noPush, input)).toMatchObject({ ok: true, unchanged: true, index: "set" });
    expect(status(root)).toEqual([" M src/content/post.md"]);
  });

  it("finishes a version whose branch was moved by a run that stopped before the index and the push", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const bare = addBareRemote(root);
    const host = hostFor(root);

    writeFileSync(join(root, "src/content/post.md"), "approved\nlater edit\n");
    const built = await prepared(host, version([put(root, "src/content/post.md", "approved\n")]));

    sh(root, "update-ref", "refs/heads/main", built.commit, built.parent);
    expect(await landVersion(host, PUBLISH, built)).toMatchObject({ ok: true, commit: built.commit, unchanged: false, index: "set", pushed: true });
    expect(status(root)).toEqual([" M src/content/post.md"]);
    expect(sh(bare, "rev-parse", "main")).toBe(built.commit);
  });

  it("runs none of the site's hooks while building and landing, and pushing still runs its pre-push hook", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n", "src/content/other.md": "o\n" });
    const bare = addBareRemote(root);
    const log = join(tempDir("ws-hooks-"), "hooks.log");

    mkdirSync(join(root, ".git/hooks"), { recursive: true });
    for (const hook of ["post-index-change", "pre-push"]) writeFileSync(join(root, ".git/hooks", hook), `#!/bin/sh\necho ${hook} >> "${log}"\n`, { mode: 0o755 });
    writeFileSync(join(root, "src/content/other.md"), "staged\n");
    sh(root, "add", "src/content/other.md");
    expect(readFileSync(log, "utf8")).toBe("post-index-change\n");
    rmSync(log);
    const result = await commitVersion(hostFor(root), PUBLISH, version([put(root, "src/content/post.md", "approved\n")]));

    expect(result).toMatchObject({ ok: true, pushed: true });
    expect(sh(bare, "rev-parse", "main")).toBe(sh(root, "rev-parse", "HEAD"));
    expect(readFileSync(log, "utf8")).toBe("pre-push\n");
  });

  it("runs none of the site's hooks and ignores commit signing", async () => {
    for (const mode of ["commit", "pull-request"] as const) {
      const root = makeRepo({ "src/content/post.md": "old\n" });
      const log = join(tempDir("ws-signing-"), "hooks.log");

      addBareRemote(root);
      mkdirSync(join(root, ".git/hooks"), { recursive: true });
      for (const hook of ["pre-commit", "commit-msg", "post-commit"]) writeFileSync(join(root, ".git/hooks", hook), `#!/bin/sh\necho ${hook} >> "${log}"\nexit 1\n`, { mode: 0o755 });
      // Signing would run `false`, found on the PATH, and fail.
      sh(root, "config", "commit.gpgsign", "true");
      sh(root, "config", "gpg.program", "false");
      const result = await commitVersion(hostFor(root), { ...PUBLISH, mode }, version([put(root, "src/content/post.md", "approved\n")]));

      expect(result, mode).toMatchObject({ ok: true, unchanged: false, pushed: true });
      expect(existsSync(log), mode).toBe(false);
    }
  });

  it("refuses when the remote has newer versions, naming the version's own files they change", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n", "src/content/other.md": "o\n" });
    const bare = addBareRemote(root);
    const theirs = tempDir("ws-theirs-");

    sh(theirs, "clone", "-q", bare, ".");
    writeFileSync(join(theirs, "src/content/post.md"), "theirs\n");
    sh(theirs, "commit", "-q", "-am", "Theirs");
    sh(theirs, "push", "-q", "origin", "main");
    const host = hostFor(root);
    const head = sh(root, "rev-parse", "HEAD");

    expect(await commitVersion(host, PUBLISH, version([put(root, "src/content/post.md", "approved\n")]))).toMatchObject({
      ok: false,
      reason: "behind",
      inTheWay: ["src/content/post.md"],
    });
    const elsewhere = await commitVersion(host, PUBLISH, version([put(root, "src/content/other.md", "approved\n")]));

    expect(elsewhere).toMatchObject({ ok: false, reason: "behind" });
    expect(elsewhere).not.toHaveProperty("inTheWay");
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
  });

  it("refuses input it can't publish as given, before anything moves", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const host = hostFor(root);
    const head = sh(root, "rev-parse", "HEAD");
    const noPush = { ...PUBLISH, push: false };
    const approved = put(root, "src/content/post.md", "approved\n");

    for (const input of [
      version([]),
      version([approved, drop(root, "./src/content/post.md")]),
      version([put(root, "../outside.md", "x\n")]),
      version([put(root, ".", "x\n")]),
      version([put(root, ".env", "KEY=1\n")]),
      version([{ ...approved, base: "not an id" }]),
      version([{ ...approved, base: sh(root, "rev-parse", "HEAD:src/content/post.md").slice(0, 12) }]),
      version([{ ...approved, base: sh(root, "rev-parse", "HEAD:src/content/post.md").toUpperCase() }]),
      version([approved], { entry: "src/content/post.md\nGalley-Publish: 0" }),
      version([approved], { release: "sched-a\nGalley-Publish: 0" }),
      version([approved], { message: "  " }),
      version([approved], { message: "Galley-Publish: 1\nGalley-Entry: src/content/post.md" }),
    ]) {
      expect(await commitVersion(host, noPush, input)).toMatchObject({ ok: false, reason: "refused" });
    }
    writeFileSync(join(root, ".git/index.lock"), "");
    expect(await commitVersion(host, noPush, version([approved]))).toMatchObject({ ok: false, reason: "refused", sentence: expect.stringContaining("Another program") });
    expect(existsSync(join(root, ".git/index.lock"))).toBe(true);
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
  });
});

describe("Workspace.commitVersion", GIT_HEAVY, () => {
  it("refreshes what is pending and tells listeners it was a publish", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });

    addBareRemote(root);
    writeFileSync(join(root, "src/content/post.md"), "approved\n");
    const ws = await createWorkspace(root, { writable: () => WRITABLE, author: () => AUTHOR, watch: false });
    const events: Array<[string[], string]> = [];

    try {
      ws.onChange((paths, origin) => events.push([paths, origin]));
      expect(ws.statusOf("src/content/post.md")).toBe("modified");
      expect(await ws.commitVersion(version([put(root, "src/content/post.md", "approved\n")]), PUBLISH)).toMatchObject({ ok: true, pushed: true });
      expect(ws.statusOf("src/content/post.md")).toBe("clean");
      expect(events).toEqual([[["src/content/post.md"], "publish"]]);
    } finally {
      await ws.dispose();
    }
  });

  it("sends a version for review on its own branch, with no hooks", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n", "src/content/gone.md": "g\n" });
    const bare = addBareRemote(root);
    const log = join(tempDir("ws-review-"), "hooks.log");
    const head = sh(root, "rev-parse", "HEAD");

    mkdirSync(join(root, ".git/hooks"), { recursive: true });
    writeFileSync(join(root, ".git/hooks/reference-transaction"), `#!/bin/sh\nwhile read old new ref; do echo "$ref" >> "${log}"; done\n`, { mode: 0o755 });
    writeFileSync(join(root, ".git/hooks/post-checkout"), `#!/bin/sh\necho post-checkout >> "${log}"\nexit 1\n`, { mode: 0o755 });
    const files = [put(root, "src/content/post.md", "approved\n"), put(root, "src/content/new.md", "new\n"), drop(root, "src/content/gone.md")];

    writeFileSync(join(root, "src/content/post.md"), "approved\n");
    writeFileSync(join(root, "src/content/new.md"), "new, edited later\n");
    rmSync(join(root, "src/content/gone.md"));
    const ws = await createWorkspace(root, { writable: () => WRITABLE, author: () => AUTHOR, watch: false });

    try {
      const result = await ws.commitVersion(version(files, { message: "Propose the approved post" }), { ...PUBLISH, mode: "pull-request" });

      expect(result).toMatchObject({ ok: true, unchanged: false, pushed: true, sentForReview: true, branch: expect.stringMatching(/^galley\/propose-the-approved-post-[0-9a-f]{7}$/) });
      const branch = result.ok ? result.branch : "";

      expect(sh(bare, "show", `${branch}:src/content/post.md`)).toBe("approved");
      expect(sh(bare, "show", `${branch}:src/content/new.md`)).toBe("new");
      expect(sh(bare, "ls-tree", "--name-only", `${branch}`, "src/content/")).toBe("src/content/new.md\nsrc/content/post.md");
      expect(sh(root, "rev-parse", "HEAD")).toBe(head);
      expect(sh(bare, "rev-parse", "main")).toBe(head);
      // What is still as it was sent goes back to the published version; what changed since stays.
      expect(readFileSync(join(root, "src/content/post.md"), "utf8")).toBe("old\n");
      expect(readFileSync(join(root, "src/content/gone.md"), "utf8")).toBe("g\n");
      expect(readFileSync(join(root, "src/content/new.md"), "utf8")).toBe("new, edited later\n");
      expect(ws.pendingPaths()).toEqual(["src/content/new.md"]);
      const ran = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];

      expect(ran.filter((line) => line.startsWith("refs/heads/") || line === "post-checkout")).toEqual([]);
    } finally {
      await ws.dispose();
    }
  });

  it("sends one entry for review and puts back only its own file, leaving the image it sent for other posts", async () => {
    const root = makeRepo({ "src/content/a.md": "old\n" });
    const bare = addBareRemote(root);
    const image = "public/images/shared.png";
    const files = [put(root, "src/content/a.md", "approved\n"), put(root, image, "png\n")];

    writeFileSync(join(root, "src/content/a.md"), "approved\n");
    mkdirSync(join(root, "public/images"), { recursive: true });
    writeFileSync(join(root, image), "png\n");
    writeFileSync(join(root, "src/content/b.md"), "![](/images/shared.png)\n");
    const ws = await createWorkspace(root, { writable: () => WRITABLE, author: () => AUTHOR, watch: false });

    try {
      const result = await ws.commitVersion(version(files, { message: "Propose post A", entry: "src/content/a.md" }), { ...PUBLISH, mode: "pull-request" });

      expect(result).toMatchObject({ ok: true, sentForReview: true });
      expect(sh(bare, "show", `${result.ok ? result.branch : ""}:${image}`)).toBe("png");
      expect(readFileSync(join(root, "src/content/a.md"), "utf8")).toBe("old\n");
      expect(readFileSync(join(root, image), "utf8")).toBe("png\n");
      expect(ws.pendingPaths()).toEqual([image, "src/content/b.md"]);
    } finally {
      await ws.dispose();
    }
  });

  it("sends a group of posts for review as one version and puts back each post's own file", async () => {
    const root = makeRepo({ "src/content/a.md": "old a\n", "src/content/c.md": "old c\n" });
    addBareRemote(root);
    const image = "public/images/shared.png";
    const files = [put(root, "src/content/a.md", "approved a\n"), put(root, "src/content/c.md", "approved c\n"), put(root, image, "png\n")];

    writeFileSync(join(root, "src/content/a.md"), "approved a\n");
    writeFileSync(join(root, "src/content/c.md"), "approved c\n");
    mkdirSync(join(root, "public/images"), { recursive: true });
    writeFileSync(join(root, image), "png\n");
    const ws = await createWorkspace(root, { writable: () => WRITABLE, author: () => AUTHOR, watch: false });

    try {
      const result = await ws.commitVersion(version(files, { message: "Propose posts A and C", entry: "src/content/a.md", together: ["src/content/c.md"] }), { ...PUBLISH, mode: "pull-request" });

      expect(result).toMatchObject({ ok: true, sentForReview: true });
      // Both posts went in the one version, so both go back: left here, the second would be sent again.
      expect(readFileSync(join(root, "src/content/a.md"), "utf8")).toBe("old a\n");
      expect(readFileSync(join(root, "src/content/c.md"), "utf8")).toBe("old c\n");
      expect(ws.pendingPaths()).toEqual([image]);
    } finally {
      await ws.dispose();
    }
  });

  it("records a version through the workspace under the site's own author for everyone, as Publish does", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const site = { name: "Site Author", email: "site@example.com", forAccounts: true };
    const ws = await createWorkspace(root, { writable: () => WRITABLE, authorLayers: () => ({ site }), watch: false });
    const ed = { name: "Ed Editor", email: "ed@example.com" };

    try {
      const result = await ws.commitVersion(version([put(root, "src/content/post.md", "approved\n")], { author: ed }), { ...PUBLISH, push: false });

      expect(result).toMatchObject({ ok: true });
      expect(sh(root, "log", "-1", "--format=%an <%ae>|%cn <%ce>")).toBe("Site Author <site@example.com>|Site Author <site@example.com>");
      expect(sh(root, "log", "-1", "--format=%(trailers:key=Galley-Published-By,valueonly)")).toBe("Ed Editor");
      expect((await ws.history())[0]).toMatchObject({ author: "Ed Editor" });
    } finally {
      await ws.dispose();
    }
  });

  it("refuses, as a write would, a file the caller may not change, and moves nothing", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n", ".github/workflows/deploy.yml": "on: push\n", "galley.config.json": "{}\n" });
    const ws = await createWorkspace(root, { writable: () => WRITABLE, author: () => AUTHOR, watch: false });
    const head = sh(root, "rev-parse", "HEAD");
    const noPush = { ...PUBLISH, push: false };
    const contributor = { accountId: "co", role: "contributor" } as const;
    const editor = { accountId: "ed", role: "editor" } as const;
    const workflow = put(root, ".github/workflows/deploy.yml", "on: pull_request\n");

    try {
      for (const path of [".env.production", "package-lock.json", ".husky/pre-commit"]) {
        await expect.soft(ws.commitVersion(version([put(root, path, "x\n")]), noPush), path).rejects.toMatchObject({ code: "forbidden" });
      }
      await expect.soft(withCaller(contributor, () => ws.commitVersion(version([workflow]), noPush))).rejects.toMatchObject({ code: "forbidden", message: englishOf(BUILD_MODE_REFUSAL) });
      await expect.soft(withCaller(editor, () => ws.commitVersion(version([put(root, "galley.config.json", "{ \"x\": 1 }\n")]), noPush))).rejects.toMatchObject({
        code: "forbidden",
        message: englishOf(SITE_SETTINGS_REFUSAL),
      });
      expect(sh(root, "rev-parse", "HEAD")).toBe(head);
      expect(await withCaller(contributor, () => ws.commitVersion(version([put(root, "src/content/post.md", "approved\n")]), noPush))).toMatchObject({ ok: true });
      expect(await withCaller(editor, () => ws.commitVersion(version([workflow]), noPush))).toMatchObject({ ok: true });
    } finally {
      await ws.dispose();
    }
  });
});
