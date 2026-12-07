/**
 * The language the app's own screens are shown in, on a local install: saved
 * by PATCH /api/settings into the settings file, read back by GET, kept
 * across a restart, and only ever one of the languages the app has.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createSettingsService } from "@galley/core/ai";
import { createApp } from "../src/app";
import { appOptions, buildServices, json, TOKEN } from "./helpers";

const homes: string[] = [];
afterAll(() => homes.forEach((home) => rmSync(home, { recursive: true, force: true })));

/** A server over a settings file in `home`; a second one over the same home is the app started again. */
function serve(home: string) {
  const app = createApp(buildServices({ settings: createSettingsService({ home, env: {} }) }), appOptions());

  return async (method: "GET" | "PATCH", body?: unknown) => {
    const response = await app.request("/api/settings", { method, headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

    return { status: response.status, body: await json(response) };
  };
}

function freshHome(): string {
  const home = mkdtempSync(join(tmpdir(), "galley-language-"));

  homes.push(home);
  return home;
}

describe("the app's language in settings", () => {
  it("is saved, read back, kept when other settings change and across a restart, and cleared by null", async () => {
    const home = freshHome();
    const call = serve(home);

    expect((await call("GET")).body.language).toBeNull();
    expect(await call("PATCH", { language: "ru" })).toMatchObject({ status: 200, body: { language: "ru" } });
    expect((await call("GET")).body.language).toBe("ru");
    expect(await call("PATCH", { language: "en-XA" })).toMatchObject({ status: 200, body: { language: "en-XA" } });
    expect((await call("PATCH", { appearance: { theme: "dark" } })).body.language).toBe("en-XA");
    expect(JSON.parse(readFileSync(join(home, "settings.json"), "utf8")).language).toBe("en-XA");
    expect((await serve(home)("GET")).body).toMatchObject({ language: "en-XA", appearance: { theme: "dark" } });

    expect(await call("PATCH", { language: null })).toMatchObject({ status: 200, body: { language: null } });
    expect((await call("GET")).body.language).toBeNull();
    expect(JSON.parse(readFileSync(join(home, "settings.json"), "utf8"))).not.toHaveProperty("language");
  });

  it("refuses anything but a language the app has, spelt exactly, with a 400 that changes nothing", async () => {
    const call = serve(freshHome());

    await call("PATCH", { language: "ja" });
    for (const language of ["xx", "EN", "ru-RU", 7]) {
      const answer = await call("PATCH", { language });

      expect(answer.status, JSON.stringify(language)).toBe(400);
      expect(answer.body.error.code).toBe("invalid");
    }
    expect((await call("GET")).body.language).toBe("ja");
  });

  it("kept as something the app doesn't have (a hand edit, or one since dropped) reads as none, and the rest of the file still counts", async () => {
    const home = freshHome();

    for (const language of ["klingon", 42, { tag: "ru" }]) {
      writeFileSync(join(home, "settings.json"), JSON.stringify({ appearance: { theme: "dark" }, language }));
      expect((await serve(home)("GET")).body, JSON.stringify(language)).toMatchObject({ language: null, appearance: { theme: "dark" } });
    }
  });
});
