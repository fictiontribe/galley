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
// template after it. A form there doesn't count: it takes the number of
// the last form with its id before it, which is the form it replaces when
// the section has one. A host that shows the version in place of the
// section then keeps the page's ids as they were.

/** @typedef {{ counts: Map<string, number>; versions: number }} Numbers */

/** @param {Record<string, any>} locals @returns {Numbers} */
function numbers(locals) {
  return (locals.__galleyFormNumbers ??= { counts: new Map(), versions: 0 });
}

/**
 * The number of the form `id` here: ask it only while Astro writes the
 * form's markup. The first answer is kept.
 *
 * @param {Record<string, any>} locals  Astro.locals
 * @param {string} id
 * @returns {() => number}
 */
export function formNumber(locals, id) {
  /** @type {number | undefined} */
  let number;

  return () => {
    if (number !== undefined) return number;
    const page = numbers(locals);
    const last = page.counts.get(id) ?? 0;

    if (page.versions > 0) number = Math.max(last, 1);
    else page.counts.set(id, (number = last + 1));
    return number;
  };
}

/** @param {Record<string, any>} locals @param {1 | -1} step */
function marker(locals, step) {
  let done = false;

  return {
    toString() {
      if (!done) numbers(locals).versions += step;
      done = true;
      return "";
    },
  };
}

/** Written first inside a section's versions: the forms after it don't count, until versionsEnd. */
export const versionsStart = (/** @type {Record<string, any>} */ locals) => marker(locals, 1);
/** Written last inside a section's versions. */
export const versionsEnd = (/** @type {Record<string, any>} */ locals) => marker(locals, -1);
