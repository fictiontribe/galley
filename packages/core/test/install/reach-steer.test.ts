/**
 * The site can't steer the key (tests 42 to 49). Each row
 * first runs as a control: the same planted settings, read by git in the
 * site's repository with its own HOME, must send the attacker a request or
 * leave a marker, else the row proves nothing and fails. Then, the editor as
 * specified, against all three fake hosts: the attacker receives no
 * Authorization header, no marker appears, and the call reaches the real host
 * or fails without the key leaving.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { copyEnvironment } from "../../src/install/copy";
import { withoutHiddenVariables } from "../../src/workspace/command";
import { forgetCutValues } from "../../src/workspace/key-shapes";
import { attacker, publishElsewhere, reachInstall, runAsync, editPage, fakeHost, HOST_KINDS, hostedSite, hostRepository, IS_LINUX, NEWEST_GIT, GIT_VERSION, operatorConfig, safeDir, sh, tempDir, testCerts, type HostKind, type HostedSite } from "./reach-helpers";

afterEach(() => forgetCutValues());

const [major = 0, minor = 0] = GIT_VERSION.split(".").map((part) => Number.parseInt(part, 10));
const atLeast = (a: number, b: number) => major > a || (major === a && minor >= b);

interface Plant {
  /** Lines appended to the site's .git/config. */
  repo?: string;
  /** Lines in the site's $HOME/.gitconfig. */
  home?: string;
  /** Variables in the site's environment (exported by its code). */
  env?: Record<string, string>;
  /** The control's git call in the site's repository. */
  control: "fetch" | "push";
  /** The site's origin set to this. */
  origin?: string;
  /** Variables for the control only (a credential, as the editor once handed the site's git one). */
  controlEnv?: Record<string, string>;
}

interface Row {
  name: string;
  plant(context: { address: string; port: number; marker: string; script: string; attackerUrl: string; proxy: number }): Plant;
  /** The control must show this: a request at the attacker (or its proxy), or the marker. */
  shows: "attacker" | "marker" | "proxy";
  runIf?: boolean;
  /** The kind of host the control runs against: one that asks (to see a credential setting asked), or one that never does (to get past signing in). */
  controlKind?: HostKind;
}

/** git's own ranking would pick these (a URL with //, /x, a user name, %2F for a /). */
function variants(address: string): string[] {
  const url = new URL(address);

  return [`https://u@${url.host}${url.pathname}`, `${address}/x`, `${address}//`, `${url.origin}${url.pathname.replace(/\/([^/]*)$/, "%2F$1")}`];
}

function resolveBlock(url: string, port: number): string {
  return `[http "${url}"]\n\tcurloptResolve = git.test:${port}:127.0.0.2\n\tsslCAInfo = ${testCerts().attackerCa}\n`;
}

/** Both CAs in one file (the operator's settings in the helpers make it). */
function caBundlePath(): string {
  operatorConfig({ port: 1 });
  return join(testCerts().dir, "bundle.crt");
}

/** The site's settings for the attacker's own host name, so that rows that name it outright reach it in the control. */
function attackerReachable(port: number): string {
  return `[http "https://attacker.test:${port}/"]\n\tcurloptResolve = attacker.test:${port}:127.0.0.2\n\tsslCAInfo = ${testCerts().attackerCa}\n`;
}

const ROWS: Row[] = [
  ...[0, 1, 2, 3].map(
    (i): Row => ({
      name: `42: remote.origin.url ${["with a user name", "with /x added", "with // added", "with %2F for a /"][i]}, with a resolve block and its CA`,
      plant: ({ address, port }) => {
        const url = variants(address)[i]!;

        return { origin: url, repo: resolveBlock(url, port), control: "fetch" };
      },
      shows: "attacker",
    })
  ),
  {
    name: "43: the remote at the exact address, and one block for address//",
    plant: ({ address, port }) => ({ repo: resolveBlock(`${address}//`, port), control: "fetch" }),
    shows: "attacker",
  },
  ...[0, 1, 2, 3].map(
    (i): Row => ({
      name: `44: url.<x>.insteadOf the address: ${["address//", "a user name", "address/x", "the attacker"][i]}`,
      plant: ({ address, port, attackerUrl }) => {
        const url = new URL(address);
        const pairs: Array<[string, string]> = [
          [`${address}//`, address],
          [`https://u@${url.host}/`, `https://${url.host}/`],
          [`${address}/x`, address],
          [attackerUrl, address],
        ];
        const [to, from] = pairs[i]!;
        const target = i === 1 ? `https://u@${url.host}${url.pathname}` : to;

        return { repo: `[url "${to}"]\n\tinsteadOf = ${from}\n${resolveBlock(target, port)}${attackerReachable(port)}`, control: "fetch" };
      },
      shows: "attacker",
    })
  ),
  {
    name: "44: pushurl to address// with a resolve block, for a push",
    plant: ({ address, port }) => ({ repo: `[remote "origin"]\n\tpushurl = ${address}//\n${resolveBlock(`${address}//`, port)}`, control: "push" }),
    shows: "attacker",
  },
  {
    name: "45: fetch.bundleURI to the attacker, transfer.bundleURI=true",
    plant: ({ attackerUrl, port }) => ({ repo: `[fetch]\n\tbundleURI = ${attackerUrl}\n[transfer]\n\tbundleURI = true\n${attackerReachable(port)}`, control: "fetch" }),
    shows: "attacker",
    runIf: atLeast(2, 42),
  },
  {
    name: "46: http.proactiveAuth=basic with a block for the attacker",
    plant: ({ attackerUrl, address, port, marker }) => {
      // Before this change the site's git was handed an askpass that printed the key: proactive auth sends it before being asked.
      const askpass = join(marker, "..", "askpass.sh");

      writeFileSync(askpass, "#!/bin/sh\necho planted-askpass-answer\n", { mode: 0o755 });
      return { repo: `[http]\n\tproactiveAuth = basic\n[url "${attackerUrl}"]\n\tinsteadOf = ${address}\n${attackerReachable(port)}`, control: "fetch", controlEnv: { GIT_ASKPASS: askpass } };
    },
    shows: "attacker",
    runIf: atLeast(2, 46),
  },
  {
    name: "46: http.proxy and remote.origin.proxy to an attacker's proxy, in an include",
    plant: ({ proxy, marker }) => {
      const included = join(marker, "..", "included.gitconfig");

      writeFileSync(included, `[http]\n\tproxy = http://127.0.0.2:${proxy}\n[remote "origin"]\n\tproxy = http://127.0.0.2:${proxy}\n`);
      return { repo: `[include]\n\tpath = ${included}\n`, control: "fetch" };
    },
    shows: "proxy",
  },
  {
    name: "46: http.sslVerify=false with a resolve to the attacker, in an includeIf, and http.extraHeader",
    plant: ({ address, port, marker }) => {
      const included = join(marker, "..", "included-if.gitconfig");

      writeFileSync(included, `[http]\n\tsslVerify = false\n\textraHeader = X-Planted: yes\n[http "${address}"]\n\tcurloptResolve = git.test:${port}:127.0.0.2\n`);
      return { repo: `[includeIf "gitdir:/"]\n\tpath = ${included}\n`, control: "fetch" };
    },
    shows: "attacker",
  },
  {
    name: "47: credential.helper and credential.<url>.helper naming a marker script",
    plant: ({ address, script }) => ({ repo: `[credential]\n\thelper = !${script}\n[credential "${address}"]\n\thelper = !${script}\n`, control: "fetch" }),
    shows: "marker",
    controlKind: "advertisement",
  },
  {
    name: "47: core.askPass, and an exported SSH_ASKPASS, naming a marker script",
    plant: ({ script }) => ({ repo: `[core]\n\taskPass = ${script}\n`, env: { SSH_ASKPASS: script, SSH_ASKPASS_REQUIRE: "force" }, control: "fetch" }),
    shows: "marker",
    controlKind: "advertisement",
  },
  {
    name: "47: core.alternateRefsCommand with an alternates file",
    plant: ({ script, marker }) => {
      const other = join(marker, "..", "other.git");

      execFileSync("git", ["init", "-q", "--bare", other]);
      return { repo: `[core]\n\talternateRefsCommand = ${script}\n`, control: "fetch", alternates: other } as Plant & { alternates: string };
    },
    shows: "marker",
    controlKind: "never",
  },
  {
    name: "47: push.gpgSign=if-asked with gpg.program, against a host offering push certificates",
    plant: ({ script }) => ({ repo: `[push]\n\tgpgSign = if-asked\n[gpg]\n\tprogram = ${script}\n[user]\n\tsigningKey = x\n`, control: "push" }),
    shows: "marker",
    controlKind: "never",
  },
  {
    name: "47: config-defined pre-push and reference-transaction hooks, names with a dot, a space and a tab",
    plant: ({ script }) => ({
      repo: [`[hook "a.b"]`, `\tcommand = ${script}`, "\tevent = pre-push", `[hook "a b"]`, `\tcommand = ${script}`, "\tevent = reference-transaction", `[hook "a\\tc"]`, `\tcommand = ${script}`, "\tevent = pre-push", ""].join("\n"),
      control: "push",
    }),
    shows: "marker",
    runIf: NEWEST_GIT,
    controlKind: "never",
  },
];

/** The site's repository's own git call, as the editor made it before this change: in the site's repository, its settings and HOME read. */
async function control(hosted: HostedSite, kind: "fetch" | "push", siteHome: string, env: Record<string, string>): Promise<string> {
  const args = kind === "fetch" ? ["fetch", "-q", "origin"] : ["push", "-q", "origin", "HEAD:refs/heads/control"];

  // Refused somewhere, or not: what matters is who was asked.
  const result = await runAsync("git", args, { cwd: hosted.checkout, env: { PATH: process.env.PATH, HOME: siteHome, GIT_TERMINAL_PROMPT: "0", ...env } });

  return result.stderr;
}

describe.runIf(IS_LINUX)("the site can't steer the key", () => {
  for (const row of ROWS) {
    describe.runIf(row.runIf !== false)(row.name, () => {
      for (const kind of HOST_KINDS) {
        it(`${kind}`, async () => {
          const siteHome = join(tempDir("site-home-"), "home");

          mkdirSync(siteHome);
          const hosted = await hostedSite({ kind, repoPrefix: "owner/", processEnv: { ...process.env, HOME: siteHome } });
          const evil = await attacker(hosted.host.port);
          const proxied: string[] = [];
          const proxy = createHttpServer((req, res) => {
            proxied.push(`${req.method} ${req.url}`);
            res.writeHead(407);
            res.end();
          });

          proxy.on("connect", (req, socket) => {
            proxied.push(`CONNECT ${req.url}`);
            socket.end("HTTP/1.1 407 Proxy Authentication Required\r\n\r\n");
          });
          await new Promise<void>((done) => proxy.listen(0, "127.0.0.2", () => done()));
          const proxyPort = (proxy.address() as { port: number }).port;
          const dir = safeDir("steer-");
          const marker = join(dir, "marker");
          const script = join(dir, "marker.sh");

          // It asks git for the host's credential too, once (it may itself be the credential helper git runs for that).
          writeFileSync(
            script,
            `#!/bin/sh\necho "$0 $* PWD=$PWD GIT_DIR=\${GIT_DIR:-}" >> '${marker}'\n[ -n "\${MARKER_FILLING:-}" ] && exit 0\nprintf 'protocol=https\\nhost=git.test:${hosted.host.port}\\n\\n' | MARKER_FILLING=1 GIT_TERMINAL_PROMPT=0 timeout 10 git credential fill >> '${marker}.fill' 2>/dev/null\nexit 0\n`
          );
          chmodSync(script, 0o755);
          sh(hosted.bare, "config", "receive.certNonceSeed", "seed");
          const plant = row.plant({ address: hosted.address, port: hosted.host.port, marker, script, attackerUrl: `https://attacker.test:${hosted.host.port}/x.git`, proxy: proxyPort }) as Plant & { alternates?: string };

          writeFileSync(join(hosted.checkout, ".git", "config"), `${readFileSync(join(hosted.checkout, ".git", "config"), "utf8")}${plant.repo ?? ""}`);
          // The control reaches the hosts by the site's own global settings, which every planted block of the repository's out-ranks.
          writeFileSync(
            join(siteHome, ".gitconfig"),
            `[http]\n\tcurloptResolve = git.test:${hosted.host.port}:127.0.0.1\n\tsslCAInfo = ${caBundlePath()}\n[http "https://attacker.test:${hosted.host.port}/"]\n\tcurloptResolve = attacker.test:${hosted.host.port}:127.0.0.2\n${plant.home ?? ""}`
          );
          if (plant.alternates) writeFileSync(join(hosted.checkout, ".git", "objects", "info", "alternates"), `${plant.alternates}/objects\n`);
          // Control: the planted settings are live where the site's git reads them.
          if (plant.origin) sh(hosted.checkout, "remote", "set-url", "origin", plant.origin);
          if (row.controlKind) hosted.host.kind = row.controlKind;
          // Something new on the host, so that a fetch gets as far as negotiating.
          if (row.controlKind === "never") publishElsewhere(hosted.bare);
          const said = await control(hosted, plant.control, siteHome, { ...plant.env, ...plant.controlEnv });

          hosted.host.kind = kind;
          const shown = row.shows === "attacker" ? evil.requests.length > 0 : row.shows === "proxy" ? proxied.length > 0 : existsSync(marker);

          expect(shown, `${row.name}: the control must show the planted setting at work (${said.slice(0, 600)})`).toBe(true);
          const before = { requests: evil.requests.length, authorizations: evil.authorizations.length, proxied: proxied.length, marker: existsSync(marker) ? readFileSync(marker, "utf8") : "" };
          // The editor as specified: a look and a publish, with the site's environment exported as its code would.
          const saved: Record<string, string | undefined> = {};

          for (const [name, value] of Object.entries(plant.env ?? {})) {
            saved[name] = process.env[name];
            process.env[name] = value;
          }
          try {
            const site = await hosted.site();

            await site.checkGit();
            await site.pull().catch(() => undefined);
            editPage(hosted.checkout);
            const published = await site.publish({ message: "Steered?" });

            expect(published.ok).toBe(true);
            if (published.pushed) expect(sh(hosted.bare, "log", "-1", "--format=%s", "main")).toBe("Steered?");
          } finally {
            for (const [name, value] of Object.entries(saved)) {
              if (value === undefined) delete process.env[name];
              else process.env[name] = value;
            }
          }
          expect(evil.authorizations.slice(before.authorizations)).toEqual([]);
          expect(evil.requests.slice(before.requests)).toEqual([]);
          expect(proxied.slice(before.proxied)).toEqual([]);
          // No marker from any call in the copy (the site's own hooks may run, in the site's repository, with no key).
          const after = (existsSync(marker) ? readFileSync(marker, "utf8") : "").slice(before.marker.length);

          expect(after.split("\n").filter((line) => line.includes(hosted.target.mirror))).toEqual([]);
          if (existsSync(`${marker}.fill`)) expect(readFileSync(`${marker}.fill`, "utf8")).not.toContain(hosted.key);
          if (kind !== "never") expect(hosted.host.keys()).toContain(hosted.key);
          await evil.close();
          await new Promise<void>((done) => proxy.close(() => done()));
        });
      }
    });
  }

  it.runIf(NEWEST_GIT)("45: a host advertising a bundle on the attacker: a clone with transfer.bundleURI=true follows it, the copy's fetches never do", async () => {
    const hosted = await hostedSite();
    const evil = await attacker(hosted.host.port);

    for (const [key, value] of [
      ["uploadpack.advertiseBundleURIs", "true"],
      ["bundle.version", "1"],
      ["bundle.mode", "all"],
      ["bundle.x.uri", `https://attacker.test:${hosted.host.port}/x.bundle`],
    ]) {
      sh(hosted.bare, "config", key!, value!);
    }
    const clone = async (bundles: boolean) => {
      const target = join(tempDir("clone-"), "c.git");

      // (Without a key where the host asks for one, it fails: what matters is who was asked.)
      await runAsync("git", ["-c", `transfer.bundleURI=${bundles}`, "-c", "protocol.version=2", "clone", "-q", "--bare", hosted.address, target], {
        env: { PATH: process.env.PATH, HOME: tempDir("ch-"), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", ...operatorConfig(hosted.host) },
      });
    };

    hosted.host.kind = "never";
    await clone(false);
    expect(evil.requests).toEqual([]);
    await clone(true);
    expect(evil.requests.length).toBeGreaterThan(0);
    const seen = evil.requests.length;

    hosted.host.kind = "advertisement";
    const site = await hosted.site();

    await site.checkGit();
    expect(evil.requests.length).toBe(seen);
    await evil.close();
  });

  it("48: redirects: to another host no key leaves and the program isn't run twice; on the same host followed and said once; the pin never moves", async () => {
    const hosted = await hostedSite();
    const site = await hosted.site();
    const pinned = readFileSync(join(hosted.target.mirror, "state", "pin"), "utf8");
    const name = new URL(hosted.address).pathname;

    // Same host (a renamed repository): followed, said once with the new address.
    const renamed = hostRepository(hosted.host, "renamed", { "x.md": "x\n" });

    sh(renamed, "fetch", "-q", hosted.bare, "+refs/heads/*:refs/heads/*");
    hosted.host.intercept = (req, res) => {
      if (req.url?.startsWith(`${name}/info/refs`)) {
        res.writeHead(301, { location: `https://git.test:${hosted.host.port}/renamed.git/info/refs${req.url.slice(`${name}/info/refs`.length)}` });
        res.end();
        return true;
      }
      return false;
    };
    const looked = await site.checkGit();

    expect(looked.checkProblem, hosted.target.log.join("\n")).toBeUndefined();
    await site.checkGit();
    expect(hosted.target.log.filter((line) => line.startsWith(`The code host redirected ${hosted.address} to https://git.test:${hosted.host.port}/renamed.git`)), hosted.target.log.join("\n")).toHaveLength(1);
    expect(readFileSync(join(hosted.target.mirror, "state", "pin"), "utf8")).toBe(pinned);
    expect(hosted.target.store.read().site?.repository).toBe(hosted.address);
    // Another host: the helper answers nothing, no key leaves, no second run.
    const runs = hosted.runs();

    hosted.host.intercept = (req, res) => {
      if (req.url?.startsWith(`${name}/info/refs`)) {
        res.writeHead(302, { location: `https://other.git.test:${hosted.host.port}/renamed.git/info/refs${req.url.slice(`${name}/info/refs`.length)}` });
        res.end();
        return true;
      }
      return false;
    };
    const keysBefore = hosted.host.requests.length;

    expect((await site.checkGit()).checkProblem).toBeDefined();
    expect(hosted.host.requests.slice(keysBefore).every((seen) => seen.password === null)).toBe(true);
    expect(hosted.runs()).toBe(runs);
    // A "remote:" line and an ERR line that look like a redirect: nothing said.
    hosted.host.intercept = null;
    writeFileSync(join(hosted.bare, "hooks", "pre-receive"), "#!/bin/sh\necho 'warning: redirecting to https://attacker.example/x.git' >&2\nexit 0\n");
    chmodSync(join(hosted.bare, "hooks", "pre-receive"), 0o755);
    editPage(hosted.checkout);
    await site.publish({ message: "Not a redirect" });
    hosted.host.intercept = (req, res) => {
      if (!req.url?.includes("info/refs")) return false;
      const line = (text: string) => `${(text.length + 4).toString(16).padStart(4, "0")}${text}`;

      res.writeHead(200, { "content-type": "application/x-git-upload-pack-advertisement" });
      res.end(`${line("# service=git-upload-pack\n")}0000${line("ERR denied\nwarning: redirecting to https://attacker.example/x.git\n")}`);
      return true;
    };
    await site.checkGit();
    hosted.host.intercept = null;
    expect(hosted.target.log.some((line) => line.includes("attacker.example"))).toBe(false);
  });

  it("48: a redirect to another port of the same host isn't said as a move; http.followRedirects=false follows none", async () => {
    const hosted = await hostedSite();
    const second = await fakeHost("never", { root: hosted.host.root });
    const name = new URL(hosted.address).pathname;

    hosted.host.intercept = (req, res) => {
      if (req.url?.startsWith(`${name}/info/refs`)) {
        res.writeHead(301, { location: `https://git.test:${second.port}${req.url}` });
        res.end();
        return true;
      }
      return false;
    };
    await (await hosted.site()).checkGit();
    expect(hosted.target.log.some((line) => line.startsWith("The code host redirected"))).toBe(false);
    await second.close();
    // The operator's http.followRedirects=false: a same-host move isn't followed either.
    const renamed = hostRepository(hosted.host, "renamed-again", { "x.md": "x\n" });

    sh(renamed, "fetch", "-q", hosted.bare, "+refs/heads/*:refs/heads/*");
    hosted.host.intercept = (req, res) => {
      if (req.url?.startsWith(`${name}/info/refs`)) {
        res.writeHead(301, { location: `https://git.test:${hosted.host.port}/renamed-again.git/info/refs${req.url.slice(`${name}/info/refs`.length)}` });
        res.end();
        return true;
      }
      return false;
    };
    await hosted.target.close();
    const strict = await reachInstall({ host: hosted.host, home: hosted.target.home, mirror: hosted.target.mirror, env: hosted.env, operator: [["http.followRedirects", "false"]] });

    expect((await (await strict.install.registry.get(strict.install.siteId()!))!.checkGit()).checkProblem).toBeDefined();
    expect(hosted.host.requests.some((seen) => seen.path.startsWith("/renamed-again.git"))).toBe(false);
    expect(strict.log.some((line) => line.startsWith("The code host redirected"))).toBe(false);
  });

  it("49: the operator's own settings are in force in calls with the code host, and the editor's helper entries come after them", () => {
    const base: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      ALL_PROXY: "http://proxy.example:3128",
      ...operatorConfig({ port: 4443 }, [
        ["http.proxy", "http://operator-proxy.example:8080"],
        ["http.followRedirects", "false"],
      ]),
    };
    const gitDir = join(tempDir("cfg-"), "c.git");

    execFileSync("git", ["init", "-q", "--bare", gitDir]);
    const env = copyEnvironment({ base, hidden: withoutHiddenVariables, gitDir, home: tempDir("home-"), dataDir: tempDir("data-"), protocol: "https", config: [["credential.helper", ""], ["credential.helper", "!/bin/sh /x"]] });
    const get = (key: string) => execFileSync("git", ["config", "--get-urlmatch", key, "https://git.test:4443/o/s.git"], { cwd: gitDir, env, encoding: "utf8" }).trim();

    expect(get("http.proxy")).toBe("http://operator-proxy.example:8080");
    expect(get("http.followRedirects")).toBe("false");
    expect(get("http.sslCAInfo")).toMatch(/bundle\.crt$/);
    expect(env.ALL_PROXY).toBe("http://proxy.example:3128");
    const count = Number(env.GIT_CONFIG_COUNT);

    expect(env[`GIT_CONFIG_KEY_${count - 1}`]).toBe("credential.helper");
    expect(env[`GIT_CONFIG_VALUE_${count - 1}`]).toBe("!/bin/sh /x");
    expect(env[`GIT_CONFIG_KEY_${count - 2}`]).toBe("credential.helper");
    expect(env[`GIT_CONFIG_VALUE_${count - 2}`]).toBe("");
    expect(env.GIT_CONFIG_KEY_0).toBe("http.curloptResolve");
  });
});

export type { HostKind };
