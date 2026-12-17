/**
 * The services the assistant can run on, as one shape. Anthropic is the
 * built-in one and keeps its own request path (loop.ts); every other comes
 * from a plugin's `assistantProviders` and runs through provider-loop.ts.
 * The plugin registry builds these handles; without a registry (tests,
 * embedding) there are none and the assistant is exactly as it was.
 */
import type { AssistantModelInfo, AssistantReply, AssistantRequest } from "../plugins/types";
import { rememberSecret } from "./errors";
import type { ProviderKey } from "./images/providers";
import { envSecret } from "./secrets";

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

/**
 * Reads a provider's key strictly from the deployment environment for managed AI mode.
 * Fails closed to null when a plugin key lacks an env-only reader rather than falling back to stored secrets.
 */
export async function readManagedKey(handle: { key: ProviderKey }, env: NodeJS.ProcessEnv): Promise<string | null> {
  if (!handle.key) return null;
  switch (handle.key.kind) {
    case "builtin": {
      const value = envSecret(env, handle.key.secret);

      if (value) rememberSecret(value);
      return value;
    }
    case "plugin": {
      const raw = handle.key.readEnv ? await handle.key.readEnv().catch(() => null) : null;
      const value = raw || null;

      if (value) rememberSecret(value);
      return value;
    }
    default: {
      const _exhaustive: never = handle.key;

      return _exhaustive;
    }
  }
}

export async function managedKeyConfigured(handle: { key: ProviderKey }, env: NodeJS.ProcessEnv): Promise<boolean> {
  if (!handle.key) return true;
  return (await readManagedKey(handle, env)) !== null;
}
