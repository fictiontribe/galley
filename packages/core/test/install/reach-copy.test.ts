/**
 * The editor's own copy of the repository (tests 1, 7, 16, 20 and 25 to 36): every call with the code host runs there, with settings
 * the editor writes, against real git and fake HTTPS hosts.
 */
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listenToCopy, type CopyEvent } from "../../src/install/copy";
import { runGit } from "../../src/workspace/git";
import { forgetCutValues } from "../../src/workspace/key-shapes";
import {
  attacker,
  badCommit,
  copyOf,
  editPage,
  everyFile,
  fakeHost,
  HOST_KINDS,
  hostedSite,
  hostRepository,
  IS_LINUX,
  NEWEST_GIT,
  operatorConfig,
  publishElsewhere,
  reachInstall,
  runAsync,
  safeDir,
  sh,
  tempDir,
  testCerts,
  wait,
} from "./reach-helpers";

afterEach(() => {
  listenToCopy(null);
  forgetCutValues();
});

const HAS_STRACE = (() => {
  try {
    execFileSync("strace", ["-V"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

/** A `git` first on PATH that writes down each call's arguments, folder and environment, then runs the real one. */
function recordingGitDir(options: { strace?: string } = {}): { dir: string; calls(): Array<{ args: string[]; cwd: string; env: Record<string, string> }> } {
  const dir = safeDir("bin-");
  const log = join(dir, "calls.jsonl");
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const run = options.strace ? `exec strace -f -qq -e trace=%file,%network,execve,execveat -o '${options.strace}.'$$ '${real}' "$@"` : `exec '${real}' "$@"`;

  writeFileSync(
    join(dir, "git"),
    `#!/bin/sh\n${JSON.stringify(process.execPath)} -e 'require("fs").appendFileSync(process.argv[1], JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), env: process.env }) + "\\n")' '${log}' "$@"\n${run}\n`
  );
  chmodSync(join(dir, "git"), 0o755);
  writeFileSync(log, "");
  return {
    dir,
    calls: () =>
      readFileSync(log, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { args: string[]; cwd: string; env: Record<string, string> }),
  };
}

/** What is in this install's key folder now (other installs' calls may be in flight beside it). */
function keyFolderEntries(home: string): string[] {
  const base = existsSync("/dev/shm") ? "/dev/shm" : process.env.TMPDIR || "/tmp";
  const prefix = `galley-k-${createHash("sha256").update(home).digest("hex").slice(0, 12)}-`;

  return readdirSync(base)
    .filter((name) => name.startsWith(prefix))
    .flatMap((name) => {
      try {
        return readdirSync(join(base, name)).map((entry) => join(base, name, entry));
      } catch {
        return [];
      }
    });
}

describe.runIf(IS_LINUX)("the editor's copy", () => {
  it("1: a stored key goes through the per-call helper, only to calls in the copy; nothing of it in the site's repository", async () => {
    const hosted = await hostedSite({ key: "stored" });
    const site = await hosted.site();

    editPage(hosted.checkout);
    expect(await site.publish({ message: "Stored key" })).toMatchObject({ ok: true, pushed: true });
    expect(sh(hosted.bare, "log", "-1", "--format=%s", "main")).toBe("Stored key");
    expect(hosted.host.keys()).toContain(hosted.key);
    expect(readFileSync(join(hosted.checkout, ".git", "config"), "utf8")).not.toContain(hosted.key);
    expect(sh(hosted.checkout, "remote", "get-url", "origin")).toBe(hosted.address);
    expect(keyFolderEntries(hosted.target.home)).toEqual([]);
    // A call that carries a key is refused anywhere but in the copy.
    await expect(runGit(hosted.checkout, ["fetch", "origin"], { network: true })).rejects.toThrow(/only in the editor's own copy/);
  });

  for (const kind of HOST_KINDS) {
    it(`7, 16: the program isn't run at start, only at the first keyed call; its user name reaches the host (${kind})`, async () => {
      const hosted = await hostedSite({ kind, connect: false, body: (key, marker) => `echo run >> '${marker}'\nprintf 'username=app-user\\npassword=${key}\\n'` });

      expect(hosted.runs()).toBe(0);
      const job = await hosted.target.install.connect({ repository: hosted.address, access: "token" });

      await hosted.target.install.idle();
      expect(hosted.target.install.job(job.id)?.state).toBe("done");
      expect(hosted.runs()).toBe(1);
      const site = await hosted.site();

      editPage(hosted.checkout);
      expect(await site.publish({ message: "As app-user" })).toMatchObject({ ok: true, pushed: true });
      const signed = hosted.host.requests.filter((seen) => seen.user !== null);

      expect(signed.every((seen) => seen.user === "app-user" && seen.password === hosted.key)).toBe(true);
      if (kind !== "never") expect(signed.length).toBeGreaterThan(0);
    });
  }

  it("16: without a user name, the code host's usual one", async () => {
    const hosted = await hostedSite();

    expect(hosted.host.requests.filter((seen) => seen.user !== null).map((seen) => seen.user)).toContain("x-access-token");
  });

  it("20: every keyed call had its own files, and none are left", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();

    await Promise.all([site.checkGit(), site.checkGit(), site.checkGit()]);
    editPage(hosted.checkout);
    await site.publish({ message: "Twenty" });
    expect(keyFolderEntries(hosted.target.home)).toEqual([]);
    expect(hosted.runs()).toBe(1);
  });

  it.runIf(HAS_STRACE)("25: what a call in the copy opens and runs (strace), with the site's settings planted; control: the same call reading HOME opens them", async () => {
    const trace = join(safeDir("trace-"), "t");
    const recorder = recordingGitDir({ strace: trace });
    const siteHome = tempDir("site-home-");

    for (const [path, text] of Object.entries({ ".gitconfig": "[http]\n\tproxy = http://127.0.0.2:9\n", ".config/git/config": "[x]\n\ty = 1\n", ".netrc": "machine git.test login a password b\n", ".ssh/config": "Host *\n", ".config/pkcs11/x": "" })) {
      mkdirSync(join(siteHome, path, ".."), { recursive: true });
      writeFileSync(join(siteHome, path), text);
    }
    const hosted = await hostedSite({ processEnv: { ...process.env, HOME: siteHome, XDG_CONFIG_HOME: join(siteHome, ".config"), PATH: `${recorder.dir}:${process.env.PATH}` } });
    const site = await hosted.site();

    writeFileSync(join(hosted.checkout, ".git", "config"), `${readFileSync(join(hosted.checkout, ".git", "config"), "utf8")}[http]\n\tproxy = http://127.0.0.2:9\n`);
    await site.checkGit();
    editPage(hosted.checkout);
    await site.publish({ message: "Traced" });
    const files = readdirSync(join(trace, "..")).filter((name) => name.startsWith("t."));
    const lines = files.flatMap((name) => readFileSync(join(trace, "..", name), "utf8").split("\n"));
    const touched = lines.flatMap((line) => [...line.matchAll(/"(\/[^"]*)"/g)].map((match) => match[1]!));

    expect(touched.length).toBeGreaterThan(0);
    for (const path of touched) {
      expect(path.startsWith(hosted.target.home), path).toBe(false);
      expect(path.startsWith(siteHome), path).toBe(false);
    }
    const programs = lines.map((line) => /execve\("([^"]+)"/.exec(line)?.[1]).filter((path): path is string => Boolean(path));

    for (const path of programs) expect(/\/git(-[a-z-]+)?$|\/(sh|mv|cat|rm|dash|bash)$/.test(path), path).toBe(true);
    const connects = lines.filter((line) => /connect\(/.test(line) && /AF_INET/.test(line));

    for (const line of connects) expect(line).toMatch(/127\.0\.0\.1/);
    // Control: the same kind of call, with the process's HOME and global settings, opens the site's files.
    const control = join(safeDir("trace-"), "c");

    await runAsync("strace", ["-f", "-qq", "-e", "trace=%file", "-o", control, "git", "ls-remote", hosted.address], { env: { PATH: process.env.PATH, HOME: siteHome, XDG_CONFIG_HOME: join(siteHome, ".config"), GIT_TERMINAL_PROMPT: "0" } });
    expect(readFileSync(control, "utf8")).toContain(join(siteHome, ".gitconfig"));
  });

  it("26: every call in the copy has the copy's environment; the copy is never cloned; the site's calls get no key", async () => {
    const recorder = recordingGitDir();
    const hosted = await hostedSite({ processEnv: { ...process.env, PATH: `${recorder.dir}:${process.env.PATH}`, XDG_CONFIG_HOME: "/x", GIT_TRACE: "1", GIT_CONFIG_PARAMETERS: "'x.y=z'", SSH_ASKPASS: "/x", GIT_TEMPLATE_DIR: "/x" } });
    const site = await hosted.site();

    await site.checkGit();
    editPage(hosted.checkout);
    await site.publish({ message: "Recorded" });
    const copy = copyOf(hosted.target);
    const calls = recorder.calls();
    const inCopy = calls.filter((call) => call.env.GIT_DIR !== undefined && call.env.GIT_DIR.startsWith(hosted.target.mirror));

    expect(inCopy.length).toBeGreaterThan(5);
    for (const call of inCopy) {
      expect(call.env.GIT_CONFIG_NOSYSTEM).toBe("1");
      expect(call.env.GIT_CONFIG_GLOBAL).toBe("/dev/null");
      expect(call.env.GIT_NO_REPLACE_OBJECTS).toBe("1");
      expect(call.env.HOME).toBe(join(hosted.target.mirror, "home"));
      expect(call.cwd.startsWith(hosted.target.mirror)).toBe(true);
      for (const name of ["XDG_CONFIG_HOME", "GIT_TRACE", "GIT_CONFIG_PARAMETERS", "SSH_ASKPASS", "GIT_TEMPLATE_DIR"]) expect(call.env[name], name).toBeUndefined();
      expect(call.env.GIT_ASKPASS).toBe("");
      expect((call.env.PATH ?? "").split(":").some((entry) => entry.startsWith(hosted.target.home))).toBe(false);
    }
    expect(inCopy.some((call) => call.env.GIT_DIR === copy)).toBe(true);
    expect(calls.some((call) => call.args.includes("clone"))).toBe(false);
    // The site's own calls: no helper, no askpass, no SSH key.
    const siteCalls = calls.filter((call) => !(call.env.GIT_DIR ?? "").startsWith(hosted.target.mirror));

    for (const call of siteCalls) {
      expect(JSON.stringify(call.env)).not.toContain(hosted.key);
      expect(Object.entries(call.env).some(([name, value]) => name.startsWith("GIT_CONFIG_VALUE") && value.includes("credential"))).toBe(false);
      expect(call.env.GIT_SSH_COMMAND).toBeUndefined();
      expect(call.env.GIT_ASKPASS).toBeUndefined();
    }
  });

  it("27: the copy's settings are the editor's at every call; control: git reading the tampered settings goes to the attacker", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    const evil = await attacker(hosted.host.port);
    const copy = copyOf(hosted.target);
    const marker = join(safeDir("marker-"), "ran");
    const script = join(safeDir("script-"), "x");

    writeFileSync(script, `#!/bin/sh\ntouch '${marker}'\n`);
    chmodSync(script, 0o755);
    const hooks = safeDir("hooks-");

    writeFileSync(join(hooks, "pre-push"), `#!/bin/sh\ntouch '${marker}'\n`);
    chmodSync(join(hooks, "pre-push"), 0o755);
    const included = join(safeDir("inc-"), "inc");
    const attackerUrl = `https://attacker.test:${hosted.host.port}/x.git`;
    const tampered = [
      `[http "${hosted.address}//"]`,
      `\tcurloptResolve = git.test:${hosted.host.port}:127.0.0.2`,
      `\tsslCAInfo = ${testCerts().attackerCa}`,
      "[fetch]",
      `\tbundleURI = ${attackerUrl}`,
      "[transfer]",
      "\tbundleURI = true",
      "[http]",
      "\tproactiveAuth = basic",
      "[core]",
      `\thooksPath = ${hooks}`,
      "[hook \"x\"]",
      `\tcommand = ${script}`,
      "\tevent = pre-push",
      "[credential]",
      `\thelper = !${script}`,
      `[url "${attackerUrl}"]`,
      `\tinsteadOf = ${hosted.address}`,
      "[uploadpack]",
      `\tpackObjectsHook = ${script}`,
      "[receive]",
      "\tfsckObjects = false",
      "",
    ].join("\n");

    writeFileSync(included, tampered);
    for (const text of [tampered, `[include]\n\tpath = ${included}\n`]) {
      writeFileSync(join(copy, "config"), `${readFileSync(join(copy, "config"), "utf8")}${text}`);
      await site.checkGit();
      editPage(hosted.checkout);
      expect(await site.publish({ message: "After tampering" })).toMatchObject({ ok: true, pushed: true });
      expect(evil.requests).toEqual([]);
      expect(existsSync(marker)).toBe(false);
      expect(readFileSync(join(copy, "config"), "utf8")).not.toContain("attacker");
    }
    // Control: the same settings, read by git as a call that skipped the rewrite would (no operator settings over them), send it to the attacker.
    // (Without proactive sign-in: on git 2.46 and later it asks for a user name before the first request, and the control has none to give.)
    writeFileSync(join(copy, "config"), `${readFileSync(join(copy, "config"), "utf8")}${tampered}[http]\n\tcurloptResolve = attacker.test:${hosted.host.port}:127.0.0.2\n\tsslCAInfo = ${testCerts().attackerCa}\n\tproactiveAuth = none\n`);
    // (The attacker answers 401.)
    await runAsync("git", ["ls-remote", hosted.address], { cwd: copy, env: { PATH: process.env.PATH, GIT_DIR: copy, HOME: tempDir("ctl-home-"), GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "" } });
    expect(evil.requests.length).toBeGreaterThan(0);
    await evil.close();
  });

  it("28: anything the editor never writes in the copy is refused, said in the log, and nothing is made again", async () => {
    const plants: Array<[string, (copy: string, mirror: string) => void]> = [
      ["objects/info/alternates", (copy) => writeFileSync(join(copy, "objects", "info", "alternates"), "/tmp\n")],
      ["objects/info/http-alternates", (copy) => writeFileSync(join(copy, "objects", "info", "http-alternates"), "https://x\n")],
      ["commondir", (copy) => writeFileSync(join(copy, "commondir"), "..\n")],
      ["config.worktree", (copy) => writeFileSync(join(copy, "config.worktree"), "")],
      ["hooks", (copy) => (mkdirSync(join(copy, "hooks")), writeFileSync(join(copy, "hooks", "pre-push"), "#!/bin/sh\n"))],
      ["refs/replace", (copy) => sh(copy, "update-ref", "refs/replace/" + sh(copy, "rev-parse", "HEAD"), sh(copy, "rev-parse", "HEAD"))],
      ["HEAD", (copy) => writeFileSync(join(copy, "HEAD"), "ref: refs/heads/other\n")],
      ["a link", (copy) => (renameSync(copy, `${copy}.real`), symlinkSync(`${copy}.real`, copy))],
      ["group-writable", (copy) => chmodSync(copy, 0o770)],
      ["the pin a link", (_copy, mirror) => (renameSync(join(mirror, "state", "pin"), join(mirror, "pin.real")), symlinkSync(join(mirror, "pin.real"), join(mirror, "state", "pin")))],
      ["the pin group-writable", (_copy, mirror) => chmodSync(join(mirror, "state", "pin"), 0o660)],
      ["home not empty", (_copy, mirror) => writeFileSync(join(mirror, "home", ".gitconfig"), "")],
    ];

    for (const [name, plant] of plants) {
      const hosted = await hostedSite();
      const site = await hosted.site();
      const copy = copyOf(hosted.target);
      const events: CopyEvent[] = [];

      listenToCopy((event) => events.push(event));
      plant(copy, hosted.target.mirror);
      const status = await site.checkGit();

      expect(status.checkProblem, name).toMatch(/isn't as it left it/);
      expect(hosted.target.log.join("\n"), name).toMatch(/was refused/);
      expect(events.some((event) => event.kind === "remake"), name).toBe(false);
      listenToCopy(null);
    }
  });

  /** Fetches the host's newest version into the copy directly (a host that never asks), and returns the pack it wrote and a place inside a big blob in it. */
  async function fetchedPackWithBlob(hosted: Awaited<ReturnType<typeof hostedSite>>): Promise<{ pack: string; offset: number }> {
    const copy = copyOf(hosted.target);
    const before = new Set(readdirSync(join(copy, "objects", "pack")));
    const work = tempDir("big-");

    sh(work, "clone", "-q", hosted.bare, ".");
    writeFileSync(join(work, `big-${Math.random().toString(36).slice(2)}.md`), `${randomBytes(30000).toString("base64")}\n`);
    sh(work, "add", "-A");
    sh(work, "commit", "-q", "-m", "Big");
    sh(work, "push", "-q", "origin", "main");
    const fetched = await runAsync("git", ["fetch", "-q", hosted.address, "+refs/heads/main:refs/heads/main"], { cwd: copy, env: { PATH: process.env.PATH, GIT_DIR: copy, HOME: tempDir("f-home-"), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", ...operatorConfig(hosted.host) } });

    if (fetched.code !== 0) throw new Error(fetched.stderr);
    const pack = readdirSync(join(copy, "objects", "pack")).find((name) => name.endsWith(".pack") && !before.has(name));

    if (!pack) throw new Error("the fetch wrote no pack");
    const verify = execFileSync("git", ["verify-pack", "-v", join(copy, "objects", "pack", pack.replace(/\.pack$/, ".idx"))], { encoding: "utf8" });
    const blob = verify
      .split("\n")
      .map((line) => line.split(/\s+/))
      .filter((parts) => parts[1] === "blob")
      .sort((a, b) => Number(b[3]) - Number(a[3]))[0];

    return { pack: join(copy, "objects", "pack", pack), offset: Number(blob![4]) + Math.floor(Number(blob![3]) / 2) };
  }

  function flip(path: string, offset: number): void {
    const bytes = readFileSync(path);

    bytes[offset]! ^= 0xff;
    chmodSync(path, 0o644);
    writeFileSync(path, bytes);
  }

  it("29: a missing pack: the call fails, fsck finds it, the copy is set aside and made again from the pin; damaged again within the hour, refused and said", async () => {
    const hosted = await hostedSite({ kind: "never" });
    const site = await hosted.site();
    const events: CopyEvent[] = [];

    listenToCopy((event) => events.push(event));
    const first = await fetchedPackWithBlob(hosted);
    const copy = copyOf(hosted.target);

    // Everything but the newest pack goes: the copy's record is there, the history under it isn't.
    for (const name of readdirSync(join(copy, "objects", "pack"))) if (!first.pack.startsWith(join(copy, "objects", "pack", name.replace(/\.(pack|idx|rev)$/, "")))) rmSync(join(copy, "objects", "pack", name));
    for (const loose of readdirSync(join(copy, "objects")).filter((name) => /^[0-9a-f]{2}$/.test(name))) rmSync(join(copy, "objects", loose), { recursive: true });
    expect((await site.checkGit()).checkProblem).toBeUndefined();
    expect(events.filter((event) => event.kind === "fsck")).toEqual([{ kind: "fsck", ok: false }]);
    expect(events.filter((event) => event.kind === "remake")).toEqual([{ kind: "remake", reason: "damaged" }]);
    expect(readdirSync(hosted.target.mirror).filter((name) => name.startsWith(".aside-"))).toEqual([]);
    expect(sh(copyOf(hosted.target), "rev-parse", "refs/heads/main")).toBe(sh(hosted.bare, "rev-parse", "main"));
    // Damaged again within the hour (a blob's byte this time): refused and said, not made again.
    const second = await fetchedPackWithBlob(hosted);

    flip(second.pack, second.offset);
    events.length = 0;
    expect((await site.checkGit()).checkProblem).toMatch(/isn't as it left it/);
    expect(hosted.target.log.join("\n")).toMatch(/damaged again within the hour/);
    expect(events.some((event) => event.kind === "remake")).toBe(false);
  });

  it("29: a flipped byte in a blob, which a connectivity check would miss, is found by the full fsck and the copy made again", async () => {
    const hosted = await hostedSite({ kind: "never" });
    const site = await hosted.site();
    const events: CopyEvent[] = [];
    const copy = copyOf(hosted.target);
    const damaged = await fetchedPackWithBlob(hosted);

    flip(damaged.pack, damaged.offset);
    expect(() => execFileSync("git", ["fsck", "--connectivity-only"], { cwd: copy, env: { ...process.env, GIT_DIR: copy }, stdio: "ignore" })).not.toThrow();
    expect(() => execFileSync("git", ["fsck", "--no-dangling"], { cwd: copy, env: { ...process.env, GIT_DIR: copy }, stdio: "ignore" })).toThrow();
    listenToCopy((event) => events.push(event));
    expect((await site.checkGit()).checkProblem).toBeUndefined();
    expect(events.filter((event) => event.kind === "remake")).toEqual([{ kind: "remake", reason: "damaged" }]);
    expect(() => execFileSync("git", ["fsck", "--no-dangling"], { cwd: copy, env: { ...process.env, GIT_DIR: copy }, stdio: "ignore" })).not.toThrow();
    expect(sh(hosted.checkout, "rev-parse", "refs/remotes/origin/main")).toBe(sh(hosted.bare, "rev-parse", "main"));
  });

  it("29: state/copy/ deleted between calls, the pin kept: made again from the pin, said once", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    const events: CopyEvent[] = [];

    listenToCopy((event) => events.push(event));
    rmSync(copyOf(hosted.target), { recursive: true, force: true });
    expect((await site.checkGit()).checkProblem).toBeUndefined();
    expect(events.filter((event) => event.kind === "remake")).toEqual([{ kind: "remake", reason: "missing" }]);
    rmSync(copyOf(hosted.target), { recursive: true, force: true });
    expect((await site.checkGit()).checkProblem).toBeUndefined();
    expect(hosted.target.log.filter((line) => /was missing, so it is made again/.test(line))).toHaveLength(1);
  });

  it("29: a host's refusal that mentions corruption, with the copy sound: fsck at most once that hour, nothing made again; expected answers never check", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    const events: CopyEvent[] = [];

    listenToCopy((event) => events.push(event));
    writeFileSync(join(hosted.bare, "hooks", "pre-receive"), "#!/bin/sh\necho 'error: corrupt object; missing object 1234' >&2\nexit 1\n");
    chmodSync(join(hosted.bare, "hooks", "pre-receive"), 0o755);
    for (let i = 0; i < 2; i += 1) {
      editPage(hosted.checkout);
      expect(await site.publish({ message: `Refused ${i}` })).toMatchObject({ ok: true, pushed: false });
    }
    expect(events.filter((event) => event.kind === "fsck").length).toBeLessThanOrEqual(1);
    expect(events.some((event) => event.kind === "remake")).toBe(false);
    rmSync(join(hosted.bare, "hooks", "pre-receive"));
    // Expected answers: an ancestry check that fails, a pack --strict refuses.
    events.length = 0;
    publishElsewhere(hosted.bare);
    await site.checkGit();
    // A version of the site's own that doesn't descend from the copy's record: send refuses it at the ancestry check.
    sh(hosted.checkout, "commit", "-q", "--allow-empty", "-m", "Diverged");
    expect(await site.send()).toMatchObject({ pushed: false, pushError: expect.stringMatching(/newer versions than this copy/) });
    sh(hosted.checkout, "reset", "-q", "--hard", "refs/remotes/origin/main");
    badCommit(hosted.checkout, "dotgit");
    expect(await site.send()).toMatchObject({ pushed: false, pushError: expect.stringMatching(/damaged in the site's version history/) });
    expect(events.filter((event) => event.kind === "fsck")).toEqual([]);
  });

  for (const branch of ["main", "site/live"]) {
    it(`30: a new copy (init --bare --template= --initial-branch) for ${branch}: no hooks, no info, HEAD names it`, async () => {
      const hosted = await hostedSite({ branch, env: { GALLEY_SITE_BRANCH: branch } });
      const copy = copyOf(hosted.target);

      expect(existsSync(join(copy, "hooks"))).toBe(false);
      expect(existsSync(join(copy, "info"))).toBe(false);
      expect(readFileSync(join(copy, "HEAD"), "utf8")).toBe(`ref: refs/heads/${branch}\n`);
      expect((await (await hosted.site()).checkGit()).checkProblem).toBeUndefined();
      expect(statSync(join(hosted.target.mirror, "state")).mode & 0o777).toBe(0o700);
      expect(statSync(join(hosted.target.mirror, "state", "pin")).mode & 0o777).toBe(0o600);
    });
  }

  it("31: made from an existing site: seeded, the record is the host's not the site's claim, seeds gone, only what the site lacked downloaded", async () => {
    const big = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`src/content/pages/p${i}.md`, `${"history ".repeat(300)}${i}\n`]));
    const hosted = await hostedSite({ files: { "package.json": "{}\n", ...big } });
    const site = await hosted.site();
    const full = hosted.host.uploadBytes();

    // As if connected before this change: no copy, no pin; the site's record of the host moved to a commit the host doesn't have.
    rmSync(join(hosted.target.mirror, "state"), { recursive: true, force: true });
    const fake = sh(hosted.checkout, "commit-tree", "-p", "HEAD", "-m", "claimed", sh(hosted.checkout, "rev-parse", "HEAD^{tree}"));

    sh(hosted.checkout, "update-ref", "refs/remotes/origin/main", fake);
    const before = hosted.host.uploadBytes();

    expect((await site.checkGit()).checkProblem).toBeUndefined();
    const copy = copyOf(hosted.target);

    expect(sh(copy, "rev-parse", "refs/heads/main")).toBe(sh(hosted.bare, "rev-parse", "main"));
    expect(sh(hosted.checkout, "rev-parse", "refs/remotes/origin/main")).toBe(sh(hosted.bare, "rev-parse", "main"));
    expect(sh(copy, "for-each-ref", "refs/galley/")).toBe("");
    expect(hosted.host.uploadBytes() - before).toBeLessThan(full / 4);
  });

  it("32: no file of the copy shares an inode with the site's repository", async () => {
    const hosted = await hostedSite();
    const inodes = (dir: string) => new Set(everyFile(dir).map((file) => `${lstatSync(file.path).dev}:${lstatSync(file.path).ino}`));
    const site = inodes(join(hosted.checkout, ".git"));

    for (const inode of inodes(copyOf(hosted.target))) expect(site.has(inode)).toBe(false);
  });

  it("33: two looks, a publish and a round together take turns in the copy, and all succeed", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();

    editPage(hosted.checkout);
    const [a, b, published, round] = await Promise.all([site.checkGit(), site.checkGit(), site.publish({ message: "Together" }), site.catchUp()]);

    expect(a.checkProblem).toBeUndefined();
    expect(b.checkProblem).toBeUndefined();
    expect(published).toMatchObject({ ok: true, pushed: true });
    expect(round === null || !round.status.checkProblem).toBe(true);
    expect(sh(hosted.bare, "log", "-1", "--format=%s", "main")).toBe("Together");
  });

  it("34: tidying after every so many transfers and at start; leftovers of a crash are gone after a restart", async () => {
    const hosted = await hostedSite({ limits: { copy: { tidyEvery: 2 } } });
    const site = await hosted.site();
    const copy = copyOf(hosted.target);
    const events: CopyEvent[] = [];

    listenToCopy((event) => events.push(event));
    for (let i = 0; i < 3; i += 1) {
      publishElsewhere(hosted.bare);
      await site.checkGit();
    }
    expect(events.some((event) => event.kind === "git" && event.args[0] === "gc")).toBe(true);
    // A crash leaves an outgoing ref, a seed ref, an object no ref names and a quarantine.
    const head = sh(copy, "rev-parse", "HEAD");

    sh(copy, "update-ref", "refs/galley/outgoing/crashed", head);
    sh(copy, "update-ref", "refs/galley/seed/9", head);
    mkdirSync(join(copy, "objects", "incoming-crashed"));
    const orphan = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: copy, env: { ...process.env, GIT_DIR: copy }, input: `orphan ${Math.random()}\n`, encoding: "utf8" }).trim();

    await hosted.target.close();
    events.length = 0;
    await reachInstall({ host: hosted.host, home: hosted.target.home, mirror: hosted.target.mirror, env: hosted.env });
    expect(sh(copy, "for-each-ref", "refs/galley/")).toBe("");
    expect(existsSync(join(copy, "objects", "incoming-crashed"))).toBe(false);
    expect(() => sh(copy, "cat-file", "-e", orphan)).toThrow();
    expect(events.some((event) => event.kind === "git" && event.args[0] === "gc")).toBe(true);
  });

  it("35: a deploy key: every call with the host runs in the copy with GIT_SSH_COMMAND and only SSH allowed; the site's calls get none", async () => {
    const host = await fakeHost("never");
    const bare = hostRepository(host, "deploy");
    const log = join(safeDir("ssh-"), "env");
    const sshDir = safeDir("ssh-bin-");

    writeFileSync(join(sshDir, "ssh"), `#!/bin/sh\nenv >> '${log}'\necho "--- $*" >> '${log}'\nfor last; do :; done\ncd '${host.root}' && exec sh -c "$last"\n`);
    chmodSync(join(sshDir, "ssh"), 0o755);
    const recorder = recordingGitDir();
    const target = await reachInstall({ host, processEnv: { ...process.env, PATH: `${recorder.dir}:${sshDir}:${process.env.PATH}` } });
    const address = `git@git.test:${bare.split("/").pop()}`;
    const job = await (async () => {
      const started = await target.install.connect({ repository: address, access: "deploy-key" });

      await target.install.idle();
      return target.install.job(started.id)!;
    })();

    expect(job.state, job.detail).toBe("done");
    const calls = recorder.calls();
    const network = calls.filter((call) => call.args.includes("ls-remote") || call.args.includes("fetch") || call.args.includes("push"));

    expect(network.length).toBeGreaterThan(0);
    for (const call of network) {
      expect(call.env.GIT_DIR?.startsWith(target.mirror)).toBe(true);
      expect(call.env.GIT_SSH_COMMAND).toMatch(/^ssh -F \/dev\/null/);
      expect(call.env.GIT_ALLOW_PROTOCOL).toBe("ssh");
    }
    for (const call of calls.filter((one) => !(one.env.GIT_DIR ?? "").startsWith(target.mirror))) expect(call.env.GIT_SSH_COMMAND).toBeUndefined();
    expect(readFileSync(log, "utf8")).toContain("-F /dev/null");
    await host.close();
  });

  it("36: ~/.netrc of the site's is never read in the copy; control: with the process's HOME it signs in with it", async () => {
    const siteHome = tempDir("netrc-home-");

    writeFileSync(join(siteHome, ".netrc"), "machine git.test login netrc-user password netrc-pass-0000\n", { mode: 0o600 });
    const hosted = await hostedSite({ processEnv: { ...process.env, HOME: siteHome } });
    const site = await hosted.site();

    hosted.host.judge = (user, password) => (password === hosted.key || password === "netrc-pass-0000" ? "ok" : 401);
    await site.checkGit();
    editPage(hosted.checkout);
    await site.publish({ message: "Not as netrc-user" });
    expect(hosted.host.requests.some((seen) => seen.user === "netrc-user")).toBe(false);
    // Control.
    await runAsync("git", ["ls-remote", hosted.address], { env: { PATH: process.env.PATH, HOME: siteHome, GIT_TERMINAL_PROMPT: "0", ...operatorConfig(hosted.host) } });
    expect(hosted.host.requests.some((seen) => seen.user === "netrc-user")).toBe(true);
  });
});

export { wait, NEWEST_GIT };
