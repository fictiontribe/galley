import { describe, expect, it } from "vitest";
import { railByDefault, showsRail } from "@/app/rail";

describe("the sidebar rail below 1200 px", () => {
  it("is the default on the editor, Proof and the form builder, and nowhere else", () => {
    expect(railByDefault("/sites/caddow/edit", true)).toBe(true);
    expect(railByDefault("/sites/caddow/proof", true)).toBe(true);
    expect(railByDefault("/sites/caddow/forms/stockist", true)).toBe(true);
    expect(railByDefault("/sites/caddow/forms", true)).toBe(false);
    expect(railByDefault("/sites/caddow", true)).toBe(false);
    expect(railByDefault("/sites/caddow/edit", false)).toBe(false);
  });
  it("gives way when the person opens the full sidebar, and the person's own fold always holds", () => {
    expect(showsRail({ collapsed: false, byDefault: true, opened: false })).toBe(true);
    expect(showsRail({ collapsed: false, byDefault: true, opened: true })).toBe(false);
    expect(showsRail({ collapsed: true, byDefault: false, opened: false })).toBe(true);
    expect(showsRail({ collapsed: false, byDefault: false, opened: false })).toBe(false);
  });
});
