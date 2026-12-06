import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { FileChange } from "@galley/core/types";
import { FileChangeRow } from "@/components/FileChangeRow";

const change = (patch: Partial<FileChange> & Pick<FileChange, "path" | "kind">): FileChange => ({ status: "modified", binary: false, additions: 1, deletions: 1, summary: "", ...patch });
const titleIn = (html: string) => /class="g-file__title">([^<]*)</.exec(html)?.[1];

describe("site home's waiting row", () => {
  it("names a page the way Proof does, not by its search title", () => {
    const home = change({ path: "src/content/pages/index.md", kind: "content", title: "Caddow — coats and knitwear, made in runs of forty", summary: "Changed the eyebrow." });
    expect(titleIn(renderToStaticMarkup(h(FileChangeRow, { change: home })))).toBe("Home page");
    const story = change({ path: "src/content/journal/why-forty.md", kind: "content", title: "Why we make forty | Caddow" });
    expect(titleIn(renderToStaticMarkup(h(FileChangeRow, { change: story })))).toBe("Why we make forty");
  });
});
