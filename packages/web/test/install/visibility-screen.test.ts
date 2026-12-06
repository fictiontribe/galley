// @vitest-environment happy-dom
/**
 * The Search & AI screen. Without search data there are no tabs: the site
 * checks, with one line on top saying what connecting it adds and where.
 * Connected, the tabs are short names.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderApp, settle, startServer, until, type MockServer, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

function starterId(server: MockServer): string {
  const id = [...server.backend.sites.keys()].find((key) => !key.startsWith("handbook"));
  if (!id) throw new Error("The mock has no starter site");
  return id;
}

async function open(server: MockServer): Promise<Rendered> {
  page = await renderApp(server, `/sites/${starterId(server)}/visibility`);
  await until(() => expect(page!.text()).toContain("Check again"));
  await settle(300);
  return page;
}

const tabNames = () => [...document.querySelectorAll('[role="tab"]')].map((tab) => (tab.textContent ?? "").replace(/\d+$/, "").trim());

describe("Search & AI without search data", () => {
  it("shows the site checks with no tabs, and one line linking to where search data is connected", async () => {
    const server = await startServer({ mode: "local" });
    await open(server);
    expect(document.querySelector('[role="tablist"]')).toBeNull();
    expect(page!.text()).toContain("Connect search data to see rankings, competitors and backlinks.");
    expect(document.querySelector('a[href="/settings#search-data"]')?.textContent).toBe("Connect search data");
    expect(page!.text()).not.toMatch(/search intelligence/i);
  });

  it("shows the five tabs by their short names once search data is connected", async () => {
    const server = await startServer({ mode: "local" });
    await server.handle({ method: "PUT", url: "/api/secrets/search_data", headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify({ value: "login:password" })) });
    await open(server);
    await until(() => expect(tabNames()).toEqual(["Overview", "Rankings", "Competitors", "Backlinks", "Site checks"]));
    expect(page!.text()).not.toContain("Connect search data to see");
  });
});
