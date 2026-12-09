import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AppLanguage } from "../../src/lib/language";

/** Intl spaces a number and its currency with a no-break space; the expectations are written with plain ones. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

let intl: typeof import("../../src/lib/intl");
let hosting: typeof import("../../src/features/hosting/logic");
beforeAll(async () => {
  vi.resetModules();
  intl = await import("../../src/lib/intl");
  hosting = await import("../../src/features/hosting/logic");
});
afterAll(() => void intl.showLanguage("en"));

async function inLanguage(language: AppLanguage): Promise<void> {
  if (language !== "en") intl.setCatalogForTests(language, {});
  await intl.showLanguage(language);
}

function prices() {
  const { amount, costHeadline } = hosting;
  return [
    amount(12.69, "USD"),
    amount(0, "EUR"),
    costHeadline({ monthly: 4.5, currency: "USD" }),
    costHeadline({ monthly: 12.7, currency: "EUR" }),
    costHeadline({ monthly: 13, currency: "USD" }, { sleeps: true, low: 1.6 }),
  ].map(plain);
}

describe("a host's prices", () => {
  it("are written as the host's price page writes them in English", async () => {
    await inLanguage("en");
    expect(prices()).toEqual(["$12.69", "€0.00", "About $4.50 a month", "About €13 a month", "About $2 to $13 a month — it sleeps while nobody is using it"]);
  });

  it("go through Intl in another language", async () => {
    await inLanguage("ru");
    expect(prices()).toEqual(["12,69 $", "0,00 €", "About 4,50 $ a month", "About 13 € a month", "About 2 $ to 13 $ a month — it sleeps while nobody is using it"]);
  });
});
