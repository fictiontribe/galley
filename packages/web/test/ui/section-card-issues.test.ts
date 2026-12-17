// @vitest-environment happy-dom
/** A problem with a whole section shows on its card, folded or open, while its fields keep their own. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Field, ValidationIssue } from "@galley/core/types";

let unmount: (() => Promise<void>) | null = null;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ items: [] }), { headers: { "content-type": "application/json" } }));
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  vi.unstubAllGlobals();
});

const SECTIONS: Field = {
  key: "sections",
  label: "Sections",
  type: "blocks",
  required: false,
  source: "schema",
  discriminator: "type",
  blocks: [{ type: "hero", label: "Hero", count: 1, fields: [{ key: "heading", label: "Heading", type: "string", required: true, source: "schema" }] }],
};
const HERO = { type: "hero", _key: "kherokey", heading: "Welcome", _variants: [{ audience: "returning", fields: { heading: "Welcome back" }, writtenAgainst: "0000000000000000" }] };
const COUNT: ValidationIssue = { severity: "error", code: "variant-count", message: "Sections › 2 has 6 other versions. A section can have at most 5.", path: "src/content/pages/about.md", field: ["sections", 1] };
const STALE: ValidationIssue = { severity: "warning", code: "variant-stale", message: "Original changed, check this.", path: "src/content/pages/about.md", field: ["sections", 1, "_variants", 0] };
const HEADING: ValidationIssue = { severity: "error", code: "required", message: "“Sections › 2 (Hero) › Heading” is required.", path: "src/content/pages/about.md", field: ["sections", 1, "heading"] };

async function sections(issues: ValidationIssue[]) {
  const [{ createElement, act }, { createRoot }, { RawIntlProvider }, { currentIntl }, { BlocksField }, { FormContext }, { createFormStore }] = await Promise.all([
    import("react"),
    import("react-dom/client"),
    import("react-intl"),
    import("../../src/lib/intl"),
    import("../../src/features/content/fields/BlocksField"),
    import("../../src/features/content/form/context"),
    import("../../src/features/content/form/store"),
  ]);
  const container = document.createElement("div");
  const root = createRoot(container);
  const none = () => undefined;
  const entryPath = "src/content/pages/about.md";
  const store = createFormStore({ path: entryPath, data: { sections: [{ type: "hero", heading: "Hi" }, { ...HERO, heading: "" }] }, body: null, hash: "h1", issues, fields: [SECTIONS] } as never, { send: () => new Promise(none) } as never);
  const context = { store, siteId: "site-1", entryPath, select: none, pickImage: async () => null, preview: none };

  document.body.replaceChildren(container);
  await act(async () => root.render(createElement(RawIntlProvider, { value: currentIntl() }, createElement(FormContext.Provider, { value: context as never }, createElement(BlocksField, { field: SECTIONS, path: ["sections"] })))));
  unmount = async () => act(async () => root.unmount());
  const card = (index: number) => container.querySelector<HTMLElement>(`[data-path="sections.${index}"]`)!;
  const open = async (index: number) => act(async () => card(index).querySelector<HTMLElement>('[aria-expanded="false"]')!.click());

  return { card, open };
}

describe("a section's card in the form", () => {
  it("shows a problem recorded on the section while folded, and only on that card", async () => {
    const { card } = await sections([COUNT]);

    expect(card(1).querySelector(".app-card__body")).toBeNull();
    expect(card(1).querySelector(".g-error-text")?.textContent).toBe(COUNT.message);
    expect(card(0).textContent).not.toContain(COUNT.message);
  });

  it("leaves a problem inside the section to its own place", async () => {
    const { card, open } = await sections([STALE, HEADING]);

    expect(card(1).textContent).not.toContain(STALE.message);
    expect(card(1).textContent).not.toContain(HEADING.message);
    await open(1);
    expect(card(1).querySelector(".app-card__body")?.textContent).toContain(HEADING.message);
    expect(card(1).textContent).not.toContain(STALE.message);
  });
});
