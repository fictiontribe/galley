/**
 * updateEntry keeps sections' reserved keys safe on a real site: a copied
 * section gets its own `_key`, a rewritten section keeps its `_key` and
 * `_variants`, and a change that would drop a section's other versions is
 * refused. Keys are never written where there were none.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { stringify } from "yaml";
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
/** The hero as a copy would be written without its versions. */
const BARE_HERO = { type: "hero", _key: "kherokey", heading: "Hello" };
const FEATURES = { type: "features", _key: "kfeature", heading: "What we do" };
const FAQ = { type: "faq", heading: "Questions" };
const DROPS = "This change would drop the other versions of a section. Keep each section's _key and _variants in the new value, or unset _variants first.";
/** A refusal for dropping versions: its sentence, and the kind code acts on. */
const DROPPED = { reason: DROPS, kind: "drops-variants" } as const;
const TAKEN = "Another section on this page already has that _key. Give each section its own.";
const UNSET_VERSIONS_FIRST = "This section has other versions, and they need its _key. Unset _variants first.";
const KEEPS_KEY = "A section keeps its _key, so a site can keep finding it. Add a new section instead.";
const BAD_KEY = "A section's _key has to be text that isn't empty, such as k7mq2xab.";
const FEATURE_VARIANTS = [{ audience: "new", fields: { heading: "Start here" }, writtenAgainst: "def456" }];
const pageOf = (sections: Json[]) => `---\n${stringify({ title: "Home", sections })}---\n\nBody.\n`;
/** A hero with cards, and a version whose own cards are copies of them, keyed the same. */
const CARD = { type: "card", _key: "kcard001", label: "One" };
const CARD_2 = { type: "card", _key: "kcard002", label: "Two" };
const CARDS_HERO = {
  type: "hero",
  _key: "kherokey",
  heading: "Hello",
  items: [CARD, CARD_2],
  _variants: [{ audience: "returning", fields: { heading: "Welcome back", items: [{ ...CARD, label: "Uno" }] }, writtenAgainst: "abc123" }],
};
/** Two columns without a _key, each with a card keyed the same and versions of its own. */
const CARD_ONE = { type: "card", _key: "kchild01", label: "One", _variants: VARIANTS };
const CARD_TWO = { type: "card", _key: "kchild01", label: "Two", _variants: FEATURE_VARIANTS };
const COLUMNS = pageOf([{ type: "columns", items: [CARD_ONE] }, { type: "columns", items: [CARD_TWO] }]);
/** Two columns without a _key, each with a card keyed the same: one with versions, one without. */
const ALPHA = { type: "card", _key: "kchild01", label: "Alpha", _variants: [{ audience: "returning", fields: { label: "Alpha for returning" }, writtenAgainst: "abc123" }] };
const BETA = { type: "card", _key: "kchild01", label: "Beta" };
const SHARED = pageOf([{ type: "columns", items: [ALPHA] }, { type: "columns", items: [BETA] }]);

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

  it("gives an insert into one list a fresh _key when another list of the page holds it", async () => {
    const { edit } = await siteWith(`---\n${stringify({ title: "Home", sections: [HERO, FEATURES], aside: [FAQ] })}---\n\nBody.\n`);
    const result = await edit([{ op: "insert", path: ["aside"], index: 1, value: { ...FEATURES, heading: "Copied" } }]);
    const aside = result.entry.data.aside as Json[];

    expect(result.refused).toEqual([]);
    expect(result.sections.map((section) => section._key)).toEqual(["kherokey", "kfeature"]);
    expect(aside.map((section) => section._key)).toEqual([undefined, expect.stringMatching(KEY)]);
    expect(aside[1]!._key).not.toBe("kfeature");
  });

  it("gives a repeat a batch makes across two lists a fresh _key, and the place that held it keeps it", async () => {
    const { edit } = await siteWith(`---\n${stringify({ title: "Home", sections: [HERO, FEATURES], aside: [FAQ] })}---\n\nBody.\n`);
    const result = await edit([{ op: "set", path: ["aside"], value: [FAQ, { ...FEATURES, heading: "Copied" }] }]);
    const aside = result.entry.data.aside as Json[];

    expect(result.refused).toEqual([]);
    expect(result.sections.map((section) => section._key)).toEqual(["kherokey", "kfeature"]);
    expect(aside[1]!._key).toMatch(KEY);
    expect(aside[1]!._key).not.toBe("kfeature");
  });

  it("gives a repeat in a new entry's data a fresh _key across its lists too", async () => {
    const { site } = await siteWith(PAGE);
    const entry = await site.createEntry({ collection: "pages", slug: "two-lists", data: { title: "Two lists", sections: [FEATURES], aside: [{ ...FEATURES, heading: "Again" }] } });
    const aside = entry.data.aside as Json[];

    expect((entry.data.sections as Json[])[0]!._key).toBe("kfeature");
    expect(aside[0]!._key).toMatch(KEY);
    expect(aside[0]!._key).not.toBe("kfeature");
  });

  it("keeps the _key of a section moved to another list by an insert, then a remove", async () => {
    const { edit } = await siteWith(`---\n${stringify({ title: "Home", sections: [HERO, FEATURES], aside: [FAQ] })}---\n\nBody.\n`);
    const result = await edit([{ op: "insert", path: ["aside"], index: 1, value: HERO }, { op: "remove", path: ["sections"], index: 0 }]);

    expect(result.refused).toEqual([]);
    expect(result.sections).toEqual([FEATURES]);
    expect(result.entry.data.aside).toEqual([FAQ, HERO]);
  });

  it("keeps the _key of a section moved within its list by an insert, then a remove", async () => {
    const { edit } = await siteWith(PAGE);
    const result = await edit([{ op: "insert", path: ["sections"], index: 3, value: HERO }, { op: "remove", path: ["sections"], index: 0 }]);

    expect(result.refused).toEqual([]);
    expect(result.sections).toEqual([FEATURES, FAQ, HERO]);
  });

  it("carries the versions of a section moved to another list by an insert without _variants, then a remove", async () => {
    const { edit } = await siteWith(`---\n${stringify({ title: "Home", sections: [HERO, FEATURES], aside: [FAQ] })}---\n\nBody.\n`);
    const result = await edit([{ op: "insert", path: ["aside"], index: 1, value: BARE_HERO }, { op: "remove", path: ["sections"], index: 0 }]);

    expect(result.refused).toEqual([]);
    expect(result.sections).toEqual([FEATURES]);
    expect(result.entry.data.aside).toEqual([FAQ, HERO]);
  });

  it("carries the versions of a section moved within its list by an insert without _variants, then a remove", async () => {
    const { edit } = await siteWith(PAGE);
    const result = await edit([{ op: "insert", path: ["sections"], index: 3, value: BARE_HERO }, { op: "remove", path: ["sections"], index: 0 }]);

    expect(result.refused).toEqual([]);
    expect(result.sections).toEqual([FEATURES, FAQ, HERO]);
  });

  it("carries the versions of a section moved by a remove, then an insert without _variants", async () => {
    const { edit } = await siteWith(PAGE);
    const result = await edit([{ op: "remove", path: ["sections"], index: 0 }, { op: "insert", path: ["sections"], index: 2, value: BARE_HERO }]);

    expect(result.refused).toEqual([]);
    expect(result.sections).toEqual([FEATURES, FAQ, HERO]);
  });

  it("moves a section by an insert, a remove and a rewrite of its list without _variants as a whole-list rewrite does", async () => {
    const list = [FEATURES, FAQ, BARE_HERO];
    const whole = await (await siteWith(PAGE)).edit([{ op: "set", path: ["sections"], value: list }]);
    const result = await (await siteWith(PAGE)).edit([
      { op: "insert", path: ["sections"], index: 3, value: BARE_HERO },
      { op: "remove", path: ["sections"], index: 0 },
      { op: "set", path: ["sections"], value: list },
    ]);

    expect(whole.sections).toEqual([FEATURES, FAQ, HERO]);
    expect(result.refused).toEqual([]);
    expect(result.sections).toEqual(whole.sections);
  });

  it("keeps the _variants a moved section is written with, even null", async () => {
    const { edit } = await siteWith(`---\n${stringify({ title: "Home", sections: [HERO, FEATURES], aside: [FAQ] })}---\n\nBody.\n`);
    const result = await edit([{ op: "insert", path: ["aside"], index: 1, value: { ...BARE_HERO, _variants: null } }, { op: "remove", path: ["sections"], index: 0 }]);

    expect(result.refused).toEqual([]);
    expect(result.entry.data.aside).toEqual([FAQ, { ...BARE_HERO, _variants: null }]);
  });

  it("gives no versions to a section a batch gives the _key of a section it removed", async () => {
    const { edit } = await siteWith(`---\n${stringify({ title: "Home", sections: [HERO, FEATURES], aside: [FAQ] })}---\n\nBody.\n`);
    const result = await edit([{ op: "remove", path: ["sections"], index: 0 }, { op: "set", path: ["aside", 0, "_key"], value: "kherokey" }]);

    expect(result.refused).toEqual([]);
    expect(result.entry.data.aside).toEqual([{ ...FAQ, _key: "kherokey" }]);
  });

  it("gives a copy inserted before its original a fresh _key, and the original keeps its own", async () => {
    const { edit } = await siteWith(PAGE);
    const result = await edit([{ op: "insert", path: ["sections"], index: 0, value: HERO }]);

    expect(result.refused).toEqual([]);
    expect(result.sections[1]).toEqual(HERO);
    expect(result.sections[0]).toEqual({ ...HERO, _key: expect.stringMatching(KEY) });
    expect(result.sections[0]!._key).not.toBe("kherokey");
  });

  it("gives the card of a copied column without a _key a fresh one, and the original card keeps its own", async () => {
    const card = { type: "card", _key: "kchild01", label: "One", _variants: VARIANTS };
    const { edit } = await siteWith(pageOf([{ type: "columns", items: [card] }, FAQ]));
    const result = await edit([{ op: "insert", path: ["sections"], index: 0, value: { type: "columns", items: [card] } }]);
    const [copy, original] = result.sections.map((section) => (section.items as Json[] | undefined)?.[0]);

    expect(result.refused).toEqual([]);
    expect(original).toEqual(card);
    expect(copy).toEqual({ ...card, _key: expect.stringMatching(KEY) });
    expect(copy!._key).not.toBe("kchild01");
  });

  it("gives only the new holder a fresh _key when a batch repeats a _key the page already repeated", async () => {
    const twice = [{ type: "faq", _key: "krepeat1", heading: "One" }, { type: "faq", _key: "krepeat1", heading: "Two" }];
    const { edit } = await siteWith(`---\n${stringify({ title: "Home", sections: twice, aside: [FAQ] })}---\n\nBody.\n`);
    const result = await edit([{ op: "set", path: ["aside"], value: [FAQ, { type: "faq", _key: "krepeat1", heading: "Three" }] }]);
    const aside = result.entry.data.aside as Json[];

    expect(result.refused).toEqual([]);
    expect(result.sections).toEqual(twice);
    expect(aside[1]!._key).toMatch(KEY);
    expect(aside[1]!._key).not.toBe("krepeat1");
  });

  it("gives an appended copy its own _key, through set as through insert", async () => {
    const { edit } = await siteWith(PAGE);
    const result = await edit([{ op: "set", path: ["sections", 3], value: { ...FEATURES, heading: "Copied" } }]);

    expect(result.refused).toEqual([]);
    expect(result.sections[3]!._key).toMatch(KEY);
    expect(result.sections[3]!._key).not.toBe("kfeature");
    expect(result.sections[1]!._key).toBe("kfeature");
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
    expect(result.refused).toEqual([{ index: 0, op, ...DROPPED }]);
    expect(text()).toBe(PAGE);
  });

  it("carries _variants onto a section a whole-list rewrite keeps by its _key", async () => {
    const { edit } = await siteWith(PAGE);
    const result = await edit([{ op: "set", path: ["sections"], value: [FEATURES, { type: "hero", _key: "kherokey", heading: "Hello" }, FAQ] }]);

    expect(result.refused).toEqual([]);
    expect(result.sections).toEqual([FEATURES, HERO, FAQ]);
  });

  it("refuses only the set that drops versions, and applies the rest of the batch", async () => {
    const { edit } = await siteWith(PAGE);
    const op: EditOp = { op: "set", path: ["sections"], value: [FEATURES, FAQ] };
    const result = await edit([op, { op: "set", path: ["title"], value: "Welcome" }]);

    expect(result.refused).toEqual([{ index: 0, op, ...DROPPED }]);
    expect(result.entry.data.title).toBe("Welcome");
    expect(result.sections).toEqual([HERO, FEATURES, FAQ]);
  });

  it("swaps two sections with two whole-section sets, each keeping its own _key and _variants", async () => {
    const hero = { type: "hero", _key: "kherokey", heading: "Hello" };
    const features = { ...FEATURES, _variants: FEATURE_VARIANTS };
    const { edit } = await siteWith(pageOf([hero, features, FAQ]));
    const result = await edit([
      { op: "set", path: ["sections", 1], value: hero },
      { op: "set", path: ["sections", 0], value: features },
    ]);

    expect(result.refused).toEqual([]);
    expect(result.sections).toEqual([features, hero, FAQ]);
  });

  it("swaps two sections whose new values lack _variants, carrying each one's own by its _key", async () => {
    const features = { ...FEATURES, _variants: FEATURE_VARIANTS };
    const { edit } = await siteWith(pageOf([HERO, features, FAQ]));
    const result = await edit([
      { op: "set", path: ["sections", 1], value: { type: "hero", _key: "kherokey", heading: "Hello" } },
      { op: "set", path: ["sections", 0], value: FEATURES },
    ]);

    expect(result.refused).toEqual([]);
    expect(result.sections).toEqual([features, HERO, FAQ]);
  });

  it("refuses unsetting the _key of a section with other versions", async () => {
    const { edit } = await siteWith(PAGE);
    const op: EditOp = { op: "unset", path: ["sections", 0, "_key"] };
    const result = await edit([op, { op: "unset", path: ["sections", 1, "_key"] }]);

    expect(result.refused).toEqual([{ index: 0, op, reason: UNSET_VERSIONS_FIRST }]);
    expect(result.sections.map((section) => section._key)).toEqual(["kherokey", undefined, undefined]);
  });

  it("refuses a new _key for a section that has one, but gives one to a section without, and repairs a repeat", async () => {
    const { edit, text } = await siteWith(PAGE);
    const renames: EditOp[] = [
      { op: "set", path: ["sections", 0, "_key"], value: "knewhero" },
      { op: "set", path: ["sections", 1, "_key"], value: "knewfeat" },
    ];

    expect((await edit(renames)).refused).toEqual(renames.map((op, index) => ({ index, op, reason: KEEPS_KEY })));
    expect(text()).toBe(PAGE);
    expect((await edit([{ op: "set", path: ["sections", 2, "_key"], value: "kfaqkeys" }])).sections[2]).toEqual({ ...FAQ, _key: "kfaqkeys" });
    const repeated = await siteWith(pageOf([HERO, { type: "hero", _key: "kherokey", heading: "Copy" }, FAQ]));
    const repaired = await repeated.edit([{ op: "set", path: ["sections", 0, "_key"], value: "kfixhero" }]);

    expect(repaired.refused).toEqual([]);
    expect(repaired.sections).toEqual([{ ...HERO, _key: "kfixhero" }, { type: "hero", _key: "kherokey", heading: "Copy" }, FAQ]);
  });

  it("refuses a _key that isn't text or is empty, set on its own, in a whole section or in an insert", async () => {
    const { edit, text } = await siteWith(PAGE);
    const ops: EditOp[] = [
      { op: "set", path: ["sections", 2, "_key"], value: 42 },
      { op: "set", path: ["sections", 2, "_key"], value: "" },
      { op: "set", path: ["sections", 1], value: { ...FEATURES, _key: 42 } },
      { op: "insert", path: ["sections"], index: 3, value: { ...FAQ, _key: "" } },
    ];

    expect((await edit(ops)).refused).toEqual(ops.map((op, index) => ({ index, op, reason: BAD_KEY })));
    expect(text()).toBe(PAGE);
  });

  it("keeps a section's versions when a refused _key comes before a set that would drop them", async () => {
    const page = pageOf([HERO, { ...FEATURES, _variants: FEATURE_VARIANTS }, FAQ]);
    const { edit, text } = await siteWith(page);
    const ops: EditOp[] = [
      { op: "set", path: ["sections", 1, "_key"], value: 42 },
      { op: "set", path: ["sections"], value: [HERO, FAQ] },
    ];

    expect((await edit(ops)).refused).toEqual([{ index: 0, op: ops[0], reason: BAD_KEY }, { index: 1, op: ops[1], ...DROPPED }]);
    expect(text()).toBe(page);
  });

  it("refuses a new _key and a whole section under it with no versions, in one batch", async () => {
    const { edit, text } = await siteWith(PAGE);
    const ops: EditOp[] = [
      { op: "set", path: ["sections", 0, "_key"], value: "knewhero" },
      { op: "set", path: ["sections", 0], value: { type: "hero", _key: "knewhero", heading: "Hello", _variants: [] } },
    ];

    expect((await edit(ops)).refused).toEqual([{ index: 0, op: ops[0], reason: KEEPS_KEY }, { index: 1, op: ops[1], ...DROPPED }]);
    expect(text()).toBe(PAGE);
  });

  it("reads _variants written as null or empty in a whole section as dropping them, unless set on their own", async () => {
    const { edit, text } = await siteWith(PAGE);
    const ops: EditOp[] = [
      { op: "set", path: ["sections", 0], value: { type: "hero", _key: "kherokey", heading: "Hi", _variants: null } },
      { op: "set", path: ["sections", 0], value: { type: "hero", _key: "kherokey", heading: "Hi", _variants: [] } },
    ];
    const refused = await edit(ops);

    expect(refused.refused).toEqual(ops.map((op, index) => ({ index, op, ...DROPPED })));
    expect(text()).toBe(PAGE);
    const result = await edit([{ op: "set", path: ["sections", 0, "_variants"], value: [] }]);

    expect(result.refused).toEqual([]);
    expect(result.sections[0]).toEqual({ ...HERO, _variants: [] });
  });

  it("drops only the versions a batch removes on purpose, and carries the rest as the batch leaves them", async () => {
    const two = [...VARIANTS, { audience: "new", fields: { heading: "Start here" }, writtenAgainst: "abc123" }];
    const bare = { type: "hero", _key: "kherokey", heading: "Hello" };
    const first = await siteWith(pageOf([{ ...HERO, _variants: two }, FEATURES, FAQ]));
    const removed = await first.edit([
      { op: "remove", path: ["sections", 0, "_variants"], index: 0 },
      { op: "set", path: ["sections"], value: [bare, FEATURES, FAQ] },
    ]);

    expect(removed.refused).toEqual([]);
    expect(removed.sections[0]).toEqual({ ...bare, _variants: [two[1]] });
    const second = await siteWith(PAGE);
    const edited = await second.edit([
      { op: "set", path: ["sections", 0, "_variants", 0, "fields", "heading"], value: "Good to see you" },
      { op: "set", path: ["sections"], value: [bare, FEATURES, FAQ] },
    ]);

    expect(edited.refused).toEqual([]);
    expect(edited.sections[0]).toEqual({ ...bare, _variants: [{ ...VARIANTS[0], fields: { heading: "Good to see you" } }] });
  });

  it("judges a section's versions in its own list, not by its _key elsewhere in the file", async () => {
    const page = `---\n${stringify({ title: "Home", sections: [HERO, FEATURES, FAQ], footer: [{ type: "links", heading: "More" }] })}---\n\nBody.\n`;
    const { edit, site } = await siteWith(page);
    const dropped: EditOp = { op: "set", path: ["sections", 0], value: { type: "hero", _key: "kherokey", heading: "Hi", _variants: null } };
    const result = await edit([{ op: "insert", path: ["footer"], index: 1, value: HERO }, dropped]);

    expect(result.refused).toEqual([{ index: 1, op: dropped, ...DROPPED }]);
    expect(result.sections[0]).toEqual(HERO);
    const footer = (await site.readEntry(HOME)).data.footer as Json[];

    // The copy can't share the hero's _key anywhere on the page, so it gets its own.
    expect(footer).toEqual([{ type: "links", heading: "More" }, { ...HERO, _key: expect.stringMatching(KEY) }]);
    expect(footer[1]!._key).not.toBe("kherokey");
    const card = { type: "card", _key: "kcardkey", label: "One", _variants: VARIANTS };
    const nested = await siteWith(pageOf([{ type: "grid", heading: "Cards", items: [card] }, FAQ]));
    const moved = await nested.edit([
      { op: "insert", path: ["sections"], index: 0, value: { type: "faq", heading: "First" } },
      { op: "set", path: ["sections", 1, "items", 0], value: { type: "card", _key: "kcardkey", label: "Uno" } },
    ]);

    expect(moved.refused).toEqual([]);
    expect(moved.sections[1]!.items).toEqual([{ ...card, label: "Uno" }]);
  });

  it("refuses a set that drops one card's versions when another card shares its _key under a parent without one", async () => {
    const { edit, text } = await siteWith(COLUMNS);
    const nulled: EditOp = { op: "set", path: ["sections", 1, "items", 0], value: { type: "card", _key: "kchild01", label: "Deux", _variants: null } };

    expect((await edit([nulled])).refused).toEqual([{ index: 0, op: nulled, ...DROPPED }]);
    expect(text()).toBe(COLUMNS);
    const inserted = await edit([{ op: "insert", path: ["sections"], index: 0, value: { type: "faq", heading: "First" } }]);

    expect(inserted.refused).toEqual([]);
    expect(inserted.sections.slice(1)).toEqual([{ type: "columns", items: [CARD_ONE] }, { type: "columns", items: [CARD_TWO] }]);
  });

  it("refuses a list rewritten without its card's versions when another card shares the card's _key", async () => {
    const { edit, text } = await siteWith(COLUMNS);
    const rewritten: EditOp = { op: "set", path: ["sections", 1, "items"], value: [{ type: "card", _key: "kchild01", label: "Deux" }] };

    expect((await edit([rewritten])).refused).toEqual([{ index: 0, op: rewritten, ...DROPPED }]);
    expect(text()).toBe(COLUMNS);
  });

  it("refuses that rewrite, and applies an edit of the other card's versions in the same batch", async () => {
    const { edit } = await siteWith(COLUMNS);
    const rewritten: EditOp = { op: "set", path: ["sections", 1, "items"], value: [{ type: "card", _key: "kchild01", label: "Deux" }] };
    const result = await edit([rewritten, { op: "set", path: ["sections", 0, "items", 0, "_variants", 0, "fields", "heading"], value: "Good to see you" }]);

    expect(result.refused).toEqual([{ index: 0, op: rewritten, ...DROPPED }]);
    expect(result.sections).toEqual([
      { type: "columns", items: [{ ...CARD_ONE, _variants: [{ ...VARIANTS[0]!, fields: { heading: "Good to see you" } }] }] },
      { type: "columns", items: [CARD_TWO] },
    ]);
  });

  it("refuses a set that drops a card's versions when the batch also inserts a copy of it", async () => {
    const { edit } = await siteWith(COLUMNS);
    const nulled: EditOp = { op: "set", path: ["sections", 0, "items", 0], value: { type: "card", _key: "kchild01", label: "Uno", _variants: null } };
    const result = await edit([{ op: "insert", path: ["sections"], index: 2, value: { type: "columns", items: [CARD_ONE] } }, nulled]);

    expect(result.refused).toEqual([{ index: 1, op: nulled, ...DROPPED }]);
    // The copy's card can't share the original's _key anywhere on the page, so it gets its own.
    expect(result.sections).toEqual([{ type: "columns", items: [CARD_ONE] }, { type: "columns", items: [CARD_TWO] }, { type: "columns", items: [{ ...CARD_ONE, _key: expect.stringMatching(KEY) }] }]);
    expect((result.sections[2]!.items as Json[])[0]!._key).not.toBe("kchild01");
  });

  it("refuses a set that removes a card with versions when another card shares its _key but has none", async () => {
    const { edit, text } = await siteWith(SHARED);
    const emptied: EditOp = { op: "set", path: ["sections", 0, "items"], value: [] };

    expect((await edit([emptied])).refused).toEqual([{ index: 0, op: emptied, ...DROPPED }]);
    expect(text()).toBe(SHARED);
  });

  it("refuses a list rewritten with a copy of the card that shares its _key, when the batch then edits that card", async () => {
    const { edit } = await siteWith(SHARED);
    const copied: EditOp = { op: "set", path: ["sections", 0, "items"], value: [BETA] };
    const result = await edit([copied, { op: "set", path: ["sections", 1, "items", 0, "heading"], value: "Beta edited" }]);

    expect(result.refused).toEqual([{ index: 0, op: copied, ...DROPPED }]);
    expect(result.sections).toEqual([{ type: "columns", items: [ALPHA] }, { type: "columns", items: [{ ...BETA, heading: "Beta edited" }] }]);
  });

  it("refuses a list rewritten with a copy of the card that shares its _key, when the batch gives that card versions of its own", async () => {
    const { edit } = await siteWith(SHARED);
    const own: EditOp = { op: "set", path: ["sections", 1, "items", 0], value: { ...BETA, _variants: FEATURE_VARIANTS } };
    const copied: EditOp = { op: "set", path: ["sections", 0, "items"], value: [BETA] };
    const result = await edit([own, copied]);

    expect(result.refused).toEqual([{ index: 1, op: copied, ...DROPPED }]);
    expect(result.sections).toEqual([{ type: "columns", items: [ALPHA] }, { type: "columns", items: [{ ...BETA, _variants: FEATURE_VARIANTS }] }]);
  });

  it("refuses a set that removes a card with versions when a card that has none would take its place in the count", async () => {
    const gamma = { type: "card", _key: "kchild01", label: "Gamma" };
    const page = pageOf([{ type: "columns", items: [CARD_ONE] }, { type: "columns", items: [CARD_TWO] }, { type: "columns", items: [gamma] }]);
    const { edit, text } = await siteWith(page);
    const emptied: EditOp = { op: "set", path: ["sections", 0, "items"], value: [] };

    expect((await edit([emptied])).refused).toEqual([{ index: 0, op: emptied, ...DROPPED }]);
    expect(text()).toBe(page);
  });

  it("refuses a list rewritten without its card's versions when a card without versions shares the card's _key", async () => {
    const { edit, text } = await siteWith(SHARED);
    const rewritten: EditOp = { op: "set", path: ["sections", 0, "items"], value: [{ type: "card", _key: "kchild01", label: "Uno" }] };

    expect((await edit([rewritten])).refused).toEqual([{ index: 0, op: rewritten, ...DROPPED }]);
    expect(text()).toBe(SHARED);
  });

  it("lets a batch drop versions it removes or unsets on purpose", async () => {
    const first = await siteWith(PAGE);
    const removed = await first.edit([{ op: "remove", path: ["sections"], index: 0 }]);

    expect(removed.refused).toEqual([]);
    expect(removed.sections).toEqual([FEATURES, FAQ]);
    const second = await siteWith(PAGE);
    const unset = await second.edit([
      { op: "unset", path: ["sections", 0, "_variants"] },
      { op: "set", path: ["sections", 0], value: { type: "hero", heading: "Hi" } },
    ]);

    expect(unset.refused).toEqual([]);
    expect(unset.sections[0]).toEqual({ type: "hero", _key: "kherokey", heading: "Hi" });
  });

  it("refuses a _key another section of the page has, in any list, and says so of the op as it was sent", async () => {
    const { edit, text } = await siteWith(PAGE);
    const op: EditOp = { op: "set", path: ["sections", 2, "_key"], value: "kherokey" };
    const result = await edit([op]);

    expect(result.refused).toEqual([{ index: 0, op, reason: TAKEN }]);
    expect(text()).toBe(PAGE);

    const page = `---\n${stringify({ title: "Home", sections: [HERO], aside: [FAQ] })}---\n\nBody.\n`;
    const other = await siteWith(page);
    const across: EditOp = { op: "set", path: ["aside", 0, "_key"], value: "kherokey" };

    expect((await other.edit([across])).refused).toEqual([{ index: 0, op: across, reason: TAKEN }]);
    expect(other.text()).toBe(page);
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

  it("gives each repeat of a _key in a new entry's data its own, after the first", async () => {
    const { site } = await siteWith(PAGE);
    const entry = await site.createEntry({ collection: "pages", slug: "copies", data: { title: "Copies", sections: [HERO, { ...HERO, heading: "Again" }, FEATURES] } });
    const sections = entry.data.sections as Json[];

    expect(sections.map((section) => section._key)).toEqual(["kherokey", expect.stringMatching(KEY), "kfeature"]);
    expect(sections[1]!._key).not.toBe("kherokey");
    expect(sections[1]).toMatchObject({ heading: "Again", _variants: VARIANTS });
  });

  it("never counts or re-keys a section inside a version: its keys stay as written", async () => {
    const { edit } = await siteWith(pageOf([CARDS_HERO, FAQ]));
    const set = await edit([{ op: "set", path: ["sections", 0], value: { type: "hero", _key: "kherokey", heading: "Hi", items: [CARD, CARD_2] } }]);

    expect(set.refused).toEqual([]);
    expect(set.sections[0]).toEqual({ ...CARDS_HERO, heading: "Hi" });
    const inserted = await edit([
      { op: "insert", path: ["sections"], index: 2, value: { type: "faq", heading: "More" } },
      { op: "insert", path: ["sections", 0, "_variants", 0, "fields", "items"], index: 1, value: { ...CARD_2, label: "Dos" } },
    ]);

    expect(inserted.refused).toEqual([]);
    expect(inserted.sections[0]!._variants).toEqual([{ ...CARDS_HERO._variants[0]!, fields: { heading: "Welcome back", items: [{ ...CARD, label: "Uno" }, { ...CARD_2, label: "Dos" }] } }]);
    expect(inserted.sections[0]!.items).toEqual([CARD, CARD_2]);
  });

  it("leaves the keys inside a version of a new entry's section as written", async () => {
    const { site } = await siteWith(PAGE);
    const entry = await site.createEntry({ collection: "pages", slug: "cards", data: { title: "Cards", sections: [CARDS_HERO] } });

    expect(entry.data.sections).toEqual([CARDS_HERO]);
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
