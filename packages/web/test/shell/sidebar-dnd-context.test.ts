// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, field, renderApp, startServer, submit, type, until, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  document.body.classList.remove("app-dragging");
  vi.unstubAllGlobals();
});

async function openSite(): Promise<string> {
  const server = await startServer({ mode: "local" });
  const site = [...server.backend.sites.values()][0];
  if (!site) throw new Error("The local mock has no sites");
  page = await renderApp(server, `/sites/${site.id}`);
  await until(() => expect(document.querySelector('nav.app-sidebar a[data-row="media"]')).not.toBeNull());
  return site.id;
}

function groupRows(group: string): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(`nav.app-sidebar [data-row][data-group="${group}"]`)];
}

function groupKeys(group: string): string[] {
  return groupRows(group).map((el) => el.dataset.row ?? "");
}

function stubGroupRects(group: string): void {
  const rows = groupRows(group);
  rows.forEach((el, index) => {
    const top = 100 + index * 32;
    const rect = {
      top,
      bottom: top + 30,
      left: 8,
      right: 224,
      width: 216,
      height: 30,
      x: 8,
      y: top,
      toJSON: () => ({}),
    } as DOMRect;
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue(rect);
  });
}

function viewsButton(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>('nav.app-sidebar button[data-action="views"]');
}

function viewPillText(): string {
  return viewsButton()?.querySelector(".app-views__name")?.textContent?.trim() ?? "";
}

async function rightClick(target: Element | null, clientX = 90, clientY = 180): Promise<void> {
  if (!target) throw new Error("Missing context menu target");
  await act(async () => {
    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX, clientY }));
  });
}

describe("sidebar pointer drag-and-drop", () => {
  it("reorders normal sidebar items directly without navigating, while plain clicks still navigate", async () => {
    const siteId = await openSite();
    const before = groupKeys("content");
    expect(before.length).toBeGreaterThanOrEqual(3);
    const mediaIndex = before.indexOf("media");
    expect(mediaIndex).toBeGreaterThan(0);

    stubGroupRects("content");
    const mediaLink = document.querySelector<HTMLAnchorElement>('nav.app-sidebar a[data-row="media"]');
    expect(mediaLink?.getAttribute("draggable")).toBe("false");
    const startY = 100 + mediaIndex * 32 + 15;

    await act(async () => {
      mediaLink?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: 60, clientY: startY }));
    });
    await act(async () => {
      // Move above the first row's midpoint (top=100, height=30, mid=115).
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 64, clientY: 106 }));
    });

    expect(document.body.classList.contains("app-dragging")).toBe(true);
    expect(mediaLink?.classList.contains("app-nav__row--dragging")).toBe(true);
    expect(groupRows("content")[0]?.dataset.drop).toBe("before");

    let clickDefaultPrevented = false;
    await act(async () => {
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 64, clientY: 106 }));
      const clickEvent = new MouseEvent("click", { bubbles: true, cancelable: true });
      mediaLink?.dispatchEvent(clickEvent);
      clickDefaultPrevented = clickEvent.defaultPrevented;
    });

    expect(document.body.classList.contains("app-dragging")).toBe(false);
    expect(clickDefaultPrevented).toBe(true);
    expect(window.location.pathname).toBe(`/sites/${siteId}`);
    expect(groupKeys("content")[0]).toBe("media");
    expect(viewPillText()).toBe("Custom");

    // A normal click afterwards still navigates to Media (harness stubs HTMLAnchorElement.prototype.click for downloads, so dispatch a real click MouseEvent).
    await act(async () => {
      document.querySelector('nav.app-sidebar a[data-row="media"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    });
    await until(() => expect(window.location.pathname).toBe(`/sites/${siteId}/media`));
  });

  it("cancels an active pointer drag on Escape without reordering", async () => {
    await openSite();
    const before = groupKeys("content");
    const mediaIndex = before.indexOf("media");
    stubGroupRects("content");
    const mediaLink = document.querySelector<HTMLAnchorElement>('nav.app-sidebar a[data-row="media"]');

    await act(async () => {
      mediaLink?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 2, clientX: 60, clientY: 100 + mediaIndex * 32 + 15 }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 2, clientX: 60, clientY: 104 }));
    });
    expect(document.body.classList.contains("app-dragging")).toBe(true);

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(document.body.classList.contains("app-dragging")).toBe(false);
    expect(groupKeys("content")).toEqual(before);
  });

  it("supports both pointer drag and fixed HTML5 drag inside Customize sidebar mode", async () => {
    await openSite();
    await click(viewsButton());
    await until(() => expect(byText(document.body, '[role="menu"] [role="menuitem"]', "Customize sidebar")).not.toBeNull());
    await click(byText(document.body, '[role="menu"] [role="menuitem"]', "Customize sidebar"));
    await until(() => expect(document.querySelector('nav.app-sidebar .app-nav__row[data-row="brand"]')).not.toBeNull());

    // 1. Pointer drag inside Customize mode: drag Brand above Online in Site settings.
    expect(groupKeys("settings").slice(0, 2)).toEqual(["online", "brand"]);
    stubGroupRects("settings");
    const brandRow = document.querySelector<HTMLElement>('nav.app-sidebar .app-nav__row[data-row="brand"]');
    await act(async () => {
      brandRow?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 3, clientX: 50, clientY: 147 }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 3, clientX: 50, clientY: 105 }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 3, clientX: 50, clientY: 105 }));
    });
    expect(groupKeys("settings").slice(0, 2)).toEqual(["brand", "online"]);

    // 2. HTML5 drag inside Customize mode: sets text/plain + custom MIME, defers class mutation past dragstart, and drops cleanly.
    stubGroupRects("settings");
    const redirectsRow = document.querySelector<HTMLElement>('nav.app-sidebar .app-nav__row[data-row="redirects"]');
    const firstRow = document.querySelector<HTMLElement>('nav.app-sidebar .app-nav__row[data-row="brand"]');
    const stored = new Map<string, string>();
    const dataTransfer = {
      effectAllowed: "none",
      dropEffect: "none",
      setData: (typeName: string, value: string) => stored.set(typeName, value),
      getData: (typeName: string) => stored.get(typeName) ?? "",
    };

    const makeDrag = (typeName: string, clientY = 105) => {
      const event = new Event(typeName, { bubbles: true, cancelable: true }) as Event & { dataTransfer: typeof dataTransfer; clientY: number };
      Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
      Object.defineProperty(event, "clientY", { value: clientY });
      return event;
    };

    await act(async () => {
      redirectsRow?.dispatchEvent(makeDrag("dragstart", 175));
      // Must NOT synchronously add --dragging inside dragstart (prevents Chromium/WebKit drag abort).
      expect(redirectsRow?.classList.contains("app-nav__row--dragging")).toBe(false);
      expect(stored.get("application/x-galley-sidebar-row")).toBe("redirects");
      expect(stored.get("text/plain")).toBe("redirects");

      // dragover + drop work immediately even before requestAnimationFrame fires.
      firstRow?.dispatchEvent(makeDrag("dragover", 105));
      firstRow?.dispatchEvent(makeDrag("drop", 105));
      redirectsRow?.dispatchEvent(makeDrag("dragend", 105));
    });

    expect(groupKeys("settings").slice(0, 3)).toEqual(["redirects", "brand", "online"]);
  });
});

describe("sidebar right-click context menu and workspace switcher pill", () => {
  it("opens on a row, supports Move up/down, Hide, view switching, Customize, Save view, Hidden tray, and keyboard/outside close", async () => {
    await openSite();
    expect(viewPillText()).toBe("Everything");

    // Right-click Forms row.
    const formsRow = document.querySelector('nav.app-sidebar a[data-row="forms"]');
    await rightClick(formsRow, 110, 260);
    const menu = () => document.body.querySelector<HTMLElement>('.app-popover.g-menu [role="menu"]');
    await until(() => expect(menu()).not.toBeNull());

    expect(byText(document.body, '[role="menu"] [role="menuitem"]', "Move up")).not.toBeNull();
    expect(byText(document.body, '[role="menu"] [role="menuitem"]', "Move down")).not.toBeNull();
    expect(byText(document.body, '[role="menu"] [role="menuitem"]', "Hide Forms")).not.toBeNull();
    expect(byText(document.body, '[role="menu"] [role="menuitem"]', "Customize sidebar")).not.toBeNull();
    expect(byText(document.body, '[role="menu"] [role="menuitemradio"][aria-checked="true"]', "Everything")).not.toBeNull();
    expect(byText(document.body, '[role="menu"] [role="menuitem"]', "Save this view…")).not.toBeNull();

    // Keyboard navigation + Escape close.
    await act(async () => {
      menu()?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(document.activeElement?.textContent?.trim()).toBe("Move down");
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(menu()).toBeNull();

    // Move Forms up via context menu.
    const beforeOrder = groupKeys("content");
    const formsIdx = beforeOrder.indexOf("forms");
    await rightClick(document.querySelector('nav.app-sidebar a[data-row="forms"]'));
    await until(() => expect(menu()).not.toBeNull());
    await click(byText(document.body, '[role="menu"] [role="menuitem"]', "Move up"));
    expect(groupKeys("content").indexOf("forms")).toBe(formsIdx - 1);

    // Hide Forms via context menu.
    await rightClick(document.querySelector('nav.app-sidebar a[data-row="forms"]'));
    await until(() => expect(menu()).not.toBeNull());
    await click(byText(document.body, '[role="menu"] [role="menuitem"]', "Hide Forms"));
    expect(document.querySelector('nav.app-sidebar a[data-row="forms"]')).toBeNull();

    // Right-click fixed item (Proof) -> no row actions, has Customize + views.
    await rightClick(document.querySelector('nav.app-sidebar a[title="Proof"]'));
    await until(() => expect(menu()).not.toBeNull());
    expect(byText(document.body, '[role="menu"] [role="menuitem"]', "Move up")).toBeNull();
    expect(byText(document.body, '[role="menu"] [role="menuitem"]', "Customize sidebar")).not.toBeNull();

    // Enter Customize sidebar via context menu, then right-click hidden Forms row to show it again.
    await click(byText(document.body, '[role="menu"] [role="menuitem"]', "Customize sidebar"));
    await until(() => expect(document.querySelector('.app-nav__hidden [data-row="forms"]')).not.toBeNull());
    await rightClick(document.querySelector('.app-nav__hidden [data-row="forms"]'));
    await until(() => expect(menu()).not.toBeNull());
    expect(byText(document.body, '[role="menu"] [role="menuitem"]', "Show Forms")).not.toBeNull();
    expect(byText(document.body, '[role="menu"] [role="menuitem"]', "Done customizing")).not.toBeNull();
    await click(byText(document.body, '[role="menu"] [role="menuitem"]', "Show Forms"));
    expect(document.querySelector('.app-nav__hidden [data-row="forms"]')).toBeNull();

    // Exit Customize via context menu.
    await rightClick(document.querySelector('nav.app-sidebar a[title="Site home"]'));
    await until(() => expect(menu()).not.toBeNull());
    await click(byText(document.body, '[role="menu"] [role="menuitem"]', "Done customizing"));
    expect(document.querySelector("nav.app-sidebar .app-nav__row")).toBeNull();

    // Switch workspace view via context menu & verify pill updates.
    await rightClick(document.querySelector('nav.app-sidebar a[data-row="media"]'));
    await until(() => expect(menu()).not.toBeNull());
    await click(byText(document.body, '[role="menu"] [role="menuitemradio"]', "Simple"));
    expect(viewPillText()).toBe("Simple");
    expect(document.querySelector('nav.app-sidebar a[data-row="forms"]')).toBeNull();

    // Open Save this view dialog from context menu and save a custom workspace view.
    await rightClick(document.querySelector('nav.app-sidebar a[data-row="media"]'));
    await until(() => expect(menu()).not.toBeNull());
    await click(byText(document.body, '[role="menu"] [role="menuitem"]', "Save this view…"));
    await until(() => expect(field(document, "Name")).not.toBeNull());
    const input = field(document, "Name");
    await type(input, "Editorial");
    await submit(input);
    await until(() => expect(viewPillText()).toBe("Editorial"));

    // Outside pointerdown closes context menu.
    await rightClick(document.querySelector('nav.app-sidebar a[data-row="media"]'));
    await until(() => expect(menu()).not.toBeNull());
    await act(async () => {
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(menu()).toBeNull();
  });

  it("omits Customize sidebar from context menu when the sidebar is collapsed", async () => {
    await openSite();
    await click(document.querySelector("nav.app-sidebar button[aria-label='Collapse sidebar']"));
    await rightClick(document.querySelector('nav.app-sidebar a[data-row="media"]'));
    await until(() => expect(document.body.querySelector('.app-popover.g-menu [role="menu"]')).not.toBeNull());
    expect(byText(document.body, '[role="menu"] [role="menuitem"]', "Customize sidebar")).toBeNull();
    expect(byText(document.body, '[role="menu"] [role="menuitem"]', "Hide Media")).not.toBeNull();
    expect(byText(document.body, '[role="menu"] [role="menuitemradio"]', "Everything")).not.toBeNull();
  });
});
