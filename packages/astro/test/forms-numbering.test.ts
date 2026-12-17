// A form's number is decided when Astro writes it, in page order. These
// calls stand in for Astro writing a page: whatever is asked first is first
// on the page.
import { describe, expect, it } from "vitest";
import { formNumber, versionsEnd, versionsStart } from "../src/forms/numbering.js";

describe("form numbers", () => {
  it("count each id in page order, whatever order the forms were made in", () => {
    const locals = {};
    const made = [formNumber(locals, "contact"), formNumber(locals, "newsletter"), formNumber(locals, "contact")];

    expect([made[2]!(), made[1]!(), made[0]!(), made[2]!()]).toEqual([1, 1, 2, 1]);
  });

  it("give a form inside a section's versions the number of the form it replaces, and don't count it", () => {
    const locals = {};
    const page = [
      formNumber(locals, "contact"),
      versionsStart(locals),
      formNumber(locals, "contact"),
      formNumber(locals, "demo"),
      versionsEnd(locals),
      formNumber(locals, "contact"),
      formNumber(locals, "demo"),
    ];
    const written = page.map((item) => (typeof item === "function" ? item() : String(item)));

    expect(written).toEqual([1, "", 1, 1, "", 2, 1]);
  });

  it("count a marker once, however often it is written", () => {
    const locals = {};
    const start = versionsStart(locals);

    expect(`${start}${start}`).toBe("");
    expect(formNumber(locals, "contact")()).toBe(1);
    expect(String(versionsEnd(locals))).toBe("");
    expect([formNumber(locals, "contact")(), formNumber(locals, "contact")()]).toEqual([1, 2]);
  });
});
