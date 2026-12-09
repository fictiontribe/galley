import { describe, expect, it } from "vitest";
import type { ModelListPrice } from "@galley/core/types";
import { costLine, defaultDuration, imageModelFacts, listPriceInDollars, modelFacts, modelOptionLabel } from "@/features/media/video/cost";

const at = (low: number, high: number, per: ModelListPrice["per"]): ModelListPrice => ({ low, high, per });

describe("video prices", () => {
  it("says a model's list price in dollars, as the providers' lines read", () => {
    expect(listPriceInDollars(at(0.03, 0.08, "second"))).toBe("$0.03–$0.08 per second");
    expect(listPriceInDollars(at(0.084, 0.084, "second"))).toBe("$0.084 per second");
    expect(listPriceInDollars(at(0.4, 0.4, "video"))).toBe("$0.40 per video");
    expect(listPriceInDollars(at(40, 40, "million-output-tokens"))).toBe("$40 per million output tokens");
    expect(listPriceInDollars(at(0.04, 0.04, "request"))).toBe("$0.04 per request");
  });

  it("says the cost before starting, and who charges it", () => {
    expect(costLine({ id: "k", label: "Kling", listPrice: at(0.08, 0.08, "second") }, 5, "OpenRouter")).toBe("About $0.40 for 5 seconds — charged by OpenRouter");
    expect(costLine({ id: "v", label: "Veo", listPrice: at(0.03, 0.08, "second"), resolutions: ["720p", "1080p"] }, 6, "OpenRouter")).toBe("About $0.18–$0.48 for 6 seconds, depending on the resolution — charged by OpenRouter");
    expect(costLine({ id: "v", label: "Veo", listPrice: at(0.4, 0.4, "video") }, undefined, "Lumen")).toBe("About $0.40 for this video — charged by Lumen");
    expect(costLine({ id: "s", label: "Seedance", listPrice: at(0.05, 0.05, "second") }, undefined, "OpenRouter")).toBe("About $0.05 a second; this model chooses the length — charged by OpenRouter");
  });

  it("shows a price only in the provider's own words as written, and never reads numbers out of it", () => {
    expect(costLine({ id: "w", label: "Wan", price: "$0.50 (per sku 720p)" }, 5, "OpenRouter")).toBe("OpenRouter lists this model at $0.50 (per sku 720p) — charged by OpenRouter");
    expect(costLine({ id: "w", label: "Wan", price: "$0.08 per second" }, 5, "OpenRouter")).toBe("OpenRouter lists this model at $0.08 per second — charged by OpenRouter");
    expect(modelOptionLabel({ label: "Wan", price: "$0.50 (generate)" })).toBe("Wan — $0.50 (generate)");
    expect(modelOptionLabel({ label: "Wan", price: "$0.50 (generate)" }, 250)).toBe("Wan");
  });

  it("never invents a number", () => {
    expect(costLine({ id: "s", label: "Seedance" }, 5, "OpenRouter")).toBe("OpenRouter doesn’t publish a price for this model. It’s charged to your OpenRouter account when the video is made.");
  });

  it("starts at 5 seconds where the model offers it", () => {
    expect(defaultDuration({ id: "a", label: "A", durations: [4, 6, 8] })).toBe(4);
    expect(defaultDuration({ id: "a", label: "A", durations: [10, 5] })).toBe(5);
    expect(defaultDuration({ id: "a", label: "A" })).toBeUndefined();
  });
});

describe("model facts for the pickers", () => {
  it("names price and capabilities", () => {
    expect(modelFacts({ id: "v", label: "Veo", price: "$0.03–$0.08 per second", durations: [4, 6, 8], resolutions: ["720p", "1080p"], supportsFirstFrame: true, audio: true })).toBe("4, 6, 8 s · 720p / 1080p · can start from a picture · with sound");
    expect(imageModelFacts({ supportsReferences: true, supportsTransparency: true }, { id: "f", label: "FLUX", price: "$0.03 per megapixel", supportsTransparency: false })).toBe("takes reference pictures");
    expect(modelOptionLabel({ label: "FLUX.2 Pro", price: "$0.03 per megapixel", listPrice: at(0.03, 0.03, "megapixel") })).toBe("FLUX.2 Pro — $0.03 per megapixel");
  });
});
