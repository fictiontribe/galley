import { existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { commitVersion, landVersion, prepareVersion, type CommitVersionInput, type PreparedVersion, type VersionFile } from "../../src/workspace/commit-version";
import { git } from "../../src/workspace/git";
import { createWorkspace } from "../../src/workspace/index";
import { history, type RepoHost } from "../../src/workspace/publish";
import { addBareRemote, cleanupAll, makeRepo, PUBLISH, sh, tempDir, WRITABLE, writeTree } from "./helpers";

/** Real git processes one after another; see publish.test.ts. */
const GIT_HEAVY = { timeout: 120_000 };
const AUTHOR = { name: "Rae Reviewer", email: "rae@example.org" };
const bytes = (text: string) => new TextEncoder().encode(text);
const PAST = new Date("2020-01-02T03:04:05Z");
/** `git status --porcelain` lines, sorted; the branch line comes first so no line loses its leading space to trimming. */
const status = (root: string) => sh(root, "status", "--porcelain", "--branch").split("\n").slice(1).sort();

/** The workspace's side of a version, recording what it was told changed. */
function hostFor(root: string): RepoHost & { told: string[][] } {
  const repo = git(root);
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
    const result = await commitVersion(host, PUBLISH, version([{ path: "src/content/post.md", bytes: bytes("approved\n") }]));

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
    const result = await commitVersion(hostFor(root), PUBLISH, version([{ path: "src/content/post.md", bytes: bytes("approved\n") }]));

    expect(result).toMatchObject({ ok: true, pushed: true });
    expect(sh(root, "show", "--name-only", "--format=", "HEAD")).toBe("src/content/post.md");
    expect(sh(root, "ls-files", "-s", "src/content/staged.md")).toBe(stagedEntry);
    expect(status(root)).toEqual([" M src/content/edited.md", " M src/content/post.md", "?? src/content/new.md", "M  src/content/staged.md"]);
  });

  it("refuses to land when the branch moved or was switched after the version was built", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n", "src/content/other.md": "o\n" });
    const bare = addBareRemote(root);
    const host = hostFor(root);
    const input = version([{ path: "src/content/post.md", bytes: bytes("approved\n") }]);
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
        { path: "src/content/gone.md", deleted: true },
        { path: "src/content/never-there.md", deleted: true },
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
      version([{ path: "src/content/post.md", bytes: bytes("approved\n") }], { message: "Publish “Hello”", entry: "src/content/post.md" })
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
      version([{ path: "src/content/post.md", bytes: bytes("approved\n") }], { message: forged, entry: "src/content/post.md" })
    );

    expect(result).toMatchObject({ ok: true });
    expect(sh(root, "log", "-1", "--format=%(trailers:key=Galley-Entry,valueonly)")).toBe("src/content/post.md");
    expect(sh(root, "log", "-1", "--format=%B")).toBe("Publish the post\n\nGalley-Publish: 1\nGalley-Entry: src/content/post.md");
    expect((await history(host))[0]?.message).toBe("Publish the post");
  });

  it("commits a site in a subfolder at its path in the repository, through the folder's attribute filter", async () => {
    const repo = makeRepo({ "apps/site/.gitattributes": "*.md filter=shout\n", "apps/site/src/content/a.md": "a\n", "other/x.md": "x\n" }, { commit: false });

    sh(repo, "config", "filter.shout.clean", "tr a-z A-Z");
    sh(repo, "config", "filter.shout.smudge", "cat");
    sh(repo, "add", "-A");
    sh(repo, "commit", "-q", "-m", "Initial");
    const root = join(repo, "apps/site");
    const result = await commitVersion(hostFor(root), { ...PUBLISH, push: false }, version([{ path: "src/content/a.md", bytes: bytes("hello\n") }]));

    expect(result).toMatchObject({ ok: true, files: ["src/content/a.md"], pushed: false });
    expect(sh(repo, "show", "--name-only", "--format=", "HEAD")).toBe("apps/site/src/content/a.md");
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
      { path: "src/content/blog", bytes: bytes("a file now\n") },
      { path: "src/content/about.md/inner.md", bytes: bytes("a folder now\n") },
      { path: "src/content/About.md", bytes: bytes("case variant\n") },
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
    const result = await commitVersion(hostFor(root), { ...PUBLISH, push: false }, version([{ path: "src/content/blog", deleted: true }]));

    expect(result).toMatchObject({ ok: false, reason: "refused", detail: expect.stringContaining("is a folder") });
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
    expect(status(root)).toEqual(["M  src/content/blog/draft.md"]);
  });

  it("refuses version paths that differ only in case, on a case-sensitive repository", async () => {
    const root = makeRepo({ "src/content/About.md": "a\n", "src/content/post.md": "p\n" });

    sh(root, "config", "core.ignorecase", "false");
    const head = sh(root, "rev-parse", "HEAD");
    const host = hostFor(root);
    const collisions: VersionFile[][] = [
      [
        { path: "src/content/About.md", deleted: true },
        { path: "src/content/about.md", bytes: bytes("renamed\n") },
      ],
      [
        { path: "src/content/Post.md", bytes: bytes("capital\n") },
        { path: "src/content/post.md", bytes: bytes("lower\n") },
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
        { path: "src/content/excluded.md", bytes: bytes("e\n") },
        { path: "src/content/ignored.md", bytes: bytes("i\n") },
      ])
    );

    expect(result).toMatchObject({ ok: true, unchanged: false });
    expect(sh(root, "show", "--name-only", "--format=", "HEAD").split("\n")).toEqual(["src/content/excluded.md", "src/content/ignored.md"]);
  });

  it("converges when run again after a failed push and a stale index: no second version, and both are finished", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const bare = addBareRemote(root);
    const address = sh(root, "remote", "get-url", "origin");
    const host = hostFor(root);
    const input = version([{ path: "src/content/post.md", bytes: bytes("approved\n") }]);
    const lock = join(root, ".git/index.lock");

    writeFileSync(join(root, "src/content/post.md"), "approved\nlater edit\n");
    sh(root, "remote", "set-url", "origin", join(tempDir("ws-gone-"), "missing.git"));
    const built = await prepared(host, input);

    writeFileSync(lock, "");
    const first = await landVersion(host, PUBLISH, built);

    rmSync(lock);
    expect(first).toMatchObject({ ok: true, unchanged: false, index: "stale", detail: expect.stringContaining("index.lock"), pushed: false, pushError: expect.any(String) });
    expect(status(root)).toEqual(["MM src/content/post.md"]);
    sh(root, "remote", "set-url", "origin", address);
    const second = await commitVersion(host, PUBLISH, input);

    expect(second).toMatchObject({ ok: true, unchanged: true, index: "set", pushed: true });
    if (!first.ok || !second.ok) return;
    expect(second.commit).toBe(first.commit);
    expect(sh(root, "rev-list", "--count", "HEAD")).toBe("2");
    expect(sh(bare, "rev-parse", "main")).toBe(first.commit);
    expect(status(root)).toEqual([" M src/content/post.md"]);
    expect(await commitVersion(host, PUBLISH, input)).toMatchObject({ ok: true, unchanged: true, pushed: true, commit: first.commit });
  });

  it("finishes a version whose branch was moved by a run that stopped before the index and the push", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const bare = addBareRemote(root);
    const host = hostFor(root);

    writeFileSync(join(root, "src/content/post.md"), "approved\nlater edit\n");
    const built = await prepared(host, version([{ path: "src/content/post.md", bytes: bytes("approved\n") }]));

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
    const result = await commitVersion(hostFor(root), PUBLISH, version([{ path: "src/content/post.md", bytes: bytes("approved\n") }]));

    expect(result).toMatchObject({ ok: true, pushed: true });
    expect(sh(bare, "rev-parse", "main")).toBe(sh(root, "rev-parse", "HEAD"));
    expect(readFileSync(log, "utf8")).toBe("pre-push\n");
  });

  it("refuses a site that publishes by pull request", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const head = sh(root, "rev-parse", "HEAD");
    const result = await commitVersion(hostFor(root), { ...PUBLISH, mode: "pull-request" }, version([{ path: "src/content/post.md", bytes: bytes("approved\n") }]));

    expect(result).toMatchObject({ ok: false, reason: "refused", sentence: expect.stringContaining("sends its changes for review") });
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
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

    expect(await commitVersion(host, PUBLISH, version([{ path: "src/content/post.md", bytes: bytes("approved\n") }]))).toMatchObject({
      ok: false,
      reason: "behind",
      inTheWay: ["src/content/post.md"],
    });
    const elsewhere = await commitVersion(host, PUBLISH, version([{ path: "src/content/other.md", bytes: bytes("approved\n") }]));

    expect(elsewhere).toMatchObject({ ok: false, reason: "behind" });
    expect(elsewhere).not.toHaveProperty("inTheWay");
    expect(sh(root, "rev-parse", "HEAD")).toBe(head);
  });

  it("refuses input it can't publish as given, before anything moves", async () => {
    const root = makeRepo({ "src/content/post.md": "old\n" });
    const host = hostFor(root);
    const head = sh(root, "rev-parse", "HEAD");
    const noPush = { ...PUBLISH, push: false };
    const approved = { path: "src/content/post.md", bytes: bytes("approved\n") };

    for (const input of [
      version([]),
      version([approved, { path: "./src/content/post.md", deleted: true }]),
      version([{ path: "../outside.md", bytes: bytes("x\n") }]),
      version([{ path: ".", bytes: bytes("x\n") }]),
      version([{ path: ".env", bytes: bytes("KEY=1\n") }]),
      version([approved], { entry: "src/content/post.md\nGalley-Publish: 0" }),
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
      expect(await ws.commitVersion(version([{ path: "src/content/post.md", bytes: bytes("approved\n") }]), PUBLISH)).toMatchObject({ ok: true, pushed: true });
      expect(ws.statusOf("src/content/post.md")).toBe("clean");
      expect(events).toEqual([[["src/content/post.md"], "publish"]]);
    } finally {
      await ws.dispose();
    }
  });
});
