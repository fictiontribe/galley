#!/usr/bin/env node
// A rehearsal of Galley 0.5.3 running beside this checkout on one Galley home,
// as a desktop app or a `galley schedule --run-due` job left on 0.5.3 would.
// 0.5.3 never reads the version of the list of scheduled releases, and takes
// live whatever is due there from its stored copies of the files. This
// checkout keeps the list elsewhere and leaves a folder in its old place, so
// 0.5.3 must find nothing to run and be unable to schedule.
//
//   npx tsx scripts/rehearse-schedules-beside-0.5.3.mjs [--keep]
//
// It installs the published galley-cms@0.5.3 from npm into a temporary folder
// (needs the network), makes a Galley home and a copy of the astro-starter as
// a git site there, and schedules a release with this checkout's code, already
// due. Then it runs 0.5.3's `galley schedule --list --json`, `galley schedule
// --run-due --json`, and the MCP tool schedule_publish through 0.5.3's
// `galley mcp` over stdio. One line per check; the first that fails ends the
// run with exit code 1. The temporary folders are removed at the end, failed
// or not, unless --keep.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createScheduleService } from "../packages/core/src/schedules/index.ts";
import { siteIdFor } from "../packages/core/src/site/util.ts";
import { openSingleSite } from "../packages/server/src/compose.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const EARLIER = "0.5.3";
const { values } = parseArgs({ options: { keep: { type: "boolean", default: false } } });

class Failed extends Error {}

function check(condition, message) {
  if (!condition) throw new Failed(message);
}

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "rehearse-beside-053-")));
const home = join(scratch, "home");
const root = join(scratch, "site");
const earlier = join(scratch, "earlier");
const about = "src/content/pages/about.md";
const contact = "src/content/pages/contact.md";

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const earlierEnv = { ...process.env, GALLEY_HOME: home, NO_COLOR: "1" };
const earlierBin = () => join(earlier, "node_modules", "galley-cms", "bin", "galley.js");

/** Runs 0.5.3's command line; its exit code, output and errors. */
function runEarlier(...args) {
  try {
    return { code: 0, out: execFileSync(process.execPath, [earlierBin(), ...args], { cwd: scratch, env: earlierEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 }), err: "" };
  } catch (error) {
    return { code: error.status ?? 1, out: String(error.stdout ?? ""), err: String(error.stderr ?? error.message) };
  }
}

/** Every file of the site outside .git, by path, as a SHA-256 of its bytes. */
function siteFiles() {
  const files = {};
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);

      if (name === ".git" && dir === root) continue;
      if (lstatSync(path).isDirectory()) walk(path);
      else files[relative(root, path)] = createHash("sha256").update(readFileSync(path)).digest("hex");
    }
  };
  walk(root);
  return files;
}

/** What 0.5.3 must leave as it is: the site's files, its version history and what waits in it, and this checkout's list. */
function snapshot(siteId) {
  return {
    files: siteFiles(),
    head: git("rev-parse", "HEAD").trim(),
    log: git("log", "--format=%H %s", "--all"),
    status: git("status", "--porcelain=v1", "-uall"),
    list: readFileSync(join(home, "state", siteId, "releases.json"), "utf8"),
  };
}

/** Calls an MCP tool through 0.5.3's `galley mcp` over stdio; its answer to the call. */
async function callEarlierTool(name, args) {
  const child = spawn(process.execPath, [earlierBin(), "mcp", root, "--no-watch"], { cwd: root, env: earlierEnv, stdio: ["pipe", "pipe", "pipe"] });
  let buffer = "";
  let stderr = "";
  const answers = new Map();
  const waiting = new Map();

  child.stderr.on("data", (chunk) => (stderr += chunk));
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    for (let at = buffer.indexOf("\n"); at !== -1; at = buffer.indexOf("\n")) {
      const line = buffer.slice(0, at).trim();

      buffer = buffer.slice(at + 1);
      if (!line) continue;
      const message = JSON.parse(line);

      if (message.id === undefined) continue;
      answers.set(message.id, message);
      waiting.get(message.id)?.(message);
    }
  });
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const answer = (id) =>
    new Promise((done, fail) => {
      if (answers.has(id)) return done(answers.get(id));
      const timer = setTimeout(() => fail(new Failed(`0.5.3's galley mcp didn't answer request ${id} within 120 s: ${stderr.slice(-500)}`)), 120_000);
      waiting.set(id, (message) => {
        clearTimeout(timer);
        done(message);
      });
    });

  try {
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "rehearsal", version: "1" } } });
    await answer(1);
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } });
    return await answer(2);
  } finally {
    child.kill();
  }
}

const steps = [];

async function step(name, run) {
  let said;

  try {
    said = await run();
  } catch (error) {
    throw new Failed(`${name}: ${error instanceof Failed ? error.message : error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
  }
  steps.push(name);
  console.log(`✓ ${name}${said ? ` (${said})` : ""}`);
}

try {
  let siteId = "";
  let releaseId = "";
  let before;

  await step(`installs galley-cms@${EARLIER} from npm`, () => {
    mkdirSync(earlier);
    execFileSync("npm", ["install", "--prefix", earlier, "--cache", join(scratch, "npm-cache"), "--no-audit", "--no-fund", "--no-save", "--loglevel=error", `galley-cms@${EARLIER}`], { stdio: ["ignore", "pipe", "pipe"] });
    const version = runEarlier("--version").out.trim();

    check(version === `galley ${EARLIER}`, `galley --version said "${version}"`);
    return version;
  });

  await step("makes a site and schedules a release with this checkout, already due, which closes the old place", async () => {
    cpSync(join(ROOT, "starters/astro-starter"), root, { recursive: true, filter: (src) => !["node_modules", ".astro", "dist"].includes(basename(src)) });
    git("init", "-q");
    git("symbolic-ref", "HEAD", "refs/heads/main");
    git("config", "user.name", "Rehearsal");
    git("config", "user.email", "rehearsal@example.invalid");
    git("add", "-A");
    git("commit", "-qm", "Initial");
    siteId = siteIdFor(realpathSync(root));
    writeFileSync(join(root, about), `${readFileSync(join(root, about), "utf8")}\nScheduled with this checkout.\n`);
    writeFileSync(join(root, contact), `${readFileSync(join(root, contact), "utf8")}\nWaiting in Proof.\n`);
    const engine = await openSingleSite({ root, home, env: process.env, watch: false });

    try {
      // A clock two hours back, so the release can be made for an hour ago: due for every other copy.
      const schedules = createScheduleService({ home, store: engine.scheduleStore, settings: engine.settings, events: engine.events, now: () => new Date(Date.now() - 2 * 3_600_000) });
      const release = await schedules.create(engine.site, { paths: [about], message: "Scheduled with this checkout", scheduledAt: new Date(Date.now() - 3_600_000).toISOString() });

      releaseId = release.id;
    } finally {
      await engine.dispose();
    }
    const old = join(home, "schedules", `${siteId}.json`);

    check(lstatSync(old).isDirectory(), `schedules/${siteId}.json isn't a folder`);
    check(readdirSync(old).join() === "README.txt", `schedules/${siteId}.json holds ${readdirSync(old).join(", ")}`);
    check(JSON.parse(readFileSync(join(home, "state", siteId, "releases.json"), "utf8")).schedules.some((item) => item.id === releaseId && item.state === "scheduled"), "the release isn't in state/<siteId>/releases.json");
    before = snapshot(siteId);
    return `${releaseId}, schedules/${siteId}.json is a folder with README.txt`;
  });

  await step(`${EARLIER}'s galley schedule --list --json lists no releases`, () => {
    const run = runEarlier("schedule", root, "--list", "--json");

    check(run.code === 0, `exit ${run.code}: ${run.err}`);
    const items = JSON.parse(run.out).items;

    check(Array.isArray(items) && items.length === 0, `it listed ${JSON.stringify(items)}`);
    return "items: []";
  });

  await step(`${EARLIER}'s galley schedule --run-due --json finds nothing due`, () => {
    const run = runEarlier("schedule", root, "--run-due", "--json");

    check(run.code === 0, `exit ${run.code}: ${run.err}`);
    const ran = JSON.parse(run.out).ran;

    check(Array.isArray(ran) && ran.length === 0, `it ran ${JSON.stringify(ran)}`);
    return "ran: []";
  });

  await step(`${EARLIER}'s MCP schedule_publish, through galley mcp over stdio, is refused`, async () => {
    const reply = await callEarlierTool("schedule_publish", { scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), message: "Scheduled by 0.5.3" });
    const text = reply.error?.message ?? reply.result?.content?.map((part) => part.text).join(" ") ?? "";

    check(reply.error !== undefined || reply.result?.isError === true, `it answered ${JSON.stringify(reply).slice(0, 500)}`);
    return text.replace(/\s+/g, " ").split(scratch).join("<scratch>");
  });

  await step("the site's files and what waits in Proof are as they were", () => {
    const after = snapshot(siteId);
    const changed = Object.keys({ ...before.files, ...after.files }).filter((path) => before.files[path] !== after.files[path]);

    check(changed.length === 0, `changed: ${changed.join(", ")}`);
    check(after.status === before.status, `git status was\n${before.status}\nand is\n${after.status}`);
    return `${Object.keys(after.files).length} files, ${after.status.trim().split("\n").length} changes waiting`;
  });

  await step("the site's version history is as it was", () => {
    const after = snapshot(siteId);

    check(after.head === before.head && after.log === before.log, `HEAD was ${before.head} and is ${after.head}`);
    return `HEAD ${after.head.slice(0, 7)}, ${after.log.trim().split("\n").length} version`;
  });

  await step("this checkout's list is as it was", () => {
    check(snapshot(siteId).list === before.list, "state/<siteId>/releases.json changed");
    check(lstatSync(join(home, "schedules", `${siteId}.json`)).isDirectory(), "the folder in the old place is gone");
  });

  await step("this checkout's server start removes the temp files 0.5.3's refused saves left", async () => {
    const left = () => readdirSync(join(home, "schedules")).filter((name) => name.startsWith(`.${siteId}-`) && name.endsWith(".tmp"));
    const count = left().length;
    const engine = await openSingleSite({ root, home, env: process.env, watch: false });

    try {
      await createScheduleService({ home, store: engine.scheduleStore, settings: engine.settings, events: engine.events, registry: { get: async () => engine.site } }).reconcile();
    } finally {
      await engine.dispose();
    }
    check(count > 0, "0.5.3's refused save left no temp file to remove");
    check(left().length === 0, `left: ${left().join(", ")}`);
    return `${count} removed`;
  });

  await step("this checkout puts the due release live from its own copy", async () => {
    const engine = await openSingleSite({ root, home, env: process.env, watch: false });
    let ran;

    try {
      ran = await createScheduleService({ home, store: engine.scheduleStore, settings: engine.settings, events: engine.events }).runDueForSite(engine.site);
    } finally {
      await engine.dispose();
    }
    check(ran.length === 1 && ran[0].id === releaseId && ran[0].state === "published", `it ran ${JSON.stringify(ran).slice(0, 500)}`);
    check(git("show", `HEAD:${about}`).includes("Scheduled with this checkout."), "the published about.md isn't the scheduled one");
    check(readFileSync(join(root, contact), "utf8").includes("Waiting in Proof."), "contact.md's change no longer waits in Proof");
    return `${releaseId} published as ${ran[0].commit.slice(0, 7)}`;
  });
  console.log(`All ${steps.length} checks passed.`);
} catch (error) {
  console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  if (values.keep) console.log(`Kept ${scratch}`);
  else rmSync(scratch, { recursive: true, force: true });
}
