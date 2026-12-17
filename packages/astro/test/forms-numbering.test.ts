// A form's number is decided when Astro writes it, in page order. These
// calls stand in for Astro writing a page: whatever is asked first is first
// on the page. `through` stands in for <Variants> rendering a section or a
// version: the parts it writes pass through the scope on their way.
import { describe, expect, it } from "vitest";
import { formNumber, formPart, inScope, sectionScope, versionScope } from "../src/forms/numbering.js";

type Scope = ReturnType<typeof sectionScope>;

/** Writes each part through `scope`, as a render inside it would. */
function through(scope: Scope, ...parts: unknown[]): unknown[] {
  const out: unknown[] = [];

  inScope(scope, { render: (destination) => parts.forEach((part) => destination.write(part)) }).render({ write: (chunk) => out.push(chunk) });
  return out;
}
const part = (number: ReturnType<typeof formNumber>) => formPart(number, () => `#${number()}`);

describe("form numbers", () => {
  it("count each id in page order, whatever order the forms were made in", () => {
    const locals = {};
    const made = [formNumber(locals, "contact"), formNumber(locals, "newsletter"), formNumber(locals, "contact")];

    expect([made[2]!(), made[1]!(), made[0]!(), made[2]!()]).toEqual([1, 1, 2, 1]);
  });

  it("give a form in a version the number of the form it replaces, and don't count it", () => {
    const locals = {};
    const [first, inVersion, demo, second, demoAfter] = [formNumber(locals, "contact"), formNumber(locals, "contact"), formNumber(locals, "demo"), formNumber(locals, "contact"), formNumber(locals, "demo")];

    expect(first()).toBe(1);
    through(versionScope(), part(inVersion), part(demo));
    expect([inVersion(), demo(), second(), demoAfter()]).toEqual([1, 1, 2, 1]);
  });

  it("count a form by the render it is part of, not by what the page is writing when it becomes text", () => {
    const locals = {};
    const [first, inVersion, slotted, last] = [formNumber(locals, "contact"), formNumber(locals, "contact"), formNumber(locals, "contact"), formNumber(locals, "contact")];

    // The page writes the first form, then waits on a version of its
    // section, while another section renders its form to a string.
    through(sectionScope(), part(first));
    expect(first()).toBe(1);
    through(versionScope(), part(inVersion));
    expect(slotted()).toBe(2);
    inVersion();
    expect(last()).toBe(3);
  });

  it("pass every chunk on unchanged and in order, and tag a part once per scope", () => {
    const locals = {};
    const number = formNumber(locals, "contact");
    const chunks = ["<p>", part(number), { type: "script" }, part(number)];
    const scope = versionScope();

    expect(through(scope, ...chunks)).toEqual(chunks);
    through(scope, part(number));
    expect(number.holder.scopes).toEqual([scope]);
    expect(String(chunks[1])).toBe("#1");
  });
});
