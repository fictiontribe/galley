/**
 * English under a regional form whose Intl writes US dollars as "US$" (en-GB) keeps "$" and "€", as the price
 * helpers always wrote them.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

let format: typeof import("../../src/lib/format");
let hosting: typeof import("../../src/features/hosting/logic");
let locale: string;
beforeAll(async () => {
  vi.stubGlobal("navigator", { languages: ["en-GB"] });
  vi.resetModules();
  locale = (await import("../../src/lib/intl")).currentIntl().locale;
  format = await import("../../src/lib/format");
  hosting = await import("../../src/features/hosting/logic");
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("prices in English (United Kingdom)", () => {
  it("keep their $ and € signs", () => {
    expect(locale).toBe("en-GB");
    expect(new Intl.NumberFormat(locale, { style: "currency", currency: "USD" }).format(0.42)).toBe("US$0.42");
    expect([0.42, 12.3, 0.004, 0].map(format.money)).toEqual(["$0.42", "$12.30", "<$0.01", "$0.00"]);
    expect([4, 20, 0.1, 0.035].map(format.listPrice)).toEqual(["$4", "$20", "$0.10", "$0.035"]);
    expect([0.3, 0.00012, 40, 0.000123 * 1_000_000].map(format.unitPrice)).toEqual(["$0.30", "$0.00012", "$40", "$123"]);
    expect([hosting.amount(12.69, "USD"), hosting.amount(0, "EUR"), hosting.costHeadline({ monthly: 12.7, currency: "EUR" })]).toEqual(["$12.69", "€0.00", "About €13 a month"]);
  });
});
