/**
 * GALLEY_SITE_TOKEN_COMMAND at the server: refused before it listens when a
 * setting can't be used (test 2), "fixed" for first run, the program's
 * settings and variables hidden from the site's commands, git and `gh` (68),
 * and the server's own lines and error answers free of the program's keys and
 * variables (67).
 */
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { english } from "@galley/core/messages";
import { resolveCommand } from "@galley/core/workspace";
import { createPullRequestWithGh } from "../../core/src/workspace/remote";
import { gitEnv } from "../../core/src/workspace/git";
import { forgetCutValues, rememberRepositoryKey } from "../../core/src/workspace/key-shapes";
import { errorBody } from "../src/errors";
import { createServerLog } from "../src/log";
import { resolveConfig, startServer, StartupError } from "../src/server";
import type { RunningServer } from "../src/types";

const POSIX = process.platform !== "win32";
const made: string[] = [];
const running: RunningServer[] = [];
const root = (() => {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), "..", ".test-programs");

  mkdirSync(base, { recursive: true, mode: 0o755 });
  chmodSync(base, 0o755);
  return realpathSync(base);
})();

afterEach(() => forgetCutValues());
afterAll(async () => {
  for (const server of running.splice(0)) await server.close().catch(() => undefined);
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function safeDir(prefix: string, mode = 0o755): string {
  const dir = mkdtempSync(join(root, prefix));

  chmodSync(dir, mode);
  made.push(dir);
  return dir;
}

function temp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));

  made.push(dir);
  return dir;
}

function program(body: string): string {
  const path = join(safeDir("prog-"), "site-key");

  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

function hostedEnv(extra: Record<string, string>): Record<string, string> {
  return { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: temp("srv-home-"), GALLEY_MCP: "off", ...extra };
}

async function start(env: Record<string, string>, notices: string[] = []) {
  const server = await startServer({
    port: 0,
    host: "127.0.0.1",
    mode: "hosted",
    home: temp("srv-data-"),
    webDir: join(temp("srv-web-"), "none"),
    env,
    notice: (line) => notices.push(line),
    log: (line) => notices.push(line),
    siteInstall: async () => {},
  });

  running.push(server);
  return server;
}

describe.runIf(POSIX)("the repository key's program at the server", () => {
  it("2: a setting that can't be used stops the start before the server listens", async () => {
    const data = temp("srv-data-");
    const inData = join(data, "x.sh");

    writeFileSync(inData, "#!/bin/sh\necho key\n", { mode: 0o755 });
    const settings: Array<Record<string, string>> = [
      { GALLEY_SITE_TOKEN_COMMAND: "relative/x", GALLEY_MIRROR_DIR: join(safeDir("m-", 0o700), "c"), GALLEY_SITE_REPOSITORY: "https://git.test/o/s.git" },
      { GALLEY_SITE_TOKEN_COMMAND: inData, GALLEY_MIRROR_DIR: join(safeDir("m-", 0o700), "c"), GALLEY_SITE_REPOSITORY: "https://git.test/o/s.git" },
      { GALLEY_SITE_TOKEN_COMMAND: program("echo key"), GALLEY_SITE_REPOSITORY: "https://git.test/o/s.git" },
      { GALLEY_SITE_TOKEN_COMMAND: program("echo key"), GALLEY_MIRROR_DIR: join(safeDir("m-", 0o700), "c") },
    ];

    for (const env of settings) {
      const error = await startServer({ port: 0, host: "127.0.0.1", mode: "hosted", home: data, env: hostedEnv(env), notice: () => undefined, log: () => undefined }).catch((caught: unknown) => caught);

      expect(error, JSON.stringify(env)).toBeInstanceOf(StartupError);
    }
  });

  it("68: the program's settings and variables reach no site command, git call or gh", async () => {
    const command = program("echo key");
    const mirror = join(safeDir("m-", 0o700), "copy");
    const notices: string[] = [];
    const server = await start(
      hostedEnv({
        GALLEY_SITE_TOKEN_COMMAND: JSON.stringify([command, "--for", "example"]),
        GALLEY_SITE_TOKEN_COMMAND_ENV: "VAULT_TOKEN",
        GALLEY_SITE_TOKEN_COMMAND_HOME: safeDir("cmd-home-"),
        GALLEY_MIRROR_DIR: mirror,
        // Nobody answers here: first run's copy fails, which is fine for this test.
        GALLEY_SITE_REPOSITORY: "https://127.0.0.1:9/o/s.git",
        VAULT_TOKEN: "vault-credential-0068",
      }),
      notices
    );
    expect(server.port).toBeGreaterThan(0);
    const names = ["GALLEY_SITE_TOKEN_COMMAND", "GALLEY_SITE_TOKEN_COMMAND_ENV", "GALLEY_SITE_TOKEN_COMMAND_HOME", "GALLEY_MIRROR_DIR", "GALLEY_SITE_REPOSITORY_REPIN", "VAULT_TOKEN"];
    const saved: Record<string, string | undefined> = {};

    for (const name of names) {
      saved[name] = process.env[name];
      process.env[name] = `planted-${name}`;
    }
    try {
      const site = temp("srv-site-");
      const env = resolveCommand(site, "node --version").env;
      const git = gitEnv();

      for (const name of names) {
        expect(env[name], name).toBeUndefined();
        expect(git[name], name).toBeUndefined();
      }
      expect(JSON.stringify(git)).not.toMatch(/GIT_ASKPASS|credential\.helper/);
      // gh: the process's environment without those names, in an empty folder of its own.
      const ghDir = safeDir("gh-");
      const out = join(ghDir, "out");

      writeFileSync(join(ghDir, "gh"), `#!/bin/sh\npwd >> '${out}'\nenv >> '${out}'\n[ "$1" = auth ] && exit 0\necho https://github.com/o/s/pull/1\n`);
      chmodSync(join(ghDir, "gh"), 0o755);
      const path = process.env.PATH;

      process.env.PATH = `${ghDir}:${path}`;
      try {
        expect(await createPullRequestWithGh({ remoteUrl: "https://github.com/o/s.git", base: "main", head: "b", title: "t", body: "b" })).toBe("https://github.com/o/s/pull/1");
      } finally {
        process.env.PATH = path;
      }
      const seen = (await import("node:fs")).readFileSync(out, "utf8");

      for (const name of names) expect(seen).not.toContain(`${name}=`);
      expect(seen.split("\n")[0]).not.toBe(site);
      expect(seen.split("\n")[0]).toMatch(/galley-gh-/);
    } finally {
      for (const name of names) {
        if (saved[name] === undefined) delete process.env[name];
        else process.env[name] = saved[name];
      }
    }
    expect(notices.join("\n")).not.toContain("vault-credential-0068");
  });

  it("4: with the program, first run shows the repository as fixed", () => {
    const config = resolveConfig({
      port: 0,
      host: "127.0.0.1",
      mode: "hosted",
      home: temp("srv-data-"),
      env: hostedEnv({ GALLEY_SITE_TOKEN_COMMAND: program("echo key"), GALLEY_MIRROR_DIR: join(safeDir("m-", 0o700), "c"), GALLEY_SITE_REPOSITORY: "https://git.test/o/s.git" }),
    });

    expect(config.fixed).toContain("site");
    expect(config.starting?.site).toMatchObject({ access: "token", repository: "https://git.test/o/s.git" });
  });

  it("67: the server's own lines and error answers cut the program's keys and its variables' values", () => {
    const lines: string[] = [];
    const log = createServerLog({ notice: (line) => lines.push(line), log: (line) => lines.push(line) });
    const key = `ghs_1234567_${"eyJhbGciOiJSUzI1NiJ9"}.${"a1B2c3".repeat(30)}.${"Zz9_-".repeat(20)}`;

    log.notice(`git said ${key} and https://x-access-token:${key}@github.com/o/s.git`);
    expect(lines.join("\n")).not.toContain(key.slice(0, 30));
    expect(lines.join("\n")).not.toContain(key.slice(-30));
    // Values only known by value: cut in an error's message and detail.
    // A key of a known shape that this editor never held is cut too (a code host's error can quote one).
    const shaped = `ghs_7654321_${"eyJ0eXAiOiJKV1QifQ"}.${"Qm9keQ".repeat(10)}.sig_-x`;

    expect(JSON.stringify(errorBody("git", english(`failed: ${shaped}`), `remote: ${shaped}`))).not.toContain(shaped.slice(0, 24));
    rememberRepositoryKey("opaque-key-no-shape-0067");
    expect(JSON.stringify(errorBody("git", english("failed with opaque-key-no-shape-0067"), "detail opaque-key-no-shape-0067"))).not.toContain("opaque-key-no-shape-0067");
  });
});
