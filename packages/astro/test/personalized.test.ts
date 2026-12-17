import { describe, expect, it } from "vitest";
import { z } from "astro/zod";
import { personalizable, personalized } from "../src/schema.js";

const hero = z.object({
  type: z.literal("hero"),
  heading: z.string(),
  count: z.coerce.number(),
  tone: z.string().default("plain"),
  cta: z.object({ label: z.string(), href: z.string() }),
  tags: z.array(z.string()),
});
const quote = z.object({ type: z.literal("quote"), text: z.string() });
const sections = z.array(personalized(z.discriminatedUnion("type", [hero, quote])));
const section = { type: "hero", heading: "Hi", count: "3", cta: { label: "Go", href: "/a" }, tags: ["a", "b"] };
const parsed = { type: "hero", heading: "Hi", count: 3, tone: "plain", cta: { label: "Go", href: "/a" }, tags: ["a", "b"] };

const paths = async (list: unknown[]) => {
  const result = await sections.safeParseAsync(list);

  return result.error?.issues.map((issue) => issue.path.join(".")) ?? [];
};

describe("personalized", () => {
  it("gives the item's own output when there are no versions, with its _key when given", async () => {
    expect(await sections.parseAsync([section, { ...section, _key: "intro" }, { type: "quote", text: "So." }])).toEqual([parsed, { ...parsed, _key: "intro" }, { type: "quote", text: "So." }]);
  });

  it("parses each version's props with the item's schema: coercion, defaults, objects merged, lists replaced", async () => {
    const [item] = await sections.parseAsync([{ ...section, _key: "intro", _variants: [{ audience: "returning", writtenAgainst: "h1", fields: { count: "7", cta: { label: "Welcome back" }, tags: ["z"] } }] }]);

    expect(item).toEqual({
      ...parsed,
      _key: "intro",
      _variants: [{ audience: "returning", writtenAgainst: "h1", fields: { count: "7", cta: { label: "Welcome back" }, tags: ["z"] }, props: { ...parsed, count: 7, cta: { label: "Welcome back", href: "/a" }, tags: ["z"] } }],
    });
  });

  it("gives a hidden version no props", async () => {
    const [item] = await sections.parseAsync([{ ...section, _key: "intro", _variants: [{ audience: "partners", writtenAgainst: "h1", hidden: true }] }]);

    expect(item?._variants).toEqual([{ audience: "partners", writtenAgainst: "h1", hidden: true }]);
  });

  it("fails on a version the item's schema refuses, at the version's field", async () => {
    const variants = [
      { audience: "a", writtenAgainst: "h1", fields: { count: "4" } },
      { audience: "b", writtenAgainst: "h1", fields: { count: "many" } },
    ];

    expect(await paths([{ ...section, _key: "intro", _variants: variants }])).toEqual(["0._variants.1.fields.count"]);
  });

  it("refuses six versions and an empty _key", async () => {
    const six = Array.from({ length: 6 }, (_, index) => ({ audience: `a${index}`, writtenAgainst: "h1" }));

    expect(await paths([{ ...section, _key: "intro", _variants: six }])).toEqual(["0._variants"]);
    expect(await paths([{ ...section, _key: "" }])).toEqual(["0._key"]);
  });

  it("never puts _variants inside props, even when the item declares it", async () => {
    const declared = z.array(personalized(z.object({ type: z.literal("hero"), heading: z.string(), ...personalizable })));
    const [item] = await declared.parseAsync([{ type: "hero", heading: "Hi", _key: "intro", _variants: [{ audience: "a", writtenAgainst: "h1", fields: { heading: "Hello" } }] }]);

    expect(item?._variants?.[0]?.props).toEqual({ type: "hero", heading: "Hello", _key: "intro" });
  });

  it("ignores the discriminator in a version's fields", async () => {
    const [item] = await sections.parseAsync([{ ...section, _variants: [{ audience: "a", writtenAgainst: "h1", fields: { type: "quote", text: "So." } }] }]);

    expect(item?._variants?.[0]?.props).toEqual(parsed);
  });
});
