// @vitest-environment happy-dom
/** A page's place in search results, beside its name in Search & AI, is written in the language's own way. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

let intl: typeof import("../../src/lib/intl");
let seo: typeof import("../../src/features/seo/logic");
beforeAll(async () => {
  vi.resetModules();
  intl = await import("../../src/lib/intl");
  seo = await import("../../src/features/seo/logic");
});
afterAll(() => void intl.showLanguage("en"));

describe("a page's place in search results", () => {
  it("reads “(#5)” in English", async () => {
    await intl.showLanguage("en");
    expect(intl.currentIntl().formatMessage(seo.PAGE_RANK, { page: "/coats/", position: 5 })).toBe("/coats/ (#5)");
  });

  it("keeps a path in code type as the page", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const [{ createElement, act }, { createRoot }] = await Promise.all([import("react"), import("react-dom/client")]);
    await intl.showLanguage("en");
    const errors = vi.spyOn(console, "error");
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(createElement("p", null, intl.currentIntl().formatMessage(seo.PAGE_RANK, { page: createElement("span", { className: "g-mono" }, "/coats/"), position: 5 }))));
    expect(container.textContent).toBe("/coats/ (#5)");
    expect(container.querySelector(".g-mono")?.textContent).toBe("/coats/");
    expect(errors).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    errors.mockRestore();
  });

  it("is the language's own in another language", async () => {
    intl.setCatalogForTests("ja", { [seo.PAGE_RANK.id]: { message: "{page}（{position, number}位）", source: "00000000" } });
    await intl.showLanguage("ja");
    expect(intl.currentIntl().formatMessage(seo.PAGE_RANK, { page: "/coats/", position: 5 })).toBe("/coats/（5位）");
  });
});
