// The kit's comments point readers to the docs by their path in this
// repository ("See docs/forms.md"). Each of those files exists.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const KIT = fileURLToPath(new URL("..", import.meta.url));
const REPO = join(KIT, "../..");
const POINTER = /(?:apps\/site\/src\/content\/)?docs\/[\w./-]+?\.md\b/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);

    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe("the kit's pointers to the docs", () => {
  it("name files that exist in the repository", () => {
    const pointers = [...files(join(KIT, "src")), ...files(join(KIT, "scripts"))].flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(POINTER)].map((match) => `${relative(KIT, file)}: ${match[0]}`),
    );

    expect(pointers.length).toBeGreaterThan(0);
    expect(pointers.filter((pointer) => !existsSync(join(REPO, pointer.split(": ")[1]!)))).toEqual([]);
  });
});
