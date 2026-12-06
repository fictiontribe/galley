// @vitest-environment happy-dom
/**
 * The Scripts screen's rows: an off script reads in plain text with an "Off"
 * tag, and the list is reordered from each row's drag handle.
 */
import { afterEach, describe, expect, it } from "vitest";
import { renderApp, startServer, until, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
});

const SCRIPTS = {
  consent: { mode: "none" },
  scripts: [
    { id: "plausible", kind: "plausible", enabled: false, settings: {} },
    { id: "ga4", kind: "ga4", enabled: true, settings: { measurementId: "G-ABC123" } },
  ],
};

async function open(): Promise<void> {
  const server = await startServer({ mode: "local" });
  const siteId = [...server.backend.sites.keys()][0]!;
  const site = (server.backend as unknown as { site(id: string): { write(path: string, bytes: Buffer): void } }).site(siteId);
  site.write("src/data/scripts.json", Buffer.from(`${JSON.stringify(SCRIPTS, null, 2)}\n`));
  page = await renderApp(server, `/sites/${siteId}/scripts`);
  await until(() => expect(rows()).toHaveLength(2));
}

const rows = () => [...document.querySelectorAll<HTMLElement>("section.kit-script")];

describe("script rows", () => {
  it("tag an off script “Off” instead of fading it", async () => {
    await open();
    const [off, on] = rows();
    expect(off!.classList.contains("kit-script--off")).toBe(true);
    expect(off!.querySelector(".kit-script__head .g-tag")?.textContent).toBe("Off");
    expect(on!.querySelector(".kit-script__head .g-tag")).toBeNull();
  });
});
