/**
 * Telling a folder's move from new pages reads each deleted page's published
 * text. Those reads are one git process for the lot, however many pages moved,
 * and the published text is read once per version, not again on every read of
 * what waits.
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { proofPaths, splitOf } from "../../src/workflow/proof";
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

/** The starter's blog with `pages` more posts, published, then moved to another folder with the content config that moves it. */
async function movedBlog(pages: number) {
  const root = makeSite();
  const config = "src/content.config.ts";

  for (let at = 0; at < pages; at += 1) {
    writeFileSync(join(root, `src/content/blog/note-${at}.md`), `---\ntitle: Note ${at}\ndescription: A note.\ndate: 2026-12-10\nauthor: tomas-reyes\nimage: /images/blog/planning.webp\n---\n\nNote ${at}.\n`);
  }
  sh(root, "add", "-A");
  sh(root, "commit", "-q", "-m", "Notes");
  const { site } = await openSite(root);

  writeFileSync(join(root, config), readFileSync(join(root, config), "utf8").replace('base: "./src/content/blog"', 'base: "./src/content/journal"'));
  renameSync(join(root, "src/content/blog"), join(root, "src/content/journal"));
  return site;
}

/**
 * Git runs that read published pages for the move. Listing what changed reads
 * every changed file's published copy, the content config with them, so those
 * runs aren't counted here.
 */
const pageReads = () =>
  gitRuns.filter(({ args, input }) => {
    const asked = `${args.join(" ")}\n${input}`;

    return args.includes("cat-file") && asked.includes("src/content/blog/") && !asked.includes("content.config.ts");
  }).length;

it("reads the moved pages' published text in one git process, however many pages moved", async () => {
  const runs: number[] = [];

  for (const pages of [8, 48]) {
    const site = await movedBlog(pages);

    gitRuns.length = 0;
    const split = await splitOf(site);

    // Every moved page goes with the content config, at both places.
    expect(split.site.files).toHaveLength(1 + 2 * (pages + 4));
    expect(pageReads()).toBe(1);
    runs.push(gitRuns.length);
  }
  // Six times the pages takes no more git processes.
  expect(runs[1]).toBe(runs[0]);
});

it("doesn't read the published text again while the version is the same", async () => {
  const site = await movedBlog(8);

  await splitOf(site);
  gitRuns.length = 0;
  await splitOf(site);
  await proofPaths(site);
  expect(pageReads()).toBe(0);
});
