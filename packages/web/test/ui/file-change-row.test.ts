import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RawIntlProvider } from "react-intl";
import { describe, expect, it } from "vitest";
import type { FileChange } from "@galley/core/types";
import { FilePath, FileChangeRow } from "@/components/FileChangeRow";
import { currentIntl } from "@/lib/intl";

/** Rendered with the app's words in English, as App provides them. */
const render = (element: ReactElement) => renderToStaticMarkup(h(RawIntlProvider, { value: currentIntl() }, element));

const change = (patch: Partial<FileChange> & Pick<FileChange, "path" | "kind">): FileChange => ({ status: "modified", binary: false, additions: 1, deletions: 1, summary: "", ...patch });
const titleIn = (html: string) => /class="g-file__title">([^<]*)</.exec(html)?.[1];

describe("site home's waiting row", () => {
  it("names a page the way Proof does, not by its search title", () => {
    const home = change({ path: "src/content/pages/index.md", kind: "content", title: "Caddow — coats and knitwear, made in runs of forty", summary: "Changed the eyebrow." });
    expect(titleIn(render(h(FileChangeRow, { change: home })))).toBe("Home page");
    const story = change({ path: "src/content/journal/why-forty.md", kind: "content", title: "Why we make forty | Caddow" });
    expect(titleIn(render(h(FileChangeRow, { change: story })))).toBe("Why we make forty");
  });
});

describe("a file's path under its name", () => {
  it("keeps the folder and the file name apart, so a narrow row loses the folder's start and never the file name", () => {
    const html = renderToStaticMarkup(h(FilePath, { path: "src/content/pages/index.md", children: " · Changed the eyebrow." }));
    expect(html).toBe('<span class="g-file__path" title="src/content/pages/index.md"><span class="g-file__dir"><bdi>src/content/pages/</bdi></span><b>index.md</b><span class="g-file__more"> · Changed the eyebrow.</span></span>');
  });

  it("is the same markup in site home's row", () => {
    const html = render(h(FileChangeRow, { change: change({ path: "src/content/pages/index.md", kind: "content", title: "Home", summary: "Changed the eyebrow." }) }));
    expect(html).toContain('<span class="g-file__path" title="src/content/pages/index.md"><span class="g-file__dir"><bdi>src/content/pages/</bdi></span><b>index.md</b>');
  });
});
