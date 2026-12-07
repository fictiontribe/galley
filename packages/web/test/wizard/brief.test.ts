import { describe, expect, it } from "vitest";
import { MAX_PAGES, defaultPages, STEPS, addPage, briefMessage, emptyDraft, stepProblem, stepsFor, toBrief } from "../../src/features/wizard/brief";

describe("the new-site brief", () => {
  it("starts with sensible defaults", () => {
    const draft = emptyDraft("astro-starter");
    expect(draft.pages).toEqual(defaultPages());
    expect(draft.starter).toBe("astro-starter");
    expect(draft.brandColor).toMatch(/^#[0-9A-F]{6}$/i);
  });

  it("checks each step before moving on, in plain words", () => {
    const draft = emptyDraft("astro-starter");
    expect(stepProblem("name", draft)).toBe("Give the site a name with at least one letter or number.");
    expect(stepProblem("name", { ...draft, name: "Harbour" })).toBeNull();
    expect(stepProblem("about", { ...draft, description: "Shop" })).toBe("Say what the organization is and does in a sentence or two.");
    expect(stepProblem("style", { ...draft, brandColor: "green" })).toBe("The brand color should be a hex value like #2F5D50.");
    expect(stepProblem("style", { ...draft, pages: [] })).toBe("Add at least one page.");
    expect(stepProblem("create", { ...draft, name: "Harbour" })).toBe("Say what the organization is and does in a sentence or two.");
  });

  it("asks for the brief only when the assistant can read it", () => {
    const draft = emptyDraft("astro-starter");
    expect(stepsFor(draft, true)).toEqual(STEPS);
    // Still checking for a key: every step, until it is known there is none.
    expect(stepsFor(draft, null)).toEqual(STEPS);
    // No key: nothing would read the brief, so the starter is created as it is.
    expect(stepsFor(draft, false)).toEqual(["name", "starter"]);
    // From WordPress the old site's content takes the brief's place, key or not.
    expect(stepsFor({ ...draft, fromWordPress: true }, true)).toEqual(["name", "starter", "create"]);
    expect(stepsFor({ ...draft, fromWordPress: true }, false)).toEqual(["name", "starter", "create"]);
  });

  it("adds pages without duplicates or past the limit", () => {
    expect(addPage(["Home"], "  pricing  ")).toEqual(["Home", "Pricing"]);
    expect(addPage(["Home"], "home")).toEqual(["Home"]);
    expect(addPage(["Home"], "   ")).toEqual(["Home"]);
    const full = Array.from({ length: MAX_PAGES }, (_, i) => `Page ${i}`);
    expect(addPage(full, "One more")).toBe(full);
  });

  it("becomes the brief the assistant receives, empty answers left out", () => {
    const brief = toBrief({ ...emptyDraft("s"), name: "Harbour", description: "  An architecture studio.  ", tone: "Warm and plain", brandColor: "#2f5d50" });
    expect(brief).toEqual({ description: "An architecture studio.", tone: "Warm and plain", pages: defaultPages(), brandColor: "#2f5d50" });
    expect(toBrief({ ...emptyDraft("s"), description: "x", brandColor: "nope" }).brandColor).toBeUndefined();
    expect(briefMessage(brief)).toBe("Build the site from my brief: Home, About, Services, and Contact.");
    expect(briefMessage({ description: "x" })).toBe("Build the site from my brief.");
  });
});
