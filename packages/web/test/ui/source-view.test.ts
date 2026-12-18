// @vitest-environment happy-dom
/** The Source tab is where the page's file path lives now that the form pane no longer shows it. */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditResult, Entry } from "@galley/core/types";

/** The editor, as a plain control: `type` is what typing in it does. */
const editor = vi.hoisted(() => ({ type: null as ((text: string) => void) | null }));
vi.mock("@/ui/form/CodeEditor", async () => {
  const { createElement } = await import("react");
  return {
    CodeEditor: ({ onChange }: { onChange: (text: string) => void }) => {
      editor.type = onChange;
      return createElement("textarea");
    },
  };
});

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

  it("saves what was typed and not yet saved as soon as the person leaves, and leaving waits for that save", async () => {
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
    let reply = () => {};
    const saveRaw = vi.fn((_text: string) => new Promise<EditResult>((resolve) => (reply = () => resolve({ entry: {} as Entry, applied: 1, refused: [] }))));
    const value = { store: { actions: { saveRaw } }, siteId: "caddow", entryPath: "src/content/pages/index.md", media: null, select: none, pickImage: async () => null, preview: none };
    const leave: { current: (() => Promise<void>) | null } = { current: null };
    await act(async () =>
      root.render(
        createElement(RawIntlProvider, { value: currentIntl() }, createElement(FormContext.Provider, { value: value as never }, createElement(SourceView, { raw: "---\ntitle: Home\n---\n", format: "markdown", leave }))),
      ),
    );
    unmount = async () => act(async () => root.unmount());

    // Typed, and the person goes back to the form before the save would start by itself.
    await act(async () => editor.type?.("---\ntitle: Moved\n---\n"));
    let left = false;
    const leaving = leave.current?.().then(() => {
      left = true;
    });
    expect(leaving).toBeDefined();
    expect(saveRaw.mock.calls).toEqual([["---\ntitle: Moved\n---\n"]]);
    await act(async () => undefined);
    expect(left).toBe(false);
    await act(async () => {
      reply();
      await leaving;
    });
    expect(left).toBe(true);
    await unmount();
    unmount = null;
    expect(saveRaw).toHaveBeenCalledTimes(1);
  });
});
