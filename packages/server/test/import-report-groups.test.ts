/**
 * The WordPress import's report groups notes on single items by what they
 * say: one code can say two things (a description written from the opening
 * paragraph, or from the text before the "more" break), and each stays a
 * group of its own, as main grouped them by their words.
 */
import { describe, expect, it } from "vitest";
import type { ImportPlan, ImportReport } from "@galley/import-wordpress";
import { reportView } from "../src/import";

const PARAGRAPH = "Description was written from the opening paragraph";
const MORE = "Description was written from the text before the “more” break";

function reportWith(notes: ImportReport["needsAttention"]["notes"]): ImportReport {
  return {
    stopped: false,
    source: { title: "Old site", siteUrl: "https://old.example.com" },
    counts: { posts: { created: 3, updated: 0, unchanged: 0 }, pages: { created: 0, updated: 0, unchanged: 0 }, media: { saved: 0 }, embeds: 0 },
    items: [],
    files: [],
    notImported: [],
    rebuilds: [],
    redirects: [],
    seo: { titlesKept: 0, titlesNotKept: 0, descriptions: 3, descriptionsWritten: 3, canonicals: 0 },
    needsAttention: { features: [], shortcodes: [], links: [], media: [], notes },
  } as unknown as ImportReport;
}

describe("the import report's note groups", () => {
  it("keeps one group per thing a code says, the biggest first", () => {
    const view = reportView(
      "run",
      { items: [] } as unknown as ImportPlan,
      reportWith([
        { title: "One", code: "description-written", note: `${PARAGRAPH} — check it reads well in search results.`, heading: PARAGRAPH },
        { title: "Two", code: "description-written", note: `${MORE} — check it reads well in search results.`, heading: MORE },
        { title: "Three", code: "description-written", note: `${PARAGRAPH} — check it reads well in search results.`, heading: PARAGRAPH },
      ]),
      "address",
    );
    const groups = view.needsLook.filter((group) => group.id.startsWith("note:"));

    expect(groups.map((group) => [group.id, group.title, group.items.map((item) => item.title)])).toEqual([
      ["note:description-written", PARAGRAPH, ["One", "Three"]],
      ["note:description-written-2", MORE, ["Two"]],
    ]);
  });
});
