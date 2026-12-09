/**
 * English writes US dollars with "$" and euros with "€" under every regional form (Intl's en-GB alone would write
 * "US$"), and otherwise as that form writes numbers: en-SE puts the sign after a decimal comma. Amounts round as Intl
 * rounds them, half up: 1.005 is "$1.01", where toFixed wrote "$1.00".
 */
import { afterEach, describe, expect, it, vi } from "vitest";

async function inRegion(region: string) {
  vi.stubGlobal("navigator", { languages: [region] });
  vi.resetModules();
  return {
    locale: (await import("../../src/lib/intl")).currentIntl().locale,
    format: await import("../../src/lib/format"),
    hosting: await import("../../src/features/hosting/logic"),
  };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("prices in English", () => {
  it("keep their $ and € signs in the United Kingdom", async () => {
    const { locale, format, hosting } = await inRegion("en-GB");

    expect(locale).toBe("en-GB");
    expect(new Intl.NumberFormat(locale, { style: "currency", currency: "USD" }).format(0.42)).toBe("US$0.42");
    expect([0.42, 12.3, 0.004, 0].map(format.money)).toEqual(["$0.42", "$12.30", "<$0.01", "$0.00"]);
    expect([4, 20, 0.1, 0.035].map(format.listPrice)).toEqual(["$4", "$20", "$0.10", "$0.035"]);
    expect([0.3, 0.00012, 40, 0.000123 * 1_000_000].map(format.unitPrice)).toEqual(["$0.30", "$0.00012", "$40", "$123"]);
    expect([hosting.amount(12.69, "USD"), hosting.amount(0, "EUR"), hosting.costHeadline({ monthly: 12.7, currency: "EUR" })]).toEqual(["$12.69", "€0.00", "About €13 a month"]);
  });

  it("write the number as the region does, in Sweden", async () => {
    const { locale, format } = await inRegion("en-SE");

    expect(locale).toBe("en-SE");
    expect([0.42, 1234.5, 0.004].map(format.money)).toEqual(["0,42\u00a0$", "1\u00a0234,50\u00a0$", "<0,01\u00a0$"]);
    expect([4, 0.1].map(format.listPrice)).toEqual(["4\u00a0$", "0,10\u00a0$"]);
  });

  it("round half up, as Intl does", async () => {
    const { format } = await inRegion("en-US");

    expect([1.005, 2.675, 0.125].map(format.money)).toEqual(["$1.01", "$2.68", "$0.13"]);
    expect((1.005).toFixed(2)).toBe("1.00");
  });
});
