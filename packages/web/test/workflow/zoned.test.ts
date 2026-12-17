import { describe, expect, it } from "vitest";
import { daysFrom, nextQuarterHour, offsetLabel, QUARTER_HOURS, zonedToIso } from "../../src/features/workflow/zoned";

describe("days and times in a chosen zone", () => {
  it("turns a wall clock in a zone into the moment, across a change of the clocks", () => {
    expect(zonedToIso("2026-12-18", "09:00", "Europe/Berlin")).toBe("2026-12-18T08:00:00.000Z");
    expect(zonedToIso("2026-07-01", "09:00", "Europe/Berlin")).toBe("2026-07-01T07:00:00.000Z");
    expect(zonedToIso("2026-12-18", "09:00", "Asia/Kolkata")).toBe("2026-12-18T03:30:00.000Z");
    expect(zonedToIso("2026-03-29", "03:30", "Europe/Berlin")).toBe("2026-03-29T01:30:00.000Z");
    expect(zonedToIso("18/12/2026", "09:00", "UTC")).toBeNull();
  });

  it("lists days from today in the zone, quarter hours, the next quarter hour and the zone's offset", () => {
    const late = new Date("2026-12-17T23:30:00.000Z");

    expect(daysFrom(late, "Europe/Berlin", 3)).toEqual(["2026-12-18", "2026-12-19", "2026-12-20"]);
    expect(daysFrom(late, "America/New_York", 1)).toEqual(["2026-12-17"]);
    expect(QUARTER_HOURS.slice(0, 3)).toEqual(["00:00", "00:15", "00:30"]);
    expect(QUARTER_HOURS).toHaveLength(96);
    expect(nextQuarterHour(new Date("2026-12-17T08:01:00.000Z"), "Europe/Berlin")).toEqual({ day: "2026-12-17", time: "09:30" });
    expect(offsetLabel(late, "Europe/Berlin")).toBe("UTC+1");
    expect(offsetLabel(late, "Asia/Kolkata")).toBe("UTC+5:30");
    expect(offsetLabel(late, "UTC")).toBe("UTC");
  });
});
