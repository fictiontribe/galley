import { describe, expect, it } from "vitest";
import { addressOnSite, normalizeUrl } from "@/features/editor/address";

describe("the page the editor opens first", () => {
  it("is the site's own first page when the site is served under a path", () => {
    expect(addressOnSite(normalizeUrl(null), "/docs/")).toBe("/docs/");
    expect(addressOnSite(normalizeUrl("/"), "/docs/")).toBe("/docs/");
    expect(addressOnSite(normalizeUrl(null), undefined)).toBe("/");
  });

  it("is the page asked for, when one is", () => {
    expect(addressOnSite(normalizeUrl("/docs/about/"), "/docs/")).toBe("/docs/about/");
  });
});
