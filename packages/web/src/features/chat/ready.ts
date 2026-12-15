import { assistantConnected } from "@/lib/assistant-connected";
import { api } from "@/lib/api";
import { useManagedAi } from "@/lib/credits";
import { useQuery } from "@/lib/query";
import { keys } from "@/lib/sync";

/** Whether the assistant can take a request here: a key is connected and AI isn't switched off. Null until known. */
export function useAssistantReady(): boolean | null {
  const settings = useQuery(keys.settings(), () => api("GET /api/settings"));
  const { disabled } = useManagedAi();
  if (disabled) return false;
  return settings.data ? assistantConnected(settings.data) : null;
}
