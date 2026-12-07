import { describe, expect, it } from "vitest";
import type { Collection, Field, FieldType } from "@galley/core/types";
import { splitSharing } from "@/features/content/form/sharing";
import { keyAddsToLabel } from "@/features/content/fields/common";

const field = (key: string, type: FieldType = "string", extra: Partial<Field> = {}): Field => ({ key, label: key.charAt(0).toUpperCase() + key.slice(1), type, required: false, source: "schema", ...extra });
const pages = { id: "pages", titleField: "title" } as Collection;
const HIDE_FROM_SEARCH = "Hide from search engines";

const sectionsPage = [field("title"), field("description", "text"), field("image", "image"), field("imageAlt"), field("noindex", "boolean"), field("sections", "blocks")];

describe("splitSharing", () => {
  it("folds a sections page's title, description, share image and noindex into the card", () => {
    const split = splitSharing(sectionsPage, pages);
    expect(split?.keys).toEqual(["title", "description", "image", "imageAlt", "noindex"]);
    expect(split?.titleKey).toBe("title");
  });

  it("calls noindex what it does", () => {
    const noindex = splitSharing(sectionsPage, pages)?.fields.find((f) => f.key === "noindex");
    expect(noindex?.label).toBe(HIDE_FROM_SEARCH);
  });

  it("leaves an entry without sections as it is", () => {
    expect(splitSharing([field("title"), field("description", "text"), field("image", "image")], pages)).toBeNull();
  });

  it("leaves a sections page with none of those fields as it is", () => {
    expect(splitSharing([field("heading"), field("sections", "blocks")], pages)).toBeNull();
  });

  it("follows the collection's own title field", () => {
    const split = splitSharing([field("name"), field("title"), field("sections", "blocks")], { ...pages, titleField: "name" });
    expect(split?.keys).toEqual(["name"]);
    expect(split?.titleKey).toBe("name");
  });

  it("skips hidden fields and hidden sections", () => {
    expect(splitSharing([field("title"), field("sections", "blocks", { hidden: true })], pages)).toBeNull();
    expect(splitSharing([field("title", "string", { hidden: true }), field("description"), field("sections", "blocks")], pages)?.keys).toEqual(["description"]);
  });
});

describe("keyAddsToLabel", () => {
  it("hides a key the label already says", () => {
    expect(keyAddsToLabel("title", "Title")).toBe(false);
    expect(keyAddsToLabel("imageAlt", "Image alt")).toBe(false);
    expect(keyAddsToLabel("hero_image", "Hero image")).toBe(false);
  });
  it("shows a key the label doesn't", () => {
    expect(keyAddsToLabel("noindex", HIDE_FROM_SEARCH)).toBe(true);
    expect(keyAddsToLabel("cta", "Button")).toBe(true);
  });
});
