import { describe, expect, it } from "vitest";
import type { ModelListPrice } from "@galley/core/types";
import { costLine, defaultDuration, imageModelFacts, listPriceInDollars, modelFacts, modelOptionLabel } from "@/features/media/video/cost";

const at = (low: number, high: number, per: ModelListPrice["per"]): ModelListPrice => ({ low, high, per });

describe("video prices", () => {
  it("says the OpenRouter models' built-in prices as main's plugin wrote them", () => {
    const fallbacks: Array<[ModelListPrice, string]> = [
      [at(0.03, 0.08, "second"), "$0.03–$0.08 per second"],
      [at(0.08, 0.3, "second"), "$0.08–$0.30 per second"],
      [at(0.2, 0.6, "second"), "$0.20–$0.60 per second"],
      [at(0.084, 0.084, "second"), "$0.084 per second"],
      [at(0.035, 0.035, "image"), "$0.035 per image"],
      [at(0.014, 0.014, "megapixel"), "$0.014 per megapixel"],
      [at(0.03, 0.03, "megapixel"), "$0.03 per megapixel"],
      [at(0.03, 0.03, "image"), "$0.03 per image"],
    ];

    expect(fallbacks.map(([price]) => listPriceInDollars(price))).toEqual(fallbacks.map(([, line]) => line));
    expect(modelOptionLabel({ label: "Veo 3.1 Fast", listPrice: at(0.08, 0.3, "second") })).toBe("Veo 3.1 Fast — $0.08–$0.30 per second");
  });

  it("says a live price with cents when it has some, and every digit it has", () => {
    expect(listPriceInDollars(at(0.3, 0.3, "second"))).toBe("$0.30 per second");
    expect(listPriceInDollars(at(0.00012, 0.00012, "megapixel"))).toBe("$0.00012 per megapixel");
    expect(listPriceInDollars(at(0.0135, 0.0135, "image"))).toBe("$0.0135 per image");
    expect(listPriceInDollars(at(0.04, 0.04, "request"))).toBe("$0.04 per request");
    expect(listPriceInDollars(at(40, 40, "million-output-tokens"))).toBe("$40 per million output tokens");
    // A per-token price scaled to a million tokens: 0.000123 × 1,000,000 is 123.00000000000001.
    expect(listPriceInDollars(at(0.000123 * 1_000_000, 0.000123 * 1_000_000, "million-output-tokens"))).toBe("$123 per million output tokens");
    expect(listPriceInDollars(at(0.0000015 * 1_000_000, 0.0000015 * 1_000_000, "million-output-tokens"))).toBe("$1.50 per million output tokens");
  });

  it("says the service's own name for a price per video in the app's words: per clip, per generation, per video", () => {
    const clip: ModelListPrice = { low: 0.25, high: 0.25, per: "video", perLabel: "per clip 720p" };
    const generation: ModelListPrice = { low: 0.5, high: 0.5, per: "video", perLabel: "per generation" };

    expect(modelOptionLabel({ label: "Wan 3.0", listPrice: clip })).toBe("Wan 3.0 — $0.25 per clip (720p)");
    expect(listPriceInDollars(generation)).toBe("$0.50 per generation");
    expect(listPriceInDollars({ low: 0.4, high: 0.4, per: "video", perLabel: "per video" })).toBe("$0.40 per video");
    expect(listPriceInDollars({ low: 0.4, high: 0.4, per: "video", perLabel: "per video 1080p" })).toBe("$0.40 per video (1080p)");
    expect(modelOptionLabel({ label: "Wan 3.0", listPrice: clip }, 250)).toBe("Wan 3.0 — 100 credits per clip (720p)");
    expect(costLine({ id: "w", label: "Wan 3.0", listPrice: clip }, 5, "OpenRouter")).toBe("About $0.25 for this video — charged by OpenRouter");
  });

  it("keeps the service's own name in brackets when it is in another shape", () => {
    expect(listPriceInDollars({ low: 0.25, high: 0.25, per: "video", perLabel: "per sku 720p" })).toBe("$0.25 (per sku 720p)");
  });

  it("says the cost before starting, and who charges it", () => {
    expect(costLine({ id: "k", label: "Kling", listPrice: at(0.08, 0.08, "second") }, 5, "OpenRouter")).toBe("About $0.40 for 5 seconds — charged by OpenRouter");
    expect(costLine({ id: "v", label: "Veo", listPrice: at(0.03, 0.08, "second"), resolutions: ["720p", "1080p"] }, 6, "OpenRouter")).toBe("About $0.18–$0.48 for 6 seconds, depending on the resolution — charged by OpenRouter");
    expect(costLine({ id: "v", label: "Veo", listPrice: at(0.4, 0.4, "video") }, undefined, "Lumen")).toBe("About $0.40 for this video — charged by Lumen");
    expect(costLine({ id: "s", label: "Seedance", listPrice: at(0.05, 0.05, "second") }, undefined, "OpenRouter")).toBe("About $0.05 a second; this model chooses the length — charged by OpenRouter");
  });

  it("says a cost below a cent as a whole sentence, never “about under”", () => {
    expect(costLine({ id: "k", label: "Kling", listPrice: at(0.001, 0.001, "second") }, 5, "OpenRouter")).toBe("Under $0.01 for 5 seconds — charged by OpenRouter");
    expect(costLine({ id: "k", label: "Kling", listPrice: at(0.001, 0.08, "second") }, 5, "OpenRouter")).toBe("Up to about $0.40 for 5 seconds — charged by OpenRouter");
    expect(costLine({ id: "s", label: "Seedance", listPrice: at(0.004, 0.004, "second") }, undefined, "OpenRouter")).toBe("Under $0.01 a second; this model chooses the length — charged by OpenRouter");
    expect(costLine({ id: "s", label: "Seedance", listPrice: at(0.002, 0.05, "second") }, undefined, "OpenRouter")).toBe("Up to about $0.05 a second; this model chooses the length — charged by OpenRouter");
    expect(costLine({ id: "v", label: "Veo", listPrice: at(0.005, 0.005, "video") }, undefined, "Lumen")).toBe("Under $0.01 for this video — charged by Lumen");
    expect(costLine({ id: "v", label: "Veo", listPrice: at(0.005, 0.5, "video"), resolutions: ["720p", "1080p"] }, undefined, "Lumen")).toBe("Up to about $0.50 for this video, depending on the resolution — charged by Lumen");
  });

  it("reads a plugin's own price line as it always did when the plugin gives no list price", () => {
    const lumen = { id: "lumen-2", label: "Lumen 2", price: "$0.12 per second" };

    expect(costLine(lumen, 5, "Lumen")).toBe("About $0.60 for 5 seconds — charged by Lumen");
    expect(costLine(lumen, 5, "Lumen", 250)).toBe("About 240 credits for 5 seconds — from your Galley AI credits");
    expect(modelOptionLabel({ label: "Pictures 1", price: "$0.02 per image" }, 250)).toBe("Pictures 1 — 8 credits per image");
    expect(costLine({ ...lumen, listPrice: at(0.08, 0.08, "second") }, 5, "Lumen")).toBe("About $0.40 for 5 seconds — charged by Lumen");
    expect(costLine({ id: "w", label: "Wan", price: "$0.50 (per sku 720p)" }, 5, "OpenRouter")).toBe("OpenRouter lists this model at $0.50 (per sku 720p) — charged by OpenRouter");
    expect(modelOptionLabel({ label: "Wan", price: "$0.50 (generate)" })).toBe("Wan — $0.50 (generate)");
    expect(modelOptionLabel({ label: "Wan", price: "$0.50 (generate)" }, 250)).toBe("Wan — 200 credits (generate)");
  });

  it("says a plugin's own price line in the app's words when it can read all of it", () => {
    expect(costLine({ id: "l", label: "Lumen 2", price: "$0.5 per request" }, 5, "Lumen")).toBe("Lumen lists this model at $0.50 per request — charged by Lumen");
    expect(costLine({ id: "l", label: "Lumen 2", price: "$3" }, 5, "Lumen")).toBe("Lumen lists this model at $3 — charged by Lumen");
    expect(modelOptionLabel({ label: "Pictures 1", price: "$0.5 per image" })).toBe("Pictures 1 — $0.50 per image");
    expect(modelOptionLabel({ label: "Wan", price: "$0.50 (per clip 720p)" })).toBe("Wan — $0.50 per clip (720p)");
    expect(modelOptionLabel({ label: "Wan", price: "$0.50 (per clip 720p)" }, 250)).toBe("Wan — 200 credits per clip (720p)");
    expect(costLine({ id: "w", label: "Wan", price: "$0.50 (per clip 720p)" }, 5, "OpenRouter")).toBe("About $0.50 for this video — charged by OpenRouter");
    expect(modelOptionLabel({ label: "Lumen 2", price: "$0.10 per video second" })).toBe("Lumen 2 — $0.10 per second");
    expect(costLine({ id: "l", label: "Lumen 2", price: "$0.10 per video second" }, 5, "Lumen")).toBe("About $0.50 for 5 seconds — charged by Lumen");
    expect(modelOptionLabel({ label: "Lumen 2", price: "$0.03/s at 720p" })).toBe("Lumen 2 — $0.03/s at 720p");
    expect(costLine({ id: "l", label: "Lumen 2", price: "$0.03/s at 720p" }, 5, "Lumen")).toBe("About $0.15 for 5 seconds — charged by Lumen");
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
