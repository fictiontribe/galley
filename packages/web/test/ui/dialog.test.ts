// @vitest-environment happy-dom
/**
 * A dialog hands focus back to what opened it when it closes. When that is
 * gone, or was only the page itself, focus goes to the screen (#main), never
 * to nowhere.
 */
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Dialog } from "@/ui/Dialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => {
  const container = document.createElement("div");
  document.body.replaceChildren(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
});

const show = (state: { open: boolean; opener: boolean }) =>
  act(async () =>
    root.render(
      h(
        "main",
        { id: "main", tabIndex: -1 },
        state.opener ? h("button", { id: "opener" }, "Rename") : null,
        h(Dialog, { open: state.open, onClose: () => {}, title: "Rename page" }, h("input", { "aria-label": "Name" })),
      ),
    ),
  );

describe("a dialog closing", () => {
  it("hands focus back to the control that opened it", async () => {
    await show({ open: false, opener: true });
    document.getElementById("opener")!.focus();
    await show({ open: true, opener: true });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Name");

    await show({ open: false, opener: true });
    expect(document.activeElement?.id).toBe("opener");
  });

  it("hands focus to the screen when the control that opened it has gone", async () => {
    await show({ open: false, opener: true });
    document.getElementById("opener")!.focus();
    await show({ open: true, opener: true });
    await show({ open: true, opener: false });

    await show({ open: false, opener: false });
    expect(document.activeElement?.id).toBe("main");
  });

  it("hands focus to the screen when nothing had focus before it opened", async () => {
    await show({ open: false, opener: true });
    expect(document.activeElement).toBe(document.body);
    await show({ open: true, opener: true });

    await show({ open: false, opener: true });
    expect(document.activeElement?.id).toBe("main");
  });
});
