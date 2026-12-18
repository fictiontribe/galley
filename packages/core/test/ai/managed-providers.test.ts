/**
 * Opt-in assistant providers in managed AI mode:
 * allowlist gating via GALLEY_AI_MANAGED_PROVIDERS, strict env-only key resolution,
 * write rejection on managed secrets, and runtime dispatch.
 */
import { describe, expect, it } from "vitest";
import {
  createAgentRuntime,
  createFileSecretStore,
  createImageService,
  createSettingsService,
  createSiteSettingsStore,
} from "../../src/ai/index";
import { managedKeyConfigured, readManagedKey, type AssistantProviderHandle } from "../../src/ai/providers";
import {
  builtinPlugin,
  createPluginRegistry,
  createPluginSettingsStore,
  definePlugin,
  PLUGIN_API_VERSION,
  type PluginRegistry,
} from "../../src/plugins/index";
import { DEPLOYMENT_KEY_REFUSED } from "../../src/ai/credits";
import type { GalleyError } from "../../src/errors";
import { say } from "../../src/messages/said";
import type { ChatMessage, ServerEvent } from "../../src/types";
import { createFakeSite } from "./helpers/fake-site";
import { cleanEnv, recordingBus, registryOf, tempDir } from "./helpers/env";
import { scriptedFetch, stream, testClient } from "./helpers/scripted-fetch";

const ENV_ANTHROPIC_KEY = "sk-ant-api03-env-managed-anthropic-key-00000001";
const ENV_GOOGLE_KEY = "AIzaSyEnvManagedGoogleKey0000000000000001";
const STORED_GOOGLE_KEY = "AIzaSyStoredUserGoogleKey0000000000000002";
const SITE_GOOGLE_KEY = "AIzaSySiteUserGoogleKey000000000000000003";
const ENV_QUILL_KEY = "quill-env-managed-key-00000001";
const STORED_QUILL_KEY = "quill-stored-user-key-00000002";
const CLOUDFLARE_KEY = "cf-token-0123456789abcdefghijklmnopqrstuvwxyz";

const ENV_OPENROUTER_KEY = "sk-or-v1-env-managed-gateway-token-0001";

/** A built-in plugin whose key has OpenRouter's shared name, as the first-party OpenRouter plugin's does. */
function stubOpenRouterPlugin() {
  return definePlugin({
    name: "@galley/plugin-openrouter-stub",
    displayName: "OpenRouter",
    apiVersion: PLUGIN_API_VERSION,
    settings: [{ key: "apiKey", label: "OpenRouter API key", secret: true, required: true, secretName: "openrouter", env: ["OPENROUTER_API_KEY"] }],
  });
}

interface RecordedCall {
  provider: string;
  model: string;
  key: string | null;
}

function stubGeminiPlugin(calls: RecordedCall[]) {
  return definePlugin({
    name: "@galley/plugin-gemini-stub",
    displayName: "Gemini",
    apiVersion: PLUGIN_API_VERSION,
    settings: [
      {
        key: "apiKey",
        label: "Google AI API key",
        secret: true,
        required: true,
        secretName: "google",
        env: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
      },
    ],
    assistantProviders: [
      {
        id: "gemini",
        label: "Gemini",
        keySetting: "apiKey",
        defaultModel: "gemini-4-hydrogen",
        models: () => [
          { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", blurb: "Balanced model.", inputPrice: 2, outputPrice: 12 },
          { id: "gemini-4-neon", label: "Gemini 4 Neon", blurb: "Reasoning model.", inputPrice: 4, outputPrice: 20 },
        ],
        async reply(request, ctx) {
          calls.push({ provider: "gemini", model: request.model, key: ctx.key });
          request.onText("Reply from Gemini.");
          return {
            parts: [{ type: "text", text: "Reply from Gemini." }],
            stop: "end",
            usage: { inputTokens: 120, outputTokens: 25 },
          };
        },
      },
    ],
  });
}

function stubQuillPlugin(calls: RecordedCall[]) {
  return definePlugin({
    name: "galley-plugin-quill",
    displayName: "Quill",
    apiVersion: PLUGIN_API_VERSION,
    settings: [
      {
        key: "apiKey",
        label: "Quill API key",
        secret: true,
        required: true,
        env: ["QUILL_API_KEY"],
      },
    ],
    assistantProviders: [
      {
        id: "quill",
        label: "Quill",
        keySetting: "apiKey",
        defaultModel: "quill-large",
        models: () => [{ id: "quill-large", label: "Quill Large", blurb: "Custom provider model.", inputPrice: 1, outputPrice: 4 }],
        async reply(request, ctx) {
          calls.push({ provider: "quill", model: request.model, key: ctx.key });
          request.onText("Reply from Quill.");
          return {
            parts: [{ type: "text", text: "Reply from Quill." }],
            stop: "end",
            usage: { inputTokens: 80, outputTokens: 15 },
          };
        },
      },
    ],
  });
}

async function setupManaged(extraEnv: Record<string, string> = {}) {
  const home = tempDir("managed-providers-");
  const env = cleanEnv({
    GALLEY_AI_MANAGED: "1",
    ANTHROPIC_API_KEY: ENV_ANTHROPIC_KEY,
    ...extraEnv,
  });
  const secrets = createFileSecretStore(home);
  const siteSettings = createSiteSettingsStore(home);
  const calls: RecordedCall[] = [];
  let registry: PluginRegistry | null = null;
  const settings = createSettingsService({
    home,
    env,
    secretStore: secrets,
    assistantProviders: () => registry?.assistantProviders() ?? [],
  });
  const pluginSettings = createPluginSettingsStore({
    home,
    env,
    secrets,
    setBuiltinSecret: (name, value) => settings.setSecret(name, value),
  });
  const plugins = createPluginRegistry({ home, settings: pluginSettings });

  registry = plugins;
  plugins.register(builtinPlugin, { source: "builtin", required: true });
  plugins.register(stubGeminiPlugin(calls), { source: "builtin" });
  plugins.register(stubQuillPlugin(calls), { source: "user" });
  plugins.register(stubOpenRouterPlugin(), { source: "builtin" });
  await plugins.start();

  const site = createFakeSite({ id: "site-managed-1" });
  const anthropic = scriptedFetch([
    stream({ content: [{ type: "text", text: "Reply from Anthropic." }], stop_reason: "end_turn" }),
  ]);
  const bus = recordingBus();
  const runtime = createAgentRuntime({
    home,
    registry: registryOf(site),
    settings,
    images: createImageService({ home, settings }),
    events: bus,
    client: testClient(anthropic.fetch),
    maxTokens: 8_000,
    env,
    assistantProviders: () => plugins.assistantProviders(),
    logger: () => undefined,
  });

  async function runTurn(threadId: string, text: string): Promise<ChatMessage> {
    const before = bus.events.length;
    const started = await runtime.send(site.id, threadId, { text });

    await bus.waitFor((event) => event.type === "chat.done" && event.turnId === started.turnId && bus.events.indexOf(event) >= before);
    const replies = bus.events
      .filter((event): event is Extract<ServerEvent, { type: "chat.message" }> => event.type === "chat.message")
      .map((event) => event.message);

    return replies.filter((message) => message.role === "assistant" && !message.pending).pop() as ChatMessage;
  }

  return { home, env, secrets, siteSettings, settings, plugins, site, calls, anthropic, runtime, runTurn };
}

describe("managed AI mode opt-in assistant providers", () => {
  it("offers only Anthropic when GALLEY_AI_MANAGED=1 and GALLEY_AI_MANAGED_PROVIDERS is unset", async () => {
    const h = await setupManaged();
    const { ai } = await h.settings.get();

    expect(ai.provider).toBe("anthropic");
    expect(ai.providers.map((provider) => provider.id)).toEqual(["anthropic"]);
    await expect(h.settings.update({ ai: { provider: "gemini" } })).rejects.toMatchObject({
      code: "invalid",
      message: "That assistant service isn't available.",
    });
    await expect(h.settings.update({ ai: { provider: "quill" } })).rejects.toMatchObject({
      code: "invalid",
      message: "That assistant service isn't available.",
    });
  });

  it("offers Anthropic plus allowlisted providers and excludes non-allowlisted plugins", async () => {
    const h = await setupManaged({
      GALLEY_AI_MANAGED_PROVIDERS: " Gemini ",
      GEMINI_API_KEY: ENV_GOOGLE_KEY,
    });
    const { ai } = await h.settings.get();

    expect(ai.providers.map((provider) => [provider.id, provider.configured])).toEqual([
      ["anthropic", true],
      ["gemini", true],
    ]);
    await expect(h.settings.update({ ai: { provider: "quill" } })).rejects.toMatchObject({
      code: "invalid",
      message: "That assistant service isn't available.",
    });
  });

  it("ignores stored shared, per-site, and plugin secrets and blocks saving managed AI keys", async () => {
    const h = await setupManaged({
      GALLEY_AI_MANAGED_PROVIDERS: "gemini,quill",
    });

    // Pre-seed user secrets directly in storage as if saved before managed mode was turned on.
    await h.secrets.set("google", STORED_GOOGLE_KEY);
    await h.secrets.set("plugin:galley-plugin-quill:apiKey", STORED_QUILL_KEY);
    await h.siteSettings.secretsFor(h.site.id).set("google", SITE_GOOGLE_KEY);

    expect(await h.settings.readSecret("google")).toBeNull();
    expect(await h.settings.readSecret("google", { siteId: h.site.id })).toBeNull();

    const current = await h.settings.get({ siteId: h.site.id });

    expect(current.secrets.find((secret) => secret.name === "google")).toEqual({
      name: "google",
      configured: false,
      source: null,
    });
    expect(current.ai.providers.map((provider) => [provider.id, provider.configured])).toEqual([
      ["anthropic", true],
      ["gemini", false],
      ["quill", false],
    ]);

    const geminiInfo = await h.plugins.info("@galley/plugin-gemini-stub");
    const quillInfo = await h.plugins.info("galley-plugin-quill");

    expect(geminiInfo?.settings[0]).toMatchObject({ key: "apiKey", configured: false, source: null });
    expect(quillInfo?.settings[0]).toMatchObject({ key: "apiKey", configured: false, source: null });

    await expect(h.settings.update({ ai: { provider: "gemini" } })).rejects.toMatchObject({
      code: "invalid",
      message: "Gemini isn't set up on this server yet.",
    });
    await expect(h.settings.update({ ai: { provider: "quill" } })).rejects.toMatchObject({
      code: "invalid",
      message: "Quill isn't set up on this server yet.",
    });

    const managedMessage = "This key comes with your Galley AI credits, so it can't be changed here.";

    await expect(h.settings.setSecret("google", STORED_GOOGLE_KEY)).rejects.toMatchObject({
      code: "invalid",
      message: managedMessage,
    });
    await expect(h.settings.setSecret("anthropic", null)).rejects.toMatchObject({
      code: "invalid",
      message: managedMessage,
    });
    if (!h.settings.setSiteSecret) throw new Error("expected setSiteSecret");
    await expect(h.settings.setSiteSecret(h.site.id, "google", SITE_GOOGLE_KEY)).rejects.toMatchObject({
      code: "invalid",
      message: managedMessage,
    });
    await expect(h.plugins.saveSettings("@galley/plugin-gemini-stub", { apiKey: STORED_GOOGLE_KEY })).rejects.toMatchObject({
      code: "invalid",
      message: managedMessage,
    });
    await expect(h.plugins.saveSettings("galley-plugin-quill", { apiKey: STORED_QUILL_KEY })).rejects.toMatchObject({
      code: "invalid",
      message: managedMessage,
    });
    // Said in the person's language, not left in English.
    await expect(h.settings.setSecret("google", STORED_GOOGLE_KEY)).rejects.toSatisfy((error: GalleyError) => error.says(say(DEPLOYMENT_KEY_REFUSED)));
    await expect(h.plugins.saveSettings("galley-plugin-quill", { apiKey: STORED_QUILL_KEY })).rejects.toSatisfy((error: GalleyError) =>
      error.says(say(DEPLOYMENT_KEY_REFUSED))
    );

    // Non-AI deployment keys (such as hosting tokens) remain editable in managed AI mode.
    const saved = await h.settings.setSecret("cloudflare", CLOUDFLARE_KEY);

    expect(saved).toMatchObject({ name: "cloudflare", configured: true, source: "stored" });
  });

  it("never sends a key the deployment supplies, not even its last four characters, and says which services come with the credits", async () => {
    const h = await setupManaged({
      GALLEY_AI_MANAGED_PROVIDERS: "quill",
      GOOGLE_API_KEY: ENV_GOOGLE_KEY,
      QUILL_API_KEY: ENV_QUILL_KEY,
      OPENROUTER_API_KEY: ENV_OPENROUTER_KEY,
    });
    const current = await h.settings.get({ siteId: h.site.id });

    expect(current.secrets.find((secret) => secret.name === "google")).toEqual({ name: "google", configured: true, source: "env" });
    expect(current.secrets.find((secret) => secret.name === "anthropic")).toEqual({ name: "anthropic", configured: true, source: "env" });

    if (!h.settings.siteConnections) throw new Error("expected siteConnections");
    const google = (await h.settings.siteConnections(h.site.id)).secrets.find((secret) => secret.name === "google");

    expect(google).toEqual({ name: "google", inUse: "env", site: { configured: false }, shared: { configured: true, source: "env" } });

    // Gemini isn't in GALLEY_AI_MANAGED_PROVIDERS: its key is the deployment's, but the service doesn't come with the credits.
    const gemini = (await h.plugins.info("@galley/plugin-gemini-stub"))?.settings[0];
    const quill = (await h.plugins.info("galley-plugin-quill"))?.settings[0];

    expect(gemini).toMatchObject({ key: "apiKey", configured: true, source: "env", managed: "not-offered" });
    expect(gemini).not.toHaveProperty("hint");
    expect(quill).toMatchObject({ key: "apiKey", configured: true, source: "env", managed: "included" });
    expect(quill).not.toHaveProperty("hint");
    expect(JSON.stringify(current)).not.toContain(ENV_GOOGLE_KEY.slice(-4));

    // OpenRouter's key is the deployment's gateway token: included, never shown, and not replaceable.
    const openrouter = (await h.plugins.info("@galley/plugin-openrouter-stub"))?.settings[0];

    expect(openrouter).toMatchObject({ key: "apiKey", configured: true, source: "env", managed: "included" });
    expect(openrouter).not.toHaveProperty("hint");
    await expect(h.plugins.saveSettings("@galley/plugin-openrouter-stub", { apiKey: "sk-or-v1-user-own-key-000000000002" })).rejects.toSatisfy(
      (error: GalleyError) => error.says(say(DEPLOYMENT_KEY_REFUSED))
    );

    const allowlisted = await setupManaged({ GALLEY_AI_MANAGED_PROVIDERS: "gemini", GOOGLE_API_KEY: ENV_GOOGLE_KEY });

    expect((await allowlisted.plugins.info("@galley/plugin-gemini-stub"))?.settings[0]).toMatchObject({ managed: "included" });
  });

  it("leaves an installed plugin's key its box when its service isn't offered", async () => {
    const h = await setupManaged({ GALLEY_AI_MANAGED_PROVIDERS: "gemini", QUILL_API_KEY: ENV_QUILL_KEY });
    const quill = (await h.plugins.info("galley-plugin-quill"))?.settings[0];

    // Not the deployment's key: the plugin may use it for more than the assistant, so nothing hides or refuses it.
    expect(quill).toMatchObject({ key: "apiKey", configured: true, source: "env" });
    expect(quill).not.toHaveProperty("managed");
    // It still came from the deployment's environment, so its last four characters stay on the server.
    expect(quill).not.toHaveProperty("hint");
  });

  it("never sends the managed live search data key's last four characters", async () => {
    const token = "managed-search-bearer-token-0001";
    const home = tempDir("managed-search-");
    const env = cleanEnv({ GALLEY_SEARCH_DATA_MANAGED: "1", GALLEY_SEARCH_DATA_KEY: token });
    const settings = createSettingsService({ home, env, secretStore: createFileSecretStore(home) });

    expect((await settings.get()).secrets.find((secret) => secret.name === "search_data")).toEqual({ name: "search_data", configured: true, source: "env" });
    if (!settings.siteConnections) throw new Error("expected siteConnections");
    const site = createFakeSite({ id: "site-managed-search" });
    const search = (await settings.siteConnections(site.id)).secrets.find((secret) => secret.name === "search_data");

    expect(search).toEqual({ name: "search_data", inUse: "env", site: { configured: false }, shared: { configured: true, source: "env" } });

    const byok = createSettingsService({ home, env: cleanEnv({ GALLEY_SEARCH_DATA_KEY: token }), secretStore: createFileSecretStore(home) });

    expect((await byok.get()).secrets.find((secret) => secret.name === "search_data")).toMatchObject({ hint: token.slice(-4) });
  });

  it("keeps the last four characters of keys outside managed AI mode", async () => {
    const home = tempDir("unmanaged-hints-");
    const env = cleanEnv({ GOOGLE_API_KEY: ENV_GOOGLE_KEY });
    const secrets = createFileSecretStore(home);
    const settings = createSettingsService({ home, env, secretStore: secrets });
    const plugins = createPluginRegistry({ home, settings: createPluginSettingsStore({ home, env, secrets }) });

    plugins.register(stubGeminiPlugin([]), { source: "builtin" });
    await plugins.start();

    expect((await settings.get()).secrets.find((secret) => secret.name === "google")).toMatchObject({ hint: ENV_GOOGLE_KEY.slice(-4) });
    const gemini = (await plugins.info("@galley/plugin-gemini-stub"))?.settings[0];

    expect(gemini).toMatchObject({ hint: ENV_GOOGLE_KEY.slice(-4) });
    expect(gemini).not.toHaveProperty("managed");
  });

  it("dispatches allowlisted builtin-secret and plugin-secret providers using strictly env keys", async () => {
    const h = await setupManaged({
      GALLEY_AI_MANAGED_PROVIDERS: "gemini,quill",
      GOOGLE_API_KEY: ENV_GOOGLE_KEY,
      QUILL_API_KEY: ENV_QUILL_KEY,
    });

    // Pre-seed conflicting stored and per-site keys to verify env strictly wins and stored keys are never used.
    await h.secrets.set("google", STORED_GOOGLE_KEY);
    await h.secrets.set("plugin:galley-plugin-quill:apiKey", STORED_QUILL_KEY);
    await h.siteSettings.secretsFor(h.site.id).set("google", SITE_GOOGLE_KEY);

    expect(await h.settings.readSecret("google", { siteId: h.site.id })).toBe(ENV_GOOGLE_KEY);

    const thread = await h.runtime.createThread(h.site.id);

    const switchedGemini = await h.settings.update({ ai: { provider: "gemini", model: "gemini-4-neon" } });

    expect(switchedGemini.ai).toMatchObject({ provider: "gemini", model: "gemini-4-neon" });
    const geminiReply = await h.runTurn(thread.id, "Check the home page.");

    expect(geminiReply.error).toBeUndefined();
    expect(geminiReply.text).toBe("Reply from Gemini.");
    expect(h.calls[0]).toEqual({ provider: "gemini", model: "gemini-4-neon", key: ENV_GOOGLE_KEY });

    const switchedQuill = await h.settings.update({ ai: { provider: "quill" } });

    expect(switchedQuill.ai).toMatchObject({ provider: "quill", model: "quill-large" });
    const quillReply = await h.runTurn(thread.id, "Check the about page.");

    expect(quillReply.error).toBeUndefined();
    expect(quillReply.text).toBe("Reply from Quill.");
    expect(h.calls[1]).toEqual({ provider: "quill", model: "quill-large", key: ENV_QUILL_KEY });
    expect(h.anthropic.requests).toHaveLength(0);

    // Removing the allowlist dynamically falls back to Anthropic cleanly.
    delete h.env.GALLEY_AI_MANAGED_PROVIDERS;
    expect((await h.settings.get()).ai.provider).toBe("anthropic");
    const backToAnthropic = await h.runTurn(thread.id, "Back to default.");

    expect(backToAnthropic.text).toBe("Reply from Anthropic.");
    expect(h.anthropic.requests).toHaveLength(1);
  });

  it("fails closed in readManagedKey when a plugin ProviderKey lacks readEnv", async () => {
    const handle: Pick<AssistantProviderHandle, "key"> = {
      key: {
        kind: "plugin",
        label: "Legacy Plugin Key",
        configured: async () => true,
        read: async () => "stored-key-that-must-not-be-read",
      },
    };

    expect(await readManagedKey(handle, {})).toBeNull();
    expect(await managedKeyConfigured(handle, {})).toBe(false);
    expect(await readManagedKey({ key: null }, {})).toBeNull();
    expect(await managedKeyConfigured({ key: null }, {})).toBe(true);
  });
});
