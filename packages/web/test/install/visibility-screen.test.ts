// @vitest-environment happy-dom
/**
 * The Search & AI screen. Without search data there are no tabs: the site
 * checks, with one line on top saying what connecting it adds and where.
 * Connected, the tabs are short names.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { click, renderApp, settle, startServer, until, type MockServer, type Rendered } from "./harness";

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

  it("names the screen alone in the breadcrumb, and links to every setting without naming the file", async () => {
    const server = await startServer({ mode: "local" });
    const id = starterId(server);
    // The kit's visibility settings, as the engine reads them on a site that has the file.
    const handle = server.handle.bind(server);
    server.handle = async (request) => {
      const answer = await handle(request);
      if (request.method !== "GET" || new URL(request.url, "http://localhost").pathname !== `/api/sites/${id}` || answer.status !== 200) return answer;
      const detail = JSON.parse(String(answer.body)) as { model: { collections: unknown[] } };
      detail.model.collections.push({ id: "visibility", label: "Visibility", kind: "data", path: "src/data/visibility.json", format: "json", body: false, url: null, create: false, source: "inferred", fields: [{ key: "crawlers", label: "Crawlers", type: "object" }] });
      return { ...answer, body: JSON.stringify(detail) };
    };
    await open(server);
    expect(document.querySelector('nav[aria-label="Breadcrumb"]')?.textContent?.trim()).toBe("Search & AI");
    await until(() => expect(document.querySelector(".seo-settings-file")?.textContent?.trim()).toBe("Edit every Search & AI setting"));
  });

  it("says the tally in one line, and heads the AI column like every section", async () => {
    const server = await startServer({ mode: "local" });
    await open(server);
    expect(document.querySelector(".seo-tally")).toBeNull();
    expect(document.querySelector(".seo-overview")?.textContent).toMatch(/^(Nothing to fix\.|.*(fix|ideas?)\.) Checked /);
    expect(document.querySelector(".seo-layout__side > h2")?.className).toBe("app-section__title");
  });

  it("shows the five tabs by their short names once search data is connected", async () => {
    const server = await startServer({ mode: "local" });
    await server.handle({ method: "PUT", url: "/api/secrets/search_data", headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify({ value: "login:password" })) });
    await open(server);
    await until(() => expect(tabNames()).toEqual(["Overview", "Rankings", "Competitors", "Backlinks", "Site checks"]));
    expect(page!.text()).not.toContain("Connect search data to see");
    expect([...document.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Fetch search data")).toBe(true);
    expect(page!.text()).not.toMatch(/live search|search intelligence|live data/i);
  });
});

describe("the AI crawler panel", () => {
  const choice = (label: string) => [...document.querySelectorAll<HTMLLabelElement>(".seo-panel--crawlers label.app-check")].find((element) => element.textContent?.startsWith(label))?.querySelector("input") ?? null;

  it("offers two choices, shows a mixed set as mixed, and keeps the crawler-by-crawler rows behind a closed fold", async () => {
    const server = await startServer({ mode: "local" });
    await open(server);
    const panel = document.querySelector(".seo-panel--crawlers")!;
    expect(panel.querySelector("ul.seo-panel__summary")).toBeNull();
    expect(panel.textContent).not.toMatch(/is allowed;/);
    // The mock blocks only GPTBot: assistants are all allowed, training is a mix.
    const assistants = choice("AI assistants may find and quote the site")!;
    const training = choice("AI companies may train on it")!;
    expect([assistants.checked, assistants.indeterminate]).toEqual([true, false]);
    expect([training.checked, training.indeterminate]).toEqual([false, true]);
    expect(panel.textContent).toContain("OpenAI's training crawler is blocked.");
    const fold = panel.querySelector("details")!;
    expect(fold.open).toBe(false);
    expect(fold.querySelector("summary")?.textContent).toBe("Choose crawler by crawler");
    expect(fold.querySelectorAll('[role="radiogroup"]').length).toBeGreaterThan(0);
  });

  it("sets every crawler under a choice at once, waiting for the same confirm as the single rows", async () => {
    const server = await startServer({ mode: "local" });
    await open(server);
    await click(choice("AI companies may train on it"));
    await until(() => expect(document.querySelector(".seo-savebar")?.textContent).toContain("1 rule will change"));
    expect(document.querySelector(".seo-savebar")?.textContent).toContain("Allow OpenAI's training crawler");
    expect([choice("AI companies may train on it")!.checked, choice("AI companies may train on it")!.indeterminate]).toEqual([true, false]);
    await click(choice("AI companies may train on it"));
    await until(() => expect(document.querySelector(".seo-savebar")?.textContent).toMatch(/rules? will change/));
    expect(document.querySelector(".seo-savebar")?.textContent).toContain("Block Anthropic's training crawler");
    expect(choice("AI companies may train on it")!.checked).toBe(false);
  });

  it("says why when it can't read the rules, instead of showing choices", async () => {
    const unreadable = "The rules are written by the site's code; start the preview or build the site to read what they say.";
    const server = await startServer({
      mode: "local",
      handlers: (handlers) => ({
        ...handlers,
        "GET /api/sites/:siteId/visibility": async (request: unknown) => {
          const audit = (await handlers["GET /api/sites/:siteId/visibility"]!(request)) as { crawlers: Record<string, unknown> };
          return { ...audit, crawlers: { ...audit.crawlers, readable: false, summary: [unreadable] } };
        },
      }),
    });
    await open(server);
    const panel = document.querySelector(".seo-panel--crawlers")!;
    await until(() => expect(panel.textContent).toContain(unreadable));
    expect(choice("AI assistants may find and quote the site")).toBeNull();
  });

  it("names the page select", async () => {
    const server = await startServer({ mode: "local" });
    await open(server);
    await until(() => expect(document.querySelector('.seo-agent__pick select[aria-label="Page to read"]')).not.toBeNull());
  });
});
