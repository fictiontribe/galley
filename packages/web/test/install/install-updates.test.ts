// @vitest-environment happy-dom
/**
 * Release update status on the Install page: up-to-date, available update with
 * release notes and manual upgrade commands, schema-upgrade backup warning and
 * custom-image note, manual "Check now", disabled updates, and error display.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { VERSION } from "@galley/core/brand";
import { INSTALL_SCHEMA_VERSION, type InstallUpdateInfo } from "@galley/core/install/types";
import { byText, click, renderApp, startServer, until, type MockServer, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

function calls(server: MockServer, method: string, path: string) {
  return server.log.filter((entry) => entry.method === method && entry.path === path);
}

async function openWithUpdate(update?: InstallUpdateInfo): Promise<MockServer> {
  const server = await startServer({ mode: "hosted", setup: "done" });
  server.backend.authenticated = true;
  if (update && server.install) {
    server.install.update = update;
  }
  page = await renderApp(server, "/install");
  await until(() => expect(page?.text()).toContain("What is stored where"));
  return server;
}

describe("Install page release updates", () => {
  it("shows the current version, Up to date, and Check now when up to date", async () => {
    await openWithUpdate();
    const text = page?.text() ?? "";
    expect(text).toContain(VERSION);
    expect(text).toContain("Up to date");
    expect(byText(document, "button", "Check now")).not.toBeNull();
    expect(text).not.toContain("Update available");
    expect(text).not.toContain("galley host upgrade");
    expect(text).not.toContain("docker compose pull");
  });

  it("shows the available update, release notes link, manual upgrade commands, and no banned words", async () => {
    await openWithUpdate({
      enabled: true,
      current: VERSION,
      latest: "0.6.0",
      available: true,
      publishedAt: "2026-12-10T12:00:00Z",
      releaseUrl: "https://github.com/galley-cms/galley/releases/tag/v0.6.0",
      schemaVersion: INSTALL_SCHEMA_VERSION,
      schemaUpgrade: false,
      checkedAt: "2026-12-17T12:00:00Z",
      pinned: false,
      error: null,
    });
    const text = page?.text() ?? "";
    expect(text).toContain("Update available: 0.6.0");
    const link = byText<HTMLAnchorElement>(document, "a", /Release notes/);
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe("https://github.com/galley-cms/galley/releases/tag/v0.6.0");
    expect(text).toContain("galley host upgrade");
    expect(text).toContain("docker compose pull");
    for (const word of ["commit", "branch", "deploy", "container", "token"]) {
      expect(text.toLowerCase()).not.toContain(word);
    }
    expect(text.toLowerCase()).not.toContain("this computer");
  });

  it("shows the data-folder backup warning on schema upgrades and the custom image note when pinned", async () => {
    await openWithUpdate({
      enabled: true,
      current: VERSION,
      latest: "0.6.0",
      available: true,
      publishedAt: "2026-12-10T12:00:00Z",
      releaseUrl: "https://github.com/galley-cms/galley/releases/tag/v0.6.0",
      schemaVersion: INSTALL_SCHEMA_VERSION + 1,
      schemaUpgrade: true,
      checkedAt: "2026-12-17T12:00:00Z",
      pinned: true,
      error: null,
    });
    const text = page?.text() ?? "";
    expect(text).toContain("data folder");
    expect(text).toContain("Download a backup");
    expect(text).toContain("custom image");
  });

  it("checks for updates on demand when clicking Check now and updates the page in place", async () => {
    const server = await openWithUpdate();
    expect(page?.text()).toContain("Up to date");
    expect(page?.text()).not.toContain("Update available");

    server.install!.nextUpdate = {
      enabled: true,
      current: VERSION,
      latest: "0.6.0",
      available: true,
      publishedAt: "2026-12-10T12:00:00Z",
      releaseUrl: "https://github.com/galley-cms/galley/releases/tag/v0.6.0",
      schemaVersion: INSTALL_SCHEMA_VERSION,
      schemaUpgrade: false,
      checkedAt: new Date().toISOString(),
      pinned: false,
      error: null,
    };

    await click(byText(document, "button", "Check now"));
    await until(() => expect(page?.text()).toContain("Update available: 0.6.0"));
    expect(calls(server, "POST", "/api/install/updates/check")).toHaveLength(1);
    expect(page?.text()).not.toContain("Up to date");
  });

  it("hides update status and Check now when release checks are disabled", async () => {
    await openWithUpdate({
      enabled: false,
      current: VERSION,
      pinned: false,
    });
    const text = page?.text() ?? "";
    expect(text).toContain(VERSION);
    expect(text).not.toContain("Up to date");
    expect(text).not.toContain("Update available");
    expect(byText(document, "button", "Check now")).toBeNull();
  });

  it("shows the error message cleanly while keeping Check now clickable", async () => {
    const server = await openWithUpdate({
      enabled: true,
      current: VERSION,
      latest: null,
      available: false,
      publishedAt: null,
      releaseUrl: null,
      schemaVersion: null,
      schemaUpgrade: false,
      checkedAt: "2026-12-17T12:00:00Z",
      pinned: false,
      error: "The release feed did not answer in time.",
    });
    const text = page?.text() ?? "";
    expect(text).toContain("The release feed did not answer in time.");
    expect(text).not.toContain("Up to date");
    const button = byText<HTMLButtonElement>(document, "button", "Check now");
    expect(button).not.toBeNull();
    expect(button?.disabled).toBe(false);

    server.install!.nextUpdate = {
      enabled: true,
      current: VERSION,
      latest: VERSION,
      available: false,
      publishedAt: null,
      releaseUrl: null,
      schemaVersion: INSTALL_SCHEMA_VERSION,
      schemaUpgrade: false,
      checkedAt: new Date().toISOString(),
      pinned: false,
      error: null,
    };
    await click(button);
    await until(() => expect(page?.text()).toContain("Up to date"));
    expect(calls(server, "POST", "/api/install/updates/check")).toHaveLength(1);
  });
});
