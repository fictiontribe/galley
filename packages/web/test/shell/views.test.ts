import { describe, expect, it } from "vitest";
import type { Collection } from "@galley/core/types";
import { DEFAULT_SIDEBAR, SIDEBAR_KEY, SIDEBAR_LIMITS, collectionRowKey, readSidebarPreference, type SidebarPreference } from "@galley/core/install/accounts";
import { siteScreens } from "../../src/app/nav";
import { BUILT_IN_VIEWS, arrange, chooseView, deleteView, dropRow, groupContentRows, hideRow, layoutOf, moveRow, saveView, showRow, sidebarRows, type Row, type SidebarRow } from "../../src/app/views";

const rows: Row[] = [
  { key: "history", group: "top" },
  { key: "c:posts", group: "content" },
  { key: "media", group: "content" },
  { key: "forms", group: "content" },
  { key: "c:pages", group: "content" },
  { key: "visibility", group: "site" },
  { key: "languages", group: "site" },
  { key: "brand", group: "settings" },
  { key: "redirects", group: "settings" },
];

const custom = (order: string[], hidden: string[] = []): SidebarPreference => ({ ...DEFAULT_SIDEBAR, showing: { kind: "custom" }, custom: { order, hidden } });
const keys = (list: readonly Row[]) => list.map((row) => row.key);
const content = (preference: SidebarPreference, given: readonly Row[] = rows) => keys(arrange(given, layoutOf(preference)).shown.content);

describe("arranging the sidebar", () => {
  it("never returns a row it wasn't given, and ignores keys it doesn't know", () => {
    const arranged = arrange(rows, { order: ["scripts", "c:news", "forms", "media"], hidden: ["online", "c:old", "brand"] });
    const all = [...Object.values(arranged.shown).flat(), ...arranged.hidden];
    expect(all.every((row) => rows.includes(row))).toBe(true);
    expect(keys(arranged.shown.content)).toEqual(["c:posts", "forms", "c:pages", "media"]);
    expect(keys(arranged.hidden)).toEqual(["brand"]);
    expect(keys(arranged.shown.settings)).toEqual(["redirects"]);
  });

  it("puts a row the order doesn't name right after the row before it by default", () => {
    expect(content(custom(["forms", "media", "c:posts"]))).toEqual(["forms", "c:pages", "media", "c:posts"]);
    expect(content(custom(["c:pages", "forms"]), [{ key: "c:new", group: "content" }, ...rows])).toEqual(["c:new", "c:posts", "media", "c:pages", "forms"]);
  });

  it("gives each group its own order", () => {
    const arranged = arrange(rows, { order: ["languages", "redirects", "visibility", "brand"], hidden: [] });
    expect(keys(arranged.shown.site)).toEqual(["languages", "visibility"]);
    expect(keys(arranged.shown.settings)).toEqual(["redirects", "brand"]);
  });

  it("lays a site's rows out as the sidebar does: collections of entries, then Media and Forms, then the other collections", () => {
    const collection = (id: string, kind: "entries" | "data") => ({ id, kind }) as Collection;
    const site = sidebarRows(siteScreens(() => true, false), [collection("posts", "entries"), collection("nav", "data"), collection("pages", "entries")]);
    expect(site.filter((row) => row.group === "content").map((row) => row.key)).toEqual([collectionRowKey("posts"), collectionRowKey("pages"), "media", "forms", collectionRowKey("nav")]);
    expect(site.some((row) => row.key === "inbox")).toBe(false);
  });

  it("gives a collection with any name a key the server takes, so moving and hiding it is kept as made", () => {
    const collection = (id: string, kind: "entries" | "data") => ({ id, kind }) as Collection;
    const site = sidebarRows(siteScreens(() => true, false), [collection("case studies", "entries"), collection("café", "entries"), collection("Ünïcode/ünd:mehr", "data"), collection("half\uD800", "data")]);
    const content = site.filter((row) => row.group === "content").map((row) => row.key);
    let preference: SidebarPreference = DEFAULT_SIDEBAR;
    preference = moveRow(preference, site, content[0]!, 1);
    preference = dropRow(preference, site, content.at(-1)!, content[0]!);
    preference = hideRow(preference, content[1]!);

    expect(new Set(content).size).toBe(content.length);
    expect([...preference.custom.order, ...preference.custom.hidden].every((key) => SIDEBAR_KEY.test(key))).toBe(true);
    expect(readSidebarPreference(preference)).toEqual(preference);
  });
});

describe("the views", () => {
  it("start at Everything, which hides nothing", () => {
    expect(DEFAULT_SIDEBAR.showing).toEqual({ kind: "built-in", id: BUILT_IN_VIEWS[0].id });
    expect(layoutOf(DEFAULT_SIDEBAR)).toEqual({ order: [], hidden: [] });
  });

  it("hide the screens a built-in one doesn't list, and never a collection", () => {
    const simple = arrange(rows, layoutOf(chooseView(DEFAULT_SIDEBAR, { kind: "built-in", id: "simple" })));
    expect(Object.values(simple.shown).flat().map((row) => row.key)).toEqual(["c:posts", "media", "c:pages"]);
  });

  it("read an unknown built-in view, or a saved one that's gone, as Everything", () => {
    expect(layoutOf(chooseView(DEFAULT_SIDEBAR, { kind: "built-in", id: "later" }))).toEqual({ order: [], hidden: [] });
    expect(layoutOf(chooseView(DEFAULT_SIDEBAR, { kind: "saved", name: "Gone" }))).toEqual({ order: [], hidden: [] });
  });

  it("keep the person's own arrangement when they choose another", () => {
    const mine = custom(["forms"], ["brand"]);
    const chosen = chooseView(mine, { kind: "built-in", id: "review" });
    expect(chosen.custom).toEqual(mine.custom);
    expect(chooseView(chosen, { kind: "custom" })).toEqual(mine);
  });

  it("save the layout showing under a name, replacing one of the same name in any case", () => {
    const saved = saveView(chooseView(DEFAULT_SIDEBAR, { kind: "built-in", id: "simple" }), "  Writing   days ");
    expect(saved.showing).toEqual({ kind: "saved", name: "Writing days" });
    expect(saved.saved).toEqual([{ name: "Writing days", ...layoutOf(chooseView(DEFAULT_SIDEBAR, { kind: "built-in", id: "simple" })) }]);
    const replaced = saveView({ ...custom(["forms"]), saved: saved.saved }, "writing DAYS");
    expect(replaced.saved).toEqual([{ name: "writing DAYS", order: ["forms"], hidden: [] }]);
    expect(saveView(DEFAULT_SIDEBAR, "   ")).toBe(DEFAULT_SIDEBAR);
  });

  it("keep at most the limit, but a full list still replaces by name", () => {
    let preference = DEFAULT_SIDEBAR;
    for (let index = 0; index < SIDEBAR_LIMITS.views; index++) preference = saveView(preference, `View ${index}`);
    expect(saveView(preference, "One more")).toBe(preference);
    expect(saveView(preference, "view 3").saved).toHaveLength(SIDEBAR_LIMITS.views);
  });

  it("save nothing when the preference would be too large to send", () => {
    const keys = Array.from({ length: SIDEBAR_LIMITS.keys }, (_, at) => collectionRowKey(`collection ${at}`));
    let preference = custom(keys, keys);
    for (let index = 0; index < SIDEBAR_LIMITS.views; index++) {
      const next = saveView(chooseView(preference, { kind: "custom" }), `View ${index}`);
      if (next.saved.length === preference.saved.length) break;
      preference = next;
    }
    const full = chooseView(preference, { kind: "custom" });
    expect(preference.saved.length).toBeLessThan(SIDEBAR_LIMITS.views);
    expect(saveView(full, "One more")).toBe(full);
    expect(JSON.stringify(preference).length).toBeLessThanOrEqual(SIDEBAR_LIMITS.size);
  });

  it("delete a saved view, and one showing leaves its layout as the person's own", () => {
    const saved = saveView(custom(["forms"], ["brand"]), "Mine");
    const kept = deleteView({ ...saved, custom: { order: [], hidden: [] } }, "Mine");
    expect(kept.saved).toEqual([]);
    expect(kept.showing).toEqual({ kind: "custom" });
    expect(kept.custom).toEqual({ order: ["forms"], hidden: ["brand"] });
    const elsewhere = deleteView(chooseView(saved, { kind: "built-in", id: "everything" }), "Mine");
    expect(elsewhere.showing).toEqual({ kind: "built-in", id: "everything" });
    expect(elsewhere.custom).toEqual(saved.custom);
  });
});

describe("moving and hiding rows", () => {
  it("starts from the view showing, and makes it the person's own", () => {
    const moved = moveRow(chooseView(custom(["forms", "media"]), { kind: "built-in", id: "marketing" }), rows, "brand", 1);
    expect(moved.showing).toEqual({ kind: "custom" });
    expect(moved.custom.hidden).toEqual(layoutOf(chooseView(DEFAULT_SIDEBAR, { kind: "built-in", id: "marketing" })).hidden);
    expect(keys(arrange(rows, layoutOf(moved)).shown.settings)).toEqual(["redirects", "brand"]);
  });

  it("stays inside the row's group: nothing changes at its end", () => {
    const start = custom([]);
    expect(moveRow(start, rows, "c:posts", -1)).toBe(start);
    expect(moveRow(start, rows, "c:pages", 1)).toBe(start);
    expect(moveRow(start, rows, "history", 1)).toBe(start);
  });

  it("passes the nearest shown row, and rows the person hid keep their slots", () => {
    const moved = moveRow(custom([], ["media"]), rows, "forms", -1);
    const arranged = arrange(rows, layoutOf(moved));
    expect(keys(arranged.shown.content)).toEqual(["forms", "c:posts", "c:pages"]);
    expect(content(showRow(moved, "media"))).toEqual(["forms", "media", "c:posts", "c:pages"]);
  });

  it("moves only the rows it is given: another site's rows keep their order", () => {
    const siteA: Row[] = [
      { key: "media", group: "content" },
      { key: "c:posts", group: "content" },
      { key: "forms", group: "content" },
      { key: "c:pages", group: "content" },
    ];
    const siteB: Row[] = [
      { key: "c:docs", group: "content" },
      { key: "media", group: "content" },
      { key: "forms", group: "content" },
    ];
    const start = custom(["media", "c:posts", "forms", "c:pages"]);
    expect(content(start, siteA)).toEqual(["media", "c:posts", "forms", "c:pages"]);
    for (const edited of [moveRow(start, siteB, "c:docs", 1), dropRow(start, siteB, "c:docs", null), dropRow(moveRow(start, siteB, "c:docs", 1), siteB, "c:docs", "media")]) {
      expect(content(edited, siteA)).toEqual(["media", "c:posts", "forms", "c:pages"]);
    }
    expect(content(moveRow(start, siteB, "c:docs", 1), siteB)).toEqual(["media", "c:docs", "forms"]);
    expect(content(dropRow(start, siteB, "c:docs", null), siteB)).toEqual(["media", "forms", "c:docs"]);
  });

  it("keeps the order within its limit, letting other sites' keys go first", () => {
    const others = Array.from({ length: SIDEBAR_LIMITS.keys }, (_, at) => collectionRowKey(`another site's ${at}`));
    const moved = moveRow(custom(others), rows, "media", -1);

    expect(moved.custom.order.length).toBeLessThanOrEqual(SIDEBAR_LIMITS.keys);
    expect(content(moved)).toEqual(["media", "c:posts", "forms", "c:pages"]);
    expect(moved.custom.order.slice(-3)).toEqual(others.slice(-3));
  });

  it("drops a row before another in its group, or at the group's end; a drop in another group changes nothing", () => {
    const start = custom([]);
    expect(content(dropRow(start, rows, "c:pages", "media"))).toEqual(["c:posts", "c:pages", "media", "forms"]);
    expect(content(dropRow(start, rows, "c:posts", null))).toEqual(["media", "forms", "c:pages", "c:posts"]);
    expect(dropRow(start, rows, "media", "brand")).toBe(start);
    expect(dropRow(start, rows, "media", "forms")).toBe(start);
  });

  it("hides a row into the tray and shows it again in its place", () => {
    const hidden = hideRow(DEFAULT_SIDEBAR, "forms");
    expect(keys(arrange(rows, layoutOf(hidden)).hidden)).toEqual(["forms"]);
    expect(content(hidden)).toEqual(["c:posts", "media", "c:pages"]);
    expect(content(showRow(hidden, "forms"))).toEqual(["c:posts", "media", "forms", "c:pages"]);
    expect(hideRow(hidden, "forms")).toBe(hidden);
  });
});

describe("grouping content rows", () => {
  const col = (id: string, label: string, options: { kind?: "entries" | "data"; group?: string } = {}): SidebarRow => ({
    key: collectionRowKey(id),
    group: "content",
    collection: { id, label, kind: options.kind ?? "entries", ...(options.group !== undefined ? { group: options.group } : {}) } as Collection,
  });
  const screen = (id: "media" | "forms"): SidebarRow => ({
    key: id,
    group: "content",
    screen: siteScreens(() => true, false).find((s) => s.id === id)!,
  });

  it("emits flat rows when no collection declares a group", () => {
    const input = [col("pages", "Pages"), screen("media"), col("nav", "Navigation", { kind: "data" })];
    expect(groupContentRows(input)).toEqual([
      { kind: "row", row: input[0]!, index: 0 },
      { kind: "row", row: input[1]!, index: 1 },
      { kind: "row", row: input[2]!, index: 2 },
    ]);
  });

  it("attaches children to an ungrouped parent matched by id or label case-insensitively", () => {
    const input = [
      col("pages", "Site Pages"),
      col("blog", "Blog"),
      screen("media"),
      col("home-copy", "Home copy", { kind: "data", group: "PAGES" }),
      col("about-copy", "About copy", { kind: "data", group: "  site pages " }),
    ];
    expect(groupContentRows(input)).toEqual([
      {
        kind: "parent",
        row: input[0]!,
        index: 0,
        children: [
          { row: input[3]!, index: 3 },
          { row: input[4]!, index: 4 },
        ],
      },
      { kind: "row", row: input[1]!, index: 1 },
      { kind: "row", row: input[2]!, index: 2 },
    ]);
  });

  it("builds standalone groups at the first member's position and preserves relative order across multiple groups", () => {
    const input = [
      col("pages", "Pages"),
      col("hero", "Hero", { kind: "data", group: "  Page copy " }),
      screen("media"),
      col("footer", "Footer", { kind: "data", group: "Chrome" }),
      col("pricing", "Pricing", { kind: "data", group: "page copy" }),
      col("header", "Header", { kind: "data", group: "chrome" }),
    ];
    expect(groupContentRows(input)).toEqual([
      { kind: "row", row: input[0]!, index: 0 },
      {
        kind: "group",
        name: "Page copy",
        children: [
          { row: input[1]!, index: 1 },
          { row: input[4]!, index: 4 },
        ],
      },
      { kind: "row", row: input[2]!, index: 2 },
      {
        kind: "group",
        name: "Chrome",
        children: [
          { row: input[3]!, index: 3 },
          { row: input[5]!, index: 5 },
        ],
      },
    ]);
  });

  it("never emits empty groups when every member is hidden", () => {
    const all = [
      col("pages", "Pages"),
      col("hero", "Hero", { kind: "data", group: "Page copy" }),
      col("about", "About", { kind: "data", group: "Page copy" }),
    ];
    const arranged = arrange(all, { order: [], hidden: [all[1]!.key, all[2]!.key] });
    expect(groupContentRows(arranged.shown.content)).toEqual([{ kind: "row", row: all[0]!, index: 0 }]);
  });

  it("prevents self-parenting and cycles when grouped collections reference themselves or each other", () => {
    const input = [
      col("alpha", "Alpha", { group: "beta" }),
      col("beta", "Beta", { group: "alpha" }),
      col("solo", "Solo", { group: "solo" }),
    ];
    expect(groupContentRows(input)).toEqual([
      { kind: "group", name: "beta", children: [{ row: input[0]!, index: 0 }] },
      { kind: "group", name: "alpha", children: [{ row: input[1]!, index: 1 }] },
      { kind: "group", name: "solo", children: [{ row: input[2]!, index: 2 }] },
    ]);
  });
});
