// #region assistant-provider
import { ProviderError } from "@galleycms/plugin-kit";

// An assistant provider for a made-up service, "Quill". Selectable in Settings beside the built-in one.
export default {
  name: "galley-plugin-quill",
  apiVersion: 1,
  settings: [{ key: "apiKey", label: "Quill API key", secret: true, required: true, env: ["QUILL_API_KEY"] }],
  assistantProviders: [
    {
      id: "quill",
      label: "Quill",
      keySetting: "apiKey",
      defaultModel: "quill-large",
      models: () => [{ id: "quill-large", label: "Quill Large", blurb: "The careful one, for whole pages.", inputPrice: 2, outputPrice: 8, contextWindow: 400_000 }],
      async reply(request, ctx) {
        let response;

        try {
          response = await ctx.fetch("https://api.quill.example/v1/chat", {
            method: "POST",
            headers: { authorization: `Bearer ${ctx.key}`, "content-type": "application/json" },
            body: JSON.stringify({
              model: request.model,
              instructions: request.system,
              effort: request.effort,
              max_output: request.maxOutputTokens,
              tools: request.tools.map((tool) => ({ name: tool.name, description: tool.description, schema: tool.inputSchema })),
              // `state` is what this provider returned with an earlier reply: the service wants it back as it was.
              turns: request.messages.map((message) => ({ from: message.role, parts: message.parts, memo: message.state ?? null })),
            }),
            signal: ctx.signal,
          });
        } catch {
          throw new ProviderError("unavailable", "Couldn't reach Quill. Check the internet connection, then try again.");
        }
        // Classify by status (and the service's error codes), never by the wording of its message.
        if (response.status === 401) throw new ProviderError("auth", "Quill didn't accept the API key in Settings.", "status=401");
        if (response.status === 402) throw new ProviderError("quota", "The Quill account is out of credit.", "status=402");
        if (response.status === 429) throw new ProviderError("rate", "Quill is limiting requests. Wait a minute, then try again.", "status=429");
        if (!response.ok) throw new ProviderError("unavailable", "Quill had a problem. Try again in a minute.", `status=${response.status}`);
        const body = await response.json();
        const parts = [];

        for (const item of body.output) {
          if (item.kind === "text") {
            // A real service streams: call onText with each piece as it arrives, so the person watches the reply being written.
            request.onText(item.text);
            parts.push({ type: "text", text: item.text });
          } else if (item.kind === "call") {
            parts.push({ type: "tool_call", id: item.id, name: item.tool, input: item.arguments });
          }
        }
        return {
          parts,
          stop: body.finish === "length" ? "max_tokens" : body.finish === "declined" ? "refused" : "end",
          usage: { inputTokens: body.usage.input, outputTokens: body.usage.output, cachedInputTokens: body.usage.cached },
          ...(body.memo ? { state: body.memo } : {}),
        };
      },
    },
  ],
};
// #endregion assistant-provider
