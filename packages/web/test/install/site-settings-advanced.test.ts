// @vitest-environment happy-dom
/**
 * Site settings show what people change: addresses, publishing and build
 * mode. Everything set once (the preview, media folders, the settings file,
 * connections) waits in one closed Advanced fold, which a link to one of
 * its sections opens.
 */
import { afterEach, describe, expect, it } from "vitest";
import { field, renderApp, startServer, until, type MockServer, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
});

function siteOf(server: MockServer): string {
  const id = [...server.backend.sites.values()][0]?.id;
  if (!id) throw new Error("The mock has no site");
  return id;
}

const advanced = () => document.querySelector<HTMLDetailsElement>("details.app-settings__advanced");
const headings = () => [...document.querySelectorAll("h2")].map((heading) => heading.textContent?.trim());
const connections = () => document.getElementById("connections");

describe("site settings", () => {
  it("show addresses, publishing and build mode, with the rest folded away and no field keys", async () => {
    const server = await startServer({ mode: "local", setup: "done" });
    page = await renderApp(server, `/sites/${siteOf(server)}/settings`);
    await until(() => expect(field(document, "Live site")).not.toBeNull());

    expect(headings()).toEqual(expect.arrayContaining(["Addresses", "Publishing", "Assistant"]));
    expect(headings()).not.toContain("Online");
    expect(advanced()?.open).toBe(false);
    expect(advanced()?.querySelector("summary")?.textContent).toBe("Advanced");
    expect(page.text()).not.toContain("urls.production");
    expect(page.text()).toContain("Saved settings wait in Proof.");
  });

  it("open the fold when a link points into it", async () => {
    const server = await startServer({ mode: "local", setup: "done" });
    page = await renderApp(server, `/sites/${siteOf(server)}/settings#connections`);
    await until(() => expect(connections()).not.toBeNull());
    expect(advanced()?.open).toBe(true);
  });
});
