// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SidebarPreference } from "@galley/core/install/accounts";
import { byText, click, field, renderApp, startServer, submit, type, until, type MockServer, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

type Handler = (request: { body?: unknown }) => unknown;

async function openSite(options: { hosted?: boolean; failSaves?: boolean } = {}): Promise<MockServer> {
  const server = await startServer({
    mode: options.hosted ? "hosted" : "local",
    ...(options.hosted ? { setup: "done" as const, role: "editor" as const } : {}),
    ...(options.failSaves
      ? {
          handlers: (handlers: Record<string, Handler>) => ({
            ...handlers,
            "PATCH /api/account": (request: { body?: { sidebar?: unknown } }) => {
              if (request.body?.sidebar !== undefined) throw new Error("disk full");
              return handlers["PATCH /api/account"]?.(request);
            },
          }),
        }
      : {}),
  });
  const siteId = options.hosted ? server.install?.site.id : [...server.backend.sites.values()][0]?.id;
  if (!siteId) throw new Error("The mock has no site");
  page = await renderApp(server, `/sites/${siteId}`);
  await until(() => expect(document.querySelector('nav.app-sidebar button[title="Site settings"]')).not.toBeNull());
  return server;
}

function viewsButton(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>('nav.app-sidebar button[aria-label="Sidebar view"]');
}

async function chooseInMenu(name: string): Promise<void> {
  await click(viewsButton());
  await until(() => expect(byText(document.body, '[role="menu"] [role^="menuitem"]', name)).not.toBeNull());
  await click(byText(document.body, '[role="menu"] [role^="menuitem"]', name));
}

async function customize(): Promise<void> {
  await chooseInMenu("Customize sidebar");
  await until(() => expect(document.querySelector("nav.app-sidebar .app-nav__row")).not.toBeNull());
}

function button(label: string): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>(`nav.app-sidebar button[aria-label="${label}"]`);
}

async function press(label: string): Promise<void> {
  const target = button(label);
  target?.focus();
  await click(target);
}

function said(): string {
  return document.querySelector('nav.app-sidebar [role="status"]')?.textContent ?? "";
}

function settingsRows(): string[] {
  return [...document.querySelectorAll<HTMLElement>('nav.app-sidebar [role="group"][aria-label="Site settings"] [data-row]')].map((row) => row.dataset.row ?? "");
}

function hiddenRows(): string[] {
  return [...document.querySelectorAll<HTMLElement>('nav.app-sidebar [role="group"][aria-labelledby] [data-row]')].map((row) => row.dataset.row ?? "");
}

function kept(): SidebarPreference | undefined {
  return (JSON.parse(localStorage.getItem("galley.ui") ?? "{}") as { state?: { sidebar?: SidebarPreference } }).state?.sidebar;
}

function accountSaves(server: MockServer): SidebarPreference[] {
  return server.log.filter((entry) => entry.method === "PATCH" && entry.path === "/api/account").map((entry) => (entry.body as { sidebar: SidebarPreference }).sidebar);
}

describe("customizing the sidebar", () => {
  it("moves a row with buttons that keep focus, and says where it went", async () => {
    await openSite();
    await customize();
    expect(settingsRows()).toEqual(["online", "brand", "redirects", "scripts", "plugins", "settings"]);
    expect(document.querySelector("nav.app-sidebar a[href$='/brand']")).toBeNull();

    await press("Move Brand up");
    expect(settingsRows().slice(0, 2)).toEqual(["brand", "online"]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Move Brand up");
    expect(button("Move Brand up")?.getAttribute("aria-disabled")).toBe("true");
    expect(said()).toBe("Brand moved up, 1 of 6");

    await press("Move Brand up");
    expect(settingsRows().slice(0, 2)).toEqual(["brand", "online"]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Move Brand up");

    await press("Move Brand down");
    await press("Move Brand down");
    expect(settingsRows().slice(0, 3)).toEqual(["online", "redirects", "brand"]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Move Brand down");
    expect(said()).toBe("Brand moved down, 3 of 6");
  });

  it("hides a row into the Hidden tray and shows it again in its place", async () => {
    await openSite();
    await customize();
    await press("Hide Brand");
    expect(settingsRows()).not.toContain("brand");
    expect(hiddenRows()).toEqual(["brand"]);
    expect(said()).toBe("Brand hidden");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Hide Redirects");

    await press("Show Brand");
    expect(hiddenRows()).toEqual([]);
    expect(settingsRows()).toEqual(["online", "brand", "redirects", "scripts", "plugins", "settings"]);
    expect(said()).toBe("Brand shown");
  });

  it("ends with Done or Escape, and the rows go back to being links", async () => {
    await openSite();
    await customize();
    await press("Hide Brand");
    await click(byText(document, "nav.app-sidebar button", "Done"));
    expect(document.querySelector("nav.app-sidebar .app-nav__row")).toBeNull();
    expect(document.activeElement).toBe(viewsButton());
    expect(document.querySelector("nav.app-sidebar a[title='Redirects']")).not.toBeNull();
    expect(document.querySelector("nav.app-sidebar a[title='Brand']")).toBeNull();

    await customize();
    const { act } = await import("react");
    await act(async () => {
      button("Hide Redirects")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector("nav.app-sidebar .app-nav__row")).toBeNull();
  });

  it("is kept in this browser where there is no account", async () => {
    await openSite();
    await customize();
    await press("Hide Brand");
    expect(kept()).toMatchObject({ showing: { kind: "custom" }, custom: { hidden: ["brand"] } });
  });

  it("is saved with the account on a hosted install, the latest change last", async () => {
    const server = await openSite({ hosted: true });
    await customize();
    await press("Hide Brand");
    await press("Hide Redirects");
    await until(() => expect(accountSaves(server).at(-1)).toMatchObject({ showing: { kind: "custom" }, custom: { hidden: ["brand", "redirects"] } }));
    expect(accountSaves(server).length).toBeLessThanOrEqual(2);
    expect(kept()?.custom.hidden ?? []).toEqual([]);
  });

  it("says when the account couldn't keep it, and goes back to what the server has", async () => {
    const server = await openSite({ hosted: true, failSaves: true });
    const metaLoads = () => server.log.filter((entry) => entry.path === "/api/meta").length;
    const before = metaLoads();
    await customize();
    await press("Hide Brand");
    await until(() => expect(page?.text()).toContain("Couldn’t save your sidebar"));
    await until(() => expect(metaLoads()).toBeGreaterThan(before));
    await until(() => expect(document.querySelector("nav.app-sidebar a[title='Brand'], nav.app-sidebar [data-row='brand'] button[aria-label='Hide Brand']")).not.toBeNull());
  });
});

describe("the Sidebar view menu", () => {
  it("checks the view showing, keeps a saved view, and deletes it without moving anything", async () => {
    await openSite();
    await click(viewsButton());
    await until(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
    const checked = () => [...document.querySelectorAll('[role="menu"] [role="menuitemradio"][aria-checked="true"]')].map((item) => item.textContent?.trim());
    expect(checked()).toEqual(["Everything"]);
    await click(byText(document.body, '[role="menu"] [role="menuitemradio"]', "Simple"));

    await until(() => expect(document.querySelector("nav.app-sidebar a[title='Forms']")).toBeNull());
    expect(document.querySelector("nav.app-sidebar a[title='Media']")).not.toBeNull();
    expect(document.querySelector("nav.app-sidebar a[title='Proof']")).not.toBeNull();
    expect(document.querySelector('nav.app-sidebar button[title="Site settings"]')).toBeNull();

    await chooseInMenu("Save this view…");
    await until(() => expect(field(document, "Name")).not.toBeNull());
    const name = field(document, "Name");
    await type(name, "  Writing  ");
    await submit(name);
    await click(viewsButton());
    await until(() => expect(checked()).toEqual(["Writing"]));
    expect(byText(document.body, '[role="menu"] [role="menuitem"]', "Delete view “Writing”")).not.toBeNull();
    expect(kept()?.saved).toEqual([{ name: "Writing", order: [], hidden: expect.arrayContaining(["forms", "brand"]) }]);

    await click(byText(document.body, '[role="menu"] [role="menuitem"]', "Delete view “Writing”"));
    expect(document.querySelector("nav.app-sidebar a[title='Forms']")).toBeNull();
    await click(viewsButton());
    await until(() => expect(checked()).toEqual(["Custom"]));
  });

  it("offers no customizing in the rail", async () => {
    await openSite();
    await click(document.querySelector("nav.app-sidebar button[aria-label='Collapse sidebar']"));
    await click(viewsButton());
    await until(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
    expect(byText(document.body, '[role="menu"] [role="menuitem"]', "Customize sidebar")).toBeNull();
    expect(byText(document.body, '[role="menu"] [role="menuitemradio"]', "Everything")).not.toBeNull();
  });
});
