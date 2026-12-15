/**
 * The services the assistant can run on, as one shape. Anthropic is the
 * built-in one and keeps its own request path (loop.ts); every other comes
 * from a plugin's `assistantProviders` and runs through provider-loop.ts.
 * The plugin registry builds these handles; without a registry (tests,
 * embedding) there are none and the assistant is exactly as it was.
 */
import type { AssistantModelInfo, AssistantReply, AssistantRequest } from "../plugins/types";
import type { ProviderKey } from "./images/providers";

/** The built-in provider's id. A plugin can't take it (plugins/validate.ts). */
export const BUILTIN_ASSISTANT_PROVIDER = "anthropic";
export const BUILTIN_ASSISTANT_LABEL = "Anthropic";

export interface AssistantProviderHandle {
  id: string;
  label: string;
  /** The plugin that registered it. */
  plugin: string;
  key: ProviderKey;
  defaultModel: string;
  /** Models to offer; may fetch, and never throws (an empty list instead). */
  models(): Promise<AssistantModelInfo[]>;
  reply(request: AssistantRequest, key: string | null, signal: AbortSignal): Promise<AssistantReply>;
}

export type AssistantProviderSource = () => readonly AssistantProviderHandle[];
