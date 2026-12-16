// What the rehearsals of a hosted install share: the real server started the
// way an operator does (`galley serve`, the command line, in hosted mode) on a
// loopback port, with a temporary data folder, a temporary bare repository as
// the site, a small SMTP sink as the outgoing mail server, browsers made of
// raw HTTP and a cookie jar, and the run itself: one line per step, and what
// every server wrote kept when a step fails.
//
//   const harness = await createHarness({ scratch, keep: "never" });
//   await harness.run(async () => { ... await harness.step("…", async () => { ... }); });
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CLI = join(ROOT, "packages/cli/bin/galley.js");

/**
 * @typedef {{ port: number; child: import("node:child_process").ChildProcess; out: string; log: string }} Server
 * @typedef {{ status: number; text: string; body: unknown; type: string }} Answer  `body` is the JSON, or null.
 * @typedef {{ label: string; server: Server; signedIn(): boolean; call(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Answer> }} Browser
 * @typedef {{ to: string[]; subject: string; text: string }} Message
 * @typedef {"always" | "on-failure" | "never"} Keep  When the scratch folder outlives the run.
 */

// ─────────────────────────────────────────────────────────────── checks

export class Failed extends Error {}

export function check(condition, message) {
  if (!condition) throw new Failed(message);
}

/** An answer with this status, or a failure that says what came instead. */
export function expectStatus(answer, status, what) {
  check(answer.status === status, `${what}: expected ${status}, got ${answer.status} ${answer.text.slice(0, 300)}`);
  return answer;
}

export function codeOf(url) {
  return new URL(url).hash.slice(1);
}

export async function waitFor(condition, ms, what) {
  const until = Date.now() + ms;
  while (!(await condition())) {
    if (Date.now() > until) throw new Failed(`${what} didn't happen within ${ms / 1000} s`);
    await new Promise((later) => setTimeout(later, 100));
  }
}

export function freePort() {
  return new Promise((done, fail) => {
    const probe = net.createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });
}

// ─────────────────────────────────────────────────────────────── the outgoing mail server

/** Undoes quoted-printable (what mail programs do to long lines): soft line breaks and =XX bytes. */
function unQuote(text) {
  return Buffer.from(text.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16))), "latin1").toString("utf8");
}

/** The readable text of a message: every part, decoded. */
function readable(raw) {
  const split = (block) => {
    const at = block.indexOf("\r\n\r\n");
    return at === -1 ? [block, ""] : [block.slice(0, at), block.slice(at + 4)];
  };
  const decode = (headers, body) => {
    const boundary = /boundary="?([^";\r\n]+)"?/i.exec(headers)?.[1];
    if (/content-type:\s*multipart\//i.test(headers) && boundary) {
      return body
        .split(`--${boundary}`)
        .slice(1)
        .filter((part) => !part.startsWith("--"))
        .map((part) => decode(...split(part.replace(/^\r\n/, ""))))
        .join("\n");
    }
    const encoding = /content-transfer-encoding:\s*([\w-]+)/i.exec(headers)?.[1]?.toLowerCase();
    if (encoding === "base64") return Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
    if (encoding === "quoted-printable") return unQuote(body);
    return body;
  };
  const [headers, body] = split(raw);
  return { subject: /^subject:\s*(.*)$/im.exec(headers)?.[1] ?? "", text: decode(headers, body) };
}

/** A mail server that accepts everything and keeps it: SMTP without TLS or sign-in, on loopback. */
function startSink() {
  /** @type {Message[]} */
  const messages = [];
  const server = net.createServer((socket) => {
    let buffer = "";
    let inData = false;
    let current = { to: [], raw: "" };

    socket.setEncoding("latin1");
    socket.write("220 rehearsal-sink ESMTP\r\n");
    socket.on("error", () => undefined);
    socket.on("data", (chunk) => {
      buffer += chunk;
      for (;;) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end === -1) return;
          const raw = buffer.slice(0, end).replace(/^\.\./gm, ".");
          buffer = buffer.slice(end + 5);
          messages.push({ to: current.to, ...readable(raw) });
          current = { to: [], raw: "" };
          inData = false;
          socket.write("250 kept\r\n");
          continue;
        }
        const newline = buffer.indexOf("\r\n");
        if (newline === -1) return;
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 2);
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === "EHLO") socket.write("250-rehearsal-sink\r\n250 8BITMIME\r\n");
        else if (verb === "RCPT") {
          current.to.push(/<([^>]*)>/.exec(line)?.[1] ?? "");
          socket.write("250 ok\r\n");
        } else if (verb === "DATA") {
          inData = true;
          socket.write("354 go on\r\n");
        } else if (verb === "RSET") {
          current = { to: [], raw: "" };
          socket.write("250 ok\r\n");
        } else if (verb === "QUIT") {
          socket.end("221 bye\r\n");
          return;
        } else socket.write("250 ok\r\n");
      }
    });
  });
  return new Promise((done) =>
    server.listen(0, "127.0.0.1", () =>
      done({
        port: server.address().port,
        messages,
        close: () => new Promise((closed) => server.close(() => closed())),
      })
    )
  );
}

// ─────────────────────────────────────────────────────────────── the harness

/**
 * Everything one run owns: its scratch folder, the sink, every server it
 * started, the browsers' addresses and the step count. Says first what the run
 * is running on, because a failure seen once is only worth chasing with that known.
 *
 * @param {{ scratch: string; keep: Keep }} options
 */
export async function createHarness({ scratch, keep }) {
  /** @type {Server[]} */
  const running = [];
  /** Every server this run started, stopped or not: what each wrote is kept when a step fails. */
  const everyServer = [];
  let addresses = 10;
  let stepCount = 0;
  const record = runRecord(scratch);

  process.stdout.write(`${record.summary}\n`);
  for (const folder of ["home", "tmp"]) mkdirSync(join(scratch, folder), { recursive: true });
  writeFileSync(join(scratch, "gitconfig"), "[init]\n\tdefaultBranch = main\n");
  const sink = await startSink();

  /** What every server (and git) runs with: nothing from this shell's environment but PATH. */
  function baseEnv() {
    return {
      PATH: process.env.PATH ?? "",
      HOME: join(scratch, "home"),
      TMPDIR: join(scratch, "tmp"),
      GIT_CONFIG_GLOBAL: join(scratch, "gitconfig"),
      GIT_CONFIG_NOSYSTEM: "1",
      GALLEY_MCP: "off",
      GALLEY_ALLOW_LOCAL_REPOSITORIES: "1",
      // Each browser says which address it comes from (X-Forwarded-For), as people do behind the proxy in front of a real install.
      GALLEY_TRUST_PROXY: "1",
    };
  }

  function git(args, cwd) {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...baseEnv(), GIT_AUTHOR_NAME: "Seed", GIT_AUTHOR_EMAIL: "seed@example.com", GIT_COMMITTER_NAME: "Seed", GIT_COMMITTER_EMAIL: "seed@example.com" } }).trim();
  }

  /**
   * `galley serve` in hosted mode, until it says it is serving. `publicUrl: true` makes this loopback port the
   * editor's public address; a hostname one goes in `env` (GALLEY_PUBLIC_URL), with the `port` it names.
   * `command` starts another program in its place (what follows Node's own path; `args` then go unused): it gets
   * the same environment and is waited for the same way, so it must listen on `port` and say "Press Ctrl+C to stop.".
   *
   * @param {string} home
   * @param {{ args?: string[]; command?: string[]; mail?: boolean; publicUrl?: boolean; env?: Record<string, string>; port?: number }} [options]
   * @returns {Promise<Server>}
   */
  async function serve(home, { args = [], command, mail = false, publicUrl = false, env: extra = {}, port: given } = {}) {
    const port = given ?? (await freePort());
    // Links are only ever built from the editor's public address, and only e-mailed when it is set.
    const env = { ...baseEnv(), GALLEY_HOME: home, ...(mail ? { GALLEY_SMTP_URL: `smtp://127.0.0.1:${sink.port}`, GALLEY_MAIL_FROM: "editor@example.com" } : {}), ...(publicUrl ? { GALLEY_PUBLIC_URL: `http://127.0.0.1:${port}` } : {}), ...extra };
    const child = spawn(process.execPath, command ?? [CLI, "serve", "--host", "127.0.0.1", "--port", String(port), ...args], { cwd: scratch, env, stdio: ["ignore", "pipe", "pipe"] });
    const server = { port, child, out: "", log: "" };

    running.push(server);
    everyServer.push(server);
    child.stdout.setEncoding("utf8").on("data", (text) => (server.out += text));
    child.stderr.setEncoding("utf8").on("data", (text) => (server.log += text));
    await new Promise((ready, fail) => {
      const timer = setTimeout(() => fail(new Error(`the server didn't start within 120 s:\n${server.out}${server.log}`)), 120_000);
      child.stdout.on("data", () => {
        if (server.out.includes("Press Ctrl+C to stop.")) {
          clearTimeout(timer);
          ready();
        }
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        fail(new Error(`the server stopped (${code}) before serving:\n${server.out}${server.log}`));
      });
    });
    return server;
  }

  async function stop(server) {
    running.splice(running.indexOf(server), 1);
    if (server.child.exitCode !== null || server.child.signalCode !== null) return;
    await new Promise((stopped) => {
      const kill = setTimeout(() => server.child.kill("SIGKILL"), 20_000);
      server.child.once("exit", () => {
        clearTimeout(kill);
        stopped();
      });
      server.child.kill("SIGTERM");
    });
  }

  /**
   * A browser: its own cookies and its own client address.
   *
   * @returns {Browser}
   */
  function browser(server, label) {
    const cookies = new Map();
    const address = `203.0.113.${addresses++}`;

    return {
      label,
      server,
      signedIn: () => cookies.size > 0,
      async call(method, path, body, headers = {}) {
        const origin = `http://127.0.0.1:${this.server.port}`;
        const send = { host: `127.0.0.1:${this.server.port}`, "x-forwarded-for": address, ...headers };
        let payload;

        // As the web app's api() does: every call but a GET (and a DELETE without one) carries a JSON body, `{}` when there is nothing to say.
        if (body === undefined && method !== "GET" && method !== "DELETE") body = {};
        if (body !== undefined) {
          payload = Buffer.from(JSON.stringify(body));
          send["content-type"] = "application/json";
          send["content-length"] = String(payload.length);
        }
        if (method !== "GET") send.origin = headers.origin ?? origin;
        if (cookies.size) send.cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
        return new Promise((done, fail) => {
          const request = http.request({ host: "127.0.0.1", port: this.server.port, method, path, headers: send, agent: false }, (response) => {
            const chunks = [];
            response.on("data", (chunk) => chunks.push(chunk));
            response.on("end", () => {
              for (const line of response.headers["set-cookie"] ?? []) {
                const [pair] = line.split(";");
                const at = pair.indexOf("=");
                const name = pair.slice(0, at);
                const value = pair.slice(at + 1);
                if (!value || /max-age=0|expires=thu, 01 jan 1970/i.test(line)) cookies.delete(name);
                else cookies.set(name, value);
              }
              const text = Buffer.concat(chunks).toString("utf8");
              let json = null;
              try {
                json = text ? JSON.parse(text) : null;
              } catch {
                json = null;
              }
              done({ status: response.statusCode, text, body: json, type: response.headers["content-type"] ?? "" });
            });
          });
          request.on("error", fail);
          request.end(payload);
        });
      },
    };
  }

  /**
   * The site's remote: a bare repository whose one version, "First version", holds `files`.
   *
   * @param {Record<string, string | Uint8Array>} files  Site-relative path to content.
   */
  function siteRepository(files) {
    const bare = join(scratch, "remote", "site.git");
    const seed = join(scratch, "seed");

    mkdirSync(bare, { recursive: true });
    mkdirSync(seed, { recursive: true });
    git(["init", "-q", "--bare", "-b", "main"], bare);
    git(["init", "-q", "-b", "main"], seed);
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(seed, path)), { recursive: true });
      writeFileSync(join(seed, path), content);
    }
    git(["add", "-A"], seed);
    git(["commit", "-q", "-m", "First version"], seed);
    git(["push", "-q", bare, "main"], seed);
    return bare;
  }

  /** The rest of first run, for a signed-in owner: the site connected from `bare`, the publishing name, finished. */
  async function firstRun(owner, bare) {
    const job = expectStatus(await owner.call("POST", "/api/setup/site", { repository: bare, access: "token", token: "not-used-for-a-folder" }), 200, "connecting the site");
    await waitFor(async () => (await owner.call("GET", `/api/jobs/${job.body.id}`)).body?.state !== "running", 90_000, "connecting the site");
    const status = expectStatus(await owner.call("GET", "/api/setup"), 200, "first run's state");
    check(status.body.step === "details" && status.body.site?.state === "connected", `the site wasn't connected: ${status.text}`);
    expectStatus(await owner.call("PUT", "/api/setup/details", { author: { name: "Install Name", email: "install@example.com" } }), 200, "the details");
    const finished = expectStatus(await owner.call("POST", "/api/setup/finish"), 200, "finishing");
    check(finished.body.step === "done", `first run didn't finish: ${finished.text}`);
  }

  /** An owner invites `email` as `role`: the link, told once. */
  async function invite(owner, email, role) {
    const invited = expectStatus(await owner.call("POST", "/api/people/invitations", { email, role }), 200, `inviting the ${role}`);
    const url = invited.body.link?.url;
    check(url && new URL(url).pathname === "/join" && invited.body.invitation.role === role && !("url" in invited.body.invitation), `the invitation: ${invited.text}`);
    return { url, code: codeOf(url) };
  }

  /**
   * The invitation's link used from a fresh browser, which it signs in.
   *
   * @param {Server} server
   * @param {{ code: string; name: string; email: string; role: string; invitedBy: string; password: string }} who
   */
  async function accept(server, { code, name, email, role, invitedBy, password }) {
    const fresh = browser(server, name);
    const preview = expectStatus(await fresh.call("POST", "/api/auth/link/check", { code }), 200, "checking the link");
    check(preview.body.kind === "invitation" && preview.body.email === email && preview.body.role === role && preview.body.invitedBy === invitedBy, `the link says: ${preview.text}`);
    expectStatus(await fresh.call("POST", "/api/auth/link", { code, password, name }), 200, "using the link");
    check(fresh.signedIn(), "using the link didn't sign the browser in");
    const me = expectStatus(await fresh.call("GET", "/api/account"), 200, "their account");
    check(me.body.role === role && me.body.name === name, `their account: ${me.text}`);
    return { browser: fresh, id: me.body.id };
  }

  async function step(title, run) {
    stepCount += 1;
    const started = Date.now();
    const said = await run();
    process.stdout.write(`ok   ${String(stepCount).padStart(2)}. ${title}${said ? `: ${said}` : ""} (${((Date.now() - started) / 1000).toFixed(1)} s)\n`);
  }

  /** Runs `main`, says how it ended, stops everything it started and exits: 1 when a step failed. */
  async function run(main) {
    let failed = false;

    try {
      await main();
      process.stdout.write(`All ${stepCount} steps passed.\n`);
    } catch (error) {
      failed = true;
      const told = `FAIL ${String(stepCount).padStart(2)}. ${error instanceof Failed ? error.message : (error?.stack ?? String(error))}`;

      process.stdout.write(`${told}\n`);
      for (const server of running) process.stdout.write(`--- the server on port ${server.port} said:\n${server.out}\n${server.log.split("\n").slice(-40).join("\n")}\n`);
      // The whole of what every server wrote, kept: the last lines above are often not the ones that explain it.
      try {
        const kept = `${scratch}-failed`;

        mkdirSync(kept, { recursive: true });
        writeFileSync(join(kept, "run.txt"), `${record.summary}\n${told}\n\nUncommitted changes (git status --porcelain):\n${record.changes.join("\n") || "(none)"}\n`);
        everyServer.forEach((server, index) => {
          writeFileSync(join(kept, `server-${String(index + 1).padStart(2, "0")}-port-${server.port}.stdout.txt`), server.out);
          writeFileSync(join(kept, `server-${String(index + 1).padStart(2, "0")}-port-${server.port}.stderr.txt`), server.log);
        });
        process.stdout.write(`Everything the servers wrote is kept in: ${kept}\n`);
      } catch (keeping) {
        process.stdout.write(`(What the servers wrote couldn't be kept: ${keeping?.message ?? keeping})\n`);
      }
    } finally {
      await Promise.all([...running].map((server) => stop(server).catch(() => undefined)));
      await sink.close();
      if (keep === "always" || (keep === "on-failure" && failed)) process.stdout.write(`Kept: ${scratch}\n`);
      else rmSync(scratch, { recursive: true, force: true });
    }
    process.exit(failed ? 1 : 0);
  }

  return { scratch, sink, baseEnv, git, serve, stop, browser, siteRepository, firstRun, invite, accept, step, run };
}

/** What this run is running on: said first, and kept beside a failure. */
function runRecord(scratch) {
  // packages/cli/bin prefers a bundle left in dist over the source: the two can differ.
  const bundled = existsSync(join(ROOT, "packages/cli/dist/galley.mjs"));
  let changes;
  let commit = "unknown";

  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    changes = execFileSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter(Boolean);
  } catch {
    changes = null;
  }
  let free = "unknown";

  try {
    const disk = statfsSync(scratch);

    free = `${((disk.bavail * disk.bsize) / 1024 ** 3).toFixed(1)} GB`;
  } catch {
    // Not every system answers; the run goes on without it.
  }
  const summary = `Run: the server ${bundled ? "from the bundle in packages/cli/dist" : "from source (tsx)"}, at ${commit}; ${changes === null ? "not a git working copy" : changes.length === 0 ? "nothing uncommitted" : `${changes.length} uncommitted change${changes.length === 1 ? "" : "s"}`}; ${free} of disk free; Node ${process.version}.`;

  return { summary, changes: changes ?? [] };
}
