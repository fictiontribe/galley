/** The WordPress move's plan: which WordPress detail fills which field, in the server's own words. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RawIntlProvider } from "react-intl";
import { describe, expect, it } from "vitest";
import type { ImportPlanView } from "@galley/core/types";
import { PlanStep } from "@/features/import/PlanStep";
import { currentIntl } from "@/lib/intl";

const plan: ImportPlanView = {
  source: { title: "Fernhill", siteUrl: "https://fernhill.example", kind: "address" },
  siteName: "Lowfield Studio",
  counts: { posts: 2, pages: 1, images: 0, authors: 1, categories: 0, tags: 0 },
  destinations: [{ kind: "posts", collection: "blog", label: "Journal", count: 2, fields: [{ label: "Title", from: "from the title" }, { label: "Description", from: "from the excerpt, else the opening paragraph" }], unmapped: [] }],
  builders: [],
  skipped: [],
  notComing: [],
  features: [],
  questions: [],
  redirects: 0,
  seo: { descriptions: 0, titles: 0, canonicals: 0 },
  notes: [],
};

describe("the WordPress move's plan", () => {
  it("shows where each field's value comes from as the server says it", () => {
    const html = renderToStaticMarkup(createElement(RawIntlProvider, { value: currentIntl() }, createElement(PlanStep, { plan, answers: {}, onAnswer: () => {}, busy: false })));

    expect(html).toContain("<dt>Title</dt><dd>from the title</dd>");
    expect(html).toContain("<dt>Description</dt><dd>from the excerpt, else the opening paragraph</dd>");
  });
});
