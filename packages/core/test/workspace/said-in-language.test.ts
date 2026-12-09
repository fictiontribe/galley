/**
 * What the workspace tells a person outside an error (a preview's error page, a download's progress, a build's
 * output) is said in the language of the work it belongs to: in a language whose catalog says every message as its
 * own id, no English is left.
 */
import http from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import { setCatalogForTests, withLanguage, type Catalog } from "../../src/messages/language";
import { runBuild } from "../../src/workspace/build";
import { startPreviewProxy, type ProxyHandle } from "../../src/workspace/preview/proxy";
import { parseCloneProgress } from "../../src/workspace/scaffold";

/** Every message, said as its own id: `⟪abcd1234⟫`. */
const MARKED: Catalog = new Proxy({}, { get: (_, id) => (typeof id === "string" ? `⟪${id}⟫` : undefined) });
const SAID = /⟪[a-z0-9]{8}⟫/;

function inMarked<T>(run: () => T): T {
  setCatalogForTests("ru", MARKED);
  return withLanguage({ language: "ru", installDefault: null }, run);
}

afterEach(() => setCatalogForTests("ru", null));

function get(from: ProxyHandle, path: string): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port: new URL(from.url).port, path }, (res) => {
        let text = "";

        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
      })
      .on("error", reject);
  });
}

describe("the preview's error pages", () => {
  it("are said in the language of the work that started the preview", async () => {
    const options = { upstreamHost: "127.0.0.1", upstreamPort: 9, host: "127.0.0.1", publicHost: "127.0.0.1", overlayScript: () => "" };
    const english = await startPreviewProxy(options);
    const said = await inMarked(() => startPreviewProxy(options));

    try {
      expect((await get(english, "/.env")).text).toContain("That file can't be shown here.");
      setCatalogForTests("ru", MARKED);
      const refused = await get(said, "/.env");
      const unanswered = await get(said, "/");

      expect(refused.status).toBe(403);
      expect(refused.text).toMatch(SAID);
      expect(refused.text).not.toContain("That file can't be shown here.");
      expect(unanswered.status).toBe(502);
      expect(unanswered.text).toMatch(SAID);
      expect(unanswered.text).not.toContain("isn't answering");
    } finally {
      await english.close();
      await said.close();
    }
  });
});

describe("a download's steps and a build's output", () => {
  it("are said in the language of whoever's work they are", async () => {
    expect(parseCloneProgress("Receiving objects:  50% (5/10)")).toEqual({ detail: "Downloading", progress: 0.45 });
    expect(inMarked(() => parseCloneProgress("Receiving objects:  50% (5/10)"))).toEqual({ detail: expect.stringMatching(SAID), progress: 0.45 });
    const missing = "galley-no-such-program-anywhere build";

    expect((await runBuild(process.cwd(), missing)).output).toMatch(/isn't installed on this computer/);
    expect((await inMarked(() => runBuild(process.cwd(), missing))).output).toMatch(SAID);
  });
});
