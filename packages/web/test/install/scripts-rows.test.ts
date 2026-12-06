// @vitest-environment happy-dom
/**
 * The Scripts screen's rows: an off script reads in plain text with an "Off"
 * tag, no lettered tile, and the list is reordered from each row's drag handle.
 */
import { afterEach, describe, expect, it } from "vitest";
import { renderApp, settle, startServer, until, type Rendered } from "./harness";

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
const names = () => rows().map((row) => row.getAttribute("aria-label"));
const grip = (row: HTMLElement | undefined) => row?.querySelector<HTMLElement>('[role="button"][aria-keyshortcuts]') ?? null;

describe("script rows", () => {
  it("tag an off script “Off” instead of fading it, with no lettered tile", async () => {
    await open();
    const [off, on] = rows();
    expect(off!.classList.contains("kit-script--off")).toBe(true);
    expect(off!.querySelector(".kit-script__head .g-tag")?.textContent).toBe("Off");
    expect(on!.querySelector(".kit-script__head .g-tag")).toBeNull();
    expect(document.querySelector("section.kit-script .kit-mark")).toBeNull();
  });

  it("move from the handle with Alt and the arrow keys, with no up and down buttons, and focus follows the script", async () => {
    await open();
    const before = names();
    expect(document.querySelectorAll('section.kit-script button[aria-label^="Move "]')).toHaveLength(0);
    const handle = grip(rows()[0]);
    expect(handle?.getAttribute("aria-label")).toBe(`Move ${before[0]}, script 1 of 2`);
    expect(handle?.tabIndex).toBe(0);
    expect(handle?.title).toMatch(/Alt and the arrow keys/);

    const { act } = await import("react");
    handle!.focus();
    await act(async () => {
      handle!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true }));
    });
    await until(() => expect(names()).toEqual([before[1], before[0]]));
    expect(document.activeElement).toBe(grip(rows()[1]));
    expect(document.activeElement?.getAttribute("aria-label")).toBe(`Move ${before[0]}, script 2 of 2`);

    await act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true }));
    });
    await settle();
    expect(names()).toEqual([before[1], before[0]]);
  });
});
