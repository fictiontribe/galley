// @vitest-environment happy-dom
/** A section's `_key` and `_variants` are Galley's own, so the form never offers them as fields. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Field } from "@galley/core/types";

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
  source: "inferred",
  discriminator: "type",
  blocks: [{ type: "hero", label: "Hero", count: 1, fields: [{ key: "heading", label: "Heading", type: "string", required: true, source: "inferred" }] }],
};
const HERO = { type: "hero", _key: "about-hero", heading: "Welcome", _variants: [{ when: "returning", heading: "Welcome back" }] };

async function blocksField() {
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
  const store = createFormStore({ path: entryPath, data: { sections: [HERO] }, body: null, hash: "h1", issues: [], fields: [SECTIONS] } as never, { send: () => new Promise(none) } as never);
  const context = { store, siteId: "site-1", entryPath, select: none, pickImage: async () => null, preview: none };

  document.body.replaceChildren(container);
  await act(async () => root.render(createElement(RawIntlProvider, { value: currentIntl() }, createElement(FormContext.Provider, { value: context as never }, createElement(BlocksField, { field: SECTIONS, path: ["sections"] })))));
  unmount = async () => act(async () => root.unmount());
  const card = container.querySelector('[aria-expanded="false"]');
  expect(card).toBeTruthy();
  await act(async () => (card as HTMLElement).click());
  const body = container.querySelector(".app-card__body");
  expect(body).toBeTruthy();
  return { text: body!.textContent, values: [...body!.querySelectorAll("input, textarea")].map((control) => (control as HTMLInputElement).value) };
}

describe("a section's card in the form", () => {
  it("has no control for _key or _variants, and no Other fields for them", async () => {
    const { text, values } = await blocksField();

    expect(text).toContain("Heading");
    expect(text).not.toContain("Other fields");
    expect(values).toEqual(["Welcome"]);
  });
});
