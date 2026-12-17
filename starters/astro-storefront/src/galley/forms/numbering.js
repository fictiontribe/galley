// Vendored from @galleycms/astro 0.5.4 by scripts/vendor.mjs. Don't edit: run the script again to update.
// @ts-check
// A form's number on its page: the second <Form id="contact"> gets ids that
// end in -2, so ids stay unique. Astro renders sibling components in
// parallel, so a counter bumped while components run counts in whatever
// order their data arrives. Astro writes the page in document order,
// though, and turns a plain object in a template into text (its toString)
// at that moment. So the number is decided then: in page order, and the
// same on every build.
//
// The other versions of a section (Variants.astro) sit in an inert
// template after it. <Variants> renders the section and each version
// through a scope (inScope below). A scope sees every part of a form that
// its render writes, on the way to the page, and tags it. A form tagged by
// a version doesn't count: it takes the number of the last form with its
// id before it, which is the form it replaces when the section has one. A
// host that shows the version in place of the section then keeps the
// page's ids as they were. The tag comes from the render a form is part
// of, not from what the page is writing when the form becomes text, so a
// form another component renders to a string first (Astro.slots.render)
// is only in a version when it sits in one.

const FORM = Symbol.for("galley.form-number");

/** @typedef {{ version: boolean }} Scope */
/** @typedef {{ id: string; scopes: Scope[]; number?: number }} Holder */
/** @typedef {(() => number) & { holder: Holder }} FormNumber */
/** @typedef {{ write(chunk: unknown): void }} Destination */

/** @param {Record<string, any>} locals @returns {{ counts: Map<string, number> }} */
function numbers(locals) {
  return (locals.__galleyFormNumbers ??= { counts: new Map() });
}

/**
 * The number of the form `id` here: ask it only while Astro writes the
 * form's markup, through formPart. The first answer is kept.
 *
 * @param {Record<string, any>} locals  Astro.locals
 * @param {string} id
 * @returns {FormNumber}
 */
export function formNumber(locals, id) {
  /** @type {Holder} */
  const holder = { id, scopes: [] };
  const number = () => {
    if (holder.number !== undefined) return holder.number;
    const page = numbers(locals);
    const last = page.counts.get(id) ?? 0;

    if (holder.scopes.some((scope) => scope.version)) holder.number = Math.max(last, 1);
    else page.counts.set(id, (holder.number = last + 1));
    return holder.number;
  };

  return Object.assign(number, { holder });
}

/**
 * A part of a form's markup, made text when Astro writes it. The scopes it
 * passes through on the way see whose number it carries.
 *
 * @param {FormNumber} number
 * @param {() => string} text
 */
export function formPart(number, text) {
  return { [FORM]: number.holder, toString: text };
}

/** A section's own render: forms in it count. */
export const sectionScope = () => /** @type {Scope} */ ({ version: false });
/** One version's render: forms in it don't count. */
export const versionScope = () => /** @type {Scope} */ ({ version: true });

/**
 * Renders `inner`, a component in a template, through `scope`: each form
 * part it writes is tagged with the scope on its way out, innermost scope
 * first.
 *
 * @param {Scope} scope
 * @param {{ render(destination: Destination): unknown }} inner
 */
export function inScope(scope, inner) {
  return {
    render(/** @type {Destination} */ destination) {
      return inner.render({
        write(chunk) {
          const holder = /** @type {Holder | undefined} */ (chunk && typeof chunk === "object" ? /** @type {any} */ (chunk)[FORM] : undefined);

          if (holder && !holder.scopes.includes(scope)) holder.scopes.push(scope);
          destination.write(chunk);
        },
      });
    },
  };
}
