import { describe, expect, it } from "vitest";
import { englishOf } from "../../src/messages/said";
import { refusal, type MediaStoreAbilities } from "../../src/media-storage/store";

const images = (accepts: MediaStoreAbilities["accepts"]) => ({ name: "Cloudflare Images", abilities: { accepts, naming: "service", address: "variant", canList: true, knowsDimensions: true } as const });

describe("why a store won't take a file", () => {
  it("writes a large size limit as main did, with its thousands grouped", () => {
    const said = refusal(images({ types: "any", maxBytes: 10_000_000, maxSide: 12_000 }), { type: "image/png", size: 10, width: 12_001, height: 10 });

    expect(englishOf(said!)).toBe("Cloudflare Images takes pictures up to 12,000 pixels on a side.");
  });
});
