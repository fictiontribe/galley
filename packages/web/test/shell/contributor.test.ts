// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderApp, settle, startServer, until, withoutAddress, type MockServer, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

function siteId(server: MockServer): string {
  const id = server.install?.site.id;
  if (!id) throw new Error("The mock install has no site");
  return id;
}

describe.each([
  ["contributor", false],
  ["editor", false],
  ["owner", true],
] as const)("a site with no host, as the %s", (role, setsUp) => {
  it(setsUp ? "offers putting it online" : "says nothing about putting it online", async () => {
    const server = await startServer({ mode: "hosted", setup: "done", role, handlers: withoutAddress });
    const base = `/sites/${siteId(server)}`;
    page = await renderApp(server, base);
    await until(() => expect(page?.text()).toContain("Waiting to publish"));
    await settle(400);
    expect(Boolean(document.querySelector(`nav.app-sidebar a[href="${base}/online"]`))).toBe(setsUp);
    expect(page.text().includes("Put this site online")).toBe(setsUp);
    expect(page.text()).not.toContain("An owner of this editor can put it online");
    expect(page.text()).not.toContain("Not online yet");
  });
});
