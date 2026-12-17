/**
 * The lock file a store holds while it reads and writes. Fake timers stand in
 * for a slow save, so no test waits out the stale age.
 */
import { readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { english } from "../../src/messages/said";
import { hold } from "../../src/site/file-hold";
import { cleanupAll, tempDir } from "../workspace/helpers";

afterEach(() => {
  vi.useRealTimers();
});
afterAll(() => cleanupAll());

const busy = () => english("The store is busy.");
const theirs = `${JSON.stringify({ pid: process.pid, hostname: hostname(), id: "took-it-over" })}\n`;

describe("a held lock", () => {
  it("is kept new while its holder works past the stale age, so another hold can't take it over", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const lock = join(tempDir("file-hold-"), "store.lock");
    const first = await hold(lock, 0, busy);

    await vi.advanceTimersByTimeAsync(12_000);
    // The clock jumps at once, but a renewal reads and touches the real file, which takes real time.
    await vi.waitFor(() => expect(Date.now() - statSync(lock).mtimeMs).toBeLessThan(10_000));
    await expect(hold(lock, 0, busy)).rejects.toMatchObject({ code: "busy" });
    await expect(first.check()).resolves.toBeUndefined();
    await first.release();
  });

  it("says it is busy once another holder's lock is in its place", async () => {
    const lock = join(tempDir("file-hold-"), "store.lock");
    const first = await hold(lock, 0, busy);

    rmSync(lock);
    writeFileSync(lock, theirs);
    await expect(first.check()).rejects.toMatchObject({ code: "busy", message: "The store is busy." });
    await first.release();
    expect(readFileSync(lock, "utf8")).toBe(theirs);
  });
});
