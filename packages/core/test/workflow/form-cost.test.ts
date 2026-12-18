/**
 * Checking a form's deletion reads which live pages use the form. Those
 * pages' published text is read in one git process, however many pages
 * there are.
 */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { proofPaths } from "../../src/workflow/proof";
import { cleanupAll, disposeAll, makeSite, openSite, sh } from "../site/helpers";

const gitRuns: { args: string[]; input: string }[] = [];

vi.mock("../../src/workspace/exec", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/workspace/exec")>();

  return {
    ...real,
    runCommand: (command: string, args: string[], options: Parameters<typeof real.runCommand>[2]) => {
      if (command === "git") gitRuns.push({ args, input: typeof options?.input === "string" ? options.input : "" });
      return real.runCommand(command, args, options);
    },
  };
});

afterEach(() => disposeAll());
afterAll(() => cleanupAll());

/** Git runs that read the pages' published text. */
const pageReads = () => gitRuns.filter(({ args, input }) => args.includes("cat-file") && `${args.join(" ")}\n${input}`.includes("src/content/pages/")).length;

it("reads the live pages that may use a form in one git process, however many pages there are", async () => {
  const reads: number[] = [];

  for (const pages of [4, 24]) {
    const root = makeSite();
    const CONTACT = "src/content/forms/contact.json";

    for (let at = 0; at < pages; at += 1) writeFileSync(join(root, `src/content/pages/note-${at}.md`), `---\ntitle: Note ${at}\n---\n\nA page with no form.\n`);
    sh(root, "add", "-A");
    sh(root, "commit", "-q", "-m", "Notes");
    const { site } = await openSite(root);

    rmSync(join(root, CONTACT));
    gitRuns.length = 0;
    // The starter's Contact and Pricing pages use the form.
    await expect(proofPaths(site, [CONTACT])).rejects.toMatchObject({ code: "invalid" });
    reads.push(pageReads());
  }
  expect(reads).toEqual([1, 1]);
});
