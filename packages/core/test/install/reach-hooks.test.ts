/**
 * The site's hooks, run by the editor before a push from its copy (tests 56
 * to 61), and refusals (62): the hooks get nothing of the
 * key, see what `git push` would show them, and the push then replaces exactly
 * what they were told about, or is refused.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listenToCopy, type CopyEvent } from "../../src/install/copy";
import { hookRoute, setHookRoute } from "../../src/install/prepush";
import { forgetCutValues } from "../../src/workspace/key-shapes";
import { connectSite, copyOf, editPage, HOST_KINDS, hostedSite, IS_LINUX, NEWEST_GIT, publishElsewhere, runAsync, safeDir, sh, tempDir, wait } from "./reach-helpers";

afterEach(() => {
  listenToCopy(null);
  forgetCutValues();
});

function hookFile(checkout: string, body: string, name = "pre-push"): string {
  const path = join(checkout, ".git", "hooks", name);

  mkdirSync(join(checkout, ".git", "hooks"), { recursive: true });
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

function keyFolder(home: string): string | null {
  const base = existsSync("/dev/shm") ? "/dev/shm" : process.env.TMPDIR || "/tmp";
  const prefix = `galley-k-${createHash("sha256").update(home).digest("hex").slice(0, 12)}-`;
  const name = readdirSync(base).find((entry) => entry.startsWith(prefix));

  return name ? join(base, name) : null;
}

describe.runIf(IS_LINUX)("the site's hooks", () => {
  for (const kind of HOST_KINDS) {
    it(`56: the site's hooks and a key never meet (${kind})`, async () => {
      const hosted = await hostedSite({ kind });
      const site = await hosted.site();
      const out = safeDir("hook-out-");
      const folder = keyFolder(hosted.target.home)!;
      const body = [
        `env > '${out}/env'`,
        `ls -laR '${folder}' > '${out}/keys' 2>&1`,
        `ls -la '${copyOf(hosted.target)}' > '${out}/copy' 2>&1`,
        `ps -eo args > '${out}/ps'`,
        `printf 'protocol=https\\nhost=%s\\n\\n' '${new URL(hosted.address).host}' | GIT_TERMINAL_PROMPT=0 git credential fill > '${out}/fill' 2>&1`,
        "exit 0",
      ].join("\n");

      hookFile(hosted.checkout, body);
      if (NEWEST_GIT) {
        // git appends the hook's arguments to the command: the comment takes them.
        sh(hosted.checkout, "config", "hook.with space.command", `cat >/dev/null; env > '${out}/env-config' #`);
        sh(hosted.checkout, "config", "hook.with space.event", "pre-push");
      }
      editPage(hosted.checkout);
      const hooked = await site.publish({ message: "Hooked" });

      if (!hooked.pushed) throw new Error(JSON.stringify(hooked));
      const env = readFileSync(join(out, "env"), "utf8");

      for (const name of ["GIT_ASKPASS", "SSH_ASKPASS", "GIT_SSH_COMMAND"]) expect(env).not.toMatch(new RegExp(`^${name}=`, "m"));
      expect(env).not.toMatch(/credential\.helper|!\/bin\/sh/);
      expect(env).not.toContain(hosted.key);
      expect(readFileSync(join(out, "keys"), "utf8")).not.toMatch(/answer|taken/);
      // No git process of this install's talking to the code host (other tests' may run beside it).
      expect(readFileSync(join(out, "ps"), "utf8").split("\n").filter((line) => /remote-https|git-remote/.test(line) && line.includes(hosted.address))).toEqual([]);
      expect(readFileSync(join(out, "fill"), "utf8")).not.toContain(hosted.key);
      if (NEWEST_GIT) expect(readFileSync(join(out, "env-config"), "utf8")).not.toContain(hosted.key);
      // A hook's exit decides.
      hookFile(hosted.checkout, "exit 1");
      editPage(hosted.checkout);
      expect(await site.publish({ message: "Stopped" })).toMatchObject({ ok: true, pushed: false });
    });
  }

  it("57: the hook's arguments, input and environment are what git push itself gives it; on 2.39 the route without --to-stdin", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    const out = safeDir("fidelity-");
    let n = 0;

    hookFile(hosted.checkout, `n=$(ls '${out}' | grep -c 'args$')\necho "$*" > '${out}/'$n.args\ncat > '${out}/'$n.in\nenv | sort | grep -vE '^(_|SHLVL|OLDPWD)=' > '${out}/'$n.env\npwd > '${out}/'$n.pwd\nexit 0`);
    expect(await hookRoute()).toBe(NEWEST_GIT ? "to-stdin" : "direct");
    // The editor's run, for a publish.
    editPage(hosted.checkout);
    const record = sh(copyOf(hosted.target), "rev-parse", "refs/heads/main");

    await site.publish({ message: "Fidelity" });
    const head = sh(hosted.checkout, "rev-parse", "HEAD");
    const files = () => readdirSync(out).sort();

    expect(readFileSync(join(out, `${n}.args`), "utf8").trim()).toBe(`origin ${hosted.address}`);
    expect(readFileSync(join(out, `${n}.in`), "utf8")).toBe(`refs/heads/main ${head} refs/heads/main ${record}\n`);
    const editorEnv = readFileSync(join(out, `${n}.env`), "utf8");

    n = files().length / 4;
    // git push itself, with hooks on, against a bare repository with the same history, from the same repository.
    const twin = join(tempDir("twin-"), "t.git");

    execFileSync("git", ["clone", "-q", "--bare", hosted.bare, twin]);
    sh(twin, "update-ref", "refs/heads/main", record);
    sh(hosted.checkout, "remote", "add", "twin", twin);
    const plain = await runAsync("git", ["push", "twin", "refs/heads/main:refs/heads/main"], {
      cwd: hosted.checkout,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_LITERAL_PATHSPECS: "1", GIT_PAGER: "cat", PAGER: "cat", GIT_EDITOR: ":", GIT_MERGE_AUTOEDIT: "no", LC_ALL: "C", LANG: "C" },
    });

    expect(plain.code, plain.stderr).toBe(0);
    expect(readFileSync(join(out, `${n}.in`), "utf8")).toBe(`refs/heads/main ${head} refs/heads/main ${record}\n`);
    expect(readFileSync(join(out, `${n}.pwd`), "utf8")).toBe(readFileSync(join(out, "0.pwd"), "utf8"));
    const names = (text: string) =>
      text
        .split("\n")
        .map((line) => line.split("=")[0])
        .filter(Boolean)
        .sort();

    expect(names(editorEnv)).toEqual(names(readFileSync(join(out, `${n}.env`), "utf8")));
  });

  it("57: a branch the host lacks and a review branch are told all zeros", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    const out = join(safeDir("zeros-"), "in");

    hookFile(hosted.checkout, `cat >> '${out}'\nexit 0`);
    editPage(hosted.checkout);
    const review = await site.publish({ message: "Review", mode: "pull-request" });

    expect(review.pushed).toBe(true);
    expect(readFileSync(out, "utf8")).toMatch(new RegExp(`^refs/heads/${review.branch!.replace(/[/.]/g, "\\$&")} [0-9a-f]{40} refs/heads/${review.branch!.replace(/[/.]/g, "\\$&")} 0{40}\\n$`));
  });

  it.runIf(NEWEST_GIT)("57: several hooks each get the whole input from a regular file, also when the first exits 3 without reading; the file is gone after", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    const out = safeDir("several-");

    hookFile(hosted.checkout, `cat > '${out}/file'\nexit 0`);
    sh(hosted.checkout, "config", "hook.first.command", "exit 3");
    sh(hosted.checkout, "config", "hook.first.event", "pre-push");
    sh(hosted.checkout, "config", "hook.second.command", `cat > '${out}/second'; ls -l /proc/self/fd/0 > '${out}/second.fd' 2>&1`);
    sh(hosted.checkout, "config", "hook.second.event", "pre-push");
    editPage(hosted.checkout);
    const head = sh(hosted.bare, "rev-parse", "main");
    const published = await site.publish({ message: "Several" });

    expect(published).toMatchObject({ ok: true, pushed: false });
    expect(sh(hosted.bare, "rev-parse", "main")).toBe(head);
    const line = readFileSync(join(out, "second"), "utf8");

    expect(line).toMatch(/^refs\/heads\/main [0-9a-f]{40} refs\/heads\/main [0-9a-f]{40}\n$/);
    expect(readFileSync(join(out, "file"), "utf8")).toBe(line);
    const fd = readFileSync(join(out, "second.fd"), "utf8");
    const input = /-> (.*)$/m.exec(fd)?.[1] ?? "";

    expect(input.startsWith(hosted.target.home)).toBe(false);
    expect(existsSync(input)).toBe(false);
  });

  it("57: on the route without --to-stdin the one hook gets the lines; a hook that is a link runs; a relative core.hooksPath is read from the top", async () => {
    setHookRoute("direct");
    try {
      const hosted = await hostedSite();
      const site = await hosted.site();
      const out = join(safeDir("direct-"), "in");
      const real = join(safeDir("real-hook-"), "pre-push");

      writeFileSync(real, `#!/bin/sh\ncat > '${out}'\nexit 0\n`);
      chmodSync(real, 0o755);
      mkdirSync(join(hosted.checkout, ".husky"), { recursive: true });
      symlinkSync(real, join(hosted.checkout, ".husky", "pre-push"));
      sh(hosted.checkout, "config", "core.hooksPath", ".husky");
      editPage(hosted.checkout);
      expect(await site.publish({ message: "Linked" })).toMatchObject({ pushed: true });
      expect(readFileSync(out, "utf8")).toMatch(/^refs\/heads\/main [0-9a-f]{40} refs\/heads\/main [0-9a-f]{40}\n$/);
    } finally {
      setHookRoute(null);
    }
  });

  it("58: a hook that fails: nothing handed over or pushed, its output shown with any kept key cut", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    const copy = copyOf(hosted.target);
    const packs = readdirSync(join(copy, "objects", "pack"));

    hookFile(hosted.checkout, `echo "checks failed near ${hosted.key}" >&2\nexit 1`);
    editPage(hosted.checkout);
    const head = sh(hosted.bare, "rev-parse", "main");
    const published = await site.publish({ message: "Failing" });

    expect(published).toMatchObject({ ok: true, pushed: false, pushError: expect.stringMatching(/site's own checks stopped/) });
    expect(published.detail).toContain("checks failed near [redacted]");
    expect(published.detail).not.toContain(hosted.key);
    expect(sh(hosted.bare, "rev-parse", "main")).toBe(head);
    expect(readdirSync(join(copy, "objects", "pack"))).toEqual(packs);
  });

  it("59: core.hooksPath set by husky: the hook it names is the one run", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    const out = safeDir("husky-");

    mkdirSync(join(hosted.checkout, ".husky"), { recursive: true });
    writeFileSync(join(hosted.checkout, ".husky", "pre-push"), `#!/bin/sh\ntouch '${out}/husky'\n`);
    chmodSync(join(hosted.checkout, ".husky", "pre-push"), 0o755);
    hookFile(hosted.checkout, `touch '${out}/default'`);
    sh(hosted.checkout, "config", "core.hooksPath", ".husky");
    editPage(hosted.checkout);
    await site.publish({ message: "Husky" });
    expect(existsSync(join(out, "husky"))).toBe(true);
    expect(existsSync(join(out, "default"))).toBe(false);
  });

  it("60: the lease and the ancestry check are made against the copy's record", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();

    // Moved forward between the look and the push (the hook runs in between): refused, stale.
    hookFile(hosted.checkout, `[ -e '${hosted.bare}/moved' ] || { touch '${hosted.bare}/moved'; d=$(mktemp -d); git clone -q '${hosted.bare}' "$d" && cd "$d" && git -c user.name=o -c user.email=o@o commit -q --allow-empty -m other && git push -q origin HEAD:main; }\nexit 0`);
    editPage(hosted.checkout);
    const forward = await site.publish({ message: "Lease" });

    expect(forward).toMatchObject({ ok: true, pushed: false, pushError: expect.stringMatching(/Someone else published/) });
    expect(sh(hosted.bare, "log", "-1", "--format=%s", "main")).toBe("other");
    rmSync(join(hosted.checkout, ".git", "hooks", "pre-push"));
    // Moved back by a force-push elsewhere: refused, by the ancestry check or the lease, for send.
    await site.checkGit();
    sh(hosted.checkout, "reset", "-q", "--hard", "refs/remotes/origin/main");
    editPage(hosted.checkout);
    expect(await site.publish({ message: "Ahead" })).toMatchObject({ pushed: true });
    sh(hosted.bare, "update-ref", "refs/heads/main", sh(hosted.bare, "rev-parse", "main~1"));
    editPage(hosted.checkout);
    sh(hosted.checkout, "commit", "-q", "-am", "Local");
    expect(await site.send()).toMatchObject({ pushed: false });
    // The site's tracking ref moved between the look and the push: no effect.
    await site.checkGit();
    sh(hosted.checkout, "reset", "-q", "--hard", "refs/remotes/origin/main");
    hookFile(hosted.checkout, `git update-ref refs/remotes/origin/main $(git rev-parse HEAD~1 2>/dev/null || git rev-parse HEAD)\nexit 0`);
    editPage(hosted.checkout);
    expect(await site.publish({ message: "Unmoved" })).toMatchObject({ pushed: true });
    expect(sh(hosted.bare, "log", "-1", "--format=%s", "main")).toBe("Unmoved");
    // Nothing moved: the push succeeds and the record moves to it.
    expect(sh(copyOf(hosted.target), "rev-parse", "refs/heads/main")).toBe(sh(hosted.bare, "rev-parse", "main"));
  });

  it("60: a new branch the host gained meanwhile refuses a review push (empty lease)", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();

    hookFile(hosted.checkout, `read l o r rest\nb=\${r#refs/heads/}\ngit push -q --no-verify '${hosted.bare}' "HEAD:refs/heads/$b"\nexit 0`);
    editPage(hosted.checkout);
    const review = await site.publish({ message: "Taken", mode: "pull-request" });

    expect(review.pushed).toBe(false);
  });

  it("60: what reaches the code host is the checked object id, whatever the outgoing ref is moved to", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    const copy = copyOf(hosted.target);
    const decoy = execFileSync("git", ["commit-tree", "-m", "decoy", sh(copy, "rev-parse", "HEAD^{tree}")], { cwd: copy, env: { ...process.env, GIT_DIR: copy, GIT_AUTHOR_NAME: "d", GIT_AUTHOR_EMAIL: "d@d", GIT_COMMITTER_NAME: "d", GIT_COMMITTER_EMAIL: "d@d" }, encoding: "utf8" }).trim();
    const events: CopyEvent[] = [];

    listenToCopy((event) => {
      events.push(event);
      if (event.kind === "git" && event.args[0] === "merge-base") {
        const ref = execFileSync("git", ["for-each-ref", "--format=%(refname)", "refs/galley/outgoing/"], { cwd: copy, env: { ...process.env, GIT_DIR: copy }, encoding: "utf8" }).trim();

        if (ref) execFileSync("git", ["update-ref", ref, decoy], { cwd: copy, env: { ...process.env, GIT_DIR: copy } });
      }
    });
    editPage(hosted.checkout);
    const published = await site.publish({ message: "Checked id" });

    expect(published.pushed).toBe(true);
    expect(sh(hosted.bare, "rev-parse", "main")).toBe(published.commit);
    expect(sh(hosted.bare, "log", "-1", "--format=%s", "main")).toBe("Checked id");
  });

  it("61: a publish's commit hooks and pre-push run before its hand-over and push; a look meanwhile isn't held back", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    const out = safeDir("order-");
    const events: string[] = [];

    hookFile(hosted.checkout, `echo commit >> '${out}/order'`, "pre-commit");
    hookFile(hosted.checkout, `echo pre-push >> '${out}/order'\ntouch '${out}/running'\nsleep 2\nrm '${out}/running'`);
    listenToCopy((event) => {
      if (event.kind === "git" && ["index-pack", "push"].includes(event.args[0]!)) events.push(`${event.args[0]}:${existsSync(join(out, "order")) ? readFileSync(join(out, "order"), "utf8").trim().split("\n").join(",") : ""}`);
    });
    let lookedWhileRunning = false;

    hosted.host.intercept = (req) => {
      if (req.url?.includes("upload-pack") && existsSync(join(out, "running"))) lookedWhileRunning = true;
      return false;
    };
    editPage(hosted.checkout);
    const publishing = site.publish({ message: "Ordered" });

    while (!existsSync(join(out, "running"))) await wait(20);
    // The look reaches the code host while the hook still runs (reading the files' state afterwards waits for the publish).
    const looking = site.checkGit();

    while (!lookedWhileRunning && existsSync(join(out, "running"))) await wait(20);
    expect(lookedWhileRunning).toBe(true);
    await looking;
    expect((await publishing).pushed).toBe(true);
    expect(readFileSync(join(out, "order"), "utf8").trim().split("\n")).toEqual(["commit", "pre-push"]);
    expect(events.filter((event) => event.startsWith("index-pack") || event.startsWith("push"))).toEqual(["index-pack:commit,pre-push", "push:commit,pre-push"]);
  });
});

describe.runIf(IS_LINUX)("refusals", () => {
  it("62: 401 once: forgotten, run again, retried once with the same lease, the hook ran once; 401 twice: the editor's sentence, two runs; 403: no retry", async () => {
    const hosted = await hostedSite({ connect: false, body: (key, marker) => `echo run >> '${marker}'\nn=$(wc -l < '${marker}' | tr -d ' ')\nprintf '%s\\n' "${key}-$n"` });
    const out = join(safeDir("hookruns-"), "runs");
    const events: CopyEvent[] = [];
    let refuse = 1;

    // The first key the program prints is refused once at the push; every later key is good.
    hosted.host.judge = (_user, password) => {
      if (!password.startsWith(hosted.key)) return 401;
      if (refuse > 0 && hosted.host.requests.at(-1)?.path.includes("receive-pack")) {
        refuse -= 1;
        return 401;
      }
      return "ok";
    };
    const connected = await connectSite(hosted.target, { repository: hosted.address, access: "token" });

    expect(connected.state).toBe("done");
    const site = await hosted.site();

    hookFile(hosted.checkout, `echo ran >> '${out}'`);
    listenToCopy((event) => events.push(event));
    const runs = hosted.runs();

    editPage(hosted.checkout);
    expect(await site.publish({ message: "Retried" })).toMatchObject({ pushed: true });
    expect(hosted.runs()).toBe(runs + 1);
    expect(readFileSync(out, "utf8").trim().split("\n")).toHaveLength(1);
    const pushes = events.filter((event): event is Extract<CopyEvent, { kind: "git" }> => event.kind === "git" && event.args[0] === "push");

    expect(pushes).toHaveLength(2);
    expect(pushes[0]!.args).toEqual(pushes[1]!.args);
    // Refused twice (send: no look first): the kept key, then one fresh run; the editor's sentence.
    hosted.host.judge = () => 401;
    editPage(hosted.checkout);
    sh(hosted.checkout, "commit", "-q", "-am", "Refused twice");
    const before = hosted.runs();
    const seen = hosted.host.requests.length;
    const twice = await site.send();

    expect(twice).toMatchObject({ pushed: false, pushError: "The code host didn't accept the access key this editor was given." });
    expect(hosted.runs() - before).toBe(1);
    expect(new Set(hosted.host.requests.slice(seen).map((one) => one.password).filter(Boolean)).size).toBe(2);
    // 403: forgotten, no retry.
    hosted.host.judge = () => 403;
    await wait(10);
    editPage(hosted.checkout);
    const forbidden = await site.send();

    expect(forbidden.pushed).toBe(false);
  });

  it("62: first run's site-side steps failing after the copy's fetch: its folder is emptied and they are tried again", async () => {
    const hosted = await hostedSite({ connect: false });
    const dir = safeDir("fail-once-");
    const flag = join(dir, "failed");
    const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();

    writeFileSync(join(dir, "git"), `#!/bin/sh\ncase "$*" in *checkout*) [ -e '${flag}' ] || { touch '${flag}'; exit 1; };; esac\nexec '${real}' "$@"\n`);
    chmodSync(join(dir, "git"), 0o755);
    const saved = process.env.PATH;

    process.env.PATH = `${dir}:${saved}`;
    try {
      const job = await hosted.target.install.connect({ repository: hosted.address, access: "token" });

      await hosted.target.install.idle();
      expect(hosted.target.install.job(job.id)?.state).toBe("done");
    } finally {
      process.env.PATH = saved;
    }
    expect(existsSync(flag)).toBe(true);
    expect(sh(hosted.checkout, "rev-parse", "HEAD")).toBe(sh(hosted.bare, "rev-parse", "main"));
  });
});

export { publishElsewhere };
