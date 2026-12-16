import { describe, expect, it } from "vitest";
import { heldPaths, type HoldingRelease } from "../../src/schedules/held";

function release(id: string, state: HoldingRelease["state"], paths: string[], extra: Partial<HoldingRelease> = {}): HoldingRelease {
  return { id, state, scheduledAt: "2026-12-02T12:00:00.000Z", files: paths.map((path) => ({ path, sealed: "a".repeat(40) })), ...extra };
}

describe("heldPaths", () => {
  it("holds scheduled releases and publishing ones whose claim stands, until their version is live", () => {
    const claim = { hostname: "here", space: null, claimedAt: "2026-12-02T12:00:00.000Z" };
    const living = { ...claim, pid: 101, instance: "a" };
    const gone = { ...claim, pid: 102, instance: "b" };
    const held = heldPaths(
      [
        release("scheduled", "scheduled", ["src/a.md", "src/b.md"]),
        release("going-live", "publishing", ["src/c.md"], { claimedBy: living }),
        release("left-by-a-stop", "publishing", ["src/d.md"], { claimedBy: gone }),
        release("unclaimed", "publishing", ["src/e.md"]),
        release("deploying", "publishing", ["src/i.md"], { claimedBy: living, commit: "b".repeat(40) }),
        release("failed", "failed", ["src/f.md"]),
        release("published", "published", ["src/g.md"]),
        release("cancelled", "cancelled", ["src/h.md"]),
      ],
      (holder) => holder.claimedBy?.pid === living.pid
    );

    expect([...held.keys()].sort()).toEqual(["src/a.md", "src/b.md", "src/c.md"]);
    expect(held.get("src/a.md")?.id).toBe("scheduled");
    expect(held.get("src/c.md")?.id).toBe("going-live");
  });
});
