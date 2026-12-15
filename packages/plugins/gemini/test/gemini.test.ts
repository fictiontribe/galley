/**
 * The Gemini plugin against scripted responses shaped like the Interactions
 * API's own (recorded from the live service on 2026-12-15): the kit's checks,
 * the exact request, reading the stream, replaying a conversation, and how
 * failures are put into words. Nothing here reaches the network.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkPlugin, fakeFetch, formatPluginReport, json, providerContext, type AssistantMessage, type AssistantRequest, type FakeRoute } from "@galleycms/plugin-kit";
import { createFileSecretStore, createSettingsService } from "@galley/core/ai";
import { builtinPlugin, createPluginRegistry, createPluginSettingsStore, type PluginRegistry } from "@galley/core/plugins";
import { classify, createGeminiPlugin, GEMINI_MODELS, requestBody, stepsFrom, thinkingLevel } from "../src/index";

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
});
