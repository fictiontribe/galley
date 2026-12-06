import { describe, expect, it } from "vitest";
import { collectionTools } from "@/features/content/collection/tools";

describe("collectionTools", () => {
  it("leaves a short, unchanged list without a toolbar", () => {
    expect(collectionTools({ total: 4, changed: false, filtering: false })).toEqual({ search: false, filter: false });
  });
  it("offers search and sort past twelve entries", () => {
    expect(collectionTools({ total: 12, changed: false, filtering: false }).search).toBe(false);
    expect(collectionTools({ total: 13, changed: false, filtering: false }).search).toBe(true);
  });
  it("offers the filter while something is edited or new, or while it's in use", () => {
    expect(collectionTools({ total: 4, changed: true, filtering: false }).filter).toBe(true);
    expect(collectionTools({ total: 4, changed: false, filtering: true }).filter).toBe(true);
  });
  it("keeps the search box while a search is typed, whatever the list's length", () => {
    expect(collectionTools({ total: 4, changed: false, filtering: true })).toEqual({ search: true, filter: true });
  });
});
