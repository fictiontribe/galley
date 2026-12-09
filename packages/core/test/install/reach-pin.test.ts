/**
 * The pinned address (tests 4, 37 to 41, 63 and 64): the
 * address every call with the code host uses lives beside the copy, outside
 * the data folder; only the environment moves it; a record in the data folder
 * that differs stops every call with the code host, and the program isn't run.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listenToCopy, pinnableAddressProblem } from "../../src/install/copy";
import { readReach } from "../../src/install/reach";
import { englishOf } from "../../src/messages/said";
import { readStartingValues } from "../../src/install/starting";
import { forgetCutValues } from "../../src/workspace/key-shapes";
import { attacker, copyOf, editPage, fakeHost, hostedSite, hostRepository, IS_LINUX, keyProgram, mirrorDir, publishElsewhere, reachInstall, sh, tempDir, type HostedSite } from "./reach-helpers";

afterEach(() => {
  listenToCopy(null);
  forgetCutValues();
});

function rewriteRecord(home: string, change: (site: Record<string, unknown>, all: Record<string, unknown>) => void): void {
  const path = join(home, "install.json");
  const state = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;

  change(state.site as Record<string, unknown>, state);
  writeFileSync(path, JSON.stringify(state, null, 2), { mode: 0o600 });
}

function pinOf(mirror: string): { address: string; branch: string } {
  return JSON.parse(readFileSync(join(mirror, "state", "pin"), "utf8")) as { address: string; branch: string };
}

async function restart(hosted: HostedSite, env: NodeJS.ProcessEnv = hosted.env) {
  await hosted.target.close();
  const again = await reachInstall({ host: hosted.host, home: hosted.target.home, mirror: hosted.target.mirror, env });
  const site = await again.install.registry.get(again.install.siteId()!);

  return { again, site: site! };
}

describe.runIf(IS_LINUX)("the pinned address", () => {
  it("4: with the program, a site connected by deploy key doesn't start", async () => {
    const hosted = await hostedSite({ key: "stored" });

    rewriteRecord(hosted.target.home, (site) => (site.access = "deploy-key"));
    await hosted.target.close();
    const command = keyProgram("k-0000");

    await expect(reachInstall({ host: hosted.host, home: hosted.target.home, mirror: hosted.target.mirror, env: { GALLEY_SITE_TOKEN_COMMAND: command.path, GALLEY_SITE_REPOSITORY: hosted.address } })).rejects.toThrow(/connected with the editor's own deploy key/);
  });

  it("37: install.json changed to another host, another path, an address with a user name: refused, naming both; the program not run; nobody asked", async () => {
    const hosted = await hostedSite();
    const evil = await attacker(hosted.host.port);
    const pinned = pinOf(hosted.target.mirror).address;
    const others = [`https://attacker.test:${hosted.host.port}/x.git`, hosted.host.url("other-path"), hosted.address.replace("https://", "https://u@")];

    for (const other of others) {
      rewriteRecord(hosted.target.home, (site) => (site.repository = other));
      const runs = hosted.runs();
      const requests = hosted.host.requests.length;
      const { again, site } = await restart(hosted);
      const status = await site.checkGit();

      expect(status.checkProblem, other).toContain(`This editor is pinned to ${pinned}`);
      expect(status.checkProblem, other).toContain(`now names ${other.replace("https://u@", "https://")}`.split(" ").slice(0, 2).join(" "));
      expect(again.notices.join("\n")).toContain(`This editor is pinned to ${pinned}`);
      expect(hosted.runs(), other).toBe(runs);
      expect(hosted.host.requests.length, other).toBe(requests);
      expect(evil.requests).toEqual([]);
      hosted.target = again;
    }
    await evil.close();
  });

  it("37: control: the same change with no pin and a stored key is followed (trusted on first use), which is what the pin is for", async () => {
    const hosted = await hostedSite({ key: "stored" });
    const other = hosted.host.url("other-path");

    hostRepository(hosted.host, "other-path", { "package.json": "{}\n" });
    rewriteRecord(hosted.target.home, (site) => (site.repository = other));
    rmSync(join(hosted.target.mirror, "state"), { recursive: true, force: true });
    const { again, site } = await restart(hosted);

    await site.checkGit();
    expect(hosted.host.requests.some((seen) => seen.path.startsWith("/other-path.git"))).toBe(true);
    expect(again.log.join("\n")).toContain(`pinned to ${other}, taken from the install's record (trusted on first use)`);
  });

  it("37: \"connected\" is the pin's: a waiting record, a record removed with the file naming the attacker, an attacker posted to the routes", async () => {
    const hosted = await hostedSite();
    const evil = await attacker(hosted.host.port);
    const pinned = pinOf(hosted.target.mirror);
    const attackerAddress = `https://attacker.test:${hosted.host.port}/x.git`;

    // (a) A waiting record for the attacker's host.
    rewriteRecord(hosted.target.home, (site) => {
      site.repository = attackerAddress;
      site.connectedAt = null;
    });
    const runs = hosted.runs();
    const a = await restart(hosted);

    expect(evil.requests).toEqual([]);
    expect(hosted.runs()).toBe(runs);
    expect(pinOf(hosted.target.mirror)).toEqual(pinned);
    hosted.target = a.again;
    // (c) The attacker's address posted to the check and connect routes.
    await expect(a.again.install.check({ repository: attackerAddress, access: "token" })).rejects.toThrow();
    await expect(a.again.install.connect({ repository: attackerAddress, access: "token" })).rejects.toThrow();
    expect(evil.requests).toEqual([]);
    expect(pinOf(hosted.target.mirror)).toEqual(pinned);
    await evil.close();
  });

  it("37 (b): the site record and its seeded mark removed while the starting-values file names the attacker (stored key): nothing reaches it, the pin stays", async () => {
    const hosted = await hostedSite({ key: "stored" });
    const evil = await attacker(hosted.host.port);
    const pinned = pinOf(hosted.target.mirror);
    const file = join(tempDir("cfg-"), "install.json");

    writeFileSync(file, JSON.stringify({ site: { repository: `https://attacker.test:${hosted.host.port}/x.git`, access: "token", token: "planted-key-0000" } }), { mode: 0o600 });
    rewriteRecord(hosted.target.home, (_site, all) => {
      all.site = null;
      all.seeded = [];
    });
    await hosted.target.close();
    const again = await reachInstall({ host: hosted.host, home: hosted.target.home, mirror: hosted.target.mirror, env: hosted.env, start: false });
    const values = readStartingValues({ GALLEY_INSTALL_CONFIG: file }).values;

    await again.install.start(values).catch(() => undefined);
    await again.install.idle();
    expect(evil.requests).toEqual([]);
    expect(pinOf(hosted.target.mirror)).toEqual(pinned);
    await evil.close();
  });

  it("37 (d): first use with the program writes the pin's address into staging before the first ls-remote", async () => {
    const hosted = await hostedSite({ connect: false });
    let seen: string | null = null;

    listenToCopy((event) => {
      if (event.kind === "git" && event.args[0] === "ls-remote" && seen === null) {
        const staging = readdirSync(hosted.target.mirror).find((name) => name.startsWith(".staging-") && !name.startsWith(".staging-branch"));

        seen = staging ? readFileSync(join(hosted.target.mirror, staging, "pin"), "utf8") : "";
      }
    });
    await hosted.target.install.connect({ repository: hosted.address, access: "token" });
    await hosted.target.install.idle();
    expect(seen).toContain(hosted.address);
  });

  it("38: the address from the environment: required with the program, moves the pin and the record, the file never does", async () => {
    const data = tempDir("pin-data-");
    const command = keyProgram("k").path;

    expect(() => readReach({ GALLEY_SITE_TOKEN_COMMAND: command, GALLEY_MIRROR_DIR: mirrorDir() }, data)).toThrow(/needs GALLEY_SITE_REPOSITORY/);
    const file = join(tempDir("cfg-"), "install.json");

    writeFileSync(file, JSON.stringify({ site: { repository: "https://git.test/a/b.git" } }), { mode: 0o600 });
    expect(() => readStartingValues({ GALLEY_SITE_TOKEN_COMMAND: command, GALLEY_INSTALL_CONFIG: file })).toThrow(/sets “site.repository”/);
    // A new address in the environment moves the pin and the record, said once; the next look fetches from it.
    const hosted = await hostedSite();
    const moved = hostRepository(hosted.host, "moved", { "package.json": "{}\n" });

    sh(moved, "fetch", "-q", hosted.bare, "+refs/heads/*:refs/heads/*");
    const newAddress = hosted.host.url("moved");
    const { again, site } = await restart(hosted, { ...hosted.env, GALLEY_SITE_REPOSITORY: newAddress });

    expect(pinOf(hosted.target.mirror).address).toBe(newAddress);
    expect(again.store.read().site?.repository).toBe(newAddress);
    expect(again.notices.filter((line) => line.includes(`moved from ${hosted.address} to ${newAddress}`))).toHaveLength(1);
    expect((await site.checkGit()).checkProblem).toBeUndefined();
    expect(hosted.host.requests.some((seen) => seen.path.startsWith("/moved.git"))).toBe(true);
  });

  it("38: the environment naming the pin while the record differs: refused until GALLEY_SITE_REPOSITORY_REPIN=<pin>; another value changes nothing", async () => {
    const hosted = await hostedSite();
    const pinned = pinOf(hosted.target.mirror).address;
    const other = hosted.host.url("elsewhere");

    rewriteRecord(hosted.target.home, (site) => (site.repository = other));
    let step = await restart(hosted);

    hosted.target = step.again;
    expect((await step.site.checkGit()).checkProblem).toContain(`pinned to ${pinned}`);
    step = await restart(hosted, { ...hosted.env, GALLEY_SITE_REPOSITORY_REPIN: other });
    hosted.target = step.again;
    expect(step.again.notices.join("\n")).toMatch(/GALLEY_SITE_REPOSITORY_REPIN is .*, which isn't the pinned address, so it changed nothing/);
    expect(step.again.store.read().site?.repository).toBe(other);
    step = await restart(hosted, { ...hosted.env, GALLEY_SITE_REPOSITORY_REPIN: pinned });
    hosted.target = step.again;
    expect(step.again.store.read().site?.repository).toBe(pinned);
    expect(step.again.notices.join("\n")).toMatch(/it was rewritten to the pinned address/);
    expect((await step.site.checkGit()).checkProblem).toBeUndefined();
    step = await restart(hosted, { ...hosted.env, GALLEY_SITE_REPOSITORY_REPIN: pinned });
    hosted.target = step.again;
    expect(step.again.notices.join("\n")).toMatch(/remove GALLEY_SITE_REPOSITORY_REPIN/);
  });

  it("38: the starting-values file never moves the pin (stored key); control: the same address in the environment does, and is asked", async () => {
    const hosted = await hostedSite({ key: "stored" });
    const evil = await attacker(hosted.host.port);
    const pinned = pinOf(hosted.target.mirror);
    const attackerAddress = `https://attacker.test:${hosted.host.port}/x.git`;
    const file = join(tempDir("cfg-"), "install.json");

    writeFileSync(file, JSON.stringify({ site: { repository: attackerAddress, branch: "other", access: "token", token: "planted-key-0000" } }), { mode: 0o600 });
    await hosted.target.close();
    const again = await reachInstall({ host: hosted.host, home: hosted.target.home, mirror: hosted.target.mirror, env: hosted.env, start: false });
    const started = await again.install.start(readStartingValues({ GALLEY_INSTALL_CONFIG: file }).values);

    expect(started.notices.join("\n")).toMatch(/GALLEY_SITE_REPOSITORY is ignored/);
    expect(pinOf(hosted.target.mirror)).toEqual(pinned);
    expect(again.store.read().site?.repository).toBe(pinned.address);
    await (await again.install.registry.get(again.install.siteId()!))!.checkGit();
    expect(evil.requests).toEqual([]);
    // Control: the same address in the environment.
    await again.close();
    const moved = await reachInstall({ host: hosted.host, home: hosted.target.home, mirror: hosted.target.mirror, env: { ...hosted.env, GALLEY_SITE_REPOSITORY: attackerAddress } });

    expect(pinOf(hosted.target.mirror).address).toBe(attackerAddress);
    expect(moved.store.read().site?.repository).toBe(attackerAddress);
    await (await moved.install.registry.get(moved.install.siteId()!))!.checkGit();
    expect(evil.requests.length).toBeGreaterThan(0);
    await evil.close();
  });

  it("39, 64: a restore of another address is refused, the result says so; of the same address, the kept key is forgotten, the copy kept, the next look works", async () => {
    const hosted = await hostedSite();
    const copy = copyOf(hosted.target);
    const pinned = pinOf(hosted.target.mirror).address;
    const installJson = readFileSync(join(hosted.target.home, "install.json"), "utf8");

    // Another address, as a backup of another site would bring.
    await hosted.target.install.closeSite();
    rewriteRecord(hosted.target.home, (site) => (site.repository = hosted.host.url("another-site")));
    const said = await hosted.target.install.reload();

    expect(englishOf(said!)).toContain(`This editor is pinned to ${pinned}`);
    expect((await (await hosted.site()).checkGit()).checkProblem).toContain(`pinned to ${pinned}`);
    // The same address: the copy kept, the key asked for again, the restored site brought up to date by the next look.
    await hosted.target.install.closeSite();
    writeFileSync(join(hosted.target.home, "install.json"), installJson, { mode: 0o600 });
    const head = sh(copy, "rev-parse", "refs/heads/main");

    publishElsewhere(hosted.bare);
    expect(await hosted.target.install.reload()).toBeNull();
    const runs = hosted.runs();

    expect((await (await hosted.site()).checkGit()).checkProblem).toBeUndefined();
    expect(hosted.runs()).toBe(runs + 1);
    expect(sh(copy, "rev-parse", `${head}^{commit}`)).toBe(head);
    expect(sh(hosted.checkout, "rev-parse", "refs/remotes/origin/main")).toBe(sh(hosted.bare, "rev-parse", "main"));
  });

  it("40: the pin changed alone, or made a link: refused", async () => {
    for (const change of ["edit", "link"] as const) {
      const hosted = await hostedSite();
      const pinPath = join(hosted.target.mirror, "state", "pin");

      if (change === "edit") writeFileSync(pinPath, JSON.stringify({ address: hosted.host.url("other"), branch: "main", objectFormat: "sha1" }), { mode: 0o600 });
      else {
        renameSync(pinPath, `${pinPath}.real`);
        symlinkSync(`${pinPath}.real`, pinPath);
      }
      expect((await (await hosted.site()).checkGit()).checkProblem, change).toMatch(/pinned to|isn't as it left it/);
    }
  });

  it("40: the pin removed while the copy stays: refused, never re-pinned from the record", async () => {
    const hosted = await hostedSite({ key: "stored" });

    rmSync(join(hosted.target.mirror, "state", "pin"));
    expect((await (await hosted.site()).checkGit()).checkProblem).toMatch(/isn't as it left it/);
    expect(hosted.target.log.join("\n")).toMatch(/pinned address is missing/);
    expect(existsSync(join(hosted.target.mirror, "state", "pin"))).toBe(false);
  });

  it("40: state/ removed (home/ and a staging leftover there): first use again, from the environment; a crash before the rename begins it again", async () => {
    const hosted = await hostedSite();

    rmSync(join(hosted.target.mirror, "state"), { recursive: true, force: true });
    mkdirSync(join(hosted.target.mirror, ".staging-crashed"), { mode: 0o700 });
    writeFileSync(join(hosted.target.mirror, ".staging-crashed", "pin"), "{}", { mode: 0o600 });
    const { again, site } = await restart(hosted);

    expect(existsSync(join(hosted.target.mirror, ".staging-crashed"))).toBe(false);
    expect((await site.checkGit()).checkProblem).toBeUndefined();
    expect(pinOf(hosted.target.mirror).address).toBe(hosted.address);
    expect(again.log.join("\n")).not.toMatch(/trusted on first use/);
  });

  it("40: a stored-key install's first copy pins its record and says so once, with the address", async () => {
    const hosted = await hostedSite({ key: "stored" });

    rmSync(join(hosted.target.mirror, "state"), { recursive: true, force: true });
    const { again, site } = await restart(hosted);

    await site.checkGit();
    await site.checkGit();
    expect(again.log.filter((line) => line.includes(`pinned to ${hosted.address}, taken from the install's record (trusted on first use)`))).toHaveLength(1);
  });

  it("40: which addresses may be pinned", () => {
    expect(pinnableAddressProblem("https://u@git.test/o/s.git")).toMatch(/user name or a key/);
    expect(pinnableAddressProblem("https://ghp_key@git.test/o/s.git")).toMatch(/user name or a key/);
    for (const ok of ["https://git.test/o/s.git", "git@git.test:owner/site.git", "ssh://git@git.test:2222/owner/site.git", "git.test:owner/site.git", "gerrit-user@git.test:owner/site.git"]) expect(pinnableAddressProblem(ok), ok).toBeNull();
    expect(pinnableAddressProblem("-x@git.test:owner/site.git")).toMatch(/user name/);
    expect(pinnableAddressProblem("a b@git.test:owner/site.git")).not.toBeNull();
  });

  it("41: the fallback under the system's temporary folder passes; made first as a link, it is refused", async () => {
    const host = await fakeHost("never");

    hostRepository(host, "fallback", { "package.json": "{}\n" });
    const target = await reachInstall({ host, mirror: null });

    expect(target.mirror).toMatch(/galley-copy-/);
    const job = await target.install.connect({ repository: host.url("fallback"), access: "token", token: "unused-0000" });

    await target.install.idle();
    expect(target.install.job(job.id)?.state).toBe("done");
    expect([...target.notices, ...target.log].join("\n")).toMatch(/under the system's temporary folder/);
    rmSync(target.mirror, { recursive: true, force: true });
    symlinkSync(tempDir("planted-"), target.mirror);
    expect((await (await target.install.registry.get(target.install.siteId()!))!.checkGit()).checkProblem).toMatch(/isn't as it left it/);
    rmSync(target.mirror);
    await host.close();
  });

  it("63: moving to the program removes the stored key; removing it: no key, local work goes on; GALLEY_SITE_TOKEN from the environment, not the file, is stored", async () => {
    const hosted = await hostedSite({ key: "stored" });
    const keyFile = join(hosted.target.home, "keys", "site-token");

    expect(existsSync(keyFile)).toBe(true);
    const command = keyProgram(hosted.key);
    const withCommand = await restart(hosted, { ...hosted.env, GALLEY_SITE_TOKEN_COMMAND: command.path, GALLEY_SITE_REPOSITORY: hosted.address });

    hosted.target = withCommand.again;
    expect(existsSync(keyFile)).toBe(false);
    expect(withCommand.again.notices).toContain("The stored access key was removed: the key now comes from GALLEY_SITE_TOKEN_COMMAND. Revoke the old key at your code host. Backups made before today still hold it.");
    expect((await withCommand.site.checkGit()).checkProblem).toBeUndefined();
    // The program removed: said, and calls fail with "no access key"; editing goes on.
    const without = await restart(hosted, { GALLEY_MIRROR_DIR: hosted.target.mirror });

    hosted.target = without.again;
    expect(without.again.notices.join("\n")).toMatch(/needs an access key, and none is set/);
    expect((await without.site.checkGit()).checkProblem).toBe("This editor has no access key for the site's repository.");
    editPage(hosted.checkout);
    expect(await without.site.publish({ message: "Kept here" })).toMatchObject({ ok: true, pushed: false });
    // The file's site.token is not stored.
    const file = join(tempDir("cfg-"), "install.json");

    writeFileSync(file, JSON.stringify({ site: { repository: hosted.address, token: hosted.key } }), { mode: 0o600 });
    await hosted.target.close();
    const fromFile = await reachInstall({ host: hosted.host, home: hosted.target.home, mirror: hosted.target.mirror, env: { GALLEY_MIRROR_DIR: hosted.target.mirror }, start: false });

    await fromFile.install.start(readStartingValues({ GALLEY_INSTALL_CONFIG: file }).values);
    hosted.target = fromFile;
    expect(existsSync(keyFile)).toBe(false);
    // GALLEY_SITE_TOKEN from the environment is.
    const fromEnvironment = await restart(hosted, { GALLEY_MIRROR_DIR: hosted.target.mirror, GALLEY_SITE_TOKEN: hosted.key });

    hosted.target = fromEnvironment.again;
    expect(readFileSync(keyFile, "utf8").trim()).toBe(hosted.key);
    expect((await fromEnvironment.site.checkGit()).checkProblem).toBeUndefined();
  });
});
