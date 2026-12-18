/**
 * The words of a post's own Publish and Schedule are plain: none of them
 * holds an em dash or an en dash, so the rule needs no repeating where each
 * is written. And a page or post publishes from its own page, so only the
 * site's own files are said to wait in Proof.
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

  it("say work waits in Proof only where it is the site's own files", () => {
    const waitsInProof = /\b(?:wait|waits|waiting|land|lands|stay|stays|is|are|It’s|It's|they're|safe|check|inspect) in Proof\b|\bin Proof (?:for|until|as)\b|\b(?:added to|into) Proof\b/i;
    // Brand, forms, scripts, settings, languages, robots.txt, redirects and the online settings are site files; so are a site-file release's files, and a page whose file waits with them.
    const siteFiles = ["a7da4y4r", "bz94ktjm", "dtwfdmbm", "ee5adfjl", "gj5t5jvb", "hb7olqwl", "ilbvrzje", "o7a07woz", "p68kyo7r", "pf15ni0x", "pp7m8186", "pxp8xz65", "q1ru9zyn", "r64iqj3l", "sg81wean", "tr1kwak3", "u88shhm1", "v3ki7clf", "w39zitba", "wqqiue71", "y6oy9h8x", "yc2efvl4"];

    expect(Object.entries(messages).filter(([id, item]) => waitsInProof.test(item.message) && !siteFiles.includes(id)).map(([id, item]) => `${id}: ${item.message}`)).toEqual([]);
    expect(siteFiles.filter((id) => !waitsInProof.test(messages[id]?.message ?? ""))).toEqual([]);
  });
});
