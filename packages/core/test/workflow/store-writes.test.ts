/**
 * A write that fails half-way must leave no temp file. The file system calls
 * are wrapped so the rename of a temp file fails once when asked to.
 */
import { readdirSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { workflowPaths } from "../../src/workflow/paths";
import { createWorkflowStore } from "../../src/workflow/store";
import { parseEntryKey } from "../../src/workflow/types";
import { cleanupAll, tempDir } from "../workspace/helpers";

const failing = vi.hoisted(() => ({ rename: false }));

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
