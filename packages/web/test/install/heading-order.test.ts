// @vitest-environment happy-dom
/**
 * Headings go down one level at a time (axe's heading-order), so someone who
 * moves by heading never lands on a level with no parent above it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { byText, click, renderApp, startServer, type, until, type Rendered } from "./harness";

let page: Rendered | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

/** Each heading that is more than one level below the heading before it. */
function skips(): string[] {
  const headings = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")];
  return headings.flatMap((heading, index) => {
    const before = headings[index - 1];
    return before && Number(heading.tagName[1]) > Number(before.tagName[1]) + 1 ? [`${before.tagName} “${before.textContent}” → ${heading.tagName} “${heading.textContent}”`] : [];
  });
}

/** The sample site at `path`, with no release scheduled (that list brings a heading of its own). */
async function open(path: string): Promise<void> {
  const server = await startServer({ mode: "local", setup: "done", handlers: (handlers) => ({ ...handlers, "GET /api/sites/:siteId/schedules": () => ({ items: [] }) }) });
  const siteId = [...server.backend.sites.keys()][0]!;
  page = await renderApp(server, `/sites/${siteId}/${path}`);
}

describe("heading order", () => {
  it("on Version history, each version sits one level under the screen's title", async () => {
    await open("history");
    await until(() => expect(document.querySelector(".app-version__message")).not.toBeNull());

    expect(skips()).toEqual([]);
  });

  it("in the Inbox, an empty list's title and a submission's sections each sit one level under a heading", async () => {
    await open("inbox");
    await until(() => expect(document.querySelector('input[aria-label="Search answers"]')).not.toBeNull());
    await type(document.querySelector('input[aria-label="Search answers"]'), "zebra crossing");
    await until(() => expect(page?.text()).toContain("Nothing mentions “zebra crossing”."));
    expect(skips()).toEqual([]);

    await type(document.querySelector('input[aria-label="Search answers"]'), "");
    await until(() => expect(byText(document, ".app-inbox__rows button", /Grace Liu/)).not.toBeNull());
    await click(byText(document, ".app-inbox__rows button", /Grace Liu/));
    await until(() => expect(document.querySelector(".app-inbox__detail-title")).not.toBeNull());
    expect(skips()).toEqual([]);
  });
});
