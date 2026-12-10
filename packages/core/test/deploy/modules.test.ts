import { execFileSync } from "node:child_process";
import { chmodSync, lstatSync, mkdirSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { copyInstalledPackages } from "../../src/deploy/modules";
import { cleanupAll, tempDir, writeTree } from "../workspace/helpers";

afterAll(cleanupAll);

describe("installed packages inside the published build root", () => {
  it("copies npm packages and executable links without sharing writable files", async () => {
    const top = tempDir();
    const worktree = tempDir();

    writeTree(top, { "node_modules/next/package.json": '{"name":"next"}', "node_modules/next/bin/next.js": "#!/usr/bin/env node\n" });
    chmodSync(join(top, "node_modules/next/bin/next.js"), 0o755);
    mkdirSync(join(top, "node_modules/.bin"));
    symlinkSync("../next/bin/next.js", join(top, "node_modules/.bin/next"));

    expect(await copyInstalledPackages(top, worktree)).toBe(1);
    expect(lstatSync(join(worktree, "node_modules")).isSymbolicLink()).toBe(false);
    expect(realpathSync(join(worktree, "node_modules/.bin/next"))).toBe(join(worktree, "node_modules/next/bin/next.js"));
    expect(statSync(join(worktree, "node_modules/.bin/next")).mode & 0o111).toBe(0o111);
    writeFileSync(join(worktree, "node_modules/next/package.json"), "changed by build");
    expect(readFileSync(join(top, "node_modules/next/package.json"), "utf8")).toBe('{"name":"next"}');
  });

  it("keeps pnpm store links, absolute links and dependency cycles inside the checkout", async () => {
    const top = tempDir();
    const worktree = tempDir();
    const store = "node_modules/.pnpm";

    writeTree(top, {
      [`${store}/a/node_modules/a/index.js`]: "a",
      [`${store}/b/node_modules/b/index.js`]: "b",
    });
    symlinkSync(".pnpm/a/node_modules/a", join(top, "node_modules/a"));
    symlinkSync(join(top, store, "b/node_modules/b"), join(top, "node_modules/b"));
    symlinkSync("../../b/node_modules/b", join(top, store, "a/node_modules/b"));
    symlinkSync("../../a/node_modules/a", join(top, store, "b/node_modules/a"));

    await copyInstalledPackages(top, worktree);
    for (const path of ["node_modules/a", "node_modules/b", `${store}/a/node_modules/b`, `${store}/b/node_modules/a`]) {
      expect(realpathSync(join(worktree, path)).startsWith(worktree + sep)).toBe(true);
    }
    expect(readFileSync(join(worktree, store, "a/node_modules/b/index.js"), "utf8")).toBe("b");
  });

  it("materializes an externally linked node_modules and an external store with cycles", async () => {
    const top = tempDir();
    const worktree = tempDir();
    const installed = tempDir();
    const store = tempDir();

    writeTree(store, { "a/index.js": "a", "b/index.js": "b" });
    symlinkSync("../b", join(store, "a/b"));
    symlinkSync("../a", join(store, "b/a"));
    symlinkSync(join(store, "a"), join(installed, "a"));
    symlinkSync(join(store, "b"), join(installed, "b"));
    symlinkSync(installed, join(top, "node_modules"));

    await copyInstalledPackages(top, worktree);
    expect(readFileSync(join(worktree, "node_modules/a/b/a/index.js"), "utf8")).toBe("a");
    expect(readFileSync(join(worktree, "node_modules/b/index.js"), "utf8")).toBe("b");
    expect(realpathSync(join(worktree, "node_modules/a/b/a"))).toBe(join(worktree, "node_modules/a"));
    expect(realpathSync(join(worktree, "node_modules/b"))).toBe(join(worktree, "node_modules/a/b"));
  });

  it("retargets scoped workspace links to published code, including their own packages", async () => {
    const top = tempDir();
    const worktree = tempDir();

    writeTree(top, { "packages/ui/index.js": "unpublished", "packages/ui/node_modules/dep/index.js": "dependency" });
    writeTree(worktree, { "packages/ui/index.js": "published" });
    mkdirSync(join(top, "node_modules/@demo"), { recursive: true });
    symlinkSync("../../packages/ui", join(top, "node_modules/@demo/ui"));

    expect(await copyInstalledPackages(top, worktree)).toBe(2);
    expect(readFileSync(join(worktree, "node_modules/@demo/ui/index.js"), "utf8")).toBe("published");
    expect(realpathSync(join(worktree, "node_modules/@demo/ui/node_modules/dep"))).toBe(join(worktree, "packages/ui/node_modules/dep"));
  });

  it("keeps transitive dependencies beside packages copied from an external pnpm store", async () => {
    const top = tempDir();
    const worktree = tempDir();
    const store = tempDir();

    writeTree(store, {
      "a/node_modules/a/index.js": 'module.exports = require("b");',
      "b/node_modules/b/index.js": 'module.exports = "transitive";',
    });
    symlinkSync("../../b/node_modules/b", join(store, "a/node_modules/b"));
    symlinkSync("../../a/node_modules/a", join(store, "b/node_modules/a"));
    mkdirSync(join(top, "node_modules"));
    symlinkSync(join(store, "a/node_modules/a"), join(top, "node_modules/a"));

    await copyInstalledPackages(top, worktree);
    const result = execFileSync(process.execPath, ["-e", 'console.log(require("a"))'], { cwd: worktree, encoding: "utf8" });

    expect(result.trim()).toBe("transitive");
    expect(realpathSync(join(worktree, "node_modules/a")).startsWith(worktree + sep)).toBe(true);
  });

  it("skips packages absent from the published tree and preserves existing installs", async () => {
    const top = tempDir();
    const worktree = tempDir();

    writeTree(top, { "unpublished/node_modules/dep/index.js": "unused", "node_modules/dep/index.js": "installed" });
    writeTree(worktree, { "node_modules/dep/index.js": "already present" });

    expect(await copyInstalledPackages(top, worktree)).toBe(0);
    expect(readFileSync(join(worktree, "node_modules/dep/index.js"), "utf8")).toBe("already present");
    expect(await copyInstalledPackages(tempDir(), tempDir())).toBe(0);
  });
});
