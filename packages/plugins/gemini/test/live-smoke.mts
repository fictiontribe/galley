/**
 * Opt-in live check against the real Gemini API — NOT part of the test suite.
 * It makes real requests with the key in GEMINI_API_KEY (a few cents at most
 * on a paid key; nothing on the free tier), and the key is never printed.
 *
 *   GEMINI_API_KEY=… pnpm --filter @galley/plugin-gemini smoke
 *   GEMINI_SMOKE_MODEL=gemini-4-neon GEMINI_API_KEY=… pnpm --filter @galley/plugin-gemini smoke
 *
 * It runs the real engine — plugin registry, Settings, the assistant runtime
 * and its tools — on a temporary copy of starters/astro-starter (no
 * node_modules) made into a git repository:
 *
 *   1. chooses Gemini in Settings (refused unless the key is there);
 *   2. a content-mode turn that edits the home page's heading;
 *   3. a follow-up in the same conversation, which replays the first turn's
 *      tool calls with their thinking signatures;
 *   4. a build-mode turn that only lists files, so the build tools' schemas
 *      are sent and accepted too.
 *
 * It prints the streamed events, the diff and the usage of each turn. Output
 * per response is capped at 8,000 tokens, effort is "low" and each turn at 12
 * steps. Everything lives in temp folders that are deleted at the end.
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createAgentRuntime, createFileSecretStore, createImageService, createSettingsService } from "@galley/core/ai";
import { builtinPlugin, createPluginRegistry, createPluginSettingsStore } from "@galley/core/plugins";
import { createEventBus, createSiteRegistry } from "@galley/core/site";
import type { AgentMode, ChatMessage, ServerEvent, TurnUsage } from "@galley/core/types";
import { createGeminiPlugin, DEFAULT_GEMINI_MODEL } from "../src/index";

const key = process.env.GEMINI_API_KEY?.trim();

if (!key) {
  console.log("Set GEMINI_API_KEY to run the live check. Nothing was sent.");
  process.exit(0);
}

const model = process.env.GEMINI_SMOKE_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
const here = dirname(fileURLToPath(import.meta.url));
const starter = join(here, "../../../../starters/astro-starter");
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "galley-gemini-smoke-")));
const root = join(scratch, "site");
const home = join(scratch, "home");
const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Smoke Test", "-c", "user.email=smoke@example.com", ...args], { cwd: root, encoding: "utf8" });

function printUsage(label: string, usage: TurnUsage | undefined): void {
  if (!usage) return console.log(`${label}: no usage reported`);
  console.log(`${label}: ${usage.model} · ${usage.requests} requests · input ${usage.inputTokens} · cached ${usage.cacheReadTokens} · output ${usage.outputTokens} · ≈ $${usage.cost?.toFixed(4) ?? "?"}`);
}

let failed = false;
const check = (what: string, ok: boolean) => {
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed = true;
};

async function main(): Promise<void> {
  cpSync(starter, root, {
    recursive: true,
    filter: (source) => !["node_modules", ".astro", "dist"].includes(relative(starter, source).split("/")[0] ?? ""),
  });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "Starter");

  const env = { GEMINI_API_KEY: key };
  const events = createEventBus();
  const secrets = createFileSecretStore(home);
  let plugins: ReturnType<typeof createPluginRegistry> | null = null;
  const settings = createSettingsService({ home, env, secretStore: secrets, assistantProviders: () => plugins?.assistantProviders() ?? [] });

  plugins = createPluginRegistry({ home, settings: createPluginSettingsStore({ home, env, secrets, setBuiltinSecret: (name, value) => settings.setSecret(name, value) }) });
  plugins.register(builtinPlugin, { source: "builtin", required: true });
  plugins.register(createGeminiPlugin(), { source: "builtin" });
  await plugins.start();
  const pluginRegistry = plugins;

  const before = await settings.get();

  console.log(`Services: ${before.ai.providers.map((provider) => `${provider.label}${provider.configured ? "" : " (no key)"}`).join(", ")}; in use: ${before.ai.provider}`);
  const chosen = await settings.update({ ai: { provider: "gemini", model, effort: "low" } });

  console.log(`Chosen: ${chosen.ai.provider} · ${chosen.ai.model} · models offered: ${chosen.ai.models.map((item) => item.id).join(", ")}`);
  check("Gemini is the service in use", chosen.ai.provider === "gemini" && chosen.ai.model === model);

  const registry = await createSiteRegistry({ home, sitesDir: join(scratch, "sites"), startersDir: join(scratch, "starters"), events, overlayScript: () => "", settings, install: async () => undefined });

  try {
    const site = await registry.open({ path: root });
    const runtime = createAgentRuntime({
      home,
      registry,
      settings,
      images: createImageService({ home, settings }),
      events,
      maxTokens: 8_000,
      maxSteps: 12,
      env: {},
      assistantProviders: () => pluginRegistry.assistantProviders(),
      logger: (line) => console.log(`  [log] ${line}`),
    });
    let streaming = false;

    events.subscribe((event: ServerEvent) => {
      if (event.type === "chat.delta") {
        if (!streaming) process.stdout.write("  assistant › ");
        streaming = true;
        process.stdout.write(event.text);
        return;
      }
      if (streaming) process.stdout.write("\n");
      streaming = false;
      if (event.type === "chat.tool") console.log(`  [${event.tool.status}] ${event.tool.label}${event.tool.detail ? ` — ${event.tool.detail}` : ""}`);
      if (event.type === "chat.error") console.log(`  [error] ${event.message}`);
      if (event.type === "changes.updated") console.log(`  [changes] ${event.paths.join(", ")} (${event.origin})`);
    });

    const turn = async (threadId: string, text: string, extra: { context?: { urlPath: string }; mode?: AgentMode } = {}): Promise<ChatMessage | undefined> => {
      console.log(`\nperson › ${text}`);
      let reply: ChatMessage | undefined;
      const finished = new Promise<void>((resolve) => {
        const off = events.subscribe((event) => {
          if (event.type === "chat.message" && event.message.role === "assistant" && !event.message.pending) reply = event.message;
          if (event.type === "chat.done") {
            off();
            resolve();
          }
        });
      });

      await runtime.send(site.id, threadId, { text, ...extra });
      await finished;
      console.log(`  final › ${reply?.text ?? "(none)"}`);
      return reply;
    };

    const thread = await runtime.createThread(site.id);
    const heading = "Better rooms in the home you already have.";
    const first = await turn(thread.id, `Change the home page hero heading to “${heading}”`, { context: { urlPath: "/" } });
    const diff = git("diff");

    check("turn 1 finished without an error", Boolean(first) && !first?.error);
    check("turn 1 changed the heading in the site's files", diff.includes(heading));
    check("turn 1 used tools", (first?.tools?.length ?? 0) > 0 && (first?.tools ?? []).every((tool) => tool.status === "done"));

    const second = await turn(thread.id, "Thanks. What did you change, in one sentence? Don't change anything else.", { context: { urlPath: "/" } });

    check("turn 2 (replaying turn 1's tool calls) finished without an error", Boolean(second) && !second?.error);
    check("turn 2 changed nothing more", git("diff") === diff);

    const build = await runtime.createThread(site.id, { mode: "build" });
    const third = await turn(build.id, "List the files in src/pages and tell me how many there are. Don't change anything.", { mode: "build" });

    check("a build-mode turn (all tool schemas sent) finished without an error", Boolean(third) && !third?.error);
    check("the build-mode turn changed nothing", git("diff") === diff);

    console.log("\n── diff ───────────────────────────────────────────");
    console.log(git("diff", "--stat") || "(no changes)");
    console.log("── usage ──────────────────────────────────────────");
    printUsage("turn 1", first?.usage);
    printUsage("turn 2", second?.usage);
    printUsage("turn 3 (build mode)", third?.usage);
  } finally {
    await registry.dispose();
  }
}

try {
  await main();
} catch (error) {
  console.error(`\nThe live check stopped: ${error instanceof Error ? error.message : String(error)}`);
  failed = true;
} finally {
  rmSync(scratch, { recursive: true, force: true });
  console.log("\nTemporary home and site deleted.");
}
if (failed) process.exitCode = 1;
