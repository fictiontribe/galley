// @vitest-environment happy-dom
/**
 * A custom role narrows what the app shows a person: the sidebar, the
 * palette and a screen's address. A person's own sidebar narrows only their
 * sidebar. The mock's meta is given the custom role and the sidebar here, as
 * the server's GET /api/meta carries them.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CustomRole, SidebarPreference } from "@galley/core/install/accounts";
import { HOST_INFO } from "@galley/core/redirects-info";
import { renderApp, settle, startServer, until, type MockServer, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

const NOT_YOURS = "This isn’t part of your account.";
const WRITERS: CustomRole = { id: "writers", name: "Writers", base: "editor", screens: ["media", "history"] };

type Handler = (request: unknown) => unknown;

async function openAs(account: { customRole?: CustomRole; sidebar?: SidebarPreference }, path = "", more: Record<string, (answer: unknown) => unknown> = {}): Promise<{ server: MockServer; base: string }> {
  const server = await startServer({
    mode: "hosted",
    setup: "done",
    role: "editor",
    handlers: (handlers) => {
      const meta = handlers["GET /api/meta"] as Handler;
      const patched = Object.fromEntries(
        Object.entries(more).map(([key, patch]) => {
          const handler = handlers[key as keyof typeof handlers] as Handler;
          return [key, async (request: unknown) => patch(await handler(request))];
        }),
      );
      return {
        ...handlers,
        ...patched,
        "GET /api/meta": async (request: unknown) => {
          const answer = (await meta(request)) as { account?: object };
          return answer.account ? { ...answer, account: { ...answer.account, ...account } } : answer;
        },
      };
    },
  });
  const base = `/sites/${server.install?.site.id ?? ""}`;
  page = await renderApp(server, `${base}${path}`);
  return { server, base };
}

function sidebarLinks(): string[] {
  return [...document.querySelectorAll<HTMLAnchorElement>("nav.app-sidebar a.app-nav__item")].map((link) => link.getAttribute("title") ?? "");
}

async function openPalette(): Promise<string[]> {
  const { act } = await import("react");
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
  });
  await until(() => expect(document.querySelector('[role="listbox"][aria-label="Results"]')).not.toBeNull());
  return [...document.querySelectorAll('[role="option"] .app-palette__label')].map((label) => label.textContent ?? "");
}

describe("a custom role", () => {
  it("leaves the screens it doesn't show out of the sidebar and the palette, and keeps Site home, Proof and the collections", async () => {
    const { base } = await openAs({ customRole: WRITERS });
    await until(() => expect(document.querySelector(`nav.app-sidebar a[href^="${base}/c/"]`)).not.toBeNull());
    const sidebar = sidebarLinks();
    expect(sidebar).toEqual(expect.arrayContaining(["Site home", "Proof", "Version history", "Media"]));
    for (const left of ["Forms", "Search & AI", "Languages", "Brand", "Redirects"]) expect(sidebar).not.toContain(left);
    expect(document.querySelector('nav.app-sidebar button[title="Site settings"]')).toBeNull();

    const palette = await openPalette();
    expect(palette).toEqual(expect.arrayContaining(["Site home", "Open the proof", "Version history", "Media"]));
    for (const left of ["Forms", "Inbox", "Brand", "Search & AI", "Site settings"]) expect(palette).not.toContain(left);
    const collection = document.querySelector<HTMLAnchorElement>(`nav.app-sidebar a[href^="${base}/c/"]`)?.getAttribute("title") ?? "";
    expect(palette).toContain(collection);
  });

  it("shows “not part of your account” at the address of a screen it doesn't show", async () => {
    await openAs({ customRole: WRITERS }, "/brand");
    await until(() => expect(page?.text()).toContain(NOT_YOURS));
  });

  it("leaves out the inbox with Forms", async () => {
    await openAs({ customRole: WRITERS }, "/inbox");
    await until(() => expect(page?.text()).toContain(NOT_YOURS));
  });

  it("opens a screen it shows", async () => {
    const { base } = await openAs({ customRole: WRITERS }, "/history");
    await until(() => expect(document.querySelector(`nav.app-sidebar a[href="${base}/history"]`)?.getAttribute("aria-current")).toBe("page"));
    await settle();
    expect(page?.text()).not.toContain(NOT_YOURS);
  });

  it("opens Proof", async () => {
    await openAs({ customRole: WRITERS }, "/proof");
    await until(() => expect(document.querySelector('nav.app-sidebar a[title="Proof"]')?.getAttribute("aria-current")).toBe("page"));
    await settle();
    expect(page?.text()).not.toContain(NOT_YOURS);
  });

  it("offers no way from Site home to a screen it doesn't show", async () => {
    const historyLink = (base: string) => document.querySelector(`main a[href="${base}/history"]`);
    const shown = await openAs({ customRole: WRITERS });
    await until(() => expect(historyLink(shown.base)).not.toBeNull());
    await page?.unmount();
    const hidden = await openAs({ customRole: { ...WRITERS, screens: ["media"] } });
    await until(() => expect(document.querySelector(`nav.app-sidebar a[href^="${hidden.base}/c/"]`)).not.toBeNull());
    await settle();
    expect(historyLink(hidden.base)).toBeNull();
  });

  it("offers no way from Redirects to Online when it doesn't show Online", async () => {
    const fromOnline = {
      "GET /api/sites/:siteId/redirects": (answer: unknown) => ({
        ...(answer as object),
        host: { id: "netlify", from: "deploy" },
        hostInfo: { ...HOST_INFO.netlify, file: "public/_redirects" },
        usage: { static: 0, dynamic: 0, total: 0, leftOut: [], over: false },
        derived: { path: "public/_redirects", state: "in-step" },
      }),
    };
    const onlineLink = (base: string) => document.querySelector(`main a[href="${base}/online"]`);
    const shown = await openAs({ customRole: { ...WRITERS, screens: ["redirects", "online"] } }, "/redirects", fromOnline);
    await until(() => expect(onlineLink(shown.base)).not.toBeNull());
    await page?.unmount();
    const hidden = await openAs({ customRole: { ...WRITERS, screens: ["redirects"] } }, "/redirects", fromOnline);
    await until(() => expect(document.querySelector(`nav.app-sidebar a[href="${hidden.base}/redirects"]`)?.getAttribute("aria-current")).toBe("page"));
    await settle();
    expect(page?.text()).not.toContain(NOT_YOURS);
    expect(onlineLink(hidden.base)).toBeNull();
  });

  it("shows the inbox with Forms", async () => {
    const { base } = await openAs({ customRole: { ...WRITERS, screens: ["forms"] } }, "/inbox");
    await until(() => expect(document.querySelector(`nav.app-sidebar a[href="${base}/forms"]`)?.getAttribute("aria-current")).toBe("page"));
    await settle();
    expect(page?.text()).not.toContain(NOT_YOURS);
  });
});

describe("a screen the person hid from their own sidebar", () => {
  const hidBrand: SidebarPreference = { showing: { kind: "custom" }, custom: { order: [], hidden: ["brand"] }, saved: [] };

  it("is left out of the sidebar only: it still opens by its address and is still in the palette", async () => {
    const { base } = await openAs({ sidebar: hidBrand }, "/brand");
    await until(() => expect(document.querySelector(`nav.app-sidebar a[href="${base}/redirects"]`)).not.toBeNull());
    expect(document.querySelector(`nav.app-sidebar a[href="${base}/brand"]`)).toBeNull();
    await settle();
    expect(page?.text()).not.toContain(NOT_YOURS);
    expect(await openPalette()).toContain("Brand");
  });
});
