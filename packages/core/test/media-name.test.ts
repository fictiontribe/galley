import { describe, expect, it } from "vitest";
import { cutMediaName, mediaNameLength } from "../src/media-name";

describe("cutting a media file's name", () => {
  it("counts and cuts the characters a person sees, never inside one", () => {
    expect(mediaNameLength("हिन्दी")).toBe(2);
    expect(cutMediaName("हिन्दी", 1)).toBe("हि");
    expect(cutMediaName("กิน", 1)).toBe("กิ");
    expect(cutMediaName("éte", 1)).toBe("é");
    expect(cutMediaName("ab-cd", 3)).toBe("ab");
  });
});
