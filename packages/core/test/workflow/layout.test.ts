import { describe, expect, it } from "vitest";
import { z } from "zod";
import { readLayout, type Layouts } from "../../src/workflow/layout";

interface Names {
  version: 2;
  names: string[];
}

const LAYOUTS: Layouts<Names> = [
  z.object({ version: z.literal(1), name: z.string() }).transform(({ name }): Names => ({ version: 2, names: [name] })),
  z.object({ version: z.literal(2), names: z.array(z.string()) }),
];

describe("reading a stored file by its layout", () => {
  it.each([
    ["an older layout as the current one", { version: 1, name: "a" }, { kind: "read", value: { version: 2, names: ["a"] } }],
    ["the current layout as it is", { version: 2, names: ["a", "b"] }, { kind: "read", value: { version: 2, names: ["a", "b"] } }],
    ["a later layout as newer", { version: 3, more: true }, { kind: "newer" }],
    ["version 0 as unreadable", { version: 0 }, { kind: "unreadable" }],
    ["a version that isn't a whole number as unreadable", { version: 1.5, name: "a" }, { kind: "unreadable" }],
    ["a file with no version as unreadable", { name: "a" }, { kind: "unreadable" }],
    ["an older layout of the wrong shape as unreadable", { version: 1, names: ["a"] }, { kind: "unreadable" }],
  ])("reads %s", (_what, raw, read) => {
    expect(readLayout(raw, LAYOUTS)).toEqual(read);
  });
});
