// A form's number is decided when Astro writes it, in page order. These
// calls stand in for Astro writing a page: whatever is asked first is first
// on the page. `through` stands in for <Variants> rendering a section or a
// version: the parts it writes pass through the scope on their way.
import { describe, expect, it } from "vitest";
import { formNumber, formPart, inScope, sectionScopes } from "../src/forms/numbering.js";

type Scope = ReturnType<typeof sectionScopes>["section"];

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

  it("give a form in a version the number its own section drew for that id, and the next free number when it drew none", () => {
    const locals = {};
    const scopes = sectionScopes();
    const [own, inVersion, demo, after, demoAfter] = [formNumber(locals, "contact"), formNumber(locals, "contact"), formNumber(locals, "demo"), formNumber(locals, "contact"), formNumber(locals, "demo")];

    through(scopes.section, part(own));
    expect(own()).toBe(1);
    through(scopes.version(), part(inVersion), part(demo));
    expect([inVersion(), demo(), after(), demoAfter()]).toEqual([1, 1, 2, 2]);
  });

  it("never give a form in a version the number of a form outside its section", () => {
    const locals = {};
    const earlier = formNumber(locals, "contact");
    const inVersion = formNumber(locals, "contact");
    const later = formNumber(locals, "contact");

    expect(earlier()).toBe(1);
    through(sectionScopes().version(), part(inVersion));
    expect([inVersion(), later()]).toEqual([2, 3]);
  });

  it("match a version's forms to its section's in order, each number once", () => {
    const locals = {};
    const scopes = sectionScopes();
    const own = formNumber(locals, "contact");
    const [first, second] = [formNumber(locals, "contact"), formNumber(locals, "contact")];
    const version = scopes.version();

    through(scopes.section, part(own));
    expect(own()).toBe(1);
    through(version, part(first), part(second));
    expect([first(), second()]).toEqual([1, 2]);
    // Another version starts again from the section's first form.
    const again = formNumber(locals, "contact");

    through(scopes.version(), part(again));
    expect(again()).toBe(1);
  });

  it("give a form in a section nested in an outer version the outer section's number, and its own version the same", () => {
    const locals = {};
    const outer = sectionScopes();
    const inner = sectionScopes();
    const innerInOuterVersion = sectionScopes();
    const outerVersion = outer.version();
    const [own, copy, innerVersion] = [formNumber(locals, "contact"), formNumber(locals, "contact"), formNumber(locals, "contact")];

    // Innermost scope first, as a part passes them on its way to the page.
    for (const scope of [inner.section, outer.section]) through(scope, part(own));
    for (const scope of [innerInOuterVersion.section, outerVersion]) through(scope, part(copy));
    for (const scope of [innerInOuterVersion.version(), outerVersion]) through(scope, part(innerVersion));
    expect([own(), copy(), innerVersion()]).toEqual([1, 1, 1]);
    expect(formNumber(locals, "contact")()).toBe(2);
  });

  it("count a form by the render it is part of, not by what the page is writing when it becomes text", () => {
    const locals = {};
    const [first, inVersion, slotted, last] = [formNumber(locals, "contact"), formNumber(locals, "contact"), formNumber(locals, "contact"), formNumber(locals, "contact")];

    const scopes = sectionScopes();

    // The page writes the first form, then waits on a version of its
    // section, while another section renders its form to a string.
    through(scopes.section, part(first));
    expect(first()).toBe(1);
    through(scopes.version(), part(inVersion));
    expect(slotted()).toBe(2);
    expect(inVersion()).toBe(1);
    expect(last()).toBe(3);
  });

  it("pass every chunk on unchanged and in order, and tag a part once per scope", () => {
    const locals = {};
    const number = formNumber(locals, "contact");
    const chunks = ["<p>", part(number), { type: "script" }, part(number)];
    const scope = sectionScopes().version();

    expect(through(scope, ...chunks)).toEqual(chunks);
    through(scope, part(number));
    expect(number.holder.scopes).toEqual([scope]);
    expect(String(chunks[1])).toBe("#1");
  });
});
