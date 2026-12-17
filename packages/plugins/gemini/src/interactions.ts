/**
 * One assistant request on Google's Interactions API, over plain fetch:
 *
 *   POST https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse
 *   headers: x-goog-api-key, Api-Revision: 2026-05-20
 *   body:    { model, store: false, stream: true, system_instruction, input: [step…],
 *              tools: [{ type: "function", name, description, parameters }],
 *              generation_config: { thinking_level, max_output_tokens } }
 *
 * Nothing is kept on Google's side (`store: false`), so every request carries
 * the whole conversation as a list of steps: `user_input`, then what the model
 * wrote (`thought`, `model_output`, `function_call`), then a `function_result`
 * for each call. The reply streams as `step.start` / `step.delta` / `step.stop`
 * events and ends with `interaction.completed`, which has the status and usage.
 *
 * Two rules of the API shape this file (both seen against the live service on
 * 2026-12-15, with the request and event shapes above):
 *
 * - A `function_call` in the input must come with the `thought` step and
 *   signature the model produced it with, or the request is a 400. So each
 *   reply's own steps are returned to the engine as `state` and replayed
 *   exactly as they came.
 * - A tool call another service wrote has no signature and can't be replayed
 *   as a call at all. It, and its result, are written out as text instead.
 */
import { ProviderError, type AssistantMessage, type AssistantReply, type AssistantRequest, type ProviderCallContext, type ProviderErrorKind } from "@galleycms/plugin-kit";
import { limitsOf, thinkingLevel } from "./models";

export const GEMINI_API = "https://generativelanguage.googleapis.com";
export const INTERACTIONS_PATH = "/v1beta/interactions";
export const API_REVISION = "2026-05-20";

export type BaseUrlOption = string | (() => string);

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const INVALID_BASE_URL = "The configured Gemini API address isn't valid. Use an https:// address without embedded credentials.";

/** The address requests go to: the option (an operator's gateway), else Google's own. Takes a base with or without the path. */
export function interactionsUrl(baseUrl?: BaseUrlOption): string {
  const raw = (typeof baseUrl === "function" ? baseUrl() : baseUrl)?.trim();

  if (raw) {
    let url: URL;

    try {
      url = new URL(raw);
    } catch {
      throw new ProviderError("invalid", INVALID_BASE_URL, "invalid baseUrl");
    }
    const allowedScheme = url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));

    if (url.username || url.password || !allowedScheme) {
      throw new ProviderError("invalid", INVALID_BASE_URL, "invalid baseUrl");
    }
  }
  const clean = (raw || GEMINI_API).replace(/\/+$/, "");

  return `${clean.endsWith(INTERACTIONS_PATH) ? clean : `${clean}${INTERACTIONS_PATH}`}?alt=sse`;
}

type JsonObject = Record<string, unknown>;

/** A step of the conversation, as the API names them. */
type Step =
  | { type: "user_input"; content: JsonObject[] }
  | { type: "thought"; signature?: string }
  | { type: "model_output"; content: Array<{ type: "text"; text: string }> }
  | { type: "function_call"; id: string; name: string; arguments: JsonObject }
  | { type: "function_result"; name: string; call_id: string; result: string; is_error?: true };

type ModelStep = Extract<Step, { type: "thought" | "model_output" | "function_call" }>;

/** What a reply hands the engine to keep: its steps as the model wrote them, and the engine's id for a call whose own id it couldn't use. */
interface ReplyState {
  v: 1;
  steps: ModelStep[];
  ids?: Record<string, string>;
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

function isModelStep(value: unknown): value is ModelStep {
  const step = value as { type?: unknown; id?: unknown; name?: unknown; arguments?: unknown; content?: unknown } | null;

  if (!step || typeof step !== "object") return false;
  if (step.type === "thought") return true;
  if (step.type === "model_output") return Array.isArray(step.content);
  return step.type === "function_call" && typeof step.id === "string" && typeof step.name === "string" && Boolean(step.arguments) && typeof step.arguments === "object";
}

function readState(value: unknown): ReplyState | null {
  const state = value as Partial<ReplyState> | null | undefined;

  if (!state || typeof state !== "object" || state.v !== 1 || !Array.isArray(state.steps) || !state.steps.every(isModelStep)) return null;
  return { v: 1, steps: state.steps, ...(state.ids && typeof state.ids === "object" ? { ids: state.ids } : {}) };
}

/** The conversation as the API's list of steps. */
export function stepsFrom(messages: readonly AssistantMessage[]): Step[] {
  const steps: Step[] = [];
  /** The engine's id of each call this provider made → the id Google gave it. Only these can be answered with a `function_result`. */
  const own = new Map<string, string>();

  for (const message of messages) {
    if (message.role === "assistant") {
      const state = readState(message.state);

      if (state) {
        const engineId = new Map(Object.entries(state.ids ?? {}).map(([engine, google]) => [google, engine]));

        for (const step of state.steps) if (step.type === "function_call") own.set(engineId.get(step.id) ?? step.id, step.id);
        steps.push(...state.steps);
        continue;
      }
      // Written by another service: no signature, so its calls can only be told, not replayed.
      const text = message.parts
        .map((part) => (part.type === "text" ? part.text : part.type === "tool_call" ? `[Called the tool ${part.name} with ${JSON.stringify(part.input)}]` : ""))
        .filter(Boolean)
        .join("\n\n");

      if (text) steps.push({ type: "model_output", content: [{ type: "text", text }] });
      continue;
    }
    let content: JsonObject[] = [];
    const flush = () => {
      if (content.length) steps.push({ type: "user_input", content });
      content = [];
    };

    for (const part of message.parts) {
      if (part.type === "text") content.push({ type: "text", text: part.text });
      else if (part.type === "image") content.push({ type: "image", mime_type: part.mime, data: part.data });
      else if (part.type === "tool_result") {
        const callId = own.get(part.id);

        if (callId) {
          flush();
          steps.push({ type: "function_result", name: part.name, call_id: callId, result: part.content || "(no output)", ...(part.isError ? { is_error: true as const } : {}) });
        } else {
          content.push({ type: "text", text: `[Result of ${part.name}${part.isError ? ", which failed" : ""}]\n${part.content}` });
        }
      }
    }
    flush();
  }
  return steps;
}

export function requestBody(request: AssistantRequest): JsonObject {
  const limits = limitsOf(request.model);

  return {
    model: request.model,
    store: false,
    stream: true,
    system_instruction: request.system,
    input: stepsFrom(request.messages),
    ...(request.tools.length ? { tools: request.tools.map((tool) => ({ type: "function", name: tool.name, description: tool.description, parameters: tool.inputSchema })) } : {}),
    generation_config: {
      thinking_level: thinkingLevel(request.effort, limits.levels),
      max_output_tokens: Math.max(1, Math.min(request.maxOutputTokens, limits.maxOutput)),
    },
  };
}

// ─────────────────────────────────────────────────────────────── errors

const PROXY_ERROR_CODES: ReadonlySet<string> = new Set([
  "galley_ai_allowance_used",
  "galley_ai_paused_unpaid",
  "galley_ai_switched_off",
]);

interface GoogleError {
  code?: number | string;
  status?: string;
  message?: string;
  details?: Array<{ reason?: string; error_code?: string }> | { error_code?: string };
}

function proxyErrorCode(error: GoogleError): string | null {
  const candidates: unknown[] = [];
  const { details } = error;

  if (Array.isArray(details)) {
    for (const item of details) {
      if (item && typeof item === "object") candidates.push(item.reason, item.error_code);
    }
  } else if (details && typeof details === "object") {
    candidates.push(details.error_code);
  }
  candidates.push(error.code, error.status);
  for (const candidate of candidates) {
    if (typeof candidate === "string" && PROXY_ERROR_CODES.has(candidate)) return candidate;
  }
  return null;
}

/** The error object of a failed response: Google sends `{ error }`, and for a refused key the same inside a one-item list. */
function errorOf(body: unknown): GoogleError {
  const root = Array.isArray(body) ? body[0] : body;
  const error = (root as { error?: unknown } | null)?.error;

  return error && typeof error === "object" ? (error as GoogleError) : {};
}

/** The technical line for the log. A service may echo the key back in its message: it is cut out here, before it can go anywhere. */
function detailOf(status: number, error: GoogleError, key: string | null | undefined): string {
  const line = `status=${status} code=${String(error.code ?? "")} ${error.status ?? ""} ${error.message ?? ""}`;

  return (key ? line.split(key).join("[key]") : line).trim().slice(0, 400);
}

/**
 * A failure as one plain sentence. Classified by the HTTP status and the
 * structured fields (`error.code`, `error.status`, a detail's `reason`),
 * never by matching the message, which is free prose.
 */
export function classify(status: number, body: unknown, model: string, key?: string | null, options: { managed?: boolean } = {}): ProviderError {
  const error = errorOf(body);
  const reasons = (Array.isArray(error.details) ? error.details : []).map((detail) => detail?.reason);
  const code = String(error.code ?? "");
  const fail = (kind: ProviderErrorKind, plain: string) => new ProviderError(kind, plain, detailOf(status, error, key));
  const proxyCode = proxyErrorCode(error);
  const rawMessage = typeof error.message === "string" ? error.message.trim() : "";

  if (proxyCode && rawMessage) {
    const scrubbedMessage = key ? rawMessage.split(key).join("[key]") : rawMessage;

    return fail(proxyCode === "galley_ai_switched_off" ? "auth" : "quota", scrubbedMessage);
  }

  if (status === 401 || status === 403 || reasons.includes("API_KEY_INVALID") || error.status === "PERMISSION_DENIED" || error.status === "UNAUTHENTICATED") {
    return fail(
      "auth",
      options.managed
        ? "The assistant couldn't authenticate with the configured gateway. Try again in a minute, or contact your workspace administrator."
        : "Google didn't accept the Google AI API key in Settings. Check the key at aistudio.google.com, under API keys, then save it again."
    );
  }
  if (status === 404 || code === "not_found") {
    return fail(
      "invalid",
      options.managed
        ? `The model “${model}” isn't available right now. Choose another model in Settings.`
        : `Google doesn't offer the model “${model}” to this key. Choose another model in Settings.`
    );
  }
  if (status === 429 || error.status === "RESOURCE_EXHAUSTED") {
    return fail(
      "rate",
      options.managed
        ? "The assistant has had too many requests in a short time. Wait a minute, then try again."
        : "Google is limiting requests on this key for now. Wait a minute, then try again; a key on the free tier has low limits."
    );
  }
  if (status >= 500 || code === "gateway_timeout" || error.status === "UNAVAILABLE" || error.status === "DEADLINE_EXCEEDED") {
    return fail("unavailable", "Google's service had a problem. Try again in a minute.");
  }
  return fail("invalid", "Google couldn't take that request, so nothing was changed for it. Try again; if it keeps happening, start a new conversation.");
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => "");

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { error: { message: text.slice(0, 300) } };
  }
}

// ─────────────────────────────────────────────────────────────── the stream

interface Usage {
  total_input_tokens?: number;
  total_output_tokens?: number;
  total_thought_tokens?: number;
  total_cached_tokens?: number;
}

const number = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);

/** Server-sent events as parsed `data:` payloads, in order. */
async function* events(response: Response): AsyncGenerator<JsonObject> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const drain = function* (final: boolean): Generator<JsonObject> {
    for (;;) {
      const end = buffer.search(/\r?\n\r?\n/);

      if (end === -1 && !(final && buffer.trim())) return;
      const block = end === -1 ? buffer : buffer.slice(0, end);

      buffer = end === -1 ? "" : buffer.slice(end).replace(/^\r?\n\r?\n/, "");
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");

      if (!data || data === "[DONE]") continue;
      try {
        const parsed = JSON.parse(data) as unknown;

        if (parsed && typeof parsed === "object") yield parsed as JsonObject;
      } catch {
        // A line that isn't JSON (a comment, a keep-alive) says nothing.
      }
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      yield* drain(false);
    }
    buffer += decoder.decode();
    yield* drain(true);
  } finally {
    reader.releaseLock();
  }
}

const INTERRUPTED = "The reply from Google stopped part-way. Try again.";

/** Sends one request and reads its stream into a reply. */
export async function reply(request: AssistantRequest, ctx: ProviderCallContext, baseUrl?: BaseUrlOption, managed?: boolean | (() => boolean)): Promise<AssistantReply> {
  const url = interactionsUrl(baseUrl);
  const isManaged = typeof managed === "function" ? managed() : Boolean(managed);
  let response: Response;

  try {
    response = await ctx.fetch(url, {
      method: "POST",
      headers: { "x-goog-api-key": ctx.key ?? "", "api-revision": API_REVISION, "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify(requestBody(request)),
      // Never send x-goog-api-key across an HTTP redirect.
      redirect: "error",
      ...(ctx.signal ? { signal: ctx.signal } : {}),
    });
  } catch (error) {
    if (ctx.signal?.aborted) throw error;
    throw new ProviderError("unavailable", "Couldn't reach Google. Check the internet connection, then try again.", error instanceof Error ? error.name : "");
  }
  if (!response.ok) throw classify(response.status, await readJson(response), request.model, ctx.key, { managed: isManaged });

  const steps = new Map<number, ModelStep | null>();
  /** A function call's arguments arrive as pieces of one JSON text. */
  const pending = new Map<number, string>();
  let status: string | null = null;
  let usage: Usage = {};
  let wroteText = false;

  try {
    for await (const event of events(response)) {
      const index = typeof event.index === "number" ? event.index : -1;

      switch (event.event_type) {
        case "step.start": {
          const step = (event.step ?? {}) as { type?: string; id?: string; name?: string; arguments?: unknown; signature?: string };

          if (step.type === "thought") steps.set(index, { type: "thought", ...(typeof step.signature === "string" ? { signature: step.signature } : {}) });
          else if (step.type === "model_output") steps.set(index, { type: "model_output", content: [{ type: "text", text: "" }] });
          else if (step.type === "function_call" && typeof step.id === "string" && typeof step.name === "string") {
            steps.set(index, { type: "function_call", id: step.id, name: step.name, arguments: step.arguments && typeof step.arguments === "object" ? (step.arguments as JsonObject) : {} });
            pending.set(index, "");
          } else steps.set(index, null);
          break;
        }
        case "step.delta": {
          const step = steps.get(index);
          const delta = (event.delta ?? {}) as { type?: string; text?: unknown; arguments?: unknown; signature?: unknown };

          if (!step) break;
          if (delta.type === "text" && step.type === "model_output" && typeof delta.text === "string" && delta.text) {
            // A second passage of text in one reply starts a new paragraph for the person watching.
            if (step.content[0]!.text === "" && wroteText) request.onText("\n\n");
            step.content[0]!.text += delta.text;
            wroteText = true;
            request.onText(delta.text);
          } else if (delta.type === "arguments_delta" && step.type === "function_call" && typeof delta.arguments === "string") {
            pending.set(index, (pending.get(index) ?? "") + delta.arguments);
          } else if (delta.type === "thought_signature" && step.type === "thought" && typeof delta.signature === "string") {
            step.signature = delta.signature;
          }
          break;
        }
        case "step.stop": {
          const step = steps.get(index);
          const text = pending.get(index);

          if (step?.type === "function_call" && text) {
            let parsed: unknown;

            try {
              parsed = JSON.parse(text);
            } catch {
              throw new ProviderError("unavailable", INTERRUPTED, `arguments of ${step.name} didn't parse`);
            }
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new ProviderError("unavailable", INTERRUPTED, `arguments of ${step.name} weren't an object`);
            step.arguments = parsed as JsonObject;
          }
          pending.delete(index);
          break;
        }
        case "interaction.completed": {
          const interaction = (event.interaction ?? {}) as { status?: string; usage?: Usage };

          status = interaction.status ?? null;
          usage = interaction.usage ?? {};
          break;
        }
        case "error":
          throw classify(0, event, request.model, ctx.key, { managed: isManaged });
        default:
          // Events this file doesn't know are skipped, as the API asks of its clients.
          break;
      }
    }
  } catch (error) {
    if (error instanceof ProviderError || ctx.signal?.aborted) throw error;
    throw new ProviderError("unavailable", INTERRUPTED, error instanceof Error ? error.name : "");
  }
  // A call still open when the stream ended was cut off: its arguments are not to be trusted.
  if (status === null || pending.size > 0) throw new ProviderError("unavailable", INTERRUPTED, `stream ended early (status=${String(status)})`);
  if (status !== "completed" && status !== "requires_action" && status !== "incomplete") {
    throw new ProviderError("unavailable", "Google's service didn't finish the reply. Try again in a minute.", `status=${status}`);
  }

  const ordered = [...steps.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, step]) => step)
    .filter((step): step is ModelStep => step !== null && !(step.type === "model_output" && step.content[0]!.text === ""));
  const ids: Record<string, string> = {};
  const parts: AssistantReply["parts"] = [];

  ordered.forEach((step, at) => {
    if (step.type === "model_output") parts.push({ type: "text", text: step.content[0]!.text });
    else if (step.type === "function_call") {
      // Google's ids are already in the form the engine takes; one that isn't gets an id of the engine's kind, remembered here.
      const id = SAFE_ID.test(step.id) ? step.id : `call_${at}_${Math.abs(hash(step.id)).toString(36)}`;

      if (id !== step.id) ids[id] = step.id;
      parts.push({ type: "tool_call", id, name: step.name, input: step.arguments });
    }
  });
  const cached = number(usage.total_cached_tokens);
  const state: ReplyState = { v: 1, steps: ordered, ...(Object.keys(ids).length ? { ids } : {}) };

  return {
    parts,
    stop: status === "incomplete" ? "max_tokens" : "end",
    usage: {
      // Google counts cached tokens inside the input, and thinking apart from the output; both are billed.
      inputTokens: Math.max(0, number(usage.total_input_tokens) - cached),
      outputTokens: number(usage.total_output_tokens) + number(usage.total_thought_tokens),
      ...(cached ? { cachedInputTokens: cached } : {}),
    },
    state: state as unknown as NonNullable<AssistantReply["state"]>,
  };
}

function hash(text: string): number {
  let value = 0;

  for (let i = 0; i < text.length; i += 1) value = (value * 31 + text.charCodeAt(i)) | 0;
  return value;
}
