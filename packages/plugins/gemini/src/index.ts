/**
 * @galley/plugin-gemini — the assistant on Google's Gemini models, written
 * against @galleycms/plugin-kit only, exactly the way a third party writes a
 * plugin. It uses the person's own Google AI API key: the same one the app
 * already keeps for making images (the "google" secret, or GEMINI_API_KEY /
 * GOOGLE_API_KEY), so there is one key to add, not two.
 *
 * Nothing changes until the person chooses Gemini in Settings.
 */
import { definePlugin, PLUGIN_API_VERSION, type GalleyPlugin } from "@galleycms/plugin-kit";
import { reply, type BaseUrlOption } from "./interactions";
import { DEFAULT_GEMINI_MODEL, listedModels } from "./models";

export interface GeminiOptions {
  /** API origin or dynamic getter; tests point it at a fake, and an operator's gateway may stand in for Google. */
  baseUrl?: BaseUrlOption;
  /** True when the server runs in managed AI mode so error sentences never tell users to edit API keys in Settings. */
  managed?: boolean | (() => boolean);
}

export const GEMINI_PLUGIN_NAME = "@galley/plugin-gemini";
export const GEMINI_PROVIDER_ID = "gemini";

// #region settings
const settings = [
  {
    key: "apiKey",
    label: "Google AI API key",
    help: "Create one at aistudio.google.com, under API keys. The assistant's use of Gemini is billed to that Google account.",
    secret: true,
    required: true,
    // The app's own Google key: the one name it has everywhere; the environment wins over what is saved.
    secretName: "google",
    env: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  },
];
// #endregion settings

export function createGeminiPlugin(options: GeminiOptions = {}): GalleyPlugin {
  return definePlugin({
    name: GEMINI_PLUGIN_NAME,
    displayName: "Gemini",
    description: "Run the assistant on Google's Gemini models, with your own Google AI API key.",
    version: "0.1.0",
    apiVersion: PLUGIN_API_VERSION,
    settings,
    assistantProviders: [
      {
        id: GEMINI_PROVIDER_ID,
        label: "Gemini",
        keySetting: "apiKey",
        defaultModel: DEFAULT_GEMINI_MODEL,
        models: () => listedModels(),
        reply: (request, ctx) => reply(request, ctx, options.baseUrl, options.managed),
      },
    ],
  });
}

export const geminiPlugin = createGeminiPlugin();
export default geminiPlugin;

export { API_REVISION, GEMINI_API, classify, interactionsUrl, requestBody, stepsFrom } from "./interactions";
export { DEFAULT_GEMINI_MODEL, GEMINI_MODELS, thinkingLevel } from "./models";
