// @vitest-environment happy-dom
/**
 * Redirects before the first one: the host the site's files point to is shown
 * as the choice in one line, without saving it (opening a screen puts nothing
 * in Proof). The first redirect saved saves it too. "Add one" leads the empty
 * state and "Add many" is quiet beside it; "Try an address" waits until there
 * is something to try.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, renderApp, settle, startServer, type, until, type MockServer, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

function handbookId(server: MockServer): string {
  const id = [...server.backend.sites.keys()].find((key) => key.startsWith("handbook"));
  if (!id) throw new Error("The mock has no handbook site");
  return id;
}

async function open(server: MockServer): Promise<Rendered> {
  page = await renderApp(server, `/sites/${handbookId(server)}/redirects`);
  await until(() => expect(page!.text()).toContain("No redirects yet."));
  await settle(300);
  return page;
}

const writes = (server: MockServer) => server.log.filter((entry) => entry.method !== "GET" && entry.path.includes("/redirects")).map((entry) => ({ path: entry.path.replace(/^.*\/redirects/, "/redirects"), body: entry.body }));

describe("Redirects before the first one", () => {
  it("shows the detected host as the choice in one line, saves nothing on opening, and waits to offer Try", async () => {
    const server = await startServer({ mode: "local" });
    await open(server);
    const aside = document.querySelector(".redir-aside")!;
    expect(aside.textContent).toContain("Redirects are written where Netlify reads them.");
    expect(byText(aside, "button", "Change")).not.toBeNull();
    expect(aside.querySelector(".redir-host")).toBeNull();
    expect(aside.textContent).not.toContain("Try an address");
    expect(writes(server)).toEqual([]);
  });

  it("offers the WordPress import's redirects by name, read from the offer's path", async () => {
    const server = await startServer({ mode: "local" });
    await open(server);
    expect(byText(document.querySelector(".redir-empty")!, "button", "Bring in the WordPress import's redirects (2)")).not.toBeNull();
  });

  it("leads the empty state with Add one and leaves the blue to Publish", async () => {
    const server = await startServer({ mode: "local" });
    await open(server);
    const empty = document.querySelector(".redir-empty")!;
    const actions = [...empty.querySelectorAll<HTMLButtonElement>("button")].filter((button) => /^Add (one|many)$/.test(button.textContent ?? ""));
    expect(actions.map((button) => button.textContent)).toEqual(["Add one", "Add many"]);
    expect(actions[0]!.className).toContain("g-btn--secondary");
    expect(actions[1]!.className).toContain("g-btn--quiet");
    expect(document.querySelectorAll(".app-screen__inner .g-btn--primary")).toHaveLength(0);
  });

  it("opens today's choice from Change, with the detected host as the current one", async () => {
    const server = await startServer({ mode: "local" });
    await open(server);
    await click(byText(document.querySelector(".redir-aside")!, "button", "Change"));
    await until(() => expect(document.querySelector(".redir-host")).not.toBeNull());
    expect(byText(document, "button", /^Netlify/)?.getAttribute("aria-pressed")).toBe("true");
    expect(byText(document, "button", "Keep Netlify")).not.toBeNull();
    expect(writes(server)).toEqual([]);
  });

  it("saves the detected host with the first redirect, then offers Try", async () => {
    const server = await startServer({ mode: "local" });
    await open(server);
    await click(byText(document.querySelector(".redir-empty")!, "button", "Add one"));
    await until(() => expect(document.querySelector('input[aria-label="Old address"]')).not.toBeNull());
    await type(document.querySelector('input[aria-label="Old address"]'), "/old-guide/");
    await type(document.querySelector('input[aria-label="New address"]'), "/guides/getting-started/");
    await click(byText(document.querySelector(".redir-adding")!, "button", "Add"));
    await until(() => expect(writes(server).map((write) => write.path)).toEqual(["/redirects/settings", "/redirects"]));
    expect(writes(server)[0]!.body).toEqual({ host: "netlify" });
    await until(() => expect(document.querySelector(".redir-aside")?.textContent).toContain("Try an address"));
    expect(document.querySelector(".redir-aside")?.textContent).toContain("Where they take effect");
    await until(() => expect(document.querySelectorAll(".redir-aside h2")).toHaveLength(3));
    expect([...document.querySelectorAll(".redir-aside h2")].map((heading) => heading.className)).toEqual(["app-section__title", "app-section__title", "app-section__title"]);
  });
});
