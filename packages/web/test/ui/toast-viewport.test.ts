// @vitest-environment happy-dom
/**
 * Notifications are read out from standing live regions in the Notifications
 * region: a polite one, and an assertive one beside it for errors. One live
 * region inside another is read twice or not at all, depending on the reader.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { notify, useToasts } from "@/lib/stores/toasts";
import { ToastViewport } from "@/ui/ToastViewport";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LIVE = '[aria-live], [role="alert"], [role="status"], [role="log"], [role="marquee"], [role="timer"]';

let root: Root;
beforeEach(async () => {
  useToasts.setState({ toasts: [] });
  const container = document.createElement("div");
  document.body.replaceChildren(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(ToastViewport)));
});
afterEach(async () => {
  await act(async () => root.unmount());
});

const toast = (title: string) => [...document.querySelectorAll(".g-toast")].find((element) => element.querySelector(".g-toast__title")?.textContent === title)!;

describe("the notifications' live regions", () => {
  it("put an error in an assertive region beside the polite one, never one live region inside another", async () => {
    await act(async () => {
      notify({ tone: "success", title: "Saved" });
      notify({ tone: "danger", title: "Couldn't publish", body: "The host said no." });
    });
    const live = [...document.querySelectorAll(LIVE)];
    const region = document.querySelector('[role="region"][aria-label="Notifications"]');

    expect(live.filter((outer) => live.some((inner) => inner !== outer && outer.contains(inner)))).toEqual([]);
    expect(toast("Couldn't publish").parentElement?.getAttribute("aria-live")).toBe("assertive");
    expect(toast("Saved").parentElement?.getAttribute("aria-live")).toBe("polite");
    expect(toast("Couldn't publish").parentElement?.parentElement).toBe(region);
    expect(toast("Saved").parentElement?.parentElement).toBe(region);
  });
});
