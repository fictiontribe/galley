import { describe, expect, it } from "vitest";
import type { JsonValue } from "@galley/core/types";
import { inferFields } from "../../mock/infer";

describe("the demo backend's inference", () => {
  it("never takes a section's _key or _variants for a field, or puts them in its example", () => {
    const sections: JsonValue = [
      { type: "hero", _key: "k7mq2xab", heading: "Welcome", _variants: [{ audience: "returning", fields: { heading: "Welcome back" }, writtenAgainst: "e9a1bfbb210d43fb" }] },
      { type: "hero", heading: "Hello" },
      { type: "tabs", _key: "ktabsone", tabs: [{ type: "tab", _key: "ktabaaaa", heading: "One" }] },
    ];
    const [field] = inferFields([{ sections }]);
    const blocks = field?.blocks ?? [];

    expect(field?.type).toBe("blocks");
    expect(blocks.map((block) => [block.type, block.fields.map((inner) => inner.key)])).toEqual([
      ["hero", ["heading"]],
      ["tabs", ["tabs"]],
    ]);
    expect(blocks.map((block) => block.example)).toEqual([
      { type: "hero", heading: "Welcome" },
      { type: "tabs", tabs: [{ type: "tab", heading: "One" }] },
    ]);
  });
});
