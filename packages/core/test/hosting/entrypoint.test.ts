/**
 * The image's entrypoint, started as root: it hands the data folder and
 * GALLEY_MIRROR_DIR to `node`, but never changes what a link there points at.
 * Run with stand-ins for id, stat, chown, chmod, mkdir and setpriv that write
 * down what they were asked.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const ENTRYPOINT = fileURLToPath(new URL("../../../../docker/entrypoint.sh", import.meta.url));
const made: string[] = [];

afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

function run(mirror: string): string {
  const dir = mkdtempSync(join(tmpdir(), "entry-"));

  made.push(dir);
  const bin = join(dir, "bin");
  const log = join(dir, "log");
  const data = join(dir, "data");

  mkdirSync(bin);
  mkdirSync(data);
  const fake = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> '${log}'\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };

  fake("id", '[ "$1" = "-u" ] && [ -z "$2" ] && { echo 0; exit 0; }\necho 1000');
  fake("stat", "echo 0");
  fake("chown", "exit 0");
  fake("chmod", "exit 0");
  fake("mkdir", "exit 0");
  fake("setpriv", "exit 0");
  writeFileSync(log, "");
  execFileSync("/bin/sh", [ENTRYPOINT, "true"], { env: { PATH: `${bin}:/usr/bin:/bin`, GALLEY_HOME: data, GALLEY_MIRROR_DIR: mirror } });
  return readFileSync(log, "utf8");
}

describe.runIf(process.platform !== "win32")("the image's entrypoint as root", () => {
  it("hands a mirror folder to node", () => {
    const mirror = mkdtempSync(join(tmpdir(), "entry-mirror-"));

    made.push(mirror);
    const calls = run(mirror);

    expect(calls).toContain(`chown -Rh node:node ${mirror}`);
    expect(calls).toContain(`chmod 700 ${mirror}`);
  });

  it("never changes what a link at GALLEY_MIRROR_DIR points at", () => {
    const target = mkdtempSync(join(tmpdir(), "entry-target-"));
    const holder = mkdtempSync(join(tmpdir(), "entry-link-"));
    const link = join(holder, "mirror");

    made.push(target, holder);
    symlinkSync(target, link);
    const calls = run(link);

    expect(calls).not.toContain(`chmod 700 ${link}`);
    expect(calls).not.toContain(`chown -Rh node:node ${link}`);
    expect(calls).toContain("setpriv");
  });
});
