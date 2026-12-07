// @vitest-environment happy-dom
/** The Source tab is where the page's file path lives now that the form pane no longer shows it. */
import { afterEach, describe, expect, it } from "vitest";

let unmount: (() => Promise<void>) | null = null;
afterEach(async () => {
  await unmount?.();
  unmount = null;
});

describe("the editor's Source tab", () => {
  it("names the file it shows", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const [{ createElement, act }, { createRoot }, { RawIntlProvider }, { currentIntl }, { SourceView }, { FormContext }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("react-intl"),
      import("../../src/lib/intl"),
      import("../../src/features/content/body/SourceView"),
      import("../../src/features/content/form/context"),
    ]);
    const container = document.createElement("div");
    document.body.replaceChildren(container);
    const root = createRoot(container);
    const none = () => undefined;
    const value = { store: {}, siteId: "caddow", entryPath: "src/content/pages/index.md", media: null, select: none, pickImage: async () => null, preview: none };
    await act(async () =>
      root.render(
        createElement(RawIntlProvider, { value: currentIntl() }, createElement(FormContext.Provider, { value: value as never }, createElement(SourceView, { raw: "---\ntitle: Home\n---\n", format: "markdown" }))),
      ),
    );
    unmount = async () => act(async () => root.unmount());

    const note = container.querySelector(".app-source__note");
    expect(note?.querySelector(".g-mono")?.textContent).toBe("src/content/pages/index.md");
    expect(note?.textContent).toContain("The whole file, src/content/pages/index.md, as text.");
  });
});
