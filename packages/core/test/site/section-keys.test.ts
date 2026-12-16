/**
 * updateEntry keeps sections' reserved keys safe on a real site: a copied
 * section gets its own `_key`, a rewritten section keeps its `_key` and
 * `_variants`, and a change that would drop a section's other versions is
 * refused. Keys are never written where there were none.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { EditOp, JsonValue } from "../../src/types";
import { cleanupAll, disposeAll, HOME, makeSite, openSite } from "./helpers";

afterEach(async () => {
  await disposeAll();
  cleanupAll();
});

type Json = { [key: string]: JsonValue };

const KEY = /^[a-z][0-9a-z]{7}$/;
const VARIANTS = [{ audience: "returning", fields: { heading: "Welcome back" }, writtenAgainst: "abc123" }];
const HERO = { type: "hero", _key: "kherokey", heading: "Hello", _variants: VARIANTS };
const FEATURES = { type: "features", _key: "kfeature", heading: "What we do" };
const FAQ = { type: "faq", heading: "Questions" };
const DROPS = "This change would drop the other versions of a section. Keep each section's _key and _variants in the new value, or unset _variants first.";
const TAKEN = "Another section in this list already has that _key. Give each section its own.";

const PAGE = [
  "---",
  "title: Home",
  "description: A page with sections.",
  "sections:",
  "  - type: hero",
  "    _key: kherokey",
  "    heading: Hello",
  "    _variants:",
  "      - audience: returning",
  "        fields:",
  "          heading: Welcome back",
  "        writtenAgainst: abc123",
  "  - type: features",
  "    _key: kfeature",
  "    heading: What we do",
  "  - type: faq",
  "    heading: Questions",
  "---",
  "",
  "Body.",
  "",
].join("\n");

async function siteWith(page: string) {
  const root = makeSite();

  writeFileSync(join(root, HOME), page);
  const { site } = await openSite(root);
  const text = () => readFileSync(join(root, HOME), "utf8");

  return { site, text, edit: async (ops: EditOp[]) => {
    const result = await site.updateEntry(HOME, ops);

    return { ...result, sections: result.entry.data.sections as Json[] };
  } };
}

describe("updateEntry and section keys", () => {
  it("gives an inserted copy of a section its own _key", async () => {
    const { edit } = await siteWith(PAGE);
    const copy = { ...FEATURES, heading: "What we do, again" };
    const result = await edit([{ op: "insert", path: ["sections"], index: 2, value: copy }]);

    expect(result.refused).toEqual([]);
    expect(result.sections.map((section) => section._key)).toEqual(["kherokey", "kfeature", expect.stringMatching(KEY), undefined]);
    expect(result.sections[2]!._key).not.toBe("kfeature");
    expect(result.sections[2]).toMatchObject({ type: "features", heading: "What we do, again" });
  });

  it("gives an appended copy its own _key, through set as through insert", async () => {
    const { edit } = await siteWith(PAGE);
    const result = await edit([{ op: "set", path: ["sections", 3], value: { ...FEATURES, heading: "Copied" } }]);

    expect(result.refused).toEqual([]);
    expect(result.sections[3]!._key).toMatch(KEY);
    expect(result.sections[3]!._key).not.toBe("kfeature");
  });

  it("keeps _key and _variants when a whole section is rewritten without them", async () => {
    const { edit } = await siteWith(PAGE);
    const result = await edit([{ op: "set", path: ["sections", 0], value: { type: "hero", heading: "Hi there" } }]);

    expect(result.refused).toEqual([]);
    expect(result.sections[0]).toEqual({ type: "hero", heading: "Hi there", _key: "kherokey", _variants: VARIANTS });
  });

  it("keeps them when the rewrite changes the section's type", async () => {
    const { edit } = await siteWith(PAGE);
    const result = await edit([{ op: "set", path: ["sections", 0], value: { type: "split", heading: "Two sides" } }]);

    expect(result.sections[0]).toEqual({ type: "split", heading: "Two sides", _key: "kherokey", _variants: VARIANTS });
  });

  it("refuses a whole-list rewrite that drops a section's other versions, and leaves the file alone", async () => {
    const { edit, text } = await siteWith(PAGE);
    const op: EditOp = { op: "set", path: ["sections"], value: [FEATURES, FAQ] };
    const result = await edit([op]);

    expect(result.applied).toBe(0);
    expect(result.refused).toEqual([{ index: 0, op, reason: DROPS }]);
    expect(text()).toBe(PAGE);
  });

  it("carries _variants onto a section a whole-list rewrite keeps by its _key", async () => {
    const { edit } = await siteWith(PAGE);
    const result = await edit([{ op: "set", path: ["sections"], value: [FEATURES, { type: "hero", _key: "kherokey", heading: "Hello" }, FAQ] }]);

    expect(result.refused).toEqual([]);
    expect(result.sections).toEqual([FEATURES, HERO, FAQ]);
  });

  it("refuses a _key another section of the list has, and says so of the op as it was sent", async () => {
    const { edit, text } = await siteWith(PAGE);
    const op: EditOp = { op: "set", path: ["sections", 1, "_key"], value: "kherokey" };
    const result = await edit([op]);

    expect(result.refused).toEqual([{ index: 0, op, reason: TAKEN }]);
    expect(text()).toBe(PAGE);
  });

  it("reports a refused op as it was sent, not as it was rewritten", async () => {
    const { edit } = await siteWith(PAGE);
    const op: EditOp = { op: "insert", path: ["sections"], index: 9, value: FEATURES };
    const result = await edit([op, { op: "insert", path: ["sections"], index: 0, value: FEATURES }]);

    expect(result.refused).toEqual([{ index: 0, op, reason: expect.stringMatching(/outside/) }]);
    expect(result.sections[0]!._key).toMatch(KEY);
    expect(result.sections[0]!._key).not.toBe("kfeature");
  });

  it("judges each op on the file as it is, so a refused op never moves keys in the ops after it", async () => {
    const anchored = PAGE.replace("sections:\n", "sections:\n  - &shared\n    type: faq\n    heading: Shared\n").replace("    heading: Questions\n", "    heading: Questions\n  - *shared\n");
    const { edit } = await siteWith(anchored);
    const result = await edit([
      { op: "remove", path: ["sections"], index: 0 },
      { op: "set", path: ["sections", 1], value: { type: "hero", heading: "Hi there" } },
    ]);

    expect(result.refused.map((refusal) => refusal.index)).toEqual([0]);
    expect(result.sections.map((section) => section._key)).toEqual([undefined, "kherokey", "kfeature", undefined, undefined]);
    expect(result.sections[1]).toEqual({ type: "hero", heading: "Hi there", _key: "kherokey", _variants: VARIANTS });
  });

  it("gives each repeat of a _key inside a new value its own, after the first", async () => {
    const { edit } = await siteWith(PAGE);
    const result = await edit([{ op: "set", path: ["sections"], value: [HERO, FEATURES, { ...FEATURES, heading: "Again" }, FAQ] }]);

    expect(result.refused).toEqual([]);
    expect(result.sections.map((section) => section._key)).toEqual(["kherokey", "kfeature", expect.stringMatching(KEY), undefined]);
    expect(result.sections[2]!._key).not.toBe("kfeature");
  });

  it("never writes a _key where there was none", async () => {
    const { edit } = await siteWith(PAGE);
    const result = await edit([
      { op: "insert", path: ["sections"], index: 3, value: { type: "faq", heading: "More questions" } },
      { op: "set", path: ["sections", 2], value: { type: "faq", heading: "Ask us" } },
    ]);

    expect(result.refused).toEqual([]);
    expect(result.sections.slice(2)).toEqual([{ type: "faq", heading: "Ask us" }, { type: "faq", heading: "More questions" }]);
  });
});
