/**
 * A plugin's assistant provider, through the real registry and Settings:
 * listed beside the built-in one, chosen only once its key is there, its
 * models offered, and the built-in one still the default for everyone else.
 */
import { describe, expect, it } from "vitest";
import { createFileSecretStore, createSettingsService } from "../../src/ai/index";
import { builtinPlugin, createPluginRegistry, createPluginSettingsStore, definePlugin, PLUGIN_API_VERSION, validatePlugin, type PluginRegistry } from "../../src/plugins/index";
import { tempDir } from "../site/helpers";

const KEY = "fake-key-0123456789abcdef";
const ANTHROPIC = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789WXYZ";

function quillPlugin(models = [
  { id: "quill-large", label: "Quill Large", blurb: "The careful one, for whole pages.", inputPrice: 2, outputPrice: 8 },
  { id: "quill-small", label: "Quill Small", blurb: "The quick one, for small edits.", inputPrice: 0.2, outputPrice: 0.8 },
]) {
  return definePlugin({
    name: "galley-plugin-quill",
    apiVersion: PLUGIN_API_VERSION,
    settings: [{ key: "apiKey", label: "Quill API key", secret: true, required: true }],
    assistantProviders: [
      {
        id: "quill",
        label: "Quill",
        keySetting: "apiKey",
        defaultModel: "quill-large",
        models: () => models,
        async reply() {
          return { parts: [{ type: "text", text: "Done." }], stop: "end", usage: { inputTokens: 1, outputTokens: 1 } };
        },
      },
    ],
  });
}

async function engine(plugin = quillPlugin(), source: "user" | "site" = "user") {
  const home = tempDir("plugin-assistant-");
  const env = {};
  const secrets = createFileSecretStore(home);
  let registry: PluginRegistry | null = null;
  const settings = createSettingsService({ home, env, secretStore: secrets, assistantProviders: () => registry?.assistantProviders() ?? [] });
  const plugins = createPluginRegistry({ home, settings: createPluginSettingsStore({ home, env, secrets, setBuiltinSecret: (name, value) => settings.setSecret(name, value) }) });

  registry = plugins;
  plugins.register(builtinPlugin, { source: "builtin", required: true });
  plugins.register(plugin, { source });
  await plugins.start();
  return { home, registry: plugins, settings };
}

describe("assistant providers from plugins", () => {
  it("leaves the assistant on the built-in service, with its models, when nothing else is chosen", async () => {
    const { settings } = await engine();
    const { ai } = await settings.get();

    expect(ai.provider).toBe("anthropic");
    expect(ai.model).toBe("claude-opus-5-5");
    expect(ai.models.map((model) => model.id)).toContain("claude-sonnet-5-5");
    expect(ai.providers.map((provider) => [provider.id, provider.label, provider.configured])).toEqual([
      ["anthropic", "Anthropic", false],
      ["quill", "Quill", false],
    ]);
  });

  it("lists only the built-in service when no plugin adds one", async () => {
    const settings = createSettingsService({ home: tempDir("plugin-assistant-none-"), env: {} });
    const { ai } = await settings.get();

    expect(ai.providers.map((provider) => provider.id)).toEqual(["anthropic"]);
    expect(ai.provider).toBe("anthropic");
    await expect(settings.update({ ai: { provider: "quill" } })).rejects.toMatchObject({ code: "invalid", message: "That assistant service isn't available." });
  });

  it("refuses a service before its key is there, then takes it with its default model", async () => {
    const { settings, registry } = await engine();

    await expect(settings.update({ ai: { provider: "quill" } })).rejects.toMatchObject({ code: "invalid", message: "Add the key “Quill API key” first, then choose Quill." });
    expect((await settings.get()).ai.provider).toBe("anthropic");

    await registry.saveSettings("galley-plugin-quill", { apiKey: KEY });
    const { ai } = await settings.update({ ai: { provider: "quill" } });

    expect(ai).toMatchObject({ provider: "quill", model: "quill-large" });
    expect(ai.models.map((model) => model.id)).toEqual(["quill-large", "quill-small"]);
    expect(ai.providers.find((provider) => provider.id === "quill")?.configured).toBe(true);
  });

  it("checks a model against the service it is for, and forgets it when the service changes", async () => {
    const { settings, registry } = await engine();

    await registry.saveSettings("galley-plugin-quill", { apiKey: KEY });
    await expect(settings.update({ ai: { model: "quill-small" } })).rejects.toMatchObject({ code: "invalid" });
    await expect(settings.update({ ai: { provider: "quill", model: "claude-sonnet-5-5" } })).rejects.toMatchObject({ code: "invalid" });
    expect((await settings.update({ ai: { provider: "quill", model: "quill-small" } })).ai).toMatchObject({ provider: "quill", model: "quill-small" });
    await expect(settings.update({ ai: { model: "claude-sonnet-5-5" } })).rejects.toMatchObject({ code: "invalid" });

    const back = await settings.update({ ai: { provider: "anthropic" } });

    expect(back.ai).toMatchObject({ provider: "anthropic", model: "claude-opus-5-5" });
    expect((await settings.update({ ai: { model: "claude-sonnet-5-5" } })).ai.model).toBe("claude-sonnet-5-5");
    expect((await settings.update({ ai: { provider: "quill" } })).ai.model).toBe("quill-large");
  });

  it("goes back to the built-in service when the chosen one's key is taken away", async () => {
    const { settings, registry } = await engine();

    await settings.setSecret("anthropic", ANTHROPIC);
    await settings.update({ ai: { model: "claude-sonnet-5-5" } });
    await registry.saveSettings("galley-plugin-quill", { apiKey: KEY });
    await settings.update({ ai: { provider: "quill" } });
    await registry.saveSettings("galley-plugin-quill", { apiKey: null });

    const { ai } = await settings.get();

    expect(ai.provider).toBe("anthropic");
    // The model saved for the other service isn't one of this one's, so its default is used.
    expect(ai.model).toBe("claude-opus-5-5");
  });

  it("keeps a well-formed model name when the service's list couldn't be read", async () => {
    const { settings, registry } = await engine(quillPlugin([]));

    await registry.saveSettings("galley-plugin-quill", { apiKey: KEY });
    expect((await settings.update({ ai: { provider: "quill", model: "quill/next-1" } })).ai.model).toBe("quill/next-1");
    await expect(settings.update({ ai: { model: "not a model" } })).rejects.toMatchObject({ code: "invalid" });
  });

  it("never takes one from a site's own plugin", async () => {
    const { registry, settings } = await engine(quillPlugin(), "site");

    expect(registry.assistantProviders()).toEqual([]);
    expect((await settings.get()).ai.providers.map((provider) => provider.id)).toEqual(["anthropic"]);
  });

  it("says what a plugin adds, and checks the contribution's shape", async () => {
    const { registry } = await engine();
    const info = (await registry.list()).find((plugin) => plugin.name === "galley-plugin-quill");

    expect(info?.contributes.assistantProviders).toEqual(["Quill"]);
    expect(validatePlugin(quillPlugin()).ok).toBe(true);

    const broken = { ...quillPlugin(), assistantProviders: [{ id: "anthropic", label: "Mine", defaultModel: "m", models: () => [] }] };
    const check = validatePlugin(broken);
    const problems = check.ok ? "" : check.problems.join(" ");

    expect(problems).toMatch(/can't be "anthropic"/);
    expect(problems).toMatch(/reply should be a function/);
  });
});
