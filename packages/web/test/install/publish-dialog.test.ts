// @vitest-environment happy-dom
/**
 * The Publish dialog asks one question: one change reads as a line under the
 * title, scheduling waits behind a quiet "Schedule…", and Enter in the note
 * publishes.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, field, renderApp, settle, startServer, type, until, type MockServer, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

const HOME = "src/content/pages/index.md";

/** Proof on the starter with only the home page's edit left waiting. */
async function openWithOneChange(): Promise<{ server: MockServer; siteId: string }> {
  const server = await startServer({ mode: "local", setup: "done" });
  const siteId = [...server.backend.sites.keys()][0]!;
  const changes = JSON.parse(String((await server.handle({ method: "GET", url: `/api/sites/${siteId}/changes`, headers: {} })).body)) as { files: Array<{ path: string }> };
  const others = changes.files.map((file) => file.path).filter((path) => path !== HOME);
  await server.handle({ method: "POST", url: `/api/sites/${siteId}/discard`, headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify({ paths: others })) });
  page = await renderApp(server, `/sites/${siteId}/proof`);
  await until(() => expect(page?.text()).toContain("1 change waiting to be published"));
  return { server, siteId };
}

const openDialog = () => [...document.querySelectorAll("dialog")].find((element) => element.open) ?? null;

async function openPublish(): Promise<HTMLDialogElement> {
  await click(byText(document, ".app-toolbar button", "Publish"));
  await until(() => expect(openDialog()?.textContent).toContain("Publish 1 change?"));
  return openDialog()!;
}

async function press(element: Element | null, key: string): Promise<void> {
  if (!element) throw new Error("Nothing to press a key in");
  const { act } = await import("react");
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

describe("the Publish dialog", () => {
  it("names one change in a line under the question, with no checkbox, hint or timing switch", async () => {
    await openWithOneChange();
    const dialog = await openPublish();

    expect(dialog.querySelector(".g-dialog__body")?.textContent).toMatch(/^Home page: changed /);
    expect(dialog.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
    expect(dialog.textContent).not.toContain("What goes");
    expect(dialog.textContent).not.toContain("One line, in plain words");
    expect(dialog.textContent).not.toContain("Publish now");
    expect([...dialog.querySelectorAll(".g-dialog__actions button")].map((button) => button.textContent?.trim())).toEqual(["Schedule…", "Not yet", "Publish 1 change"]);
  });

  it("opens the schedule form from the quiet Schedule… button, and Back returns", async () => {
    await openWithOneChange();
    const dialog = await openPublish();

    await click(byText(dialog, "button", "Schedule…"));
    await until(() => expect(field(dialog, "Publish date")).not.toBeNull());
    expect(dialog.textContent).toContain("Schedule 1 change?");
    expect(byText(dialog, "button", "Schedule 1 change")).not.toBeNull();

    await click(byText(dialog, "button", "Back"));
    await until(() => expect(field(dialog, "Publish date")).toBeNull());
    expect(byText(dialog, "button", "Publish 1 change")).not.toBeNull();
  });

  it("publishes on Enter in the note, with the note as written", async () => {
    const { server, siteId } = await openWithOneChange();
    const dialog = await openPublish();
    const note = field(dialog, "Note for version history");
    await settle(400);
    await type(note, "Warmer hero line");
    await press(note, "Enter");

    await until(() => expect(server.log.some((entry) => entry.method === "POST" && entry.path === `/api/sites/${siteId}/publish`)).toBe(true));
    const sent = server.log.find((entry) => entry.method === "POST" && entry.path === `/api/sites/${siteId}/publish`);
    expect(sent?.body).toEqual({ message: "Warmer hero line" });
  });
});
