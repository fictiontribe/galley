/**
 * A write that fails half-way must leave no temp file. The file system calls
 * are wrapped so the rename of a temp file fails once when asked to.
 *
 * A write whose lock another process took over meanwhile must not land.
 * writeFile is wrapped so the takeover lands just after the temp file is
 * written.
 */
import { readdirSync, readFileSync } from "node:fs";
import { hostname } from "node:os";
import { afterAll, describe, expect, it, vi } from "vitest";
import { workflowPaths } from "../../src/workflow/paths";
import { createWorkflowStore } from "../../src/workflow/store";
import { parseEntryKey } from "../../src/workflow/types";
import { cleanupAll, tempDir } from "../workspace/helpers";

const failing = vi.hoisted(() => ({ rename: false }));
const steal = vi.hoisted(() => ({ lock: "", theirs: "" }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();

  return {
    ...real,
    rename: async (...args: Parameters<typeof real.rename>) => {
      if (failing.rename && String(args[0]).endsWith(".tmp")) {
        failing.rename = false;
        throw Object.assign(new Error("the disk is full"), { code: "ENOSPC" });
      }
      return real.rename(...args);
    },
    writeFile: async (...args: Parameters<typeof real.writeFile>) => {
      await real.writeFile(...args);
      if (!steal.lock || !String(args[0]).endsWith(".tmp")) return;
      const lock = steal.lock;

      steal.lock = "";
      await real.rm(lock);
      await real.writeFile(lock, steal.theirs, { flag: "wx" });
    },
  };
});

afterAll(() => cleanupAll());

const SITE = "a1b2c3d4e5f6";
const temps = (dir: string) => readdirSync(dir).filter((name) => name.endsWith(".tmp"));

describe("a workflow write that fails", () => {
  it("leaves no temp file in either folder", async () => {
    const home = tempDir("workflow-writes-");
    const paths = workflowPaths(home, SITE);
    const store = createWorkflowStore({ home });
    const post = parseEntryKey("a.md");

    if (post === null) throw new Error("a fixture the parse function refuses");
    failing.rename = true;
    await expect(store.update(SITE, post, () => ({ entry: post, clientApprovals: [], pendingAuthors: [], history: [] }))).rejects.toThrow("the disk is full");
    failing.rename = true;
    await expect(store.putVersion(SITE, new Map([[post, Buffer.from("draft")]]))).rejects.toThrow("the disk is full");
    expect(temps(paths.dir)).toEqual([]);
    expect(temps(paths.versions)).toEqual([]);
  });
});

describe("a workflow write whose lock was taken over", () => {
  it("writes nothing, says the records are busy and leaves no temp file", async () => {
    const home = tempDir("workflow-writes-");
    const paths = workflowPaths(home, SITE);
    const store = createWorkflowStore({ home });
    const post = parseEntryKey("a.md");
    const theirs = `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: "took-it-over" })}\n`;

    if (post === null) throw new Error("a fixture the parse function refuses");
    await store.update(SITE, post, () => ({ entry: post, clientApprovals: [], pendingAuthors: [], history: [] }));
    const before = readFileSync(paths.entries, "utf8");

    steal.lock = paths.lock;
    steal.theirs = theirs;
    await expect(store.update(SITE, post, () => null)).rejects.toMatchObject({ code: "busy" });
    expect(steal.lock).toBe("");
    expect(readFileSync(paths.entries, "utf8")).toBe(before);
    expect(temps(paths.dir)).toEqual([]);
    expect(readFileSync(paths.lock, "utf8")).toBe(theirs);
  });
});
