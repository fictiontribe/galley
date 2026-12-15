/**
 * One assistant turn on a plugin's assistant provider (plugins/types.ts,
 * `assistantProviders`): the same tool loop as loop.ts, with the request and
 * the reply in the provider-neutral shape instead of the Messages API's.
 *
 * The built-in service never comes through here — loop.ts is its path, and is
 * unchanged by this file's existence.
 *
 * What is stored is the same as ever: every message in the Messages API's
 * shape (text, tool_use and tool_result blocks), so a conversation can carry
 * on with the built-in service afterwards, or have started there. What this
 * file adds to a stored message is `meta.provider` and `meta.state`, which
 * only this path reads. Rendering a conversation for a provider follows the
 * plain profile's rules (profiles.ts): thinking is left out, app notes become
 * text in the person's turn, a compaction block stands for what it
 * summarised, and the tool list follows the mode on every request.
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { AgentMode, JsonValue, ToolActivity, TurnUsage } from "../types";
import { isProviderError } from "../plugins/define";
import type { AssistantMessage, AssistantModelInfo, AssistantPart, AssistantReply, AssistantRequest, AssistantToolDefinition, AssistantEffort } from "../plugins/types";
import { speak } from "../messages/language";
import { say } from "../messages/said";
import { safeDetail, scrubSecrets } from "./errors";
import { CONTEXT_FULL_MESSAGE, MAX_STEPS, REFUSAL_MESSAGE, STEP_LIMIT_MESSAGE, TOO_LONG_MESSAGE, emptyUsage, type LoopResult, type TurnEnd } from "./loop";
import { estimateInputTokens, plainTools, type HistoryEntry, type MessageMeta } from "./profiles";
import type { AssistantProviderHandle } from "./providers";
import type { StoredMessage } from "./threads";
import { runTool, runningActivity } from "./tools/index";
import type { ToolContext } from "./tools/types";

type MessageParam = Anthropic.Beta.BetaMessageParam;
type BlockParam = Anthropic.Beta.BetaContentBlockParam;

/** Input tokens assumed for a model that doesn't say (the same as an unknown model of the built-in service). */
const DEFAULT_CONTEXT_WINDOW = 200_000;
/** There is no server-side compaction here: stop well before the window is full. */
const CONTEXT_FILL_LIMIT = 0.8;
/** Requests re-sent when the service couldn't be reached before anything of the reply arrived. */
const MAX_RETRIES = 2;
const TOOL_CALL_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface ProviderLoopInput {
  provider: AssistantProviderHandle;
  /** The provider's key, already read; null when it needs none. */
  apiKey: string | null;
  model: string;
  /** The model as the provider lists it, when it does: its window and its prices. */
  modelInfo?: AssistantModelInfo;
  effort: AssistantEffort;
  maxTokens: number;
  /** The whole system prompt: the product's instructions, then the site card. */
  system: string;
  siteRoot: string;
  mode: AgentMode;
  /** Committed history, hydrated (images filled in), with who produced each assistant message. */
  history: HistoryEntry[];
  /** This turn's opening messages: the user message and any app note. Committed with the first reply. */
  opening: Array<{ stored: StoredMessage; param: MessageParam }>;
  ctx: ToolContext;
  signal: AbortSignal;
  maxSteps?: number;
  /** Test seam: the wait before a request is sent again. */
  sleep?: (ms: number) => Promise<void>;
  onText(delta: string): void;
  onTool(activity: ToolActivity): void;
  /** Append to the stored history. Called with complete, valid messages only. */
  commit(messages: StoredMessage[]): Promise<void>;
  log(line: string): void;
}

function textOfBlocks(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((block): block is { type: "text"; text: string } => Boolean(block) && (block as { type?: string }).type === "text" && typeof (block as { text?: unknown }).text === "string")
    .map((block) => block.text)
    .join("\n\n");
}

/**
 * The stored conversation as a provider reads it. `providerId` is the provider
 * about to be called: only a message it wrote itself is given its `state` back.
 */
export function renderForProvider(entries: HistoryEntry[], providerId: string): AssistantMessage[] {
  // Messages before the last compaction block were summarised by it.
  let start = 0;
  let summary: string | null = null;
  let afterSummary: BlockParam[] = [];

  for (let index = 0; index < entries.length; index += 1) {
    const { param } = entries[index] as HistoryEntry;

    if (param.role !== "assistant" || typeof param.content === "string") continue;
    const at = param.content.map((block) => block.type).lastIndexOf("compaction");

    if (at === -1) continue;
    const block = param.content[at] as Anthropic.Beta.BetaCompactionBlockParam;

    start = index + 1;
    summary = block.content ?? "(The earlier part of this conversation was summarised, but the summary isn't available.)";
    afterSummary = param.content.slice(at + 1);
  }
  const out: AssistantMessage[] = [];
  /** The name of each tool call so far, by id: a result names the call it answers. */
  const names = new Map<string, string>();
  const push = (role: AssistantMessage["role"], parts: AssistantPart[], state?: JsonValue) => {
    if (parts.length === 0) return;
    const last = out[out.length - 1];

    // Two messages in a row from the same side (an app note, then the person's words) are one turn to a provider.
    // A message that carries state is never merged: the state belongs to exactly the parts it came with.
    if (last && last.role === role && last.state === undefined && state === undefined) last.parts.push(...parts);
    else out.push({ role, parts, ...(state !== undefined ? { state } : {}) });
  };
  const assistantParts = (content: BlockParam[]): AssistantPart[] => {
    const parts: AssistantPart[] = [];

    for (const block of content) {
      if (block.type === "text" && block.text.trim()) parts.push({ type: "text", text: block.text });
      else if (block.type === "tool_use") {
        names.set(block.id, block.name);
        parts.push({ type: "tool_call", id: block.id, name: block.name, input: (block.input ?? {}) as Record<string, unknown> });
      }
      // Thinking, fallback markers, compaction and server tool blocks are the built-in service's own: left out.
    }
    return parts;
  };
  const userParts = (content: MessageParam["content"]): AssistantPart[] => {
    if (typeof content === "string") return content ? [{ type: "text", text: content }] : [];
    const parts: AssistantPart[] = [];

    for (const block of content ?? []) {
      if (block.type === "text" && block.text) parts.push({ type: "text", text: block.text });
      else if (block.type === "image" && block.source.type === "base64" && block.source.data) parts.push({ type: "image", mime: block.source.media_type, data: block.source.data });
      else if (block.type === "tool_result") {
        parts.push({
          type: "tool_result",
          id: block.tool_use_id,
          name: names.get(block.tool_use_id) ?? "unknown_tool",
          content: textOfBlocks(block.content),
          ...(block.is_error ? { isError: true } : {}),
        });
      }
    }
    return parts;
  };

  if (summary !== null) {
    push("user", [{ type: "text", text: `<conversation_summary>\n${summary}\n</conversation_summary>` }]);
    push("assistant", assistantParts(afterSummary));
  }
  for (let i = start; i < entries.length; i += 1) {
    const { param, meta } = entries[i] as HistoryEntry;

    if (param.role === "system") {
      const text = textOfBlocks(param.content);

      // Tool-change blocks are left out: the tool list follows the mode instead.
      if (text) push("user", [{ type: "text", text: `<app_note>\n${text}\n</app_note>` }]);
      continue;
    }
    if (param.role === "user") {
      push("user", userParts(param.content));
      continue;
    }
    const parts = typeof param.content === "string" ? (param.content.trim() ? [{ type: "text" as const, text: param.content }] : []) : assistantParts(param.content);

    push("assistant", parts, meta?.provider === providerId ? meta.state : undefined);
  }
  return out;
}

/** The mode's tools, as a provider is given them. Name-sorted, the same list on every request of a mode. */
export function providerTools(mode: AgentMode, siteRoot: string | null): AssistantToolDefinition[] {
  return plainTools(mode, siteRoot).map((tool) => ({ name: tool.name, description: tool.description ?? "", inputSchema: tool.input_schema as Record<string, unknown> }));
}

function costOf(reply: AssistantReply, info: AssistantModelInfo | undefined): number | null {
  if (typeof reply.usage.cost === "number" && Number.isFinite(reply.usage.cost) && reply.usage.cost >= 0) return reply.usage.cost;
  if (!info) return null;
  const cached = reply.usage.cachedInputTokens ?? 0;

  return (reply.usage.inputTokens * info.inputPrice + cached * (info.cachedInputPrice ?? info.inputPrice) + reply.usage.outputTokens * info.outputPrice) / 1_000_000;
}

const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0);

/**
 * A tool call's name as it is stored. A model can make one up that no service would take back ("default_api.read_entry"),
 * and the conversation may go on with another service, so what isn't a letter, digit, dash or underscore is replaced.
 * Only the stored copy: the call is looked up by the name the model wrote, so a made-up one never runs a real tool.
 */
const storedToolName = (name: string): string => name.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);

/** The ids of every tool call already in the conversation. */
function toolCallIds(entries: readonly HistoryEntry[]): Set<string> {
  const ids = new Set<string>();

  for (const { param } of entries) {
    if (!Array.isArray(param.content)) continue;
    for (const block of param.content) if (block.type === "tool_use") ids.add(block.id);
  }
  return ids;
}

/** What a reply must be before any of it is kept or run (`used`: the tool call ids the conversation has already); the message is for the plugin's author, in the log. */
function replyProblem(reply: AssistantReply | undefined, used: ReadonlySet<string>): string | null {
  if (!reply || typeof reply !== "object" || !Array.isArray(reply.parts)) return "it returned no reply object with a parts list";
  if (reply.stop !== "end" && reply.stop !== "max_tokens" && reply.stop !== "refused") return `its reply's stop was ${JSON.stringify(reply.stop)}, not "end", "max_tokens" or "refused"`;
  if (!reply.usage || typeof reply.usage !== "object") return "its reply had no usage";
  const seen = new Set<string>();

  for (const part of reply.parts) {
    if (part?.type === "text") {
      if (typeof part.text !== "string") return "a text part's text wasn't a string";
      continue;
    }
    if (part?.type !== "tool_call") return `a part's type was ${JSON.stringify((part as { type?: unknown } | undefined)?.type)}, not "text" or "tool_call"`;
    if (typeof part.id !== "string" || !TOOL_CALL_ID.test(part.id)) return "a tool call's id wasn't letters, digits, dashes and underscores (64 at most)";
    if (seen.has(part.id)) return `two tool calls share the id ${part.id}`;
    if (used.has(part.id)) return `the tool call id ${part.id} is already in the conversation`;
    seen.add(part.id);
    if (typeof part.name !== "string" || !part.name) return "a tool call had no name";
    if (!part.input || typeof part.input !== "object" || Array.isArray(part.input)) return `the input of a call to ${part.name} wasn't an object`;
  }
  return null;
}

export async function runProviderLoop(input: ProviderLoopInput): Promise<LoopResult> {
  const { provider, ctx, signal, mode } = input;
  const maxSteps = input.maxSteps ?? MAX_STEPS;
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const entries: HistoryEntry[] = [...input.history, ...input.opening.map((m) => ({ param: m.param }))];
  const tools = providerTools(mode, input.siteRoot);
  const window = input.modelInfo?.contextWindow ?? DEFAULT_CONTEXT_WINDOW;
  const usage: TurnUsage = emptyUsage(input.model);
  const activities: ToolActivity[] = [];
  const texts: string[] = [];
  let opened = false;

  const result = (end: TurnEnd, extra: Partial<LoopResult> = {}): LoopResult => ({
    end,
    text: texts.join("\n\n"),
    question: null,
    error: null,
    tools: activities,
    usage,
    profile: "plain",
    ...extra,
  });
  // As in loop.ts: the turn's opening messages are stored only together with the first reply, so a turn that
  // fails before any reply leaves nothing behind.
  const commit = async (...appended: Array<{ param: MessageParam; meta?: MessageMeta }>) => {
    const stored: StoredMessage[] = [];

    if (!opened) {
      stored.push(...input.opening.map((m) => m.stored));
      opened = true;
    }
    stored.push(...appended.map((entry) => ({ message: entry.param, ...(entry.meta ? { meta: entry.meta } : {}) })));
    entries.push(...appended);
    await input.commit(stored);
  };
  // i18n: The assistant runs on a service a plugin added, and that service failed in a way it didn't explain. {service} is its name, such as Gemini.
  const brokenReply = () => speak(say({ id: "llh5lbxe", defaultMessage: "{service} sent back something the assistant couldn't use, so nothing was changed for that. Try again; if it keeps happening, choose another service in Settings." }, { service: provider.label }));
  // i18n: The assistant runs on a service a plugin added, and a request to it failed for a reason the plugin didn't put into words. {service} is its name, such as Gemini.
  const unexplained = () => speak(say({ id: "t27l8ush", defaultMessage: "{service} had a problem, so the assistant stopped. Try again in a minute." }, { service: provider.label }));

  for (let step = 0; ; step += 1) {
    if (signal.aborted) return result("cancelled");
    if (step >= maxSteps) return result("step-limit", { error: STEP_LIMIT_MESSAGE });
    const messages = renderForProvider(entries, provider.id);

    if (estimateInputTokens({ system: input.system, tools, messages: messages.map((message) => ({ content: message.parts })) }) > CONTEXT_FILL_LIMIT * window) {
      return result("context-full", { error: CONTEXT_FULL_MESSAGE });
    }
    let reply: AssistantReply | undefined;
    let streamed = false;

    for (let attempt = 0; ; attempt += 1) {
      const request: AssistantRequest = {
        model: input.model,
        system: input.system,
        messages,
        tools,
        effort: input.effort,
        maxOutputTokens: input.maxTokens,
        onText: (delta) => {
          if (typeof delta !== "string" || !delta || signal.aborted) return;
          streamed = true;
          input.onText(delta);
        },
      };

      try {
        reply = await provider.reply(request, input.apiKey, signal);
        break;
      } catch (error) {
        if (signal.aborted) return result("cancelled");
        // Nothing of the reply reached the person and the service says it couldn't be reached: the same request again.
        if (!streamed && isProviderError(error) && error.kind === "unavailable" && attempt < MAX_RETRIES) {
          input.log(`${provider.id} unavailable, sending again (${attempt + 1}/${MAX_RETRIES}): ${scrubSecrets(error.detail ?? "").slice(0, 300)}`);
          await sleep(1000 * 2 ** attempt);
          if (signal.aborted) return result("cancelled");
          continue;
        }
        input.log(`request to ${provider.id} failed: ${isProviderError(error) ? `${error.kind}: ${scrubSecrets(error.detail ?? "")}` : safeDetail(error)}`);
        return result("error", { error: isProviderError(error) && error.plain ? scrubSecrets(error.plain) : unexplained() });
      }
    }
    if (signal.aborted) return result("cancelled");
    const problem = replyProblem(reply, toolCallIds(entries));

    if (problem || !reply) {
      input.log(`${provider.plugin}'s provider ${provider.id} broke the contract: ${problem}`);
      return result("error", { error: brokenReply() });
    }
    const cost = costOf(reply, input.modelInfo);

    usage.requests += 1;
    usage.inputTokens += count(reply.usage.inputTokens);
    usage.outputTokens += count(reply.usage.outputTokens);
    usage.cacheReadTokens += count(reply.usage.cachedInputTokens);
    usage.cost = cost === null || usage.cost === null ? null : usage.cost + cost;

    if (reply.stop === "refused") {
      // Partial output from a declined request is discarded, never stored or run.
      input.log(`${provider.id} declined the request`);
      texts.length = 0;
      return result("refused", { text: REFUSAL_MESSAGE });
    }
    const parts = reply.parts.filter((part) => part.type === "tool_call" || part.text.trim() !== "");
    const calls = parts.filter((part): part is Extract<AssistantPart, { type: "tool_call" }> => part.type === "tool_call");
    const text = parts
      .filter((part): part is Extract<AssistantPart, { type: "text" }> => part.type === "text")
      .map((part) => part.text.trim())
      .join("\n\n");

    // A tool input cut off mid-way can still parse; never run it, and never store a call without its result.
    if (reply.stop === "max_tokens" && calls.length > 0) return result("too-long", { error: TOO_LONG_MESSAGE });
    if (parts.length === 0) {
      input.log(`${provider.id} returned an empty reply`);
      return result("error", { error: brokenReply() });
    }
    const content: BlockParam[] = parts.map((part) => (part.type === "text" ? { type: "text", text: part.text } : { type: "tool_use", id: part.id, name: storedToolName(part.name), input: part.input }));

    await commit({
      param: { role: "assistant", content },
      meta: { profile: "plain", mode, provider: provider.id, ...(reply.state !== undefined ? { state: reply.state } : {}) },
    });
    if (text) texts.push(text);
    if (reply.stop === "max_tokens") return result("too-long", { error: TOO_LONG_MESSAGE });
    if (calls.length === 0) return result("done");

    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];

    for (const call of calls) {
      if (signal.aborted) {
        results.push({ type: "tool_result", tool_use_id: call.id, content: "Not run: the person cancelled the turn.", is_error: true });
        continue;
      }
      const block: Anthropic.Beta.BetaToolUseBlock = { type: "tool_use", id: call.id, name: call.name, input: call.input };
      const running = runningActivity(block, ctx);

      activities.push(running);
      input.onTool(running);
      const run = await runTool(block, ctx, running);

      activities[activities.indexOf(running)] = run.activity;
      input.onTool(run.activity);
      results.push(run.result);
    }
    // Every result of the step in one user message.
    await commit({ param: { role: "user", content: results } });
    if (signal.aborted) return result("cancelled");
    if (ctx.question) {
      // The question is the reply: drop any text written before it.
      return result("question", { text: ctx.question.text, question: ctx.question });
    }
  }
}
