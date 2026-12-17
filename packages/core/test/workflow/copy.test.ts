/**
 * The workflow's sentences are plain: none of them holds an em dash or an
 * en dash, so the rule needs no repeating where each is written. And a page
 * or post publishes from its own page, so only the site's own files are said
 * to wait in Proof, by the app or by the assistant.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTEXT_FULL_MESSAGE, STEP_LIMIT_MESSAGE } from "../../src/ai/loop";
import { SYSTEM_PROMPT } from "../../src/ai/prompt";

const WAITS_IN_PROOF = /\b(?:wait|waits|waiting|land|lands|stay|stays|is|are|It’s|It's|they're|safe|check|inspect) in Proof\b|\bin Proof (?:for|until|as)\b|\b(?:added to|into) Proof\b/i;

const messages = JSON.parse(readFileSync(new URL("../../src/locales/en.json", import.meta.url), "utf8")) as Record<string, { message: string; files: string[] }>;

describe("the workflow's words", () => {
  it("hold no em dash or en dash", () => {
    const workflow = Object.entries(messages).filter(([, item]) => item.files.some((file) => file.startsWith("src/workflow/")));

    expect(workflow.length).toBeGreaterThan(10);
    expect(workflow.filter(([, item]) => /[–—]/.test(item.message)).map(([id, item]) => `${id}: ${item.message}`)).toEqual([]);
  });

  it("say work waits in Proof only where it is the site's own files", () => {
    // The site kit's setup and a release saved by an earlier version are about site files.
    const siteFiles = ["mg2612m1", "zne7p3f5"];

    expect(Object.entries(messages).filter(([id, item]) => WAITS_IN_PROOF.test(item.message) && !siteFiles.includes(id)).map(([id, item]) => `${id}: ${item.message}`)).toEqual([]);
    expect(siteFiles.filter((id) => !WAITS_IN_PROOF.test(messages[id]?.message ?? ""))).toEqual([]);
  });

  it("have the assistant say its work waits to be published", () => {
    expect(SYSTEM_PROMPT).toContain("and that it waits to be published.");
    expect([SYSTEM_PROMPT, STEP_LIMIT_MESSAGE, CONTEXT_FULL_MESSAGE].filter((text) => WAITS_IN_PROOF.test(text))).toEqual([]);
  });
});
