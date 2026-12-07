// The new-site steps in the pseudo-locale, every step the tour can't reach without an assistant key:
// apart from what the person typed and the starters' own names and descriptions, no plain English.
import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RawIntlProvider } from "react-intl";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it } from "vitest";
import type { StarterInfo } from "@galley/core/types";
import { emptyDraft, tones, type BriefDraft } from "@/features/wizard/brief";
import { AboutStep, CreateStep, NameStep, StarterStep, StyleStep } from "@/features/wizard/steps";
import { currentIntl, showLanguage } from "@/lib/intl";
import type { QueryResult } from "@/lib/query";

const STARTERS: StarterInfo[] = [{ id: "caddow", name: "Caddow", description: "A photography-led site for a small fashion label.", framework: "astro" }];
const starters: QueryResult<StarterInfo[]> = { status: "success", data: STARTERS, error: undefined, fetching: false, updatedAt: 0, loading: false, refetch: async () => STARTERS };
const heading = { current: null };
const update = () => undefined;

/** What the person typed and what the server sent, which stay as they are in any language. */
const THEIRS = ["Harbour Notes", "A small harbour-side studio that repairs and sells wooden boats.", "Boat owners on the coast", "Caddow", "A photography-led site for a small fashion label.", "astro"];

/** Every text node and every attribute a person reads or hears, as they are in the markup. */
function shownWords(element: ReactElement): string[] {
  const html = renderToStaticMarkup(h(RawIntlProvider, { value: currentIntl() }, h(MemoryRouter, null, element)));
  const attributes = [...html.matchAll(/\s(?:aria-label|title|placeholder|alt|aria-description)="([^"]*)"/g)].map((match) => match[1] ?? "");
  const text = html
    .replace(/<[^>]*>/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  return [...text, ...attributes].map((value) => value.replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"'));
}

/**
 * The plain English left once the person's and the server's own words are taken out. A list's "and"
 * is formatting, like a date: the pseudo-locale formats as English underneath.
 */
function plainEnglish(element: ReactElement): string[] {
  return shownWords(element)
    .map((value) => THEIRS.reduce((rest, theirs) => rest.split(theirs).join(""), value).replace(/\],? and \[/g, "]"))
    .filter((value) => /[A-Za-z]{2,}/.test(value));
}

describe("the new-site steps in the pseudo-locale", () => {
  let draft: BriefDraft;
  beforeAll(async () => {
    expect(await showLanguage("en-XA")).toBe(true);
    draft = { ...emptyDraft("caddow"), name: "Harbour Notes", description: THEIRS[1]!, audience: THEIRS[2]!, tone: tones()[0]! };
  });

  it("names its default pages and tones in the language showing", () => {
    expect([...draft.pages, draft.tone].join(" ")).not.toMatch(/[A-Za-z]{2,}/);
  });

  it("shows no plain English on any step", () => {
    const steps: [string, ReactElement][] = [
      ["name", h(NameStep, { draft, update, heading })],
      ["starter", h(StarterStep, { draft, update, heading, starters, noKey: false })],
      ["starter without a key", h(StarterStep, { draft, update, heading, starters, noKey: true })],
      ["about", h(AboutStep, { draft, update, heading })],
      ["style", h(StyleStep, { draft, update, heading })],
      ["create", h(CreateStep, { draft, heading })],
    ];
    for (const [step, element] of steps) expect({ step, english: plainEnglish(element) }).toEqual({ step, english: [] });
  });
});
