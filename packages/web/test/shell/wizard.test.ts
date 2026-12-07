// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, field, renderApp, startServer, type, until, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

describe("a new site without the assistant", () => {
  it("skips the brief and creates the starter from the Starter step", async () => {
    const server = await startServer({ mode: "local" });
    (server.backend as unknown as { secrets: Record<string, unknown> }).secrets.anthropic = { name: "anthropic", configured: false, source: null };
    page = await renderApp(server, "/new");
    await until(() => expect(page?.text()).toContain("What’s the site called?"));
    await type(field(document, "Site name"), "Harbour Dental");
    await click(byText(document, "button", "Continue"));
    await until(() => expect(page?.text()).toContain("The assistant isn’t connected, so the starter opens as it is."));

    expect([...document.querySelectorAll(".wizard-step__label")].map((step) => step.textContent)).toEqual(["Name", "Starter"]);
    expect(byText(document, "a", "Connect it")?.getAttribute("href")).toBe("/settings#assistant");
    expect(byText(document, "button", "Continue")).toBeNull();
    await click(byText(document, "button", "Create the site"));
    await until(() => expect(page?.text()).toContain("Setting up Harbour Dental…"));
    const created = server.log.find((entry) => entry.method === "POST" && entry.path === "/api/sites/create");
    expect(created?.body).toEqual({ name: "Harbour Dental", starter: expect.any(String) });
  });
});
