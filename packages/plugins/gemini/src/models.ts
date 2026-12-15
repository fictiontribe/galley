/**
 * The Gemini models the assistant is offered, with list prices and what each
 * accepts. Ids, token limits and thinking levels were read from the live API
 * (`GET /v1beta/models`, and one request per level) on 2026-12-15; prices are
 * the standard paid tier's, per million tokens, from
 * https://ai.google.dev/gemini-api/docs/pricing read the same day. They are
 * used for an estimate in Settings and in usage — never presented as a bill.
 */
import type { AssistantEffort, AssistantModelInfo } from "@galleycms/plugin-kit";

export type ThinkingLevel = "minimal" | "low" | "medium" | "high" | "xhigh";

export interface GeminiModel extends AssistantModelInfo {
  /** The thinking levels the model takes; any other is refused by the API as a bad request. */
  levels: readonly ThinkingLevel[];
  /** The most output tokens one request may ask for. */
  maxOutput: number;
}

const WINDOW = 1_048_576;

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";

export const GEMINI_MODELS: readonly GeminiModel[] = [
  {
    id: "gemini-4-hydrogen",
    label: "Gemini 4 Hydrogen",
    blurb: "The default. The lowest-priced of the Gemini 4 models; a good everyday choice.",
    inputPrice: 1.5,
    outputPrice: 7.5,
    cachedInputPrice: 0.075,
    contextWindow: WINDOW,
    levels: ["low", "medium", "high", "xhigh"],
    maxOutput: 65_536,
  },
  {
    id: "gemini-4-neon",
    label: "Gemini 4 Neon",
    blurb: "The middle Gemini 4 model, at twice Hydrogen's price.",
    inputPrice: 3,
    outputPrice: 15,
    cachedInputPrice: 0.15,
    contextWindow: WINDOW,
    levels: ["low", "medium", "high", "xhigh"],
    maxOutput: 65_536,
  },
  {
    id: "gemini-4-carbon",
    label: "Gemini 4 Carbon",
    blurb: "The highest-priced Gemini 4 model. Its replies are shorter at most, so very large pages may need several steps.",
    inputPrice: 4,
    outputPrice: 20,
    cachedInputPrice: 0.2,
    contextWindow: WINDOW,
    levels: ["low", "medium", "high"],
    maxOutput: 32_768,
  },
  {
    id: "gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    blurb: "A fast earlier model. Fine for small, specific changes.",
    // The price from 1 January 2027; it is half this until then.
    inputPrice: 1.5,
    outputPrice: 7.5,
    cachedInputPrice: 0.15,
    contextWindow: WINDOW,
    levels: ["low", "medium", "high"],
    maxOutput: 65_536,
  },
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash Lite",
    blurb: "The quickest and cheapest. For small text edits; weaker on whole pages.",
    inputPrice: 0.3,
    outputPrice: 2.5,
    cachedInputPrice: 0.03,
    contextWindow: WINDOW,
    levels: ["minimal", "low", "medium", "high"],
    maxOutput: 65_536,
  },
];

/** What is assumed of a model that isn't in the list (a name typed into the settings file): the levels every model takes, the smaller output limit. */
const UNLISTED: Pick<GeminiModel, "levels" | "maxOutput"> = { levels: ["low", "medium", "high"], maxOutput: 32_768 };

export function limitsOf(model: string): Pick<GeminiModel, "levels" | "maxOutput"> {
  return GEMINI_MODELS.find((item) => item.id === model) ?? UNLISTED;
}

/** The effort from Settings as this model's thinking level: the same word where the model takes it, else the nearest one below. */
export function thinkingLevel(effort: AssistantEffort, levels: readonly ThinkingLevel[]): ThinkingLevel {
  const order: ThinkingLevel[] = ["minimal", "low", "medium", "high", "xhigh"];

  for (let at = order.indexOf(effort); at >= 0; at -= 1) if (levels.includes(order[at]!)) return order[at]!;
  return levels[0] ?? "medium";
}

/** The list as Settings shows it: the model fields only. */
export function listedModels(): AssistantModelInfo[] {
  return GEMINI_MODELS.map(({ levels: _levels, maxOutput: _maxOutput, ...info }) => info);
}
