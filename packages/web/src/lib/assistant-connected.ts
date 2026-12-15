import type { Settings } from "@galley/core/types";

/**
 * Whether the assistant has a key to run on: the Anthropic key, or the key of
 * the service chosen in its place (Settings › Assistant › Service).
 */
export function assistantConnected(settings: Pick<Settings, "ai" | "secrets">): boolean {
  if (settings.secrets.some((secret) => secret.name === "anthropic" && secret.configured)) return true;
  return settings.ai.providers.some((provider) => provider.id === settings.ai.provider && provider.configured);
}
