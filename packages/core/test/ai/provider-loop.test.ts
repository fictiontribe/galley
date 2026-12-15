/**
 * A turn on a plugin's assistant provider, through the real runtime, tools and
 * thread store: the provider is a scripted fake, everything else is the
 * engine. Also what must not change: a conversation on the built-in service.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createAgentRuntime, createImageService, createSettingsService } from "../../src/ai/index";
import { REFUSAL_MESSAGE, TOO_LONG_MESSAGE } from "../../src/ai/loop";
import type { AssistantProviderHandle } from "../../src/ai/providers";
import { BUILD_TOOL_NAMES } from "../../src/ai/tools/index";
import { ProviderError } from "../../src/plugins/define";
import type { AssistantReply, AssistantRequest } from "../../src/plugins/types";
import type { ChatMessage, ServerEvent } from "../../src/types";
import { hashContent } from "../../src/workspace/files";
import { createFakeSite } from "./helpers/fake-site";
import { cleanEnv, recordingBus, registryOf, tempDir } from "./helpers/env";
import { TEST_KEY, scriptedFetch, stream, testClient, type MessageSpec } from "./helpers/scripted-fetch";

const ABOUT_AS_READ = hashContent(createFakeSite().files.get("src/content/pages/about.md") as string);
const INDEX = "src/content/pages/index.md";

type Scripted = AssistantReply | ((request: AssistantRequest) => AssistantReply | Promise<AssistantReply>);

const says = (text: string, extra: Partial<AssistantReply> = {}): AssistantReply => ({ parts: [{ type: "text", text }], stop: "end", usage: { inputTokens: 100, outputTokens: 20 }, ...extra });
const calls = (list: Array<{ id: string; name: string; input: Record<string, unknown> }>, extra: Partial<AssistantReply> = {}): AssistantReply => ({
  parts: list.map((call) => ({ type: "tool_call" as const, ...call })),
  stop: "end",
  usage: { inputTokens: 100, outputTokens: 20 },
  ...extra,
});

/** A provider that plays back replies and records, as plain copies, exactly what it was asked. */
function quill(script: Scripted[], key: AssistantProviderHandle["key"] = null) {
  const requests: Array<Omit<AssistantRequest, "onText"> & { key: string | null }> = [];
  const queue = [...script];
  const handle: AssistantProviderHandle = {
    id: "quill",
    label: "Quill",
    plugin: "galley-plugin-quill",
    key,
    defaultModel: "quill-large",
    models: async () => [{ id: "quill-large", label: "Quill Large", blurb: "The careful one, for whole pages.", inputPrice: 2, outputPrice: 8, cachedInputPrice: 0.5 }],
    async reply(request, apiKey) {
      const { onText, ...rest } = request;

      requests.push(structuredClone({ ...rest, key: apiKey }));
      const next = queue.shift();

      if (!next) throw new Error("the script ran out");
      const reply = typeof next === "function" ? await next(request) : next;

      for (const part of reply.parts ?? []) if (part.type === "text") onText(part.text);
      return reply;
    },
  };

  return { handle, requests };
}

function setup(script: Scripted[], options: { anthropic?: Parameters<typeof scriptedFetch>[0]; withKey?: boolean; managed?: boolean } = {}) {
  const provider = quill(script);
  const anthropic = scriptedFetch(options.anthropic ?? []);
  const site = createFakeSite();
  const home = tempDir("ai-provider-");
  const env = cleanEnv({ ...(options.withKey === false ? {} : { ANTHROPIC_API_KEY: TEST_KEY }), ...(options.managed ? { GALLEY_AI_MANAGED: "1" } : {}) });
  const settings = createSettingsService({ home, env, assistantProviders: () => [provider.handle] });
  const bus = recordingBus();
  const logs: string[] = [];
  const runtime = createAgentRuntime({
    home,
    registry: registryOf(site),
    settings,
    images: createImageService({ home, settings }),
    events: bus,
    client: testClient(anthropic.fetch),
    maxTokens: 8_000,
    env: {},
    assistantProviders: () => [provider.handle],
    logger: (line) => logs.push(line),
  });

  async function turn(threadId: string, text: string, extra: Record<string, unknown> = {}): Promise<ChatMessage> {
    const before = bus.events.length;
    const started = await runtime.send(site.id, threadId, { text, ...extra });

    await bus.waitFor((event) => event.type === "chat.done" && event.turnId === started.turnId && bus.events.indexOf(event) >= before);
    const replies = bus.events.filter((e): e is Extract<ServerEvent, { type: "chat.message" }> => e.type === "chat.message").map((e) => e.message);

    return replies.filter((message) => message.role === "assistant" && !message.pending).pop() as ChatMessage;
  }
  const stored = (threadId: string) => JSON.parse(readFileSync(join(home, "state", site.id, "threads", `${threadId}.json`), "utf8")).api.messages as Array<{ message: { role: string; content: Array<Record<string, unknown>> }; meta?: Record<string, unknown> }>;

  return { provider, anthropic, site, home, settings, runtime, bus, logs, turn, stored };
}

describe("a turn on a plugin's assistant provider", () => {
  it("runs the tools, edits one line, and never calls the built-in service", async () => {
    const h = setup(
      [
        calls([{ id: "call_1", name: "read_entry", input: { path: INDEX } }], { state: { signature: "s-1" } }),
        (request) => {
          const result = request.messages.at(-1)?.parts[0];

          if (result?.type !== "tool_result") throw new Error("expected the tool result");
          const hash = JSON.parse(result.content).hash as string;

          return calls([{ id: "call_2", name: "update_entry", input: { path: INDEX, hash, ops: [{ op: "set", path: "sections.0.heading", value: "Fresh bread from the harbour" }] } }]);
        },
        says("The heading now reads “Fresh bread from the harbour”. It's waiting in Proof.", { usage: { inputTokens: 100, outputTokens: 20, cachedInputTokens: 1_000 } }),
      ],
      { withKey: false }
    );
    const thread = await h.runtime.createThread(h.site.id);
    const before = h.site.files.get(INDEX) as string;

    await h.settings.update({ ai: { provider: "quill" } });
    const reply = await h.turn(thread.id, "Make the hero heading say Fresh bread from the harbour", { context: { urlPath: "/" } });

    const after = h.site.files.get(INDEX) as string;

    expect(after.split("\n").filter((line, i) => line !== before.split("\n")[i])).toEqual(["    heading: Fresh bread from the harbour"]);
    expect(reply.error).toBeUndefined();
    expect(reply.text).toContain("waiting in Proof");
    expect(reply.changedPaths).toEqual([INDEX]);
    expect(reply.tools?.map((tool) => [tool.name, tool.status])).toEqual([
      ["read_entry", "done"],
      ["update_entry", "done"],
    ]);
    expect(h.anthropic.requests).toHaveLength(0);

    // What the provider was asked.
    expect(h.provider.requests).toHaveLength(3);
    const [first, second, third] = h.provider.requests;

    expect(first).toMatchObject({ model: "quill-large", effort: "medium", maxOutputTokens: 8_000, key: null });
    expect(first!.system).toContain("# The site: Harbour Bakery");
    expect(first!.system).toContain("<site_card>");
    const names = first!.tools.map((tool) => tool.name);

    expect(names).toEqual([...names].sort());
    expect(names).toContain("update_entry");
    // Content mode: the build tools aren't offered at all.
    for (const name of BUILD_TOOL_NAMES) expect(names).not.toContain(name);
    expect(first!.tools[0]!.inputSchema).toMatchObject({ type: "object" });
    expect(first!.messages).toHaveLength(1);
    expect(first!.messages[0]!.role).toBe("user");
    expect(first!.messages[0]!.parts.at(-1)).toEqual({ type: "text", text: "Make the hero heading say Fresh bread from the harbour" });

    // The second request: its own reply with the state it gave, then the result naming the call it answers.
    expect(second!.messages.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
    expect(second!.messages[1]).toEqual({ role: "assistant", parts: [{ type: "tool_call", id: "call_1", name: "read_entry", input: { path: INDEX } }], state: { signature: "s-1" } });
    expect(second!.messages[2]!.parts[0]).toMatchObject({ type: "tool_result", id: "call_1", name: "read_entry" });
    expect(second!.messages.slice(0, 1)).toEqual(first!.messages);
    expect(third!.messages.slice(0, 3)).toEqual(second!.messages);
    expect(third!.messages[3]).not.toHaveProperty("state");

    // Usage: the model's own list prices, cached input at its own price.
    expect(reply.usage).toMatchObject({ model: "quill-large", requests: 3, inputTokens: 300, outputTokens: 60, cacheReadTokens: 1_000 });
    expect(reply.usage?.cost).toBeCloseTo((300 * 2 + 1_000 * 0.5 + 60 * 8) / 1e6, 10);

    // What is stored is in the built-in service's shape, marked with who wrote it.
    const messages = h.stored(thread.id);

    expect(messages.map((entry) => entry.message.role)).toEqual(["user", "assistant", "user", "assistant", "user", "assistant"]);
    expect(messages[1]!.message.content).toEqual([{ type: "tool_use", id: "call_1", name: "read_entry", input: { path: INDEX } }]);
    expect(messages[1]!.meta).toEqual({ profile: "plain", mode: "content", provider: "quill", state: { signature: "s-1" } });
    expect(messages[2]!.message.content[0]).toMatchObject({ type: "tool_result", tool_use_id: "call_1" });
    expect(messages[5]!.meta).toEqual({ profile: "plain", mode: "content", provider: "quill" });
  });

  it("keeps nothing of a declined request, and never runs a tool call that was cut off", async () => {
    const h = setup([
      { parts: [{ type: "text", text: "Here is how you" }], stop: "refused", usage: { inputTokens: 10, outputTokens: 5 } },
      { parts: [{ type: "tool_call", id: "call_9", name: "update_entry", input: { path: "src/content/pages/about.md", hash: ABOUT_AS_READ, ops: [{ op: "set", path: "title", value: "Cut" }] } }], stop: "max_tokens", usage: { inputTokens: 10, outputTokens: 5 } },
    ]);
    const thread = await h.runtime.createThread(h.site.id);
    const about = h.site.files.get("src/content/pages/about.md");

    await h.settings.update({ ai: { provider: "quill" } });
    const refused = await h.turn(thread.id, "Do something it won't");

    expect(refused.text).toBe(REFUSAL_MESSAGE);
    expect(h.stored(thread.id)).toEqual([]);

    const cut = await h.turn(thread.id, "Retitle the about page");

    expect(cut.error).toBe(TOO_LONG_MESSAGE);
    expect(cut.tools ?? []).toEqual([]);
    expect(h.site.files.get("src/content/pages/about.md")).toBe(about);
    expect(h.stored(thread.id)).toEqual([]);
  });

  it("says a provider's own sentence when it fails, sends again once when it couldn't be reached, and keeps the key out", async () => {
    let attempts = 0;
    const h = setup([
      () => {
        throw new ProviderError("auth", "Quill didn't accept the API key in Settings.", "status=401");
      },
      () => {
        attempts += 1;
        throw new ProviderError("unavailable", "Couldn't reach Quill. Check the internet connection, then try again.", "ECONNRESET");
      },
      says("Back again."),
    ]);
    const thread = await h.runtime.createThread(h.site.id);

    await h.settings.update({ ai: { provider: "quill" } });
    const failed = await h.turn(thread.id, "Hello");

    expect(failed.error).toBe("Quill didn't accept the API key in Settings.");
    expect(h.logs.join("\n")).toContain("auth: status=401");
    expect(h.stored(thread.id)).toEqual([]);

    const retried = await h.turn(thread.id, "Hello again");

    expect(attempts).toBe(1);
    expect(retried.error).toBeUndefined();
    expect(retried.text).toBe("Back again.");
    expect(h.provider.requests).toHaveLength(3);
  });

  it("stores a made-up tool name in a form any service takes back, and runs nothing for it", async () => {
    const h = setup([calls([{ id: "call_a", name: "read.entry", input: { path: INDEX } }, { id: "call_b", name: `default_api:${"x".repeat(80)}`, input: {} }]), says("There is no such tool.")]);
    const thread = await h.runtime.createThread(h.site.id);

    await h.settings.update({ ai: { provider: "quill" } });
    await h.turn(thread.id, "Read the home page");
    const blocks = h.stored(thread.id).flatMap((entry) => (Array.isArray(entry.message.content) ? entry.message.content : []));
    const names = blocks.filter((block) => block.type === "tool_use").map((block) => block.name);

    expect(names).toEqual(["read_entry", `default_api_${"x".repeat(52)}`]);
    // Looked up by the name the model wrote: the stored "read_entry" was never run as that tool.
    expect(blocks.filter((block) => block.type === "tool_result")).toEqual([
      expect.objectContaining({ tool_use_id: "call_a", is_error: true, content: "There is no tool called read.entry." }),
      expect.objectContaining({ tool_use_id: "call_b", is_error: true }),
    ]);
  });

  it("refuses a tool call id the conversation already has, in the same turn or a later one", async () => {
    const read = (id: string) => calls([{ id, name: "read_entry", input: { path: INDEX } }]);
    const h = setup([read("call_1"), read("call_1"), read("call_1"), read("call_2"), says("Read.")]);
    const thread = await h.runtime.createThread(h.site.id);
    const ids = () => h.stored(thread.id).flatMap((entry) => (Array.isArray(entry.message.content) ? entry.message.content : [])).filter((block) => block.type === "tool_use").map((block) => block.id);

    await h.settings.update({ ai: { provider: "quill" } });
    await h.turn(thread.id, "Read the home page");
    await h.turn(thread.id, "Read it again");
    expect(ids()).toEqual(["call_1"]);
    expect(h.logs.filter((line) => line.includes("the tool call id call_1 is already in the conversation"))).toHaveLength(2);
    // The conversation isn't spoiled by it: the next turn, with an id of its own, works.
    await h.turn(thread.id, "Once more");
    expect(ids()).toEqual(["call_1", "call_2"]);
  });

  it("refuses a reply that breaks the contract before any of it is stored or run", async () => {
    const h = setup([
      calls([{ id: "not a valid id!", name: "read_entry", input: { path: INDEX } }]),
      { parts: [], stop: "end", usage: { inputTokens: 1, outputTokens: 0 } },
    ]);
    const thread = await h.runtime.createThread(h.site.id);

    await h.settings.update({ ai: { provider: "quill" } });
    const bad = await h.turn(thread.id, "Read the home page");

    expect(bad.error).toContain("Quill sent back something the assistant couldn't use");
    expect(bad.tools ?? []).toEqual([]);
    expect(h.logs.join("\n")).toContain("broke the contract");

    const empty = await h.turn(thread.id, "Read the home page");

    expect(empty.error).toContain("Quill sent back something the assistant couldn't use");
    expect(h.stored(thread.id)).toEqual([]);
  });
});

describe("changing service in the middle of a conversation", () => {
  const thinking = (signature: string) => ({ type: "thinking" as const, thinking: "", signature });
  const anthropicText = (value: string): MessageSpec => ({ content: [thinking("sig-text"), { type: "text", text: value }], stop_reason: "end_turn" });
  const anthropicTool = (id: string, name: string, input: unknown): MessageSpec => ({ content: [thinking("sig-tool"), { type: "tool_use", id, name, input, chunks: 2 }], stop_reason: "tool_use" });

  it("carries on from the built-in service to a plugin's and back, leaving out what the other can't read", async () => {
    const h = setup([says("The about page is titled About us.", { state: { signature: "q-1" } })], {
      anthropic: [stream(anthropicTool("toolu_1", "read_entry", { path: INDEX })), stream(anthropicText("I read the home page.")), stream(anthropicText("Both pages are in order."))],
    });
    const thread = await h.runtime.createThread(h.site.id);

    await h.turn(thread.id, "Read the home page");
    expect(h.anthropic.requests).toHaveLength(2);
    expect(h.provider.requests).toHaveLength(0);

    await h.settings.update({ ai: { provider: "quill" } });
    await h.turn(thread.id, "And the about page?");

    // The plugin's service sees the whole conversation as text, calls and results: no thinking, no state that isn't its own.
    const request = h.provider.requests[0]!;

    expect(request.messages.map((message) => message.role)).toEqual(["user", "assistant", "user", "assistant", "user"]);
    expect(request.messages[1]).toEqual({ role: "assistant", parts: [{ type: "tool_call", id: "toolu_1", name: "read_entry", input: { path: INDEX } }] });
    expect(request.messages[2]!.parts[0]).toMatchObject({ type: "tool_result", id: "toolu_1", name: "read_entry" });
    expect(request.messages[3]).toEqual({ role: "assistant", parts: [{ type: "text", text: "I read the home page." }] });
    expect(JSON.stringify(request.messages)).not.toContain("sig-");

    await h.settings.update({ ai: { provider: "anthropic" } });
    const back = await h.turn(thread.id, "Thanks. Anything else to check?");

    expect(back.error).toBeUndefined();
    expect(back.text).toBe("Both pages are in order.");
    // The built-in service is sent the plugin's reply as an ordinary assistant message, and nothing of its state.
    const body = h.anthropic.requests[2]!.body;
    const fromQuill = body.messages.find((message: { role: string; content: Array<{ type: string; text?: string }> }) => message.role === "assistant" && message.content.some((block) => block.text === "The about page is titled About us."));

    expect(fromQuill.content).toEqual([{ type: "text", text: "The about page is titled About us." }]);
    expect(JSON.stringify(body)).not.toContain("q-1");
    expect(body.model).toBe("claude-opus-5-5");
  });

  it("offers no other service where the AI is paid for in credits", async () => {
    const h = setup([], { anthropic: [stream(anthropicText("Hello."))], managed: true });
    const thread = await h.runtime.createThread(h.site.id);

    expect((await h.settings.get()).ai.providers.map((provider) => provider.id)).toEqual(["anthropic"]);
    await expect(h.settings.update({ ai: { provider: "quill" } })).rejects.toMatchObject({ code: "invalid" });
    const reply = await h.turn(thread.id, "Hello");

    expect(reply.text).toBe("Hello.");
    expect(h.provider.requests).toHaveLength(0);
  });
});
