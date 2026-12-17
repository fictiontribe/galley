/**
 * The Gemini plugin against scripted responses shaped like the Interactions
 * API's own (recorded from the live service on 2026-12-15): the kit's checks,
 * the exact request, reading the stream, replaying a conversation, and how
 * failures are put into words. Nothing here reaches the network.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkPlugin, fakeFetch, formatPluginReport, json, providerContext, type AssistantMessage, type AssistantRequest, type FakeRoute } from "@galleycms/plugin-kit";
import { createAgentRuntime, createFileSecretStore, createImageService, createSettingsService } from "@galley/core/ai";
import { builtinPlugin, createPluginRegistry, createPluginSettingsStore, type PluginRegistry } from "@galley/core/plugins";
import { createEventBus, createSiteRegistry } from "@galley/core/site";
import type { ChatMessage, ServerEvent } from "@galley/core/types";
import { classify, createGeminiPlugin, GEMINI_MODELS, interactionsUrl, requestBody, stepsFrom, thinkingLevel } from "../src/index";

const BASE = "https://gemini.test";
const KEY = "AIzaSyTESTtestTESTtestTESTtestTESTtest00";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const homes: string[] = [];

afterAll(() => {
  for (const home of homes) rmSync(home, { recursive: true, force: true });
});

const provider = createGeminiPlugin({ baseUrl: BASE }).assistantProviders![0]!;

/** A server-sent-events response, optionally cut into awkward network chunks. */
function sse(events: Array<Record<string, unknown>>, chunk = 0): Response {
  const text = events.map((event) => `event: ${String(event.event_type)}\ndata: ${JSON.stringify(event)}\n\n`).join("") + "event: done\ndata: [DONE]\n\n";
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      if (!chunk) controller.enqueue(bytes);
      else for (let at = 0; at < bytes.length; at += chunk) controller.enqueue(bytes.slice(at, at + chunk));
      controller.close();
    },
  });

  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

const USAGE = { total_tokens: 2_107, total_input_tokens: 2_000, total_cached_tokens: 1_500, total_output_tokens: 27, total_tool_use_tokens: 0, total_thought_tokens: 80 };

/** A reply that thinks, says a sentence and calls one tool: the events as the service sends them. */
const TOOL_REPLY = [
  { event_type: "interaction.created", interaction: { object: "interaction", model: "gemini-4-hydrogen" } },
  { event_type: "interaction.status_update", status: "in_progress" },
  { event_type: "step.start", index: 0, step: { type: "thought" } },
  { event_type: "step.delta", index: 0, delta: { type: "thought_signature", signature: "SIG-1" } },
  { event_type: "step.stop", index: 0 },
  { event_type: "step.start", index: 1, step: { type: "model_output" } },
  { event_type: "step.delta", index: 1, delta: { type: "text", text: "I will check " } },
  { event_type: "step.delta", index: 1, delta: { type: "text", text: "the home page." } },
  { event_type: "step.stop", index: 1 },
  { event_type: "step.start", index: 2, step: { type: "function_call", id: "call_9060312361033490246", name: "read_entry", arguments: {} } },
  { event_type: "step.delta", index: 2, delta: { type: "arguments_delta", arguments: '{"path":"src/content' } },
  { event_type: "step.delta", index: 2, delta: { type: "arguments_delta", arguments: '/pages/index.md"}' } },
  { event_type: "step.stop", index: 2 },
  { event_type: "interaction.completed", interaction: { status: "requires_action", usage: USAGE, object: "interaction", model: "gemini-4-hydrogen" } },
];

function request(overrides: Partial<AssistantRequest> = {}): AssistantRequest {
  return {
    model: "gemini-4-hydrogen",
    system: "You help a person edit their website.",
    messages: [{ role: "user", parts: [{ type: "text", text: "What is the heading on the home page?" }] }],
    tools: [{ name: "read_entry", description: "Read one page.", inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } }],
    effort: "medium",
    maxOutputTokens: 64_000,
    onText: () => undefined,
    ...overrides,
  };
}

const ask = (route: FakeRoute, overrides: Partial<AssistantRequest> = {}) => {
  const api = fakeFetch(route);

  return { api, reply: provider.reply(request(overrides), providerContext({ key: KEY, fetch: api.fetch })) };
};

describe("the Gemini plugin", () => {
  it("passes the kit's checks, with a scripted reply turned into text and a tool call", async () => {
    const report = await checkPlugin(createGeminiPlugin({ baseUrl: BASE }), { assistantProviders: { gemini: { route: () => sse(TOOL_REPLY) } } });

    expect(report.ok, formatPluginReport(report)).toBe(true);
    expect(report.checks.filter((check) => check.id.startsWith("assistant:gemini:")).map((check) => [check.id, check.status])).toEqual([
      ["assistant:gemini:auth", "pass"],
      ["assistant:gemini:offline", "pass"],
      ["assistant:gemini:models", "pass"],
      ["assistant:gemini:reply", "pass"],
    ]);
  });

  it("sends one stateless, streamed request in the API's shape", async () => {
    const { api, reply } = ask(() => sse(TOOL_REPLY));

    await reply;
    const sent = api.requests[0]!;

    expect(sent.url).toBe("https://gemini.test/v1beta/interactions?alt=sse");
    expect(sent.method).toBe("POST");
    expect(sent.headers).toMatchObject({ "x-goog-api-key": KEY, "api-revision": "2026-05-20", "content-type": "application/json" });
    expect(sent.body).toEqual({
      model: "gemini-4-hydrogen",
      store: false,
      stream: true,
      system_instruction: "You help a person edit their website.",
      input: [{ type: "user_input", content: [{ type: "text", text: "What is the heading on the home page?" }] }],
      tools: [{ type: "function", name: "read_entry", description: "Read one page.", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } }],
      generation_config: { thinking_level: "medium", max_output_tokens: 64_000 },
    });
    // No sampling parameters: the current models ignore them.
    for (const forbidden of ["temperature", "top_p", "top_k", "previous_interaction_id"]) expect(JSON.stringify(sent.body)).not.toContain(forbidden);
  });

  it("keeps a request inside what the model takes: its thinking levels and its output limit", () => {
    expect(requestBody(request({ model: "gemini-4-carbon", effort: "xhigh" })).generation_config).toEqual({ thinking_level: "high", max_output_tokens: 32_768 });
    expect(requestBody(request({ model: "gemini-4-neon", effort: "xhigh" })).generation_config).toEqual({ thinking_level: "xhigh", max_output_tokens: 64_000 });
    expect(requestBody(request({ model: "gemini-3.8-flash", effort: "low", maxOutputTokens: 8_000 })).generation_config).toEqual({ thinking_level: "low", max_output_tokens: 8_000 });
    // A model that isn't listed gets the levels every model takes and the smaller limit.
    expect(requestBody(request({ model: "gemini-next", effort: "xhigh" })).generation_config).toEqual({ thinking_level: "high", max_output_tokens: 32_768 });
    expect(requestBody(request({ tools: [] }))).not.toHaveProperty("tools");
    expect(thinkingLevel("low", ["medium", "high"])).toBe("medium");
    for (const model of GEMINI_MODELS) expect(model.levels).toContain(thinkingLevel("medium", model.levels));
  });

  it.each([0, 7, 64])("reads the stream into text, a tool call, usage and the state to replay (chunks of %i bytes)", async (chunk) => {
    let streamed = "";
    const { reply } = ask(() => sse(TOOL_REPLY, chunk), { onText: (delta) => void (streamed += delta) });
    const result = await reply;

    expect(streamed).toBe("I will check the home page.");
    expect(result.parts).toEqual([
      { type: "text", text: "I will check the home page." },
      { type: "tool_call", id: "call_9060312361033490246", name: "read_entry", input: { path: "src/content/pages/index.md" } },
    ]);
    expect(result.stop).toBe("end");
    // Cached tokens come out of the input; thinking is billed with the output.
    expect(result.usage).toEqual({ inputTokens: 500, outputTokens: 107, cachedInputTokens: 1_500 });
    expect(result.state).toEqual({
      v: 1,
      steps: [
        { type: "thought", signature: "SIG-1" },
        { type: "model_output", content: [{ type: "text", text: "I will check the home page." }] },
        { type: "function_call", id: "call_9060312361033490246", name: "read_entry", arguments: { path: "src/content/pages/index.md" } },
      ],
    });
  });

  it("starts a new paragraph for a second passage of text, and gives a call an id the engine can take", async () => {
    let streamed = "";
    const { reply } = ask(
      () =>
        sse([
          { event_type: "step.start", index: 0, step: { type: "model_output" } },
          { event_type: "step.delta", index: 0, delta: { type: "text", text: "First." } },
          { event_type: "step.stop", index: 0 },
          { event_type: "step.start", index: 1, step: { type: "function_call", id: "default_api:read entry/1", name: "read_entry", arguments: { path: "a.md" } } },
          { event_type: "step.stop", index: 1 },
          { event_type: "step.start", index: 2, step: { type: "model_output" } },
          { event_type: "step.delta", index: 2, delta: { type: "text", text: "Second." } },
          { event_type: "step.stop", index: 2 },
          { event_type: "step.start", index: 3, step: { type: "some_future_step" } },
          { event_type: "step.delta", index: 3, delta: { type: "something_new", text: "ignored" } },
          { event_type: "step.stop", index: 3 },
          { event_type: "a.future.event" },
          { event_type: "interaction.completed", interaction: { status: "requires_action", usage: { total_input_tokens: 10, total_output_tokens: 4 } } },
        ]),
      { onText: (delta) => void (streamed += delta) }
    );
    const result = await reply;
    const call = result.parts[1] as { type: "tool_call"; id: string; input: unknown };

    expect(streamed).toBe("First.\n\nSecond.");
    expect(result.parts.map((part) => part.type)).toEqual(["text", "tool_call", "text"]);
    expect(call.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(call.input).toEqual({ path: "a.md" });
    expect((result.state as { ids: Record<string, string> }).ids).toEqual({ [call.id]: "default_api:read entry/1" });
    expect(result.usage).toEqual({ inputTokens: 10, outputTokens: 4 });

    // The result of that call goes back under Google's own id.
    const steps = stepsFrom([
      { role: "assistant", parts: result.parts, state: result.state },
      { role: "user", parts: [{ type: "tool_result", id: call.id, name: "read_entry", content: "# Hello" }] },
    ]);

    expect(steps.at(-1)).toEqual({ type: "function_result", name: "read_entry", call_id: "default_api:read entry/1", result: "# Hello" });
  });

  it("replays its own replies exactly, with each tool result after its call", () => {
    const state: { v: number; steps: Array<Record<string, string | { path: string }>> } = { v: 1, steps: [{ type: "thought", signature: "SIG-1" }, { type: "function_call", id: "call_1", name: "read_entry", arguments: { path: "a.md" } }, { type: "function_call", id: "call_2", name: "read_entry", arguments: { path: "b.md" } }] };
    const messages: AssistantMessage[] = [
      { role: "user", parts: [{ type: "text", text: "<context>content mode</context>" }, { type: "image", mime: "image/png", data: PNG }, { type: "text", text: "Compare these two pages." }] },
      { role: "assistant", parts: [{ type: "tool_call", id: "call_1", name: "read_entry", input: { path: "a.md" } }, { type: "tool_call", id: "call_2", name: "read_entry", input: { path: "b.md" } }], state },
      { role: "user", parts: [{ type: "tool_result", id: "call_1", name: "read_entry", content: "# A" }, { type: "tool_result", id: "call_2", name: "read_entry", content: "", isError: true }, { type: "text", text: "<app_note>The site changed.</app_note>" }] },
    ];

    expect(stepsFrom(messages)).toEqual([
      { type: "user_input", content: [{ type: "text", text: "<context>content mode</context>" }, { type: "image", mime_type: "image/png", data: PNG }, { type: "text", text: "Compare these two pages." }] },
      ...state.steps,
      { type: "function_result", name: "read_entry", call_id: "call_1", result: "# A" },
      { type: "function_result", name: "read_entry", call_id: "call_2", result: "(no output)", is_error: true },
      { type: "user_input", content: [{ type: "text", text: "<app_note>The site changed.</app_note>" }] },
    ]);
  });

  it("tells, as text, the tool calls another service made: they have no signature to replay", () => {
    const steps = stepsFrom([
      { role: "user", parts: [{ type: "text", text: "Read the home page." }] },
      { role: "assistant", parts: [{ type: "text", text: "Let me read it." }, { type: "tool_call", id: "toolu_1", name: "read_entry", input: { path: "index.md" } }] },
      { role: "user", parts: [{ type: "tool_result", id: "toolu_1", name: "read_entry", content: "# Fresh bread" }] },
      { role: "assistant", parts: [{ type: "text", text: "It says Fresh bread." }] },
      // A state this version doesn't know is treated the same way, never sent on.
      { role: "assistant", parts: [{ type: "text", text: "Anything else?" }], state: { v: 99, steps: "nope" } },
      { role: "user", parts: [{ type: "tool_result", id: "toolu_9", name: "update_entry", content: "No such page.", isError: true }, { type: "text", text: "Thanks." }] },
    ]);

    expect(steps).toEqual([
      { type: "user_input", content: [{ type: "text", text: "Read the home page." }] },
      { type: "model_output", content: [{ type: "text", text: 'Let me read it.\n\n[Called the tool read_entry with {"path":"index.md"}]' }] },
      { type: "user_input", content: [{ type: "text", text: "[Result of read_entry]\n# Fresh bread" }] },
      { type: "model_output", content: [{ type: "text", text: "It says Fresh bread." }] },
      { type: "model_output", content: [{ type: "text", text: "Anything else?" }] },
      { type: "user_input", content: [{ type: "text", text: "[Result of update_entry, which failed]\nNo such page." }, { type: "text", text: "Thanks." }] },
    ]);
    expect(JSON.stringify(steps)).not.toContain("function_call");
  });

  it("says a reply was cut off, and never trusts a stream that ended early", async () => {
    const cut = await ask(() =>
      sse([
        { event_type: "step.start", index: 0, step: { type: "model_output" } },
        { event_type: "step.delta", index: 0, delta: { type: "text", text: "Few foods carry" } },
        { event_type: "step.stop", index: 0 },
        { event_type: "interaction.completed", interaction: { status: "incomplete", usage: { total_input_tokens: 75, total_output_tokens: 16 } } },
      ])
    ).reply;

    expect(cut.stop).toBe("max_tokens");
    expect(cut.parts).toEqual([{ type: "text", text: "Few foods carry" }]);

    // The connection dropped before the service said it had finished.
    await expect(ask(() => sse(TOOL_REPLY.slice(0, 11))).reply).rejects.toMatchObject({ kind: "unavailable", plain: "The reply from Google stopped part-way. Try again." });
    // Arguments that aren't whole JSON are never run.
    await expect(ask(() => sse([...TOOL_REPLY.slice(0, 11), TOOL_REPLY[12]!, TOOL_REPLY[13]!])).reply).rejects.toMatchObject({ kind: "unavailable" });
    await expect(ask(() => sse([{ event_type: "interaction.completed", interaction: { status: "failed", usage: {} } }])).reply).rejects.toMatchObject({ kind: "unavailable" });
    await expect(ask(() => sse([{ event_type: "error", error: { message: "upstream timed out", code: "gateway_timeout" } }])).reply).rejects.toMatchObject({ kind: "unavailable", plain: "Google's service had a problem. Try again in a minute." });
  });

  it("puts each failure into one plain sentence, by its status and codes, without the key", async () => {
    // A refused key comes back as a 400 inside a one-item list.
    const refused = [{ error: { code: 400, message: `API key not valid: ${KEY}`, status: "INVALID_ARGUMENT", details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_INVALID" }] } }];
    const auth = await ask(() => json(400, refused)).reply.catch((error: unknown) => error as { kind: string; plain: string; detail: string });

    expect(auth).toMatchObject({ kind: "auth" });
    expect((auth as { plain: string }).plain).toContain("Google didn't accept the Google AI API key in Settings.");
    expect(JSON.stringify([(auth as { plain: string }).plain, (auth as { detail: string }).detail])).not.toContain(KEY);
    expect((auth as { detail: string }).detail).toContain("[key]");

    expect(classify(404, { error: { message: "Model 'gemini-nope-1' not found.", code: "not_found" } }, "gemini-nope-1")).toMatchObject({ kind: "invalid", plain: "Google doesn't offer the model “gemini-nope-1” to this key. Choose another model in Settings." });
    expect(classify(429, { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded" } }, "m")).toMatchObject({ kind: "rate" });
    expect(classify(503, { error: { code: 503, status: "UNAVAILABLE" } }, "m")).toMatchObject({ kind: "unavailable" });
    expect(classify(403, { error: { code: 403, status: "PERMISSION_DENIED" } }, "m")).toMatchObject({ kind: "auth" });
    expect(classify(400, { error: { message: "Thinking level THINKING_LEVEL_MINIMAL is not supported for this model.", code: "invalid_request" } }, "m")).toMatchObject({ kind: "invalid" });
    // A body that isn't JSON at all still becomes a sentence.
    await expect(ask(() => new Response("<html>Bad gateway</html>", { status: 502 })).reply).rejects.toMatchObject({ kind: "unavailable" });
    await expect(
      ask(() => {
        throw new TypeError("fetch failed");
      }).reply
    ).rejects.toMatchObject({ kind: "unavailable", plain: "Couldn't reach Google. Check the internet connection, then try again." });
  });

  it("is chosen in Settings with the app's own Google key, and not before it is there", async () => {
    const home = mkdtempSync(join(tmpdir(), "gemini-plugin-"));

    homes.push(home);
    const env = {};
    const secrets = createFileSecretStore(home);
    let registry: PluginRegistry | null = null;
    const settings = createSettingsService({ home, env, secretStore: secrets, assistantProviders: () => registry?.assistantProviders() ?? [] });
    const plugins = createPluginRegistry({ home, settings: createPluginSettingsStore({ home, env, secrets, setBuiltinSecret: (name, value) => settings.setSecret(name, value) }) });

    registry = plugins;
    plugins.register(builtinPlugin, { source: "builtin", required: true });
    plugins.register(createGeminiPlugin({ baseUrl: BASE }), { source: "builtin" });
    await plugins.start();

    expect((await settings.get()).ai).toMatchObject({ provider: "anthropic", model: "claude-opus-5-5" });
    await expect(settings.update({ ai: { provider: "gemini" } })).rejects.toMatchObject({ code: "invalid", message: "Add a Google AI API key first, then choose Gemini." });

    // The key the app already keeps for making images.
    await settings.setSecret("google", KEY);
    const { ai } = await settings.update({ ai: { provider: "gemini" } });

    expect(ai).toMatchObject({ provider: "gemini", model: "gemini-4-hydrogen" });
    expect(ai.models.map((model) => model.id)).toEqual(["gemini-4-hydrogen", "gemini-4-neon", "gemini-4-carbon", "gemini-3.8-flash", "gemini-3.5-flash-lite"]);
    expect(ai.providers.map((item) => [item.id, item.configured])).toEqual([
      ["anthropic", false],
      ["gemini", true],
    ]);

    await settings.setSecret("google", null);
    expect((await settings.get()).ai.provider).toBe("anthropic");
  });

  it("validates baseUrl (https or loopback http without credentials) and disables redirects", async () => {
    expect(interactionsUrl("https://gateway.example/google/")).toBe("https://gateway.example/google/v1beta/interactions?alt=sse");
    expect(interactionsUrl("https://gateway.example/google/v1beta/interactions")).toBe("https://gateway.example/google/v1beta/interactions?alt=sse");
    expect(interactionsUrl("http://127.0.0.1:8787")).toBe("http://127.0.0.1:8787/v1beta/interactions?alt=sse");
    expect(interactionsUrl("http://localhost:8787/proxy")).toBe("http://localhost:8787/proxy/v1beta/interactions?alt=sse");
    expect(interactionsUrl("http://[::1]:8787")).toBe("http://[::1]:8787/v1beta/interactions?alt=sse");

    for (const bad of [
      "http://gateway.example/google",
      "http://127.0.0.2:8787",
      "https://user:secret@gateway.example/google",
      "ftp://gateway.example/google",
      "javascript:alert(1)",
      "not a url",
    ]) {
      expect(() => interactionsUrl(bad), bad).toThrow(/https:\/\//);

      let called = false;
      const badProvider = createGeminiPlugin({ baseUrl: bad }).assistantProviders![0]!;
      const fetchSpy = (async () => {
        called = true;
        return sse(TOOL_REPLY);
      }) as unknown as typeof fetch;

      await expect(badProvider.reply(request(), providerContext({ key: KEY, fetch: fetchSpy }))).rejects.toMatchObject({
        kind: "invalid",
        detail: "invalid baseUrl",
      });
      expect(called).toBe(false);
    }

    let seenInit: RequestInit | undefined;
    const captureFetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      seenInit = init;
      return sse(TOOL_REPLY);
    }) as unknown as typeof fetch;

    await provider.reply(request(), providerContext({ key: KEY, fetch: captureFetch }));
    expect(seenInit?.redirect).toBe("error");
  });

  it("surfaces operator gateway proxy error codes with the API key scrubbed", () => {
    const cases: Array<{ label: string; status: number; body: unknown; kind: "quota" | "auth"; expectedPlain: string }> = [
      {
        label: "details array reason (allowance used)",
        status: 402,
        body: { error: { message: `Monthly credits exhausted for ${KEY}`, details: [{ reason: "galley_ai_allowance_used" }] } },
        kind: "quota",
        expectedPlain: "Monthly credits exhausted for [key]",
      },
      {
        label: "details array error_code (paused unpaid)",
        status: 402,
        body: { error: { message: "Billing is overdue; AI is paused.", details: [{ error_code: "galley_ai_paused_unpaid" }] } },
        kind: "quota",
        expectedPlain: "Billing is overdue; AI is paused.",
      },
      {
        label: "details object error_code (switched off)",
        status: 403,
        body: { error: { message: `AI is switched off (${KEY}).`, details: { error_code: "galley_ai_switched_off" } } },
        kind: "auth",
        expectedPlain: "AI is switched off ([key]).",
      },
      {
        label: "error.code (allowance used)",
        status: 402,
        body: { error: { code: "galley_ai_allowance_used", message: "Out of credits." } },
        kind: "quota",
        expectedPlain: "Out of credits.",
      },
      {
        label: "error.status (switched off)",
        status: 403,
        body: { error: { status: "galley_ai_switched_off", message: "Assistant disabled for this site." } },
        kind: "auth",
        expectedPlain: "Assistant disabled for this site.",
      },
    ];

    for (const item of cases) {
      const err = classify(item.status, item.body, "gemini-4-hydrogen", KEY);

      expect(err.kind, item.label).toBe(item.kind);
      expect(err.plain, item.label).toBe(item.expectedPlain);
      expect(err.plain, item.label).not.toContain(KEY);
      expect(err.detail, item.label).not.toContain(KEY);
    }
  });

  it("runs an end-to-end managed-mode turn against a local HTTP Interactions SSE server", async () => {
    const scratch = realpathSync(mkdtempSync(join(tmpdir(), "gemini-managed-e2e-")));

    homes.push(scratch);
    const home = join(scratch, "home");
    const siteRoot = join(scratch, "site");
    const gitConfig = join(scratch, "gitconfig");

    writeFileSync(gitConfig, "[user]\n\tname = Test Editor\n\temail = editor@example.com\n");
    mkdirSync(join(siteRoot, "src/content/pages"), { recursive: true });
    writeFileSync(join(siteRoot, "package.json"), JSON.stringify({ name: "bakery", dependencies: { astro: "^5.0.0" } }, null, 2));
    writeFileSync(join(siteRoot, "astro.config.mjs"), "export default {};\n");
    writeFileSync(
      join(siteRoot, "src/content.config.ts"),
      [
        'import { defineCollection } from "astro:content";',
        'import { glob } from "astro/loaders";',
        'import { z } from "astro/zod";',
        "export const collections = {",
        '  pages: defineCollection({ loader: glob({ pattern: "**/*.md", base: "./src/content/pages" }), schema: z.object({ title: z.string(), description: z.string().optional() }) }),',
        "};",
      ].join("\n") + "\n"
    );
    writeFileSync(
      join(siteRoot, "src/content/pages/index.md"),
      "---\ntitle: Harbour Bakery\ndescription: Bread baked on the quay.\n---\n\nFresh loaves daily.\n"
    );
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=Test Editor", "-c", "user.email=editor@example.com", ...args], {
        cwd: siteRoot,
        encoding: "utf8",
      });

    git("init", "-q", "-b", "main");
    git("add", "-A");
    git("commit", "-q", "-m", "Initial site");

    const received: Array<{ method: string | undefined; url: string | undefined; headers: IncomingMessage["headers"]; body: Record<string, unknown> }> = [];
    const sseText = (items: Array<Record<string, unknown>>) =>
      items.map((event) => `event: ${String(event.event_type)}\ndata: ${JSON.stringify(event)}\n\n`).join("") + "event: done\ndata: [DONE]\n\n";

    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];

      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;

        received.push({ method: req.method, url: req.url, headers: req.headers, body: parsed });
        const step = received.length;

        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        if (step === 1) {
          res.end(
            sseText([
              { event_type: "step.start", index: 0, step: { type: "thought" } },
              { event_type: "step.delta", index: 0, delta: { type: "thought_signature", signature: "SIG-E2E-1" } },
              { event_type: "step.stop", index: 0 },
              { event_type: "step.start", index: 1, step: { type: "model_output" } },
              { event_type: "step.delta", index: 1, delta: { type: "text", text: "Let me read the home page." } },
              { event_type: "step.stop", index: 1 },
              { event_type: "step.start", index: 2, step: { type: "function_call", id: "call_e2e_1", name: "read_entry", arguments: {} } },
              { event_type: "step.delta", index: 2, delta: { type: "arguments_delta", arguments: '{"path":"src/content/pages/index.md"}' } },
              { event_type: "step.stop", index: 2 },
              {
                event_type: "interaction.completed",
                interaction: {
                  status: "requires_action",
                  usage: { total_input_tokens: 1_000, total_cached_tokens: 400, total_output_tokens: 30, total_thought_tokens: 20 },
                },
              },
            ])
          );
          return;
        }
        res.end(
          sseText([
            { event_type: "step.start", index: 0, step: { type: "model_output" } },
            { event_type: "step.delta", index: 0, delta: { type: "text", text: "The home page is titled Harbour Bakery." } },
            { event_type: "step.stop", index: 0 },
            {
              event_type: "interaction.completed",
              interaction: {
                status: "completed",
                usage: { total_input_tokens: 1_200, total_cached_tokens: 600, total_output_tokens: 18, total_thought_tokens: 10 },
              },
            },
          ])
        );
      });
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const envGoogleKey = "AIzaSyEnvManagedGeminiKey0000000000000001";
    const storedGoogleKey = "AIzaSyStoredIgnoredGeminiKey0000000000002";

    const env: NodeJS.ProcessEnv = {
      GALLEY_AI_MANAGED: "1",
      GALLEY_AI_MANAGED_PROVIDERS: "gemini",
      GEMINI_API_KEY: envGoogleKey,
      GIT_CONFIG_GLOBAL: gitConfig,
      GIT_CONFIG_NOSYSTEM: "1",
    };

    const events = createEventBus();
    const secrets = createFileSecretStore(home);

    // Pre-seed secrets.json to verify managed mode ignores stored secrets in favor of env.
    await secrets.set("google", storedGoogleKey);

    let registry: PluginRegistry | null = null;
    const settings = createSettingsService({
      home,
      env,
      secretStore: secrets,
      assistantProviders: () => registry?.assistantProviders() ?? [],
    });
    const plugins = createPluginRegistry({
      home,
      settings: createPluginSettingsStore({
        home,
        env,
        secrets,
        setBuiltinSecret: (name, value) => settings.setSecret(name, value),
      }),
    });

    registry = plugins;
    plugins.register(builtinPlugin, { source: "builtin", required: true });
    plugins.register(createGeminiPlugin({ baseUrl }), { source: "builtin" });
    await plugins.start();

    const siteRegistry = await createSiteRegistry({
      home,
      sitesDir: join(scratch, "sites"),
      startersDir: join(scratch, "starters"),
      events,
      overlayScript: () => "",
      settings,
      install: async () => undefined,
    });

    try {
      const updated = await settings.update({ ai: { provider: "gemini", model: "gemini-4-neon" } });

      expect(updated.ai).toMatchObject({ provider: "gemini", model: "gemini-4-neon" });

      const site = await siteRegistry.open({ path: siteRoot });
      const runtime = createAgentRuntime({
        home,
        registry: siteRegistry,
        settings,
        images: createImageService({ home, settings }),
        events,
        maxTokens: 8_000,
        env,
        assistantProviders: () => plugins.assistantProviders(),
        logger: () => undefined,
      });

      const recorded: ServerEvent[] = [];
      const deltas: string[] = [];
      const unsubscribe = events.subscribe((event) => {
        recorded.push(event);
        if (event.type === "chat.delta") deltas.push(event.text);
      });

      const thread = await runtime.createThread(site.id);
      const { turnId } = await runtime.send(site.id, thread.id, { text: "What is the title of the home page?" });

      await new Promise<void>((resolve, reject) => {
        const done = () => recorded.some((event) => event.type === "chat.done" && event.turnId === turnId);

        if (done()) return resolve();
        const timer = setTimeout(() => reject(new Error("timed out waiting for managed Gemini turn")), 15_000);
        const off = events.subscribe((event) => {
          if (event.type === "chat.done" && event.turnId === turnId) {
            clearTimeout(timer);
            off();
            resolve();
          }
        });
      });
      unsubscribe();

      const reply = recorded
        .filter((event): event is Extract<ServerEvent, { type: "chat.message" }> => event.type === "chat.message")
        .map((event) => event.message)
        .filter((message): message is ChatMessage => message.role === "assistant" && !message.pending)
        .pop();

      expect(reply?.error).toBeUndefined();
      expect(reply?.text).toContain("The home page is titled Harbour Bakery.");
      expect(deltas.join("")).toContain("Let me read the home page.");
      expect(deltas.join("")).toContain("The home page is titled Harbour Bakery.");
      expect(reply?.tools?.map((tool) => [tool.name, tool.status])).toEqual([["read_entry", "done"]]);
      expect(reply?.usage).toMatchObject({
        model: "gemini-4-neon",
        requests: 2,
        inputTokens: 1_200,
        cacheReadTokens: 1_000,
        outputTokens: 78,
      });

      expect(received).toHaveLength(2);
      for (const req of received) {
        expect(req.method).toBe("POST");
        expect(req.url).toBe("/v1beta/interactions?alt=sse");
        expect(req.headers["x-goog-api-key"]).toBe(envGoogleKey);
        expect(req.headers["api-revision"]).toBe("2026-05-20");
        expect(req.body.model).toBe("gemini-4-neon");
      }
      // Second request replays the tool result back to the server.
      expect(JSON.stringify(received[1]!.body.input)).toContain("function_result");
      expect(JSON.stringify(received[1]!.body.input)).toContain("Harbour Bakery");
    } finally {
      await siteRegistry.dispose();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("uses managed-safe 401, 404, and 429 messages in managed AI mode", () => {
    const authErr = classify(401, { error: { status: "UNAUTHENTICATED", message: "bad token" } }, "gemini-4-hydrogen", "secret-tok", { managed: true });

    expect(authErr.kind).toBe("auth");
    expect(authErr.message).not.toMatch(/aistudio|Settings/i);
    expect(authErr.message).toMatch(/gateway/i);

    const rateErr = classify(429, { error: { status: "RESOURCE_EXHAUSTED", message: "too many" } }, "gemini-4-hydrogen", "secret-tok", { managed: true });

    expect(rateErr.kind).toBe("rate");
    expect(rateErr.message).not.toMatch(/free tier|this key/i);
    expect(rateErr.message).toMatch(/too many requests/i);

    const notFoundErr = classify(404, { error: { code: "not_found", message: "missing" } }, "gemini-4-hydrogen", "secret-tok", { managed: true });

    expect(notFoundErr.kind).toBe("invalid");
    expect(notFoundErr.message).not.toMatch(/this key/i);
  });
});
