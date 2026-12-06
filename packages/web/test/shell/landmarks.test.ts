// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderApp, startServer, until, type Rendered } from "../install/harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

describe("the screens outside the app frame", () => {
  it.each([
    ["sign-in", "hosted", "/login", "Sign in to edit."],
    ["first run", "hosted-setup", "/setup", "Open the setup link to begin."],
    ["opening a site", "local", "/open", ""],
  ] as const)("%s has a main landmark, and the notifications are a named region", async (_name, mode, path, words) => {
    const server = await startServer(mode === "local" ? { mode: "local" } : { mode: "hosted", setup: mode === "hosted" ? "done" : "password" });
    page = await renderApp(server, path);
    await until(() => expect(document.querySelector("main")).not.toBeNull());
    if (words) await until(() => expect(page?.text()).toContain(words));
    expect(document.querySelectorAll("main")).toHaveLength(1);
    const region = document.querySelector(".g-toast-region");
    expect(region?.getAttribute("role")).toBe("region");
    expect(region?.getAttribute("aria-label")).toBe("Notifications");
  });
});
