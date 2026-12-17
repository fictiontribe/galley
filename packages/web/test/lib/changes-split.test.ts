/** Proof counts what isn't a post's; the rest of the app still sees every pending change. */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChangeSet, FileChange } from "@galley/core/types";
import type { PendingResponse } from "@galley/core/workflow/types";

const change = (path: string, kind: FileChange["kind"] = "content"): FileChange => ({ path, status: "modified", kind, binary: kind === "media", additions: 1, deletions: 0, summary: "" }) as FileChange;
const set = (files: FileChange[], extra: Partial<ChangeSet> = {}): ChangeSet => ({
  branch: "main",
  baseCommit: null,
  files,
  totals: { files: files.length, additions: files.length, deletions: 0 },
  ...extra,
});

const pending = {
  posts: [
    { entry: "src/content/blog/roof.md", title: "A new roof", file: { kind: "waiting", change: change("src/content/blog/roof.md") }, media: [change("public/images/roof.png", "media")], uses: [change("public/images/roof.png", "media")] },
    { entry: "src/content/blog/loft.md", title: "The loft", file: { kind: "held", held: { path: "src/content/blog/loft.md", releaseId: "sched-1", scheduledAt: "2026-12-18T09:00:00.000Z", changed: false } }, media: [], uses: [] },
  ],
  site: set([change("src/data/site.json")], { held: [{ path: "public/robots.txt", releaseId: "sched-2", scheduledAt: "2026-12-19T09:00:00.000Z", changed: false }] }),
} as unknown as PendingResponse;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("the changes store", () => {
  it("reads the split, so Proof counts only what isn't a post's, and puts every change back together for the rest", async () => {
    const urls: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => {
        urls.push(String(input));
        return new Response(JSON.stringify(String(input).includes("/pending") ? pending : {}), { status: 200, headers: { "content-type": "application/json" } });
      })
    );
    const { useChanges, wholeOf } = await import("../../src/lib/stores/changes");

    await useChanges.getState().load("site-1");
    expect(urls.some((url) => url.includes("/api/sites/site-1/pending"))).toBe(true);
    expect(useChanges.getState().pending?.site.totals.files).toBe(1);
    expect(useChanges.getState().changes).toEqual(wholeOf(pending));
    expect(wholeOf(pending).files.map((file) => file.path)).toEqual(["public/images/roof.png", "src/content/blog/roof.md", "src/data/site.json"]);
    expect(wholeOf(pending).totals.files).toBe(3);
    expect(wholeOf(pending).held?.map((file) => file.path)).toEqual(["public/robots.txt", "src/content/blog/loft.md"]);
  });
});
