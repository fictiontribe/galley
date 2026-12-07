// @vitest-environment happy-dom
/**
 * Notifications are read out from standing live regions in the Notifications
 * region: a polite one, and an assertive one beside it for errors. One live
 * region inside another is read twice or not at all, depending on the reader.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RawIntlProvider } from "react-intl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { currentIntl } from "@/lib/intl";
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
  await act(async () => root.render(createElement(RawIntlProvider, { value: currentIntl() }, createElement(ToastViewport))));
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

/** The words a control's aria-describedby points at, in order. */
const description = (element: Element) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ");

describe("a toast's actions", () => {
  it("are described by the toast's title and body, so Undo says what it undoes", async () => {
    await act(async () => {
      notify({ tone: "success", title: "Published", body: "1 change is live.", action: { label: "Undo", onClick: () => {} }, also: { label: "Version history", onClick: () => {} } });
      notify({ tone: "neutral", title: "Copied", action: { label: "Open", onClick: () => {} } });
    });
    const button = (title: string, label: string) => [...toast(title).querySelectorAll("button")].find((element) => element.textContent === label)!;

    expect(description(button("Published", "Undo"))).toBe("Published 1 change is live.");
    expect(description(button("Published", "Version history"))).toBe("Published 1 change is live.");
    expect(description(button("Copied", "Open"))).toBe("Copied");
  });
});

describe("a toast that takes focus", () => {
  it("sits outside the live lists, so focus reads it once, and its Undo is described by its words", async () => {
    await act(async () => {
      notify({ tone: "success", title: "Published", body: "1 change is live.", focus: true, action: { label: "Undo", onClick: () => {} } });
    });
    const published = toast("Published");
    const undo = [...published.querySelectorAll("button")].find((element) => element.textContent === "Undo")!;

    expect(published.closest(LIVE)).toBeNull();
    expect(published.closest('[role="region"][aria-label="Notifications"]')).not.toBeNull();
    expect(document.activeElement).toBe(undo);
    expect(description(undo)).toBe("Published 1 change is live.");
  });

  it("stays in a live list when it has no action to take the focus", async () => {
    await act(async () => {
      notify({ tone: "success", title: "Saved", focus: true });
    });
    expect(toast("Saved").parentElement?.getAttribute("aria-live")).toBe("polite");
  });
});
