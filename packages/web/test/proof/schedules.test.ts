import { describe, expect, it } from "vitest";
import { formatScheduledTime } from "../../src/features/proof/useSchedules";

describe("a scheduled release's time", () => {
  it("is a day and time in the app's language, in the time zone given", () => {
    expect(formatScheduledTime("2026-12-02T09:00:00Z", "UTC")).toMatch(/^Wed, Dec 2.*9:00\s?AM$/);
    expect(formatScheduledTime("2026-12-02T09:00:00Z", "Asia/Tokyo")).toMatch(/^Wed, Dec 2.*6:00\s?PM$/);
  });

  it("leaves out a time zone Intl doesn't know, and keeps text it can't read", () => {
    expect(formatScheduledTime("2026-12-02T09:00:00Z", "Not/AZone")).toMatch(/Dec 2/);
    expect(formatScheduledTime("next Tuesday")).toBe("next Tuesday");
  });
});
