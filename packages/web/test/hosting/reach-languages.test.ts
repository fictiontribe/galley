/** What a checked key can reach agrees with how many domains it names, in a language whose words change with the count. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

let intl: typeof import("../../src/lib/intl");
let hosting: typeof import("../../src/features/hosting/logic");
beforeAll(async () => {
  vi.resetModules();
  intl = await import("../../src/lib/intl");
  hosting = await import("../../src/features/hosting/logic");
});
afterAll(() => void intl.showLanguage("en"));

const domains = (...names: string[]) => ({ accounts: [], domains: names.map((name) => ({ id: name, name })) });

describe("the domains a key can add the editor's names to", () => {
  it("read in English as they did", async () => {
    await intl.showLanguage("en");
    expect(hosting.reachLines({ name: "Fly.io" }, domains("example.com"))).toEqual(["On Cloudflare it can add the editor’s names to example.com."]);
    expect(hosting.reachLines({ name: "Fly.io" }, domains("example.com", "example.org"))).toEqual(["On Cloudflare it can add the editor’s names to example.com and example.org."]);
  });

  it("agree with one domain or several in another language", async () => {
    intl.setCatalogForTests("ru", {
      f5qv0jph: {
        message: "{count, plural, =1 {В {provider} он может добавить имена редактора к домену {domains}.} other {В {provider} он может добавить имена редактора к доменам {domains}.}}",
        source: "00000000",
      },
    });
    await intl.showLanguage("ru");
    expect(hosting.reachLines({ name: "Fly.io" }, domains("example.com"))).toEqual(["В Cloudflare он может добавить имена редактора к домену example.com."]);
    expect(hosting.reachLines({ name: "Fly.io" }, domains("example.com", "example.org"))).toEqual(["В Cloudflare он может добавить имена редактора к доменам example.com и example.org."]);
  });
});
