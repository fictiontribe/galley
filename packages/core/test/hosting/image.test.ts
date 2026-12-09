/**
 * What the image itself sets for the editor's own copy of the repository, so
 * that an install upgraded with a compose file written before the copy
 * existed (no `/mirror` volume, no GALLEY_MIRROR_DIR in its .env, a read-only
 * root filesystem and a tmpfs at /tmp) keeps it on disk, not in memory.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MIRROR_MOUNT } from "../../src/hosting/recipe";
import { insideDataFolder } from "../../src/install/owned-path";
import { readReach } from "../../src/install/reach";

const REPOSITORY = fileURLToPath(new URL("../../../../", import.meta.url));
const runtime = (() => {
  const dockerfile = readFileSync(join(REPOSITORY, "Dockerfile"), "utf8");

  return dockerfile.slice(dockerfile.indexOf("AS runtime"));
})();

describe("the image's copy of the repository", () => {
  it("is a volume of node's at /mirror, outside the data folder, named by the image's own GALLEY_MIRROR_DIR", () => {
    const env = Object.fromEntries([...runtime.matchAll(/^\s*(?:ENV\s+)?([A-Z_]+)=(\S+?)\s*\\?$/gm)].map((match) => [match[1]!, match[2]!]));
    const volumes = JSON.parse(/^VOLUME (\[.*\])$/m.exec(runtime)?.[1] ?? "[]") as string[];

    expect(env.GALLEY_MIRROR_DIR).toBe(MIRROR_MOUNT);
    expect(volumes).toEqual(expect.arrayContaining([env.GALLEY_HOME, MIRROR_MOUNT]));
    expect(runtime).toContain(`mkdir -p ${MIRROR_MOUNT} && chown node:node ${MIRROR_MOUNT} && chmod 700 ${MIRROR_MOUNT}`);
    expect(insideDataFolder(MIRROR_MOUNT, env.GALLEY_HOME!)).toBe(false);
  });

  it("the image's GALLEY_MIRROR_DIR is used, not the fallback under the temporary folder", () => {
    expect(readReach({ GALLEY_MIRROR_DIR: MIRROR_MOUNT }, "/data").mirror).toEqual({ dir: MIRROR_MOUNT, fallback: false, problem: null });
    expect(readReach({}, "/data").mirror.fallback).toBe(true);
  });
});
