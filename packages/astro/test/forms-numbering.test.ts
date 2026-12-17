// A form's number is decided when Astro writes it, in page order. These
// calls stand in for Astro writing a page: whatever is asked first is first
// on the page. The same order tells a section with versions whether a form
// was written inside it.
import { describe, expect, it } from "vitest";

/** Writes each item, in order, as Astro would. */
const write = (items: Array<(() => number) | object>) => items.map((item) => (typeof item === "function" ? item() : String(item)));
import { formNumber, regionEnd, regionStart, versionsEnd, versionsStart } from "../src/forms/numbering.js";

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

  it("tells a section with versions whether a form was written inside it, and leaves a section inside another to the outer one", async () => {
    const locals = {};
    const [outerStart, outerEnd, innerStart, innerEnd, emptyStart, emptyEnd] = [regionStart(locals), regionEnd(locals), regionStart(locals), regionEnd(locals), regionStart(locals), regionEnd(locals)];

    expect(write([outerStart, innerStart, formNumber(locals, "contact"), innerEnd, outerEnd, emptyStart, emptyEnd, formNumber(locals, "contact")])).toEqual(["", "", 1, "", "", "", "", 2]);
    expect(await Promise.all([innerEnd.formsScript, outerEnd.formsScript, emptyEnd.formsScript])).toEqual([false, true, false]);
  });

  it("counts a form in a section's versions as inside the section", async () => {
    const locals = {};
    const [start, end] = [regionStart(locals), regionEnd(locals)];

    write([formNumber(locals, "contact"), start, versionsStart(locals), formNumber(locals, "contact"), versionsEnd(locals), end]);
    expect(await end.formsScript).toBe(true);
  });
});
