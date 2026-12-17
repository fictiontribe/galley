// @vitest-environment happy-dom
/**
 * The Publish dialog asks one question: one change reads as a line under the
 * title, scheduling waits behind a quiet "Schedule…", and Enter in the note
 * publishes. Success closes it with a toast whose Undo asks before it acts.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, field, renderApp, settle, startServer, type, until, type MockServer, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

const NAVIGATION = "src/data/navigation.json";

/** Proof on the starter with only the navigation's edit left waiting. Pages and posts publish from their own page. */
async function openWithOneChange(before?: (server: MockServer, siteId: string) => Promise<unknown>): Promise<{ server: MockServer; siteId: string }> {
  const server = await startServer({ mode: "local", setup: "done" });
  const siteId = [...server.backend.sites.keys()][0]!;
  await before?.(server, siteId);
  const changes = JSON.parse(String((await server.handle({ method: "GET", url: `/api/sites/${siteId}/changes`, headers: {} })).body)) as { files: Array<{ path: string }> };
  const others = changes.files.map((file) => file.path).filter((path) => path !== NAVIGATION);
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

async function press(element: Element | null, key: string, init: KeyboardEventInit = {}): Promise<void> {
  if (!element) throw new Error("Nothing to press a key in");
  const { act } = await import("react");
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
  });
}

/** Another site, opened the way a link in the app opens it. */
async function go(path: string): Promise<void> {
  const { act } = await import("react");
  await act(async () => {
    window.history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

describe("the Publish dialog", () => {
  it("names one change in a line under the question, with no checkbox, hint or timing switch", async () => {
    await openWithOneChange();
    const dialog = await openPublish();

    expect(dialog.querySelector(".g-dialog__body")?.textContent).toMatch(/^Navigation: changed /);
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
    await type(note, "Footer call to action");
    await press(note, "Enter");

    await until(() => expect(server.log.some((entry) => entry.method === "POST" && entry.path === `/api/sites/${siteId}/publish`)).toBe(true));
    const sent = server.log.find((entry) => entry.method === "POST" && entry.path === `/api/sites/${siteId}/publish`);
    // Proof names what it lists, so a post that started waiting meanwhile can't go with it.
    expect(sent?.body).toEqual({ message: "Footer call to action", paths: [NAVIGATION] });
  });

  it("leaves Enter that ends an IME composition to the IME", async () => {
    const { server, siteId } = await openWithOneChange();
    const dialog = await openPublish();
    const note = field(dialog, "Note for version history");
    await settle(400);
    await press(note, "Enter", { keyCode: 229 });
    await settle(200);
    expect(server.log.some((entry) => entry.method === "POST" && entry.path === `/api/sites/${siteId}/publish`)).toBe(false);
  });

  it("moves focus to the toast's Undo once the dialog has gone, outside the live regions so focus reads it once", async () => {
    await openWithOneChange();
    const dialog = await openPublish();
    await click(byText(dialog, "button", "Publish 1 change"));

    await until(() => expect(document.activeElement?.textContent).toBe("Undo"));
    expect(document.activeElement?.closest(".g-toast")).not.toBeNull();
    expect(openDialog()).toBeNull();
    expect(byText(document, ".g-toast button", "Version history")).not.toBeNull();
    expect(document.activeElement?.closest("[aria-live]")).toBeNull();
    expect(document.activeElement?.closest(".g-toast-region")).not.toBeNull();
    const describedBy = document.activeElement?.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(describedBy.map((id) => document.getElementById(id)?.textContent).join(" ")).toMatch(/^Published 1 change is live\. /);
    expect(document.querySelector('.g-toast[role="status"]')).toBeNull();
  });

  it("keeps the result open with Put live on a site whose host waits to be told", async () => {
    await openWithOneChange((server, siteId) =>
      server.handle({ method: "PUT", url: `/api/sites/${siteId}/deploy`, headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify({ target: "cloudflare", account: "acct", project: "caddow", autoDeploy: false })) }),
    );
    const dialog = await openPublish();
    await click(byText(dialog, "button", "Publish 1 change"));

    await until(() => expect(openDialog()?.textContent).toContain("The live site changes when you put it live."));
    expect(byText(openDialog()!, "button", "Put live")).not.toBeNull();
    expect(byText(document, ".g-toast button", "Undo")).toBeNull();
  });

  it("drops the toast's Undo when another site opens, so it never acts on the wrong site", async () => {
    const { server, siteId } = await openWithOneChange();
    const other = [...server.backend.sites.keys()].find((id) => id !== siteId)!;
    const dialog = await openPublish();
    await click(byText(dialog, "button", "Publish 1 change"));
    await until(() => expect(byText(document, ".g-toast button", "Undo")).not.toBeNull());

    await go(`/sites/${other}/proof`);
    await until(() => expect(byText(document, ".g-toast button", "Undo")).toBeNull());
    expect(server.log.some((entry) => entry.path.endsWith("/revert"))).toBe(false);
  });

  it("closes on success and says so in a toast whose Undo asks first, with Keep it as the way out", async () => {
    const { server, siteId } = await openWithOneChange();
    const dialog = await openPublish();
    await until(() => expect(field(dialog, "Note for version history")?.value).toBe("Update Navigation"));
    await click(byText(dialog, "button", "Publish 1 change"));

    await until(() => expect(document.querySelector(".g-toast")?.textContent).toContain("Published"));
    expect(openDialog()).toBeNull();
    const toast = document.querySelector(".g-toast")!;
    expect(toast.textContent).toContain("1 change is live.");

    await click(byText(toast, "button", "Undo"));
    await until(() => expect(openDialog()?.textContent).toContain("Undo this publish?"));
    expect(openDialog()?.textContent).toContain("“Update Navigation”");
    await click(byText(openDialog()!, "button", "Keep it"));
    await until(() => expect(openDialog()).toBeNull());
    expect(server.log.some((entry) => entry.path === `/api/sites/${siteId}/revert`)).toBe(false);
  });

  it("undoes the publish it just made", async () => {
    const { server, siteId } = await openWithOneChange();
    const dialog = await openPublish();
    await click(byText(dialog, "button", "Publish 1 change"));
    await until(() => expect(byText(document, ".g-toast button", "Undo")).not.toBeNull());
    const published = server.log.find((entry) => entry.method === "POST" && entry.path === `/api/sites/${siteId}/publish`);

    await click(byText(document, ".g-toast button", "Undo"));
    await until(() => expect(openDialog()?.textContent).toContain("Undo this publish?"));
    await click(byText(openDialog()!, "button", "Undo this publish"));

    await until(() => expect(document.body.textContent).toContain("Publish undone"));
    const reverted = server.log.find((entry) => entry.path === `/api/sites/${siteId}/revert`);
    const history = JSON.parse(String((await server.handle({ method: "GET", url: `/api/sites/${siteId}/history`, headers: {} })).body)) as { items: Array<{ commit: string; message: string }> };
    expect(published).toBeDefined();
    expect(reverted?.body).toEqual({ commit: history.items[1]?.commit });
    expect(history.items[0]?.message).toBe("Undo “Update Navigation”");
  });
});
