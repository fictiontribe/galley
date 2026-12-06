// @vitest-environment happy-dom
/**
 * The Scripts screen's rows: an off script reads in plain text with an "Off"
 * tag, no lettered tile. The list is reordered by dragging a row's handle, or
 * with Alt and the arrow keys on the row, which says where the script went.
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
const opener = (row: HTMLElement | undefined) => row?.querySelector<HTMLButtonElement>("button.kit-script__open") ?? null;

describe("script rows", () => {
  it("tag an off script “Off” instead of fading it, with no lettered tile", async () => {
    await open();
    const [off, on] = rows();
    expect(off!.classList.contains("kit-script--off")).toBe(true);
    expect(off!.querySelector(".kit-script__head .g-tag")?.textContent).toBe("Off");
    expect(on!.querySelector(".kit-script__head .g-tag")).toBeNull();
    expect(document.querySelector("section.kit-script .kit-mark")).toBeNull();
  });

  it("move with Alt and the arrow keys on the row, with no up and down buttons; focus follows the script and the move is announced", async () => {
    await open();
    const before = names();
    expect(document.querySelectorAll('section.kit-script button[aria-label^="Move "]')).toHaveLength(0);
    expect(document.querySelector('section.kit-script [role="button"]')).toBeNull();
    expect(rows()[0]!.querySelector(".kit-dest__grip")?.getAttribute("aria-hidden")).toBe("true");
    const row = opener(rows()[0]);
    expect(row?.getAttribute("aria-keyshortcuts")).toBe("Alt+ArrowUp Alt+ArrowDown");
    expect(row?.textContent).toContain("script 1 of 2. Alt and arrow keys move it.");

    const { act } = await import("react");
    row!.focus();
    await act(async () => {
      row!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true }));
    });
    await until(() => expect(names()).toEqual([before[1], before[0]]));
    expect(document.activeElement).toBe(opener(rows()[1]));
    await until(() => expect(page?.text()).toContain(`${before[0]} moved`));
    expect(page?.text()).toContain("Now 2 of 2.");

    await act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true }));
    });
    await settle();
    expect(names()).toEqual([before[1], before[0]]);
  });
});
