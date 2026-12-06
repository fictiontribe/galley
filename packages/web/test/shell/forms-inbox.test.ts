// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderApp, startServer, until, type MockServer, type Rendered } from "../install/harness";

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

describe("the forms list", () => {
  it("opens a form's submissions from where it says they go", async () => {
    const server = await startServer({ mode: "hosted", setup: "done", role: "owner" });
    const base = `/sites/${siteId(server)}`;
    page = await renderApp(server, `${base}/forms`);
    await until(() => expect(document.querySelector(`.kit-row__goes a[href^="${base}/inbox?form="]`)).not.toBeNull());
  });

  it("doesn't link to submissions for someone who may not read them, nor ask for them", async () => {
    const server = await startServer({ mode: "hosted", setup: "done", role: "contributor" });
    const base = `/sites/${siteId(server)}`;
    page = await renderApp(server, `${base}/forms`);
    await until(() => expect(document.querySelector(".kit-row__goes")).not.toBeNull());
    expect(document.querySelector(`a[href^="${base}/inbox"]`)).toBeNull();
    expect(server.log.some((entry) => entry.path.endsWith("/inbox"))).toBe(false);
  });
});
