/**
 * GALLEY_SITE_TOKEN_COMMAND: its settings, checked at start and at every run
 * (tests 2 to 9), running the program (10 to 18), and
 * keeping the key it prints (19 to 24). Real programs, in folders outside the
 * data folder that nobody else can write.
 */
import { englishOf } from "../../src/messages/said";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readReach } from "../../src/install/reach";
import { readStartingValues } from "../../src/install/starting";
import {
  checkProgram,
  createTokenSource,
  KEY_UNAVAILABLE,
  parseCommandOutput,
  readTokenCommand,
  stderrTail,
  type RepositoryDescription,
  type TokenCommandSettings,
} from "../../src/install/token-command";
import { runCommand } from "../../src/workspace/exec";
import { cutKeptKeys, forgetCutValues } from "../../src/workspace/key-shapes";
import { keyProgram, mirrorDir, program, realFormatKey, safeDir, tempDir, wait } from "./reach-helpers";

const DESCRIPTION: RepositoryDescription = { protocol: "https", host: "git.test:8443", path: "example/site.git" };
const POSIX = process.platform !== "win32";

afterEach(() => forgetCutValues());

function settingsFor(argv: string[], extra: Partial<TokenCommandSettings> = {}): TokenCommandSettings {
  return { argv, envNames: [], home: "/nonexistent", ...extra };
}

function refusal(env: NodeJS.ProcessEnv, data = tempDir("cmd-data-")): string {
  try {
    readTokenCommand(env, data);
  } catch (error) {
    return (error as Error).message;
  }
  return "";
}

describe.runIf(POSIX)("the settings (2 to 9)", () => {
  it("2: reads a JSON array and a single path (a path with spaces is one path)", () => {
    const data = tempDir("cmd-data-");
    const plain = program("echo key");
    const spaced = join(safeDir("with spaces-"), "site key");

    writeFileSync(spaced, "#!/bin/sh\necho key\n");
    chmodSync(spaced, 0o755);
    expect(readTokenCommand({ GALLEY_SITE_TOKEN_COMMAND: JSON.stringify([plain, "--for", "example/site"]) }, data).settings?.argv).toEqual([plain, "--for", "example/site"]);
    expect(readTokenCommand({ GALLEY_SITE_TOKEN_COMMAND: plain }, data).settings?.argv).toEqual([plain]);
    expect(readTokenCommand({ GALLEY_SITE_TOKEN_COMMAND: spaced }, data).settings?.argv).toEqual([spaced]);
  });

  it("2: refuses, each with its sentence, what it can't trust", () => {
    const data = tempDir("cmd-data-");
    const good = program("echo key");
    const folder = safeDir("a-folder-");
    const notRunnable = program("echo key");

    chmodSync(notRunnable, 0o644);
    const othersWrite = program("echo key");

    chmodSync(othersWrite, 0o757);
    const groupFolder = safeDir("group-", 0o775);
    const inGroupFolder = join(groupFolder, "site-key");

    writeFileSync(inGroupFolder, "#!/bin/sh\necho key\n");
    chmodSync(inGroupFolder, 0o755);
    const inData = join(data, "x.sh");

    writeFileSync(inData, "#!/bin/sh\necho key\n");
    chmodSync(inData, 0o755);
    const link = join(safeDir("link-"), "site-key");

    symlinkSync(inData, link);
    const dataScript = join(data, "x.js");

    writeFileSync(dataScript, "// the site's\n");
    const interpreterInData = join(data, "interp");

    writeFileSync(interpreterInData, "#!/bin/sh\n");
    chmodSync(interpreterInData, 0o755);
    const viaDataInterpreter = program("");

    writeFileSync(viaDataInterpreter, `#!${interpreterInData}\necho key\n`);
    const requiresData = program("");

    writeFileSync(requiresData, `#!/bin/sh ${dataScript}\necho key\n`);
    const viaEnv = program("");

    writeFileSync(viaEnv, "#!/usr/bin/env node\nconsole.log('key')\n");
    const relativeFromRoot = data.slice(1) + "/x.js";
    const cases: Array<[string, RegExp]> = [
      ["relative/site-key", /must be an absolute path/],
      [join(folder, "missing"), /doesn't exist/],
      [folder, /isn't a file this server's user may run/],
      [notRunnable, /isn't a file this server's user may run/],
      [othersWrite, /is writable by others/],
      [inGroupFolder, /is writable by its group/],
      [inData, /inside the data folder/],
      [link, /inside the data folder/],
      [JSON.stringify([good, join(data, "config")]), /inside the data folder/],
      [JSON.stringify([good, `--x=${join(data, "config")}`]), /inside the data folder/],
      [JSON.stringify([good, relativeFromRoot]), /inside the data folder/],
      [JSON.stringify(["/bin/sh", dataScript]), /inside the data folder/],
      [viaDataInterpreter, /inside the data folder/],
      [requiresData, /inside the data folder/],
      [viaEnv, /looks its interpreter up on PATH/],
      [JSON.stringify([good, "a\u0000b"]), /NUL or a line break/],
      [JSON.stringify([good, "a\nb"]), /NUL or a line break/],
      [JSON.stringify([good, ...Array.from({ length: 64 }, (_, i) => `a${i}`)]), /at most 64/],
      ["[not json", /isn't valid JSON/],
      [JSON.stringify([good, 3]), /JSON array of one or more strings/],
      [JSON.stringify([]), /JSON array of one or more strings/],
      // Only a value starting with "[" is JSON: anything else is one path.
      [JSON.stringify({ program: good }), /must be an absolute path/],
    ];

    for (const [value, sentence] of cases) expect(refusal({ GALLEY_SITE_TOKEN_COMMAND: value }, data), value).toMatch(sentence);
    expect(() => readTokenCommand({ GALLEY_SITE_TOKEN_COMMAND: good }, data, "win32")).toThrow(/isn't available on Windows/);
  });

  it("3: none of them is taken from the GALLEY_INSTALL_CONFIG file, which says to set it in the environment", () => {
    for (const key of ["GALLEY_SITE_TOKEN_COMMAND", "siteTokenCommand", "GALLEY_MIRROR_DIR", "mirrorDir", "GALLEY_SITE_TOKEN_COMMAND_ENV", "GALLEY_SITE_REPOSITORY_REPIN"]) {
      const file = join(tempDir("cmd-file-"), "install.json");

      writeFileSync(file, JSON.stringify({ [key]: "/usr/local/bin/x" }), { mode: 0o600 });
      expect(() => readStartingValues({ GALLEY_INSTALL_CONFIG: file }), key).toThrow(/set in the server's environment only/);
    }
    const nested = join(tempDir("cmd-file-"), "install.json");

    writeFileSync(nested, JSON.stringify({ site: { repository: "https://git.test/a/b.git", tokenCommand: "/x" } }), { mode: 0o600 });
    expect(() => readStartingValues({ GALLEY_INSTALL_CONFIG: nested })).toThrow(/set in the server's environment only/);
  });

  it("4: one way to get a key, and only over HTTPS; without GALLEY_SITE_ACCESS the access is token", () => {
    const data = tempDir("cmd-data-");
    const command = program("echo key");
    const base = { GALLEY_SITE_TOKEN_COMMAND: command, GALLEY_MIRROR_DIR: mirrorDir(), GALLEY_SITE_REPOSITORY: "https://git.test/example/site.git" };
    const file = (site: Record<string, unknown>) => {
      const path = join(tempDir("cmd-file-"), "install.json");

      writeFileSync(path, JSON.stringify({ site }), { mode: 0o600 });
      return path;
    };

    expect(() => readReach({ ...base, GALLEY_SITE_TOKEN: "ghp_x" }, data)).toThrow(/GALLEY_SITE_TOKEN are both set/);
    expect(() => readStartingValues({ ...base, GALLEY_INSTALL_CONFIG: file({ repository: "https://git.test/a/b.git", token: "x" }) })).toThrow(/sets “site.token”/);
    expect(() => readStartingValues({ ...base, GALLEY_INSTALL_CONFIG: file({ repository: "https://git.test/a/b.git", access: "token" }) })).toThrow(/sets “site.access”/);
    expect(() => readReach({ ...base, GALLEY_SITE_REPOSITORY: "https://key123@git.test/example/site.git" }, data)).toThrow(/user name or a key in it/);
    expect(() => readReach({ ...base, GALLEY_SITE_ACCESS: "deploy-key" }, data)).toThrow(/for access keys over HTTPS/);
    expect(() => readStartingValues({ ...base, GALLEY_SITE_ACCESS: "deploy-key" })).toThrow(/for access keys over HTTPS/);
    expect(() => readReach({ ...base, GALLEY_SITE_REPOSITORY: "git@git.test:example/site.git" }, data)).toThrow(/https:\/\/ address/);
    expect(readStartingValues(base).values.site).toEqual({ access: "token", repository: base.GALLEY_SITE_REPOSITORY });
    expect(readStartingValues(base).values.site?.token).toBeUndefined();
    // (A site already connected with the deploy key is refused at start: reach-pin.test.ts.)
  });

  it("4, 13: the starter's look and name come from the environment", () => {
    const values = readStartingValues({ GALLEY_SITE_REPOSITORY: "https://git.test/a/b.git", GALLEY_SITE_TOKEN: "k", GALLEY_SITE_STARTER: "tiny", GALLEY_SITE_STARTER_LOOK: "ink", GALLEY_SITE_STARTER_NAME: "Harbour" }).values;

    expect(values.site?.starter).toEqual({ id: "tiny", look: "ink", name: "Harbour" });
  });

  it("5: the companions are checked; the copy's folder is required with the command and checked", () => {
    const data = tempDir("cmd-data-");
    const command = program("echo key");
    const base = { GALLEY_SITE_TOKEN_COMMAND: command, GALLEY_MIRROR_DIR: mirrorDir(), GALLEY_SITE_REPOSITORY: "https://git.test/example/site.git" };

    for (const name of ["bad-name", "PATH", "HOME", "GIT_DIR", "GALLEY_PASSWORD", "LANG"]) expect(() => readReach({ ...base, GALLEY_SITE_TOKEN_COMMAND_ENV: name }, data), name).toThrow(/GALLEY_SITE_TOKEN_COMMAND_ENV/);
    expect(readReach({ ...base, GALLEY_SITE_TOKEN_COMMAND_ENV: "VAULT_TOKEN" }, data).notices.join("\n")).toMatch(/names VAULT_TOKEN, which isn't set/);
    // _HOME: inside the data folder, group-writable, or missing under a parent others can write.
    const groupHome = safeDir("home-", 0o775);
    const othersParent = safeDir("parent-", 0o777);

    expect(() => readReach({ ...base, GALLEY_SITE_TOKEN_COMMAND_HOME: join(data, "home") }, data)).toThrow(/inside the data folder/);
    expect(() => readReach({ ...base, GALLEY_SITE_TOKEN_COMMAND_HOME: groupHome }, data)).toThrow(/writable by its group/);
    expect(() => readReach({ ...base, GALLEY_SITE_TOKEN_COMMAND_HOME: join(othersParent, "missing") }, data)).toThrow(/writable by others/);
    // GALLEY_MIRROR_DIR the same, with the command: refused.
    const linkToData = join(safeDir("mirror-link-"), "copy");

    symlinkSync(data, linkToData);
    for (const dir of [join(data, "copy"), linkToData, safeDir("mirror-group-", 0o775), join(safeDir("mirror-others-", 0o777), "copy")]) {
      expect(() => readReach({ ...base, GALLEY_MIRROR_DIR: dir }, data), dir).toThrow(/GALLEY_MIRROR_DIR/);
      // Without the command: said, and every call with the code host refused (the copy refuses it: reach-pin.test.ts).
      const without = readReach({ GALLEY_MIRROR_DIR: dir }, data);

      expect(without.mirror.problem).toBeTruthy();
      expect(without.notices.join("\n")).toMatch(/won't reach the site's repository until it is fixed/);
    }
    const { GALLEY_MIRROR_DIR: _unset, ...withoutMirror } = base;

    expect(() => readReach(withoutMirror, data)).toThrow(/needs GALLEY_MIRROR_DIR/);
    // GALLEY_SITE_REPOSITORY_REPIN in the starting-values file: refused (test 3 covers every name).
  });

  it.runIf(POSIX && process.getuid?.() !== 0)("6: a program the server's user owns is said once, in its words", () => {
    const read = readTokenCommand({ GALLEY_SITE_TOKEN_COMMAND: program("echo key") }, tempDir("cmd-data-"));

    expect(read.notices).toContain("The program for the site's repository key, or a folder on its way, belongs to the server's user. If the site's code runs as that user, it can change it. Make it root's.");
  });

  it("8: checked again at every run: a swapped program, a looser mode, a linked folder or home, and nothing inside the data folder runs", async () => {
    const data = tempDir("cmd-data-");
    const marker = join(data, "ran");
    const planted = join(data, "planted.sh");

    writeFileSync(planted, `#!/bin/sh\ntouch '${marker}'\necho planted\n`);
    chmodSync(planted, 0o755);
    const scenarios: Array<{ name: string; prepare(path: string, settings: TokenCommandSettings): void; reason: RegExp }> = [
      { name: "replaced by a link into the data folder", prepare: (path) => (rmSync(path), symlinkSync(planted, path)), reason: /inside the data folder/ },
      { name: "made group-writable", prepare: (path) => chmodSync(path, 0o775), reason: /writable by its group/ },
      {
        name: "its folder swapped for a link",
        prepare: (path) => {
          const folder = join(path, "..");

          renameSync(folder, `${folder}.old`);
          symlinkSync(data, folder);
          writeFileSync(join(data, "site-key"), `#!/bin/sh\ntouch '${marker}'\necho planted\n`, { mode: 0o755 });
        },
        reason: /inside the data folder/,
      },
      { name: "_HOME made a link into the data folder", prepare: (_path, settings) => symlinkSync(data, settings.home), reason: /inside the data folder/ },
    ];

    for (const scenario of scenarios) {
      const path = program("echo good-key");
      const home = join(safeDir("cmd-home-"), "home");
      const settings = settingsFor([path], { home });
      const log: string[] = [];
      const source = createTokenSource({ settings, handedEnv: { PATH: "/usr/bin:/bin" }, dataDir: data, log: (line) => log.push(line), limits: { failureMemoryMs: 0 } });

      expect((await source.get({ purpose: "push", description: DESCRIPTION })).password).toBe("good-key");
      source.forgetAll();
      scenario.prepare(path, settings);
      await expect(source.get({ purpose: "push", description: DESCRIPTION }), scenario.name).rejects.toThrow(englishOf(KEY_UNAVAILABLE));
      expect(log.join("\n"), scenario.name).toMatch(scenario.reason);
      expect(existsSync(marker), scenario.name).toBe(false);
      await source.dispose();
    }
  });

  it("8: the resolved path is what is run, with the configured name as argv[0]", async () => {
    const real = program('printf "%s\\n" "$0"');
    const link = join(safeDir("cmd-link-"), "site-key");

    symlinkSync(real, link);
    const source = createTokenSource({ settings: settingsFor([link]), handedEnv: { PATH: "/usr/bin:/bin" }, dataDir: tempDir("cmd-data-"), log: () => undefined });

    expect((await source.get({ purpose: "push", description: DESCRIPTION })).password).toBe(checkProgram(settingsFor([link]), "/nonexistent-data").resolved);
    await source.dispose();
  });

  it("9: git's certificate checks turned off: refused with the command, said with a stored key", () => {
    const data = tempDir("cmd-data-");
    const base = { GALLEY_SITE_TOKEN_COMMAND: program("echo key"), GALLEY_MIRROR_DIR: mirrorDir(), GALLEY_SITE_REPOSITORY: "https://git.test/example/site.git" };
    const off = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.sslVerify", GIT_CONFIG_VALUE_0: "false" };

    expect(() => readReach({ ...base, ...off }, data)).toThrow(/certificate checks are off/);
    expect(readReach({ ...off }, data).notices.join("\n")).toMatch(/certificate checks are off/);
  });
});

describe.runIf(POSIX)("running it (10 to 18)", () => {
  it("10: the arguments arrive exactly as given, through no shell", async () => {
    const out = join(safeDir("cmd-out-"), "args");
    const cwdProbe = safeDir("cmd-cwd-");
    const path = program(`cd '${cwdProbe}' && for a in "$@"; do printf '%s\\n' "$a" >> '${out}'; done\necho key`);
    const args = ["with spaces", "$(touch x)", ";", "*", "'quoted'", '"double"'];
    const source = createTokenSource({ settings: settingsFor([path, ...args]), handedEnv: { PATH: "/usr/bin:/bin" }, dataDir: tempDir("cmd-data-"), log: () => undefined });

    await source.get({ purpose: "push", description: DESCRIPTION });
    expect(readFileSync(out, "utf8").split("\n").slice(0, -1)).toEqual(args);
    expect(existsSync(join(cwdProbe, "x"))).toBe(false);
    expect(existsSync("/x")).toBe(false);
    await source.dispose();
  });

  it("11: from /, with exactly the allowed list and the named variables, and the repository on its input", async () => {
    const out = safeDir("cmd-out-");
    const path = program(`pwd > '${out}/pwd'\nenv > '${out}/env'\ncat > '${out}/stdin'\necho key`);
    const data = tempDir("cmd-data-");
    const handed: NodeJS.ProcessEnv = {
      PATH: `/usr/bin:/bin:${join(data, "node_modules", ".bin")}:relative:/opt/x/node_modules/.bin`,
      LANG: "C.UTF-8",
      LC_TIME: "C",
      TZ: "UTC",
      ALL_PROXY: "http://proxy.example:3128",
      no_proxy: "localhost",
      SSL_CERT_FILE: "/etc/ssl/cert.pem",
      TMPDIR: join(data, "tmp"),
      NPM_TOKEN: "npm-secret-0000",
      AWS_SECRET_ACCESS_KEY: "aws-secret-0000",
      XDG_CONFIG_HOME: "/x",
      GCM_INTERACTIVE: "never",
      SSH_ASKPASS: "/x/askpass",
      GIT_DIR: "/x/.git",
      GALLEY_PASSWORD: "editor-secret-0000",
      VAULT_TOKEN: "vault-credential-0000",
    };
    const source = createTokenSource({ settings: settingsFor([path], { envNames: ["VAULT_TOKEN"] }), handedEnv: handed, dataDir: data, log: () => undefined });

    await source.get({ purpose: "push", description: DESCRIPTION });
    const env = Object.fromEntries(
      readFileSync(join(out, "env"), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)])
    );

    expect(readFileSync(join(out, "pwd"), "utf8").trim()).toBe("/");
    // The shell adds PWD, SHLVL and _ of its own.
    const names = Object.keys(env).filter((name) => !["PWD", "SHLVL", "_", "OLDPWD"].includes(name)).sort();

    expect(names).toEqual(["ALL_PROXY", "HOME", "LANG", "LC_TIME", "PATH", "PYTHONNOUSERSITE", "SSL_CERT_FILE", "TZ", "VAULT_TOKEN", "no_proxy"].sort());
    expect(env.HOME).toBe("/nonexistent");
    expect(env.PYTHONNOUSERSITE).toBe("1");
    expect(env.PATH).toBe("/usr/bin:/bin");
    expect(readFileSync(join(out, "stdin"), "utf8")).toBe("protocol=https\nhost=git.test:8443\npath=example/site.git\n\n");
    await source.dispose();
    // TMPDIR outside the data folder is passed; _HOME is HOME.
    const tmp = safeDir("cmd-tmp-");
    const home = safeDir("cmd-home-");
    const second = createTokenSource({ settings: settingsFor([path], { home }), handedEnv: { PATH: "/usr/bin:/bin", TMPDIR: tmp }, dataDir: data, log: () => undefined });

    await second.get({ purpose: "push", description: DESCRIPTION });
    const again = readFileSync(join(out, "env"), "utf8");

    expect(again).toContain(`TMPDIR=${tmp}\n`);
    expect(again).toContain(`HOME=${home}\n`);
    await second.dispose();
  });

  it("12: an embedder's handed environment, not the process's, is where the variables come from", async () => {
    const out = join(safeDir("cmd-out-"), "env");
    const path = program(`env > '${out}'\necho key`);
    const saved = process.env.VAULT_TOKEN;

    process.env.VAULT_TOKEN = "from-the-process-0000";
    try {
      const source = createTokenSource({ settings: settingsFor([path], { envNames: ["VAULT_TOKEN"] }), handedEnv: { PATH: "/usr/bin:/bin", VAULT_TOKEN: "from-the-embedder-0000" }, dataDir: tempDir("cmd-data-"), log: () => undefined });

      await source.get({ purpose: "push", description: DESCRIPTION });
      expect(readFileSync(out, "utf8")).toContain("VAULT_TOKEN=from-the-embedder-0000\n");
      await source.dispose();
    } finally {
      if (saved === undefined) delete process.env.VAULT_TOKEN;
      else process.env.VAULT_TOKEN = saved;
    }
  });

  it("13: a program that sleeps, or starts a child that sleeps, is stopped at the limit, the child too", async () => {
    for (const body of ["sleep 30", "sleep 30 &\necho $! > PIDFILE\nwait"]) {
      const pids = join(safeDir("cmd-pid-"), "pid");
      const path = program(body.replace("PIDFILE", `'${pids}'`));
      const log: string[] = [];
      const source = createTokenSource({ settings: settingsFor([path]), handedEnv: { PATH: "/usr/bin:/bin" }, dataDir: tempDir("cmd-data-"), log: (line) => log.push(line), limits: { timeoutMs: 800 } });
      const started = Date.now();

      await expect(source.get({ purpose: "push", description: DESCRIPTION })).rejects.toThrow(englishOf(KEY_UNAVAILABLE));
      expect(Date.now() - started).toBeLessThan(800 + 4500);
      expect(log.join("\n")).toMatch(/didn't answer within 1 seconds, so it was stopped/);
      if (existsSync(pids)) {
        const pid = Number(readFileSync(pids, "utf8").trim());

        await wait(300);
        expect(() => process.kill(pid, 0)).toThrow();
      }
      await source.dispose();
    }
  });

  it("14: a grandchild that left the group and holds the output can't hold the run; the log says once that it was left", async () => {
    const pids = join(safeDir("cmd-pid-"), "pid");
    // Node's detached option starts it in a session of its own (setsid), outside the group the editor stops; it
    // keeps standard output open. Not the setsid program, which macOS doesn't have.
    const leave = `require("child_process").spawn("/bin/sh", ["-c", "echo $$ > \\"$1\\"; sleep 30", "sh", process.argv[1]], { detached: true, stdio: "inherit" }).unref()`;
    const path = program(`'${process.execPath}' -e '${leave}' '${pids}' &\nsleep 30`);
    const log: string[] = [];
    const source = createTokenSource({ settings: settingsFor([path]), handedEnv: { PATH: "/usr/bin:/bin" }, dataDir: tempDir("cmd-data-"), log: (line) => log.push(line), limits: { timeoutMs: 800, failureMemoryMs: 0 } });
    const started = Date.now();
    const waiting = await Promise.allSettled([source.get({ purpose: "push", description: DESCRIPTION }), source.get({ purpose: "fetch", description: DESCRIPTION })]);

    expect(Date.now() - started).toBeLessThan(800 + 4000 + 500);
    for (const one of waiting) expect(one).toMatchObject({ status: "rejected", reason: expect.objectContaining({ message: englishOf(KEY_UNAVAILABLE) }) });
    expect(log.filter((line) => /left a process running/.test(line))).toHaveLength(1);
    // The next call can run the command again.
    await expect(source.get({ purpose: "push", description: DESCRIPTION })).rejects.toThrow(englishOf(KEY_UNAVAILABLE));
    expect(source.runs()).toBe(2);
    expect(log.filter((line) => /left a process running/.test(line))).toHaveLength(1);
    await source.dispose();
    try {
      process.kill(Number(readFileSync(pids, "utf8").trim()), "SIGKILL");
    } catch {
      // Gone already.
    }
  });

  it("14: output still in the pipe when the program exits is read whole (the drain)", async () => {
    const path = program("head -c 65536 /dev/zero | tr '\\0' 'k'");
    const result = await runCommand(path, [], { cwd: "/", timeoutMs: 10_000 });

    expect(result.stdout.length).toBe(65536);
    expect(result.cutShort).toBeUndefined();
  });

  it("15: too much output stops it at once; every malformed answer is a failure, and none of it reaches the log", async () => {
    const data = tempDir("cmd-data-");
    const secretish = "printed-value-must-not-appear-0123";
    const cases: Array<[string, RegExp]> = [
      [`head -c 20000 /dev/zero | tr '\\0' 'a'; sleep 30`, /printed more than 16 KB/],
      ["true", /printed nothing/],
      [`printf '${secretish}\\n${secretish}\\n'`, /printed more than one line/],
      [`printf '${secretish} x\\n'`, /space, a control character/],
      [`printf '${secretish}\\001\\n'`, /space, a control character/],
      [`printf '${secretish}\\303\\251\\n'`, /outside ASCII/],
      [`head -c 8193 /dev/zero | tr '\\0' 'a'`, /longer than 8,192 bytes/],
      ["printf 'password=\\n'", /empty password=/],
      [`printf 'password=${secretish}\\npassword=${secretish}\\n'`, /password= twice/],
      [`printf 'password=${secretish}\\npassword_expiry_utc=1000\\n'`, /already passed/],
    ];

    for (const [body, reason] of cases) {
      const log: string[] = [];
      const source = createTokenSource({ settings: settingsFor([program(body)]), handedEnv: { PATH: "/usr/bin:/bin" }, dataDir: data, log: (line) => log.push(line), limits: { timeoutMs: 5000 } });
      const started = Date.now();
      const error = await source.get({ purpose: "push", description: DESCRIPTION }).catch((caught: Error) => caught);

      expect(error, body).toBeInstanceOf(Error);
      expect((error as Error).message).toBe(englishOf(KEY_UNAVAILABLE));
      expect(log.join("\n"), body).toMatch(reason);
      expect(log.join("\n"), body).not.toContain(secretish);
      if (/head -c 20000/.test(body)) expect(Date.now() - started).toBeLessThan(4000);
      await source.dispose();
    }
  });

  it("16: both forms work; unknown keys are ignored and kept nowhere", async () => {
    const data = tempDir("cmd-data-");
    const bare = createTokenSource({ settings: settingsFor([program("echo bare-key-0001")]), handedEnv: {}, dataDir: data, log: () => undefined });

    expect(await bare.get({ purpose: "push", description: DESCRIPTION })).toEqual({ password: "bare-key-0001", username: null, expiresAt: null });
    const credential = createTokenSource({
      settings: settingsFor([program("printf 'username=app-user\\npassword=cred-key-0002\\nquit=true\\nextra_field=unknown-value-0003\\n'")]),
      handedEnv: {},
      dataDir: data,
      log: () => undefined,
    });
    const key = await credential.get({ purpose: "push", description: DESCRIPTION });

    expect(key).toEqual({ password: "cred-key-0002", username: "app-user", expiresAt: null });
    expect(JSON.stringify(key)).not.toContain("unknown-value-0003");
    expect(parseCommandOutput(Buffer.from("bare-key\r\n")).ok).toBe(true);
    await bare.dispose();
    await credential.dispose();
    // (The user name reaching the code host, and the usual one without it: reach-copy.test.ts.)
  });

  it("17: a failure is one line with the last line of its error output, any key-like run cut, paths readable", async () => {
    const key = realFormatKey(520);
    const data = tempDir("cmd-data-");
    const log: string[] = [];
    const failing = createTokenSource({ settings: settingsFor([program(`echo "first line" >&2\necho "token was ${key}" >&2\nexit 1`)]), handedEnv: {}, dataDir: data, log: (line) => log.push(line) });

    await expect(failing.get({ purpose: "push", description: DESCRIPTION })).rejects.toThrow(englishOf(KEY_UNAVAILABLE));
    expect(log).toHaveLength(1);
    expect(log[0]).toContain("[redacted]");
    expect(log[0]).not.toContain(key.slice(0, 24));
    expect(log[0]).not.toContain(key.slice(-24));
    expect(log[0]).not.toContain("first line");
    const tail = log[0]!.split("the last line of its error output: ")[1]!;

    expect(tail.length).toBeLessThanOrEqual(201);
    // The same failure again says nothing more.
    await wait(20);
    const again = createTokenSource({ settings: settingsFor([program("echo '/opt/site-token: connect ENOENT /run/agent.sock' >&2\nexit 1")]), handedEnv: {}, dataDir: data, log: (line) => log.push(line) });

    await expect(again.get({ purpose: "push", description: DESCRIPTION })).rejects.toThrow(englishOf(KEY_UNAVAILABLE));
    expect(log[1]).toContain("/opt/site-token: connect ENOENT /run/agent.sock");
    expect(stderrTail(`x\n${"a1".repeat(200)}`)).toBe("[redacted]");
    await failing.dispose();
    await again.dispose();
  });

  it("18: stopping the server while the program runs leaves no process of its group", async () => {
    const pids = join(safeDir("cmd-pid-"), "pid");
    const path = program(`sleep 30 &\necho $! > '${pids}'\nwait`);
    const source = createTokenSource({ settings: settingsFor([path]), handedEnv: { PATH: "/usr/bin:/bin" }, dataDir: tempDir("cmd-data-"), log: () => undefined });
    const pending = source.get({ purpose: "push", description: DESCRIPTION }).catch((error: Error) => error);

    while (!existsSync(pids) || !readFileSync(pids, "utf8").trim()) await wait(20);
    await source.dispose();
    expect(await pending).toBeInstanceOf(Error);
    await wait(300);
    expect(() => process.kill(Number(readFileSync(pids, "utf8").trim()), 0)).toThrow();
  });
});

describe.runIf(POSIX)("keeping it (19 to 24)", () => {
  function clocked(body: string, options: { failureMemoryMs?: number } = {}) {
    let now = 1_800_000_000_000;
    const log: string[] = [];
    const counted = keyProgram("", { body });
    const source = createTokenSource({
      settings: settingsFor([counted.path]),
      handedEnv: { PATH: "/usr/bin:/bin" },
      dataDir: tempDir("cmd-data-"),
      log: (line) => log.push(line),
      limits: { now: () => now, ...(options.failureMemoryMs !== undefined ? { failureMemoryMs: options.failureMemoryMs } : {}) },
    });

    return { source, log, runs: counted.runs, marker: counted.marker, advance: (ms: number) => (now += ms), now: () => now };
  }

  it("19: kept for its life: two calls one run; five minutes before a stated expiry; five minutes without; an hour at most; under five minutes not kept", async () => {
    const at = 1_800_000_000; // seconds, the fake clock's start
    const cases: Array<{ expiry: number | null; again: number; notBefore: number }> = [
      { expiry: at + 30 * 60, again: 25 * 60_000, notBefore: 25 * 60_000 - 1000 },
      { expiry: null, again: 5 * 60_000, notBefore: 5 * 60_000 - 1000 },
      { expiry: at + 7 * 24 * 3600, again: 60 * 60_000, notBefore: 60 * 60_000 - 1000 },
    ];

    for (const { expiry, again, notBefore } of cases) {
      const dir = safeDir("cmd-k-");
      const marker = join(dir, "runs");
      const body = `echo run >> '${marker}'\nprintf 'password=key-%s\\n${expiry ? `password_expiry_utc=${expiry}\\n` : ""}' "$(wc -l < '${marker}' | tr -d ' ')"`;
      const { source, advance } = clocked(body);
      const runs = () => readFileSync(marker, "utf8").split("\n").filter(Boolean).length;

      await source.get({ purpose: "push", description: DESCRIPTION });
      await source.get({ purpose: "push", description: DESCRIPTION });
      expect(runs()).toBe(1);
      advance(notBefore);
      await source.get({ purpose: "push", description: DESCRIPTION });
      expect(runs()).toBe(1);
      advance(again - notBefore);
      await source.get({ purpose: "push", description: DESCRIPTION });
      expect(runs(), String(expiry)).toBe(2);
      await source.dispose();
    }
    // Less than five minutes left: used for the call that asked, not kept.
    const dir = safeDir("cmd-k-");
    const marker = join(dir, "runs");
    const { source } = clocked(`echo run >> '${marker}'\nprintf 'password=short-key\\npassword_expiry_utc=${at + 120}\\n'`);

    expect((await source.get({ purpose: "push", description: DESCRIPTION })).password).toBe("short-key");
    await source.get({ purpose: "push", description: DESCRIPTION });
    expect(readFileSync(marker, "utf8").split("\n").filter(Boolean)).toHaveLength(2);
    await source.dispose();
  });

  it("20: twenty calls at once with nothing kept: exactly one run, and all get the key", async () => {
    const dir = safeDir("cmd-k-");
    const marker = join(dir, "runs");
    const { source } = clocked(`echo run >> '${marker}'\nsleep 0.3\necho shared-key-0020`);
    const keys = await Promise.all(Array.from({ length: 20 }, () => source.get({ purpose: "push", description: DESCRIPTION })));

    expect(new Set(keys.map((key) => key.password))).toEqual(new Set(["shared-key-0020"]));
    expect(readFileSync(marker, "utf8").split("\n").filter(Boolean)).toHaveLength(1);
    await source.dispose();
  });

  it("21: a waiter whose call times out gives up; the run goes on and the others get the key", async () => {
    const { source } = clocked("sleep 1\necho slow-key-0021");
    const impatient = source.get({ purpose: "push", description: DESCRIPTION, timeoutMs: 100 });
    const patient = source.get({ purpose: "push", description: DESCRIPTION });

    await expect(impatient).rejects.toThrow(englishOf(KEY_UNAVAILABLE));
    expect((await patient).password).toBe("slow-key-0021");
    await source.dispose();
  });

  it("22: a failure is remembered for 10 seconds: no second run, the same sentence; then a run", async () => {
    const dir = safeDir("cmd-k-");
    const marker = join(dir, "runs");
    const { source, advance } = clocked(`echo run >> '${marker}'\nexit 3`, { failureMemoryMs: 10_000 });

    await expect(source.get({ purpose: "push", description: DESCRIPTION })).rejects.toThrow(englishOf(KEY_UNAVAILABLE));
    advance(9_000);
    await expect(source.get({ purpose: "push", description: DESCRIPTION })).rejects.toThrow(englishOf(KEY_UNAVAILABLE));
    expect(readFileSync(marker, "utf8").split("\n").filter(Boolean)).toHaveLength(1);
    advance(1_001);
    await expect(source.get({ purpose: "push", description: DESCRIPTION })).rejects.toThrow(englishOf(KEY_UNAVAILABLE));
    expect(readFileSync(marker, "utf8").split("\n").filter(Boolean)).toHaveLength(2);
    await source.dispose();
  });

  it("23: a failed renewal keeps a key with more than a minute left for looks only, said once; never without a stated expiry", async () => {
    const at = 1_800_000_000;
    const dir = safeDir("cmd-k-");
    const flag = join(dir, "fail");
    const { source, advance, log } = clocked(`[ -e '${flag}' ] && exit 4\nprintf 'password=renewable-key\\npassword_expiry_utc=${at + 20 * 60}\\n'`, { failureMemoryMs: 0 });

    await source.get({ purpose: "push", description: DESCRIPTION });
    writeFileSync(flag, "");
    advance(16 * 60_000); // due (five minutes before), four minutes left
    expect((await source.get({ purpose: "fetch", description: DESCRIPTION })).password).toBe("renewable-key");
    expect((await source.get({ purpose: "fetch", description: DESCRIPTION })).password).toBe("renewable-key");
    expect(log.filter((line) => /use the one it gave before/.test(line))).toHaveLength(1);
    await expect(source.get({ purpose: "push", description: DESCRIPTION })).rejects.toThrow(englishOf(KEY_UNAVAILABLE));
    await expect(source.get({ purpose: "copy", description: DESCRIPTION })).rejects.toThrow(englishOf(KEY_UNAVAILABLE));
    advance(3 * 60_000 + 1000); // under a minute left
    await expect(source.get({ purpose: "fetch", description: DESCRIPTION })).rejects.toThrow(englishOf(KEY_UNAVAILABLE));
    await source.dispose();
    // Without a stated expiry: never.
    const unstated = clocked(`[ -e '${flag}' ] && exit 4\necho unstated-key`, { failureMemoryMs: 0 });

    rmSync(flag);
    await unstated.source.get({ purpose: "push", description: DESCRIPTION });
    writeFileSync(flag, "");
    unstated.advance(5 * 60_000 + 1);
    await expect(unstated.source.get({ purpose: "fetch", description: DESCRIPTION })).rejects.toThrow(englishOf(KEY_UNAVAILABLE));
    await unstated.source.dispose();
  });

  it("24: a key is forgotten only if it is still the kept one", async () => {
    const dir = safeDir("cmd-k-");
    const marker = join(dir, "runs");
    const { source } = clocked(`echo run >> '${marker}'\necho "key-$(wc -l < '${marker}' | tr -d ' ')"`);
    const k1 = (await source.get({ purpose: "push", description: DESCRIPTION })).password;

    source.forget(k1);
    const k2 = (await source.get({ purpose: "push", description: DESCRIPTION })).password;

    expect(k2).not.toBe(k1);
    // Two calls refused with K1 report it after K2 was fetched: K2 stays.
    source.forget(k1);
    source.forget(k1);
    expect((await source.get({ purpose: "push", description: DESCRIPTION })).password).toBe(k2);
    expect(readFileSync(marker, "utf8").split("\n").filter(Boolean)).toHaveLength(2);
    await source.dispose();
  });

  it("every key it gave is cut by value", async () => {
    const { source } = clocked("echo cut-me-everywhere-0099");

    await source.get({ purpose: "push", description: DESCRIPTION });
    expect(cutKeptKeys("error: cut-me-everywhere-0099 refused")).toBe("error: [redacted] refused");
    await source.dispose();
  });
});

export { execFileSync, mkdirSync };
