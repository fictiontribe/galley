/**
 * Regressions found by a security review of the repository key's program and
 * the editor's copy: each fails on the code before its fix.
 */
import { englishOf } from "../../src/messages/said";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { copyEnvironment, createEditorCopy, CopyRefusal, listenToCopy, sslVerifyOff, type CopyEvent } from "../../src/install/copy";
import { createKeyFolder, inputFolderWithoutKeys, keyFolderBase, NOWHERE_SAFE } from "../../src/install/key-folder";
import { checkOwnedPath, NOT_ON_WINDOWS } from "../../src/install/owned-path";
import { readReach } from "../../src/install/reach";
import { createTokenSource, describeAddress, KEY_UNAVAILABLE, readTokenCommand } from "../../src/install/token-command";
import { createEventBus } from "../../src/site/events";
import type { ServerEvent } from "../../src/types";
import { withoutHiddenVariables } from "../../src/workspace/command";
import { registerSiteRemote } from "../../src/workspace/git";
import { cutKeptKeys, forgetCutValues, rememberRepositoryKey } from "../../src/workspace/key-shapes";
import { createWorkspace } from "../../src/workspace/workspace";
import { addBareRemote, makeRepo, PUBLISH, WRITABLE } from "../workspace/helpers";
import { connectSite, editPage, fakeHost, hostedSite, hostRepository, IS_LINUX, mirrorDir, program, reachInstall, safeDir, sh, tempDir, wait } from "./reach-helpers";

afterEach(() => forgetCutValues());

const POSIX = process.platform !== "win32";
const REPOSITORY = fileURLToPath(new URL("../../../../", import.meta.url));

describe.runIf(POSIX)("1: who can change a path is judged along the path as configured, not only where it resolves", () => {
  it("a link in a folder others can write fails, whatever it points to", () => {
    const writable = safeDir("w-", 0o777);
    const good = safeDir("good-");

    symlinkSync(good, join(writable, "link"));
    expect(checkOwnedPath(good).ok).toBe(true);
    expect(checkOwnedPath(join(writable, "link"), { missingOk: true })).toMatchObject({ ok: false, reason: expect.stringMatching(/writable by others/) });
    expect(checkOwnedPath(join(writable, "link", "copy"), { missingOk: true })).toMatchObject({ ok: false, reason: expect.stringMatching(/writable by others/) });
  });

  it("GALLEY_MIRROR_DIR and the program reached through such a link are refused", () => {
    const data = tempDir("rv-data-");
    const groupWritable = safeDir("g-", 0o775);
    const real = program("echo key");
    const linked = join(groupWritable, "site-key");

    symlinkSync(real, linked);
    expect(() => readTokenCommand({ GALLEY_SITE_TOKEN_COMMAND: linked }, data)).toThrow(/writable by its group/);
    const writable = safeDir("w-", 0o777);

    symlinkSync(safeDir("m-", 0o700), join(writable, "mirror"));
    expect(() => readReach({ GALLEY_SITE_TOKEN_COMMAND: real, GALLEY_SITE_REPOSITORY: "https://git.test/o/s.git", GALLEY_MIRROR_DIR: join(writable, "mirror", "copy") }, data)).toThrow(/writable by others/);
  });

  it("a folder on the configured way that others can write fails even when a link jumps over it", () => {
    const writable = safeDir("w-", 0o777);
    const inside = join(writable, "sub");

    mkdirSync(inside, { mode: 0o755 });
    chmodSync(inside, 0o755);
    const target = safeDir("t-");

    symlinkSync(target, join(inside, "hop"));
    expect(checkOwnedPath(join(inside, "hop")).ok).toBe(false);
  });

  it("root's links in root's folders still pass (/bin/sh), and a loop of links stops at the cap", () => {
    expect(checkOwnedPath("/bin/sh").ok).toBe(true);
    const dir = safeDir("loop-");

    symlinkSync(join(dir, "b"), join(dir, "a"));
    symlinkSync(join(dir, "a"), join(dir, "b"));
    expect(checkOwnedPath(join(dir, "a"))).toMatchObject({ ok: false, reason: expect.stringMatching(/more than 40 links/) });
  });
});

describe.runIf(POSIX)("2: a look through the copy and a closing site", () => {
  async function siteWithSlowRemote() {
    const root = makeRepo({ "a.md": "a\n" });

    addBareRemote(root);
    const calls = { started: 0, finished: 0 };
    const unregister = registerSiteRemote(root, {
      address: () => "https://git.test/o/s.git",
      async look() {
        calls.started += 1;
        await wait(600);
        calls.finished += 1;
        return { ok: true };
      },
      async push() {
        return { pushed: false };
      },
    });
    const ws = await createWorkspace(root, { writable: () => WRITABLE, author: () => null, watch: false });

    return { ws, calls, unregister };
  }

  it("dispose waits for a look in flight", async () => {
    const { ws, calls, unregister } = await siteWithSlowRemote();

    try {
      const looking = ws.check().catch(() => undefined);

      while (calls.started === 0) await wait(10);
      ws.close();
      await ws.dispose();
      expect(calls.finished).toBe(1);
      await looking;
    } finally {
      unregister();
    }
  });

  it("a look asked for once the site is closing is refused, and never reaches the remote", async () => {
    const { ws, calls, unregister } = await siteWithSlowRemote();

    try {
      ws.close();
      await expect(ws.check()).rejects.toThrow();
      expect(calls.started).toBe(0);
    } finally {
      unregister();
      await ws.dispose();
    }
  });

  it.runIf(IS_LINUX)("closing the install's site waits for a look in flight before anything replaces its folder", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    let answered = 0;
    const name = new URL(hosted.address).pathname;
    // The look is held at the code host for a moment.
    const slow = await fakeHostDelay(hosted.host, name, 800, () => (answered = Date.now()));
    const looking = site.checkGit().catch(() => undefined);

    await wait(100);
    await hosted.target.install.closeSite();
    const closed = Date.now();

    expect(answered).toBeGreaterThan(0);
    expect(closed).toBeGreaterThanOrEqual(answered);
    await looking;
    slow();
  });
});

/** Holds the code host's answers to `name` for `ms`, calling `done` when one is let through. Returns how to stop. */
async function fakeHostDelay(host: Awaited<ReturnType<typeof fakeHost>>, name: string, ms: number, done: () => void): Promise<() => void> {
  const previous = host.intercept;

  host.intercept = (req, res) => {
    if (!req.url?.startsWith(`${name}/info/refs`)) return previous?.(req, res) ?? false;
    const original = res.end.bind(res);

    (res as unknown as { end: (...args: unknown[]) => unknown }).end = (...args: unknown[]) => {
      setTimeout(() => {
        done();
        original(...(args as []));
      }, ms);
      return res;
    };
    return false;
  };
  return () => {
    host.intercept = previous;
  };
}

describe.runIf(IS_LINUX)("3: a pin that can't be read, or a local address while pinned, refuses before anything is changed", () => {
  function rewriteRecord(home: string, change: (site: Record<string, unknown>) => void): void {
    const path = join(home, "install.json");
    const state = JSON.parse(readFileSync(path, "utf8")) as { site: Record<string, unknown> };

    change(state.site);
    writeFileSync(path, JSON.stringify(state, null, 2), { mode: 0o600 });
  }

  const breakers: Array<[string, (pin: string) => void]> = [
    ["missing", (pin) => rmSync(pin)],
    ["a link", (pin) => (renameSync(pin, `${pin}.real`), symlinkSync(`${pin}.real`, pin))],
    ["another mode", (pin) => chmodSync(pin, 0o644)],
    ["damaged", (pin) => writeFileSync(pin, "{not json", { mode: 0o600 })],
  ];

  for (const [what, breakPin] of breakers) {
    it(`a waiting site with its pin ${what}: the retry at start empties nothing and records nothing`, async () => {
      const hosted = await hostedSite({ key: "stored" });

      rewriteRecord(hosted.target.home, (site) => (site.connectedAt = null));
      const recordBefore = readFileSync(join(hosted.target.home, "install.json"), "utf8");

      breakPin(join(hosted.target.mirror, "state", "pin"));
      await hosted.target.close();
      const again = await reachInstall({ host: hosted.host, home: hosted.target.home, mirror: hosted.target.mirror, env: hosted.env });

      await again.install.idle();
      expect(existsSync(join(hosted.checkout, "src", "content", "pages", "index.md"))).toBe(true);
      expect(JSON.parse(readFileSync(join(hosted.target.home, "install.json"), "utf8")).site).toEqual(JSON.parse(recordBefore).site);
      expect(again.notices.join("\n")).toMatch(/isn't as it left it/);
      expect(again.log.join("\n")).toMatch(/was refused/);
    });
  }

  it("a repository on the server's own disk is refused while a pin names a network address", async () => {
    const host = await fakeHost("never");
    const bare = hostRepository(host, "pinned", { "package.json": "{}\n" });
    const local = hostRepository({ root: tempDir("local-") }, "local", { "package.json": "{}\n" });
    const target = await reachInstall({ host, allowLocal: true });

    expect((await connectSite(target, { repository: host.url("pinned"), access: "token", token: "unused-0000" })).state).toBe("done");
    await expect(target.install.check({ repository: local, access: "token", token: "x" })).rejects.toThrow(/pinned to/);
    expect(bare).toBeTruthy();
    await host.close();
  });
});

describe.runIf(POSIX)("also", () => {
  it("git reads http.sslVerify= (empty) as false: refused with the program", () => {
    expect(sslVerifyOff({ GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.sslVerify", GIT_CONFIG_VALUE_0: "" })).toBe(true);
    expect(sslVerifyOff({ GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.sslVerify", GIT_CONFIG_VALUE_0: "true" })).toBe(false);
  });

  it("a #! interpreter that is a link to env is refused like env", () => {
    const envDir = safeDir("env-");
    const env = join(envDir, "env");

    writeFileSync(env, "#!/bin/sh\nexec \"$@\"\n", { mode: 0o755 });
    chmodSync(env, 0o755);
    const launcher = join(safeDir("launcher-"), "launcher");

    symlinkSync(env, launcher);
    const script = program("");

    writeFileSync(script, `#!${launcher} node\nconsole.log("key")\n`);
    expect(() => readTokenCommand({ GALLEY_SITE_TOKEN_COMMAND: script }, tempDir("rv-data-"))).toThrow(/which is env/);
  });

  it("on Windows the program and the copy are refused in the same plain words", async () => {
    expect(() => readTokenCommand({ GALLEY_SITE_TOKEN_COMMAND: "C:\\site-key.exe" }, tempDir("rv-data-"), "win32")).toThrow(NOT_ON_WINDOWS);
    expect(() => readTokenCommand({ GALLEY_SITE_TOKEN_COMMAND: "C:\\site-key.exe" }, tempDir("rv-data-"), "win32")).not.toThrow(/GALLEY_SITE_TOKEN\b/);
    const copy = createEditorCopy({
      dir: mirrorDir(),
      fallback: false,
      dataDir: tempDir("rv-data-"),
      keys: () => null,
      keyFolder: () => null,
      keyFolderProblem: () => null,
      sshCommand: async () => "ssh",
      firstUse: () => ({ address: "https://git.test/o/s.git", branch: "main", from: "environment" }),
      hidden: withoutHiddenVariables,
      log: () => undefined,
      platform: "win32",
    });
    const error = await copy.ensure().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(CopyRefusal);
    expect((error as Error).message).toBe(NOT_ON_WINDOWS);
  });

  it("a pre-push input folder doesn't need a key folder (a deploy key's install), and lies outside the data folder", async () => {
    const data = tempDir("rv-data-");
    const folder = await inputFolderWithoutKeys(data);

    try {
      expect(folder.startsWith(data)).toBe(false);
      expect(statSync(folder).mode & 0o777).toBe(0o711);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it.runIf(IS_LINUX)("a deploy key's install with no key folder still runs the site's pre-push hook and publishes", async () => {
    const host = await fakeHost("never");
    const bare = hostRepository(host, "deploy-hooked", { "package.json": "{}\n", "src/content/pages/index.md": "---\ntitle: Home\n---\nHi\n" });
    const sshDir = safeDir("ssh-bin-");

    writeFileSync(join(sshDir, "ssh"), `#!/bin/sh\nfor last; do :; done\ncd '${host.root}' && exec sh -c "$last"\n`);
    chmodSync(join(sshDir, "ssh"), 0o755);
    const target = await reachInstall({ host, processEnv: { ...process.env, PATH: `${sshDir}:${process.env.PATH}` }, keyFolder: { ok: false, problem: "none for this test" } });
    const saved = process.env.PATH;

    process.env.PATH = `${sshDir}:${saved}`;
    try {
      expect((await connectSite(target, { repository: `git@git.test:${bare.split("/").pop()}`, access: "deploy-key" })).state).toBe("done");
      const checkout = join(target.home, "site");
      const marker = join(safeDir("hook-"), "ran");

      mkdirSync(join(checkout, ".git", "hooks"), { recursive: true });
      writeFileSync(join(checkout, ".git", "hooks", "pre-push"), `#!/bin/sh\ncat > '${marker}'\n`, { mode: 0o755 });
      chmodSync(join(checkout, ".git", "hooks", "pre-push"), 0o755);
      const site = (await target.install.registry.get(target.install.siteId()!))!;

      editPage(checkout);
      expect(await site.publish({ message: "Deploy key hook" })).toMatchObject({ pushed: true });
      expect(readFileSync(marker, "utf8")).toMatch(/^refs\/heads\/main /);
    } finally {
      process.env.PATH = saved;
      await host.close();
    }
  });

  it("this install's stale pre-push input folders are removed at start; another install's are left", async () => {
    const data = tempDir("rv-data-");
    const base = keyFolderBase(data)!;
    const hash = (dir: string) => createHash("sha256").update(dir).digest("hex").slice(0, 12);
    const mine = join(base, `galley-p-${hash(data)}-stale`);
    const theirs = join(base, `galley-p-${hash(`${data}-other`)}-busy`);

    mkdirSync(mine, { mode: 0o711 });
    mkdirSync(theirs, { mode: 0o711 });
    try {
      const made = await createKeyFolder(data);

      expect(existsSync(mine)).toBe(false);
      expect(existsSync(theirs)).toBe(true);
      if (made.ok) await made.folder.dispose();
    } finally {
      rmSync(theirs, { recursive: true, force: true });
    }
  });

  it("an undo git refuses doesn't carry a kept key in its details", async () => {
    const key = "kept-key-in-a-subject-0042";

    rememberRepositoryKey(key);
    const root = makeRepo({ "a.md": "one\n" });

    writeFileSync(join(root, "a.md"), "two\n");
    sh(root, "commit", "-q", "-am", `Change ${key}`);
    const target = sh(root, "rev-parse", "HEAD");

    writeFileSync(join(root, "a.md"), "three\n");
    sh(root, "commit", "-q", "-am", "Later");
    const ws = await createWorkspace(root, { writable: () => WRITABLE, author: () => ({ name: "A", email: "a@example.com" }), watch: false });

    try {
      const undone = await ws.revert(target, { ...PUBLISH, push: false });

      expect(undone.ok).toBe(false);
      expect(undone.detail ?? "").not.toContain(key);
    } finally {
      await ws.dispose();
    }
  });

  it("the docs say two volumes, and the new sources point at no numbered rule or section outside them", () => {
    const security = readFileSync(join(REPOSITORY, "apps/site/src/content/docs/running/security.md"), "utf8");

    expect(security).toContain("two volumes");
    expect(security).not.toMatch(/limits, one volume and no published port/);
    for (const file of ["copy.ts", "key-folder.ts", "owned-path.ts", "token-command.ts", "reach.ts", "prepush.ts"]) {
      expect(readFileSync(resolve(REPOSITORY, "packages/core/src/install", file), "utf8"), file).not.toMatch(/\b(rule|section)s? \d+/i);
    }
  });
});

describe.runIf(POSIX)("the program's variables are cut from its own error output, not from everything", () => {
  it("a profile and a region it is given stay in file names and replies; its error output still loses every value", async () => {
    const vault = "s.vault-credential-value-0069";
    const log: string[] = [];
    const source = createTokenSource({
      settings: { argv: [program(`echo "profile default in eu-west-1 refused ${vault}" >&2\nexit 1`)], envNames: ["AWS_PROFILE", "AWS_REGION", "VAULT_TOKEN"], home: "/nonexistent" },
      handedEnv: { PATH: process.env.PATH, AWS_PROFILE: "default", AWS_REGION: "eu-west-1", VAULT_TOKEN: vault },
      dataDir: tempDir("rv-data-"),
      log: (line) => log.push(line),
    });
    const bus = createEventBus();
    const seen: ServerEvent[] = [];
    const sent: ServerEvent[] = [
      { type: "changes.updated", siteId: "site", paths: ["src/layouts/default.astro"], origin: "agent" },
      { type: "chat.delta", siteId: "site", threadId: "t", messageId: "m", text: "The bucket is in eu-west-1." },
    ];

    bus.subscribe((event) => seen.push(event));
    for (const event of sent) bus.emit(event);
    expect(seen).toEqual(sent);
    expect(cutKeptKeys("src/layouts/default.astro")).toBe("src/layouts/default.astro");
    await expect(source.get({ purpose: "fetch", description: { protocol: "https", host: "git.test", path: "o/s.git" } })).rejects.toThrow(englishOf(KEY_UNAVAILABLE));
    const said = log.join("\n");

    expect(said).toMatch(/exited with 1; the last line of its error output: profile \[redacted\] in \[redacted\] refused \[redacted\]/);
    await source.dispose();
  });
});

describe.runIf(POSIX)("a path the program names is refused in a whole sentence", () => {
  it("says which path, where it is named, and why", () => {
    const data = tempDir("rv-data-");
    const inData = join(data, "conf.json");
    const interpreter = join(data, "interpreter");
    const refusal = (argv: string[]) => {
      try {
        readTokenCommand({ GALLEY_SITE_TOKEN_COMMAND: JSON.stringify(argv) }, data);
      } catch (error) {
        return (error as Error).message;
      }
      return "";
    };
    const script = (line: string) => {
      const path = join(safeDir("shebang-"), "site-key");

      writeFileSync(path, `${line}\necho key\n`);
      chmodSync(path, 0o755);
      return path;
    };

    writeFileSync(inData, "{}\n");
    writeFileSync(interpreter, "#!/bin/sh\n");
    chmodSync(interpreter, 0o755);
    const inside = `is inside the data folder (${data}), which the site's code can write.`;

    expect(refusal([program("echo key"), inData])).toBe(`The path ${inData} in GALLEY_SITE_TOKEN_COMMAND's arguments ${inside}`);
    expect(refusal([script(`#!/bin/sh ${inData}`)])).toBe(`The path ${inData} on the #! line of GALLEY_SITE_TOKEN_COMMAND's program ${inside}`);
    expect(refusal([script(`#!${interpreter}`)])).toBe(`The interpreter ${interpreter} on the #! line of GALLEY_SITE_TOKEN_COMMAND's program ${inside}`);
  });
});

describe.runIf(POSIX)("the address's path reaches the program as it is written", () => {
  it("an escaped line break adds no line to the program's input, and a malformed escape doesn't throw", async () => {
    const planted = "https://git.test/o/s%0Ahost=elsewhere.test.git";
    const source = createTokenSource({
      settings: { argv: [program(`[ "$(grep -c '^host=')" = 1 ] && echo key-from-one-host-line || exit 1`)], envNames: [], home: "/nonexistent" },
      handedEnv: { PATH: process.env.PATH },
      dataDir: tempDir("rv-data-"),
      log: () => undefined,
    });

    expect(describeAddress(planted)).toEqual({ protocol: "https", host: "git.test", path: "o/s%0Ahost=elsewhere.test.git" });
    expect(describeAddress("https://git.test/o/%zz.git").path).toBe("o/%zz.git");
    expect((await source.get({ purpose: "fetch", description: describeAddress(planted) })).password).toBe("key-from-one-host-line");
    await source.dispose();
  });
});

describe.runIf(POSIX)("a missing copy that can't be made again", () => {
  it("is tried at most once an hour: until then every call fails at once with what went wrong", async () => {
    const site = makeRepo({ "a.md": "a\n" });
    let clock = 1_000_000;
    const log: string[] = [];
    const events: CopyEvent[] = [];
    const copy = createEditorCopy({
      dir: mirrorDir(),
      fallback: false,
      dataDir: tempDir("rv-data-"),
      keys: () => null,
      keyFolder: () => null,
      keyFolderProblem: () => null,
      sshCommand: async () => "ssh",
      firstUse: () => ({ address: "https://git.test/o/s.git", branch: "main", from: "environment" }),
      hidden: withoutHiddenVariables,
      log: (line) => log.push(line),
      limits: { now: () => clock },
    });
    const remakes = () => events.filter((event) => event.kind === "git" && event.args[0] === "init").length;

    try {
      await copy.ensure({ seedFrom: site, fetch: false });
      rmSync(join(copy.dir!, "state", "copy"), { recursive: true });
      listenToCopy((event) => events.push(event));
      // The key can't be had: the copy is made and seeded from the site, then the fetch fails.
      await expect(copy.ensure({ seedFrom: site })).rejects.toThrow(englishOf(NOWHERE_SAFE));
      expect(remakes()).toBe(1);
      await expect(copy.ensure({ seedFrom: site })).rejects.toThrow(englishOf(NOWHERE_SAFE));
      await expect(copy.ensure({ seedFrom: site })).rejects.toThrow(englishOf(NOWHERE_SAFE));
      expect(remakes()).toBe(1);
      expect(log.filter((line) => /couldn't be made again .*tried again in an hour/.test(line))).toHaveLength(1);
      clock += 60 * 60_000;
      await expect(copy.ensure({ seedFrom: site })).rejects.toThrow(englishOf(NOWHERE_SAFE));
      expect(remakes()).toBe(2);
    } finally {
      listenToCopy(null);
      await copy.dispose();
    }
  });
});

describe.runIf(POSIX)("GIT_SSL_NO_VERIFY, which no call with the code host gets", () => {
  it("stops no start and isn't said to turn certificate checks off; the log says it has no effect there", () => {
    const data = tempDir("rv-data-");
    const base = { GALLEY_SITE_TOKEN_COMMAND: program("echo key"), GALLEY_MIRROR_DIR: mirrorDir(), GALLEY_SITE_REPOSITORY: "https://git.test/o/s.git" };
    const call = copyEnvironment({ base: { PATH: process.env.PATH, GIT_SSL_NO_VERIFY: "1" }, hidden: (env) => env, gitDir: "/x/state/copy", home: "/x/home", dataDir: data, protocol: "https" });

    expect(call.GIT_SSL_NO_VERIFY).toBeUndefined();
    expect(sslVerifyOff({ GIT_SSL_NO_VERIFY: "1" })).toBe(false);
    for (const env of [{ ...base, GIT_SSL_NO_VERIFY: "1" }, { GIT_SSL_NO_VERIFY: "1" }]) {
      const said = readReach(env, data).notices.join("\n");

      expect(said).not.toMatch(/certificate checks are off/);
      expect(said).toMatch(/GIT_SSL_NO_VERIFY is set, but the editor's calls with the code host don't get it/);
    }
  });
});

export { lstatSync, readdirSync, execFileSync };
