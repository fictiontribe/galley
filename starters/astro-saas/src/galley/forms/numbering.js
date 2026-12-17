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
//
// The same moment tells <Variants> whether a section or its versions hold
// a form: it counts the forms written between two markers around them.
// A form that a component first renders to a string (Astro.slots.render)
// is written when the string is made, which can be before the page gets
// there; a section holding one may not count it.

/** @typedef {{ counts: Map<string, number>; versions: number; written: number; open: number[] }} Numbers */

/** @param {Record<string, any>} locals @returns {Numbers} */
function numbers(locals) {
  return (locals.__galleyFormNumbers ??= { counts: new Map(), versions: 0, written: 0, open: [] });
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

    page.written += 1;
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

/**
 * Written before a section that has other versions: where what a host can
 * swap or take out begins. regionEnd closes it.
 *
 * @param {Record<string, any>} locals  Astro.locals
 */
export function regionStart(locals) {
  let done = false;

  return {
    toString() {
      if (!done) numbers(locals).open.push(numbers(locals).written);
      done = true;
      return "";
    },
  };
}

/** The region ends not written yet, each with what settles its `formsScript`. */
const unwritten = new Set();
let watching = false;

/**
 * Astro writes each region end before anything waits on it, so its promise
 * always settles. If a change in Astro ever left one unwritten, the page
 * would wait on it with nothing else to do, and Node would end the build
 * there, quietly, with pages missing. Node says when its work has run out
 * ("beforeExit"): each region end still unwritten then answers "no script",
 * and the build goes on.
 */
function watchForStall() {
  if (watching || typeof process === "undefined" || typeof process.on !== "function") return;
  watching = true;
  process.on("beforeExit", () => {
    if (unwritten.size === 0) return;
    const one = unwritten.size === 1;

    console.warn(`[galley] ${one ? "A section with other versions was never finished on its page" : `${unwritten.size} sections with other versions were never finished on their pages`}, so no forms script follows ${one ? "it" : "them"}.`);
    for (const settle of unwritten) settle(false);
    unwritten.clear();
  });
}

/**
 * Written after the section's versions. Its `formsScript` settles when it is
 * written: true when a form was written since regionStart and this region
 * sits in no other. A region inside another leaves the script to the outer
 * one, whose count includes its forms, so the script lands outside both.
 *
 * @param {Record<string, any>} locals  Astro.locals
 */
export function regionEnd(locals) {
  let done = false;
  /** @type {(needed: boolean) => void} */
  let settle = () => {};
  /** @type {Promise<boolean>} */
  const formsScript = new Promise((resolve) => (settle = resolve));

  unwritten.add(settle);
  watchForStall();
  return {
    formsScript,
    toString() {
      if (!done) {
        const page = numbers(locals);
        const from = page.open.pop();

        unwritten.delete(settle);
        settle(from !== undefined && page.written > from && page.open.length === 0);
      }
      done = true;
      return "";
    },
  };
}
