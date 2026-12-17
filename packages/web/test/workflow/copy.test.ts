/**
 * The words of a post's own Publish and Schedule are plain: none of them
 * holds an em dash or an en dash, so the rule needs no repeating where each
 * is written.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const messages = JSON.parse(readFileSync(new URL("../../src/locales/en.json", import.meta.url), "utf8")) as Record<string, { message: string; files: string[] }>;

describe("the workflow's words", () => {
  it("hold no em dash or en dash", () => {
    const workflow = Object.entries(messages).filter(([, item]) => item.files.some((file) => file.startsWith("src/features/workflow/")));

    expect(workflow.length).toBeGreaterThan(10);
    expect(workflow.filter(([, item]) => /[–—]/.test(item.message)).map(([id, item]) => `${id}: ${item.message}`)).toEqual([]);
  });
});
