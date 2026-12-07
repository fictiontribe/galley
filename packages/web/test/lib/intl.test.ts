import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Intl = typeof import("../../src/lib/intl");

/** A fresh copy of the module each time: what it has loaded and shown starts over. */
async function fresh(): Promise<Intl> {
  vi.resetModules();
  return import("../../src/lib/intl");
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("formatting never throws", () => {
  it("shows a message without an id in English, with one warning in development", async () => {
    const { currentIntl } = await fresh();
    const intl = currentIntl();
    expect(intl.formatMessage({ defaultMessage: "Nothing waiting." })).toBe("Nothing waiting.");
    expect(intl.formatMessage({ defaultMessage: "{count, plural, one {# change} other {# changes}}" }, { count: 3 })).toBe("3 changes");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain("Nothing waiting.");
  });

  it("shows the English where a language has no translation for a message, silently", async () => {
    const { currentIntl, setCatalogForTests, showLanguage } = await fresh();
    setCatalogForTests("ru", { other: { message: "Другое", source: "Other" } });
    await showLanguage("ru");
    expect(currentIntl().formatMessage({ id: "proof.title", defaultMessage: "{count, plural, one {# change} other {# changes}} waiting" }, { count: 2 })).toBe("2 changes waiting");
    expect(warn).not.toHaveBeenCalled();
  });

  it("shows the English where a translation is broken, with a warning in development", async () => {
    const { currentIntl, setCatalogForTests, showLanguage } = await fresh();
    setCatalogForTests("ru", { greeting: { message: "Привет, {name", source: "Hello, {name}" } });
    await showLanguage("ru");
    expect(currentIntl().formatMessage({ id: "greeting", defaultMessage: "Hello, {name}" }, { name: "Ada" })).toBe("Hello, Ada");
    expect(warn).toHaveBeenCalled();
  });

  it("returns nothing, rather than throwing, for a message with neither id nor English", async () => {
    const { currentIntl } = await fresh();
    expect(currentIntl().formatMessage({})).toBe("");
  });
});

describe("showing a language", () => {
  it("formats with its catalog, drafts included, and its own plural and number rules", async () => {
    const { currentIntl, currentLanguage, setCatalogForTests, showLanguage } = await fresh();
    setCatalogForTests("ru", {
      changes: { message: "{count, plural, one {# правка} few {# правки} many {# правок} other {# правки}}", source: "{count, plural, one {# change} other {# changes}}", draft: true },
    });
    await showLanguage("ru");
    expect(currentLanguage()).toBe("ru");
    const format = (count: number) => currentIntl().formatMessage({ id: "changes", defaultMessage: "{count, plural, one {# change} other {# changes}}" }, { count });
    expect([1, 2, 5, 21, 1234].map(format)).toEqual(["1 правка", "2 правки", "5 правок", "21 правка", "1\u00a0234 правки"]);
  });

  it("formats the pseudo-language by English rules", async () => {
    const { currentIntl, currentLanguage, setCatalogForTests, showLanguage } = await fresh();
    setCatalogForTests("en-XA", { changes: { message: "[{count, plural, one {# ćĥåñĝé} other {# ćĥåñĝéš}}]", source: "" } });
    await showLanguage("en-XA");
    expect(currentLanguage()).toBe("en-XA");
    expect(currentIntl().locale).toBe("en");
    expect(currentIntl().formatMessage({ id: "changes", defaultMessage: "x" }, { count: 1234 })).toBe("[1,234 ćĥåñĝéš]");
  });

  it("shows English for a language with no catalog yet, and says so once in development", async () => {
    const { currentIntl, currentLanguage, setCatalogForTests, showLanguage } = await fresh();
    setCatalogForTests("ja", null);
    await showLanguage("ja");
    await showLanguage("ja");
    expect(currentLanguage()).toBe("en");
    expect(currentIntl().formatMessage({ id: "a", defaultMessage: "Publish" })).toBe("Publish");
    expect(console.info).toHaveBeenCalledTimes(1);
  });

  it("loads each catalog once, and tells subscribers only when the words change", async () => {
    const { setCatalogForTests, showLanguage, subscribeLanguage } = await fresh();
    setCatalogForTests("fr", {});
    const heard = vi.fn();
    const stop = subscribeLanguage(heard);
    await showLanguage("fr");
    await showLanguage("fr");
    expect(heard).toHaveBeenCalledTimes(1);
    // A language already in swaps before showLanguage returns.
    void showLanguage("en");
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    void showLanguage("fr");
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("lets the last choice win when an earlier one finishes loading later", async () => {
    const { currentLanguage, setCatalogForTests, showLanguage } = await fresh();
    setCatalogForTests("ru", {});
    setCatalogForTests("uk", {});
    const first = showLanguage("ru");
    const second = showLanguage("uk");
    await Promise.all([first, second]);
    expect(currentLanguage()).toBe("uk");
    const third = showLanguage("ru");
    void showLanguage("en");
    await third;
    expect(currentLanguage()).toBe("en");
  });

  it("shows nothing while the starting language loads, then that language", async () => {
    const { currentLanguage, setCatalogForTests, shownIntl, startIn } = await fresh();
    setCatalogForTests("ja", {});
    const started = startIn("ja");
    expect(shownIntl()).toBeNull();
    await started;
    expect(shownIntl()?.locale).toBe("ja");
    expect(currentLanguage()).toBe("ja");
  });

  it("starts in English at once", async () => {
    const { shownIntl, startIn } = await fresh();
    void startIn("en");
    expect(shownIntl()?.locale).toBe("en");
  });
});

describe("catalog files", () => {
  it("are read for each id's message, skipping what isn't one", async () => {
    const { catalogMessages, message } = await fresh();
    expect(catalogMessages({ a: { message: "Опубликовать", source: "Publish" }, b: { message: "", source: "Proof" }, c: "loose", d: null, e: { source: "x" } })).toEqual({ a: "Опубликовать" });
    expect(catalogMessages(null)).toEqual({});
    expect(catalogMessages([1, 2])).toEqual({});
    const descriptor = { defaultMessage: "Proof", description: "The screen" };
    expect(message(descriptor)).toBe(descriptor);
  });
});
