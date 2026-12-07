/**
 * The hand-over between the site's repository and the editor's copy (tests 50
 * to 55): versions cross as a pack on a pipe this process
 * holds, into the copy through `index-pack --strict` and a quarantine, and the
 * one named ref is set by object id. Neither repository starts a git process
 * in the other.
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isObjectId, listenToCopy, readRecordAddress, type CopyEvent } from "../../src/install/copy";
import { forgetCutValues } from "../../src/workspace/key-shapes";
import { badCommit, copyOf, editPage, hostedSite, IS_LINUX, operatorConfig, publishElsewhere, runAsync, safeDir, sh, tempDir } from "./reach-helpers";

afterEach(() => {
  listenToCopy(null);
  forgetCutValues();
});

/** A `git` first on PATH (for the site's side too) that records each call and can stand in for one. */
function wrapGit(script: string): { dir: string; log: string } {
  const dir = safeDir("wrap-");
  const log = join(dir, "calls");
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();

  writeFileSync(join(dir, "git"), `#!/bin/sh\nREAL='${real}'\nprintf '%s\\t%s\\t%s\\n' "$PWD" "\${GIT_DIR:-}" "$*" >> '${log}'\n${script}\nexec "$REAL" "$@"\n`);
  chmodSync(join(dir, "git"), 0o755);
  writeFileSync(log, "");
  return { dir, log };
}

async function withPath<T>(dir: string, run: () => Promise<T>): Promise<T> {
  const saved = process.env.PATH;

  process.env.PATH = `${dir}:${saved}`;
  try {
    return await run();
  } finally {
    process.env.PATH = saved;
  }
}

/** What the copy's objects hold that a refused hand-over could have left. */
function leftovers(copy: string): string[] {
  const objects = readdirSync(join(copy, "objects"));

  return [...objects.filter((name) => name.startsWith("incoming-") || name.startsWith("tmp_")), ...readdirSync(join(copy, "objects", "pack")).filter((name) => name.startsWith("tmp_"))];
}

function packs(copy: string): string[] {
  return readdirSync(join(copy, "objects", "pack")).filter((name) => name.endsWith(".pack")).sort();
}

describe.runIf(IS_LINUX)("the hand-over", () => {
  it("50: first run makes the copy, then the site from a pack with no key, exactly as a clone of the host would leave it", async () => {
    const hosted = await hostedSite({ files: { "package.json": "{}\n", "src/content/pages/index.md": "---\ntitle: Home\n---\nHi\n", "a/b/c.md": "deep\n" } });
    const copy = copyOf(hosted.target);
    const clone = join(tempDir("clone-"), "c");
    const cloned = await runAsync("git", ["-c", `credential.helper=!f() { echo username=x-access-token; echo password=${hosted.key}; }; f`, "clone", "-q", hosted.address, clone], {
      env: { PATH: process.env.PATH, HOME: tempDir("clone-home-"), GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", ...operatorConfig(hosted.host) },
    });

    expect(cloned.code, cloned.stderr).toBe(0);
    for (const args of [["symbolic-ref", "HEAD"], ["rev-parse", "HEAD"], ["rev-parse", "refs/remotes/origin/main"], ["config", "branch.main.remote"], ["config", "branch.main.merge"], ["remote", "get-url", "origin"], ["ls-files", "-s"], ["status", "--porcelain"]]) {
      expect(sh(hosted.checkout, ...args), args.join(" ")).toBe(sh(clone, ...args));
    }
    expect(sh(hosted.checkout, "rev-parse", "refs/remotes/origin/main")).toBe(sh(copy, "rev-parse", "refs/heads/main"));
    expect(readFileSync(join(hosted.checkout, "a", "b", "c.md"), "utf8")).toBe("deep\n");
    expect(readFileSync(join(hosted.checkout, ".git", "config"), "utf8")).not.toContain(hosted.key);
  });

  it("50: a starter: emptiness checked in the copy, its first version handed over and pushed from the copy with an empty lease", async () => {
    const hosted = await hostedSite({ empty: true, connect: false });
    const events: CopyEvent[] = [];

    listenToCopy((event) => events.push(event));
    const job = await hosted.target.install.connect({ repository: hosted.address, access: "token", starter: { id: "tiny", name: "Harbour" } });

    await hosted.target.install.idle();
    expect(hosted.target.install.job(job.id)?.state, hosted.target.install.job(job.id)?.detail).toBe("done");
    expect(sh(hosted.bare, "log", "-1", "--format=%s", "main")).toMatch(/Harbour/);
    const push = events.find((event) => event.kind === "git" && event.args[0] === "push");

    expect(push?.kind === "git" && push.args).toContain("--force-with-lease=refs/heads/main:");
    expect(events.findIndex((event) => event.kind === "git" && event.args[0] === "ls-remote")).toBeLessThan(events.indexOf(push!));
    expect(sh(hosted.checkout, "rev-parse", "refs/remotes/origin/main")).toBe(sh(hosted.bare, "rev-parse", "main"));
    expect(sh(hosted.checkout, "config", "branch.main.merge")).toBe("refs/heads/main");
  });

  it("51: look, Get latest, a round, publish, send, review branch and undo move versions through the copy; no git process crosses", async () => {
    const wrap = wrapGit("");
    const hosted = await hostedSite();
    const site = await hosted.site();
    const copy = copyOf(hosted.target);

    await withPath(wrap.dir, async () => {
      // Look and Get latest.
      publishElsewhere(hosted.bare);
      expect((await site.checkGit()).behind).toBe(1);
      expect((await site.pull()).behind).toBe(0);
      // A round.
      publishElsewhere(hosted.bare);
      const round = await site.catchUp();

      expect(round?.brought).toBe(1);
      // Publish (a file of its own, so that undoing it later meets no other change).
      writeFileSync(join(hosted.checkout, "src", "content", "pages", "undo-me.md"), "---\ntitle: Undo me\n---\n");
      const published = await site.publish({ message: "Published" });

      expect(published).toMatchObject({ ok: true, pushed: true });
      expect((await site.gitStatus()).ahead).toBe(0);
      // Send: a version kept here when the host refused, sent later.
      writeFileSync(join(hosted.bare, "hooks", "pre-receive"), "#!/bin/sh\nexit 1\n");
      chmodSync(join(hosted.bare, "hooks", "pre-receive"), 0o755);
      editPage(hosted.checkout);
      expect(await site.publish({ message: "Kept" })).toMatchObject({ ok: true, pushed: false });
      expect((await site.gitStatus()).ahead).toBe(1);
      rmSync(join(hosted.bare, "hooks", "pre-receive"));
      expect(await site.send()).toMatchObject({ ok: true, pushed: true });
      expect(sh(hosted.bare, "log", "-1", "--format=%s", "main")).toBe("Kept");
      // A review branch.
      editPage(hosted.checkout);
      const review = await site.publish({ message: "For review", mode: "pull-request" });

      if (!review.ok || !review.pushed) throw new Error(JSON.stringify(review));
      expect(sh(hosted.bare, "log", "-1", "--format=%s", review.branch!)).toBe("For review");
      expect(sh(copy, "for-each-ref", "--format=%(refname)", "refs/heads/")).toBe("refs/heads/main");
      // Undo.
      const undone = await site.revert(published.commit!);

      expect(undone).toMatchObject({ ok: true, pushed: true });
      expect(sh(hosted.bare, "log", "-1", "--format=%s", "main")).toMatch(/^Undo/);
    });
    // (A commit message may hold a line break: only whole records are read.)
    const calls = readFileSync(wrap.log, "utf8")
      .split("\n")
      .map((line) => line.split("\t"))
      .filter((fields): fields is [string, string, string] => fields.length === 3 && fields[0]!.startsWith("/"));

    expect(calls.length).toBeGreaterThan(20);
    for (const [cwd, gitDir, args] of calls) {
      const inCopy = gitDir.startsWith(hosted.target.mirror) || cwd.startsWith(hosted.target.mirror);

      if (inCopy) expect(args, args).not.toContain(hosted.target.home);
      else expect(`${cwd} ${gitDir} ${args}`, args).not.toContain(hosted.target.mirror);
    }
  });

  it("52: the site's settings can't reach into the copy; controls: a plain local fetch or push between them shows each", async () => {
    const siteHome = tempDir("site-home-");
    const hosted = await hostedSite({ processEnv: { ...process.env, HOME: siteHome } });
    const site = await hosted.site();
    const copy = copyOf(hosted.target);
    const marker = join(safeDir("marker-"), "ran");
    const hook = join(safeDir("hook-"), "pack-hook");

    writeFileSync(hook, `#!/bin/sh\ntouch '${marker}'\nexec "$@"\n`);
    chmodSync(hook, 0o755);
    writeFileSync(join(siteHome, ".gitconfig"), `[uploadpack]\n\tpackObjectsHook = ${hook}\n[receive]\n\tfsckObjects = false\n[transfer]\n\tfsckObjects = false\n[push]\n\tfollowTags = true\n`);
    const saved = { HOME: process.env.HOME, GLOBAL: process.env.GIT_CONFIG_GLOBAL };
    const controlEnv: NodeJS.ProcessEnv = { ...process.env, HOME: siteHome };

    delete controlEnv.GIT_CONFIG_GLOBAL;
    // The site's own git reads its HOME's settings, as it would on a server.
    process.env.HOME = siteHome;
    process.env.GIT_CONFIG_GLOBAL = join(siteHome, ".gitconfig");
    try {
      // Controls, as draft designs did it: a local fetch from the site's repository of the copy runs the site's hook in the copy.
      const scratch = join(tempDir("scratch-"), "s.git");

      execFileSync("git", ["init", "-q", "--bare", scratch]);
      execFileSync("git", ["fetch", "-q", copy, "+refs/heads/main:refs/heads/x"], { cwd: scratch, env: { ...controlEnv, GIT_DIR: scratch } });
      expect(existsSync(marker)).toBe(true);
      rmSync(marker);
      // receive.fsckObjects=false and followTags from the site's HOME, in a local push into a copy of the copy: a bad commit and a tag go in.
      const twin = join(tempDir("twin-"), "t.git");

      execFileSync("git", ["clone", "-q", "--bare", copy, twin]);
      const bad = badCommit(hosted.checkout, "dotgit");

      sh(hosted.checkout, "tag", "-a", "-m", "t", "v-planted");
      execFileSync("git", ["push", "-q", twin, `${bad}:refs/heads/main`], { cwd: hosted.checkout, env: controlEnv });
      expect(sh(twin, "rev-parse", "refs/heads/main")).toBe(bad);
      expect(sh(twin, "tag", "-l")).toContain("v-planted");
      sh(hosted.checkout, "reset", "-q", "--hard", "refs/remotes/origin/main");
      // The editor: no marker, every bad commit refused by index-pack --strict, nothing pushed, nothing left; a good one goes.
      for (const kind of ["dotgit", "dotdot", "gitmodules", "noemail"] as const) {
        const packsBefore = packs(copy);
        const head = sh(hosted.bare, "rev-parse", "main");

        badCommit(hosted.checkout, kind);
        const sent = await site.send();

        expect(sent, kind).toMatchObject({ pushed: false, pushError: expect.stringMatching(/damaged in the site's version history/) });
        expect(sh(hosted.bare, "rev-parse", "main"), kind).toBe(head);
        expect(packs(copy), kind).toEqual(packsBefore);
        expect(leftovers(copy), kind).toEqual([]);
        execFileSync("git", ["fsck", "--strict", "--no-dangling"], { cwd: copy, env: { ...process.env, GIT_DIR: copy } });
        sh(hosted.checkout, "reset", "-q", "--hard", "refs/remotes/origin/main");
      }
      badCommit(hosted.checkout, "good");
      expect(await site.send()).toMatchObject({ pushed: true });
      expect(existsSync(marker)).toBe(false);
      expect(sh(copy, "for-each-ref", "refs/tags/")).toBe("");
    } finally {
      process.env.HOME = saved.HOME;
      process.env.GIT_CONFIG_GLOBAL = saved.GLOBAL;
    }
  });

  it("52: a pack larger than the limit is refused by --max-input-size, both sides stopped, nothing named", async () => {
    const hosted = await hostedSite({ limits: { copy: { maxInputSize: 2048 } } });
    const site = await hosted.site();
    const copy = copyOf(hosted.target);
    const head = sh(hosted.bare, "rev-parse", "main");

    writeFileSync(join(hosted.checkout, "src", "content", "pages", "big.md"), `${randomBytes(8000).toString("base64")}\n`);
    const published = await site.publish({ message: "Too big" });

    expect(published).toMatchObject({ ok: true, pushed: false, pushError: expect.stringMatching(/damaged in the site's version history/) });
    expect(sh(hosted.bare, "rev-parse", "main")).toBe(head);
    expect(leftovers(copy)).toEqual([]);
    expect(sh(copy, "for-each-ref", "--format=%(refname)")).toBe("refs/heads/main");
    expect(hosted.target.log.join("\n")).toMatch(/larger than the hand-over limit/);
  });

  it("52: the two-step row: a tree refused at index-pack's last step, then a pack of only a commit on that tree, is refused too", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    const copy = copyOf(hosted.target);
    const first = badCommit(hosted.checkout, "gitmodules");

    expect(await site.send()).toMatchObject({ pushed: false });
    const tree = sh(hosted.checkout, "rev-parse", `${first}^{tree}`);
    const second = execFileSync("git", ["hash-object", "-t", "commit", "-w", "--stdin"], { cwd: hosted.checkout, input: `tree ${tree}\nparent ${sh(hosted.checkout, "rev-parse", "refs/remotes/origin/main")}\nauthor A <a@a> 1 +0000\ncommitter A <a@a> 1 +0000\n\ntwo\n`, encoding: "utf8" }).trim();

    sh(hosted.checkout, "update-ref", "refs/heads/main", second);
    // The site's pack-objects is made to send only the commit, as if the copy already had its tree.
    const wrap = wrapGit(`case "$*" in *pack-objects*) [ -z "$GIT_DIR" ] && { cat; echo "^${first}"; } | "$REAL" "$@"; exit $?;; esac`);
    const sent = await withPath(wrap.dir, () => site.send());

    expect(sent).toMatchObject({ pushed: false, pushError: expect.stringMatching(/damaged in the site's version history/) });
    expect(sh(copy, "for-each-ref", "--format=%(refname)")).toBe("refs/heads/main");
    expect(() => sh(copy, "cat-file", "-e", tree)).toThrow();
    expect(leftovers(copy)).toEqual([]);
  });

  it("52: an object id reported as a ref name, :/x or main^{tree} is refused before any git call", async () => {
    for (const bad of ["refs/heads/main", ":/x", "main^{tree}", "a".repeat(39), "A".repeat(40)]) expect(isObjectId(bad, "sha1"), bad).toBe(false);
    const hosted = await hostedSite();
    const events: CopyEvent[] = [];

    listenToCopy((event) => events.push(event));
    const pushed = await hosted.target.install.copy.remote().push({ top: hosted.checkout, remote: "origin", branch: "main", commit: "main^{tree}", localRef: "refs/heads/main", newBranch: false });

    expect(pushed.pushed).toBe(false);
    expect(events.filter((event) => event.kind === "git" && ["index-pack", "push", "update-ref"].includes(event.args[0]!))).toEqual([]);
  });

  it("53 (one user): install.json as a FIFO or a link counts as differing, without blocking; a moved tracking ref is caught; a swapped pack-objects names nothing else", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    const record = join(hosted.target.home, "install.json");
    const real = readFileSync(record, "utf8");

    rmSync(record);
    mkfifoSyncSafe(record);
    expect(readRecordAddress(hosted.target.home)).toEqual({ kind: "unreadable" });
    rmSync(record);
    const elsewhere = join(tempDir("rec-"), "install.json");

    writeFileSync(elsewhere, real);
    symlinkSync(elsewhere, record);
    expect(readRecordAddress(hosted.target.home)).toEqual({ kind: "unreadable" });
    expect((await site.checkGit()).checkProblem).toMatch(/pinned to/);
    rmSync(record);
    writeFileSync(record, real, { mode: 0o600 });
    // The site's tracking ref moved right after the hand-over set it.
    publishElsewhere(hosted.bare);
    const other = sh(hosted.checkout, "rev-parse", "HEAD");
    const mover = wrapGit(`case "$*" in *"update-ref refs/remotes/origin/main"*) "$REAL" "$@"; "$REAL" -C "${hosted.checkout}" update-ref refs/remotes/origin/main ${other}; exit 0;; esac`);
    const moved = await withPath(mover.dir, () => site.checkGit());

    expect(moved.checkProblem).toBe("The site's version history didn't take the code host's versions as expected, so nothing was changed.");
    // A site-side pack-objects that sends another commit: the copy names only the id it was given.
    await site.checkGit();
    editPage(hosted.checkout);
    const decoy = sh(hosted.checkout, "commit-tree", "-p", "HEAD", "-m", "decoy", sh(hosted.checkout, "rev-parse", "HEAD^{tree}"));
    const swapper = wrapGit(`case "$*" in *pack-objects*) [ -z "$GIT_DIR" ] && { cat >/dev/null; echo "${decoy}"; } | "$REAL" "$@"; exit $?;; esac`);
    const published = await withPath(swapper.dir, () => site.publish({ message: "Swapped" }));

    expect(published.pushed).toBe(false);
    expect(sh(hosted.bare, "log", "-1", "--format=%s", "main")).not.toBe("decoy");
    expect(sh(copyOf(hosted.target), "for-each-ref", "--format=%(refname)")).toBe("refs/heads/main");
  });

  it("54: a tool of the site's that fetches origin itself reaches the host with no key", async () => {
    const hosted = await hostedSite();
    const before = hosted.host.requests.length;

    await runAsync("git", ["fetch", "origin"], { cwd: hosted.checkout, env: { PATH: process.env.PATH, HOME: tempDir("tool-home-"), GIT_TERMINAL_PROMPT: "0", ...operatorConfig(hosted.host) } });
    const after = hosted.host.requests.slice(before);

    expect(after.length).toBeGreaterThan(0);
    expect(after.every((seen) => seen.password === null)).toBe(true);
    expect((await (await hosted.site()).checkGit()).checkProblem).toBeUndefined();
  });

  it("55: the compare link and gh --repo use the pinned address, also after the site set origin elsewhere", async () => {
    const ghDir = safeDir("gh-");
    const ghLog = join(ghDir, "log");

    writeFileSync(join(ghDir, "gh"), `#!/bin/sh\nprintf '%s\\n' "$PWD|$*" >> '${ghLog}'\n[ "$1" = auth ] && exit 0\necho "https://github.test/owner/pull/1"\n`);
    chmodSync(join(ghDir, "gh"), 0o755);
    // An address gh and the compare link recognise: github.test, served by the fake host.
    const hosted = await hostedSite({ hostName: "github.test", repoPrefix: "owner/" });
    const site = await hosted.site();
    const path = new URL(hosted.address).pathname.replace(/^\//, "").replace(/\.git$/, "");

    sh(hosted.checkout, "remote", "set-url", "origin", "https://github.test/elsewhere/repo.git");
    editPage(hosted.checkout);
    const review = await withPath(ghDir, () => site.publish({ message: "Compare", mode: "pull-request" }));

    expect(review.pushed).toBe(true);
    const calls = readFileSync(ghLog, "utf8");

    expect(calls).toContain(`--repo github.test/${path}`);
    expect(calls).not.toContain("elsewhere");
    for (const line of calls.split("\n").filter(Boolean)) expect(line.split("|")[0]!.startsWith(hosted.checkout)).toBe(false);
    rmSync(join(ghDir, "gh"));
    editPage(hosted.checkout);
    const linked = await site.publish({ message: "Compare link", mode: "pull-request" });

    expect(linked.pullRequestUrl).toContain(`https://github.test/${path}/compare/`);
  });
});

function mkfifoSyncSafe(path: string): void {
  execFileSync("mkfifo", [path]);
}
