/**
 * The language a request is answered in (language.ts): the person's own
 * choice, else the browser's Accept-Language among the app's languages, else
 * English — for an error a route throws, a guard's refusal and a route that
 * doesn't exist alike, while the log stays English.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createSettingsService } from "@galley/core/ai";
import { setCatalogForTests } from "@galley/core/messages";
import english from "../../core/src/locales/en.json" with { type: "json" };
import pseudo from "../../core/src/locales/en-XA.json" with { type: "json" };
import { createApp } from "../src/app";
import { appOptions, buildServices, json, TOKEN } from "./helpers";

const homes: string[] = [];
afterAll(() => homes.forEach((home) => rmSync(home, { recursive: true, force: true })));
afterEach(() => (["ru", "fr", "es"] as const).forEach((language) => setCatalogForTests(language, null)));

const SITE_GONE = "That site isn't open here. Open it again from the Sites screen.";
const NOTHING_HERE = "There's nothing at this address.";
const OUTSIDE = "This request came from outside the app, so it was blocked.";

/** Every id whose English is `message` (the same sentence may be written in more than one place). */
const idsOf = (message: string): string[] => Object.entries(english).filter(([, entry]) => entry.message === message).map(([id]) => id);
const translate = (language: "ru" | "fr" | "es", pairs: Record<string, string>) =>
  setCatalogForTests(language, Object.fromEntries(Object.entries(pairs).flatMap(([message, translation]) => idsOf(message).map((id) => [id, translation]))));

function serve(language: string | null = null) {
  const home = mkdtempSync(join(tmpdir(), "galley-request-language-"));
  homes.push(home);
  const settings = createSettingsService({ home, env: {} });
  const logs: string[] = [];
  const app = createApp(buildServices({ settings }), appOptions({ log: (line) => logs.push(line) }));
  const ready = language ? settings.update({ language: language as never }) : Promise.resolve();

  return {
    logs,
    async call(method: string, path: string, headers: Record<string, string> = {}) {
      await ready;
      const response = await app.request(path, { method, headers: { authorization: `Bearer ${TOKEN}`, ...headers } });
      return { status: response.status, body: await json(response) };
    },
  };
}

describe("the request's language", () => {
  it("answers in the person's own choice: a route's error and a route that isn't there", async () => {
    translate("ru", { [SITE_GONE]: "Этот сайт здесь не открыт.", [NOTHING_HERE]: "Здесь ничего нет." });
    const { call } = serve("ru");

    expect(await call("GET", "/api/sites/nope")).toMatchObject({ status: 404, body: { error: { code: "not-found", message: "Этот сайт здесь не открыт." } } });
    expect(await call("GET", "/api/no-such-route")).toMatchObject({ status: 404, body: { error: { message: "Здесь ничего нет." } } });
  });

  it("answers a guard's refusal in it too", async () => {
    translate("ru", { [OUTSIDE]: "Запрос пришёл извне, поэтому он заблокирован." });
    const { call } = serve("ru");
    const refused = await call("POST", "/api/sites/nope/entries", { authorization: "", origin: "https://elsewhere.example" });

    expect(refused).toMatchObject({ status: 403, body: { error: { code: "forbidden", message: "Запрос пришёл извне, поэтому он заблокирован." } } });
  });

  it("falls back to the browser's languages in their order of preference, and then to English", async () => {
    translate("fr", { [SITE_GONE]: "Ce site n'est pas ouvert ici." });
    translate("ru", { [SITE_GONE]: "Этот сайт здесь не открыт." });
    const { call } = serve();
    const message = async (header: string) => (await call("GET", "/api/sites/nope", { "accept-language": header })).body.error.message;

    expect(await message("de-DE, fr-CA;q=0.8, ru;q=0.5")).toBe("Ce site n'est pas ouvert ici.");
    expect(await message("ru;q=0.5, fr;q=0.4")).toBe("Этот сайт здесь не открыт.");
    expect(await message("zh-TW, de")).toBe(SITE_GONE);
    expect(await message("en-XA")).toBe(SITE_GONE);
    expect(await message("")).toBe(SITE_GONE);
  });

  it("puts the person's choice before the browser's", async () => {
    translate("es", { [SITE_GONE]: "Ese sitio no está abierto aquí." });
    translate("fr", { [SITE_GONE]: "Ce site n'est pas ouvert ici." });

    expect((await serve("es").call("GET", "/api/sites/nope", { "accept-language": "fr" })).body.error.message).toBe("Ese sitio no está abierto aquí.");
  });

  it("reads the pseudo-language from its real catalog", async () => {
    const id = idsOf(SITE_GONE).find((candidate) => (pseudo as Record<string, { message: string }>)[candidate]);

    expect((await serve("en-XA").call("GET", "/api/sites/nope")).body.error.message).toBe((pseudo as Record<string, { message: string }>)[id!]!.message.replace(/''/g, "'"));
  });

  it("keeps the log in English", async () => {
    translate("ru", { [SITE_GONE]: "Этот сайт здесь не открыт." });
    const { call, logs } = serve("ru");

    await call("GET", "/api/sites/nope");
    expect(logs.join("\n")).not.toMatch(/[а-я]/i);
  });
});
