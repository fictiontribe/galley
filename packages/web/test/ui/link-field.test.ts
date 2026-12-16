// @vitest-environment happy-dom
/** A link field can take a file from the site's media, so nobody types a document's path by hand. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const file = (name: string, type: string) => ({ path: `public/resources/${name}`, url: `/resources/${name}`, name, size: 2048, type, modifiedAt: 1, status: "clean" });
const media = { dir: "public/resources", publicPath: "/resources", roots: [{ dir: "public/resources", publicPath: "/resources" }, { dir: "public", publicPath: "/" }] };
let unmount: (() => Promise<void>) | null = null;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ items: [file("prices.xlsx", XLSX), file("team.png", "image/png")] }), { headers: { "content-type": "application/json" } }));
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  vi.unstubAllGlobals();
});

async function linkField(value: string) {
  const [{ createElement, act }, { createRoot }, { RawIntlProvider }, { currentIntl }, { UrlField }, { FormContext }, { createFormStore }] = await Promise.all([
    import("react"),
    import("react-dom/client"),
    import("react-intl"),
    import("../../src/lib/intl"),
    import("../../src/features/content/fields/UrlField"),
    import("../../src/features/content/form/context"),
    import("../../src/features/content/form/store"),
  ]);
  const container = document.createElement("div");
  const root = createRoot(container);
  const none = () => undefined;
  const entryPath = "src/content/resources/prices.md";
  const store = createFormStore({ path: entryPath, data: { file: value }, body: null, hash: "h1", issues: [], fields: [] } as never, { send: () => new Promise(none) } as never);
  const context = { store, siteId: "site-1", entryPath, media, select: none, pickImage: async () => null, preview: none };

  document.body.replaceChildren(container);
  await act(async () => root.render(createElement(RawIntlProvider, { value: currentIntl() }, createElement(FormContext.Provider, { value: context as never }, createElement(UrlField, { field: { key: "file", label: "File", type: "url", required: true, source: "config" }, path: ["file"] })))));
  unmount = async () => act(async () => root.unmount());
  const click = async (element: Element | null | undefined) => {
    expect(element).toBeTruthy();
    await act(async () => (element as HTMLElement).click());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  };
  return { container, store, click };
}

describe("a link field", () => {
  it("puts a chosen file's address in the field", async () => {
    const { container, store, click } = await linkField("/about/");

    expect(container.querySelector("dialog")).toBeNull();
    await click(container.querySelector('button[aria-label="Choose or upload a file"]'));
    const dialog = container.querySelector("dialog")!;

    expect(dialog.textContent).toContain("Choose a file");
    // Every kind of file is offered, and nothing to do with making a picture.
    expect([...dialog.querySelectorAll('[role="option"]')].map((option) => option.getAttribute("id"))).toEqual(["media-public/resources/prices.xlsx", "media-public/resources/team.png"]);
    expect(dialog.textContent).not.toContain("Generate");
    expect(dialog.querySelector('input[type="file"]')!.getAttribute("accept")).toContain(".xlsx");
    await click(dialog.querySelector('[role="option"]'));
    await click([...dialog.querySelectorAll("button")].find((button) => button.textContent === "Use file"));

    expect(store.getState().data).toEqual({ file: "/resources/prices.xlsx" });
    expect(container.querySelector("dialog")).toBeNull();
    // The link is now a document's: it opens from the app's copy, not as a page in the preview.
    expect(container.querySelector('a[aria-label="Open the file"]')!.getAttribute("href")).toContain("/raw?path=public%2Fresources%2Fprices.xlsx");
    expect(container.querySelector('button[aria-label="Show in the preview"]')).toBeNull();
  });

  it("keeps showing a page in the preview, and copes with a half-typed address", async () => {
    const { container } = await linkField("/50%");

    expect(container.querySelector('button[aria-label="Show in the preview"]')).toBeTruthy();
    expect(container.querySelector('a[aria-label="Open the file"]')).toBeNull();
  });
});
