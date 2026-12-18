// Vendored from @galleycms/astro 0.5.6 by scripts/vendor.mjs. Don't edit: run the script again to update.
// @ts-check
// A form's number on its page: the second <Form id="contact"> gets ids that
// end in -2, so ids stay unique. Astro renders sibling components in
// parallel, so a counter bumped while components run counts in whatever
// order their data arrives. Astro writes the page in document order,
// though, and turns a plain object in a template into text (its toString)
// at that moment. So the number is decided then. A form written straight
// to the page is numbered in page order, the same on every build. A form
// that a component renders to a string first (Astro.slots.render, or a
// framework or custom-element slot) becomes text when that slot renders,
// so it is numbered then, which can be before a form above it.
//
// The other versions of a section (Variants.astro) sit in an inert
// template after it. <Variants> renders the section and each version
// through a scope (inScope below). A scope sees every part of a form that
// its render writes, on the way to the page, and tags it. A form in a
// version takes a number its own section drew, matched in order for each
// id: the version's first "contact" form gets the number of the section's
// first "contact" form. A host that shows the version in place of the
// section then keeps the page's ids as they were. A form in a version with
// no such match takes the next free number, so ids stay unique whichever
// version a host shows. The tag comes from the render a form is part of,
// not from what the page is writing when the form becomes text. A form
// another component renders to a string first (Astro.slots.render) becomes
// text inside that slot, out of any scope's sight, so it is never tagged:
// it is never taken for a form in a version, and it draws no number for its
// section. A version's form whose default form was made text that way takes
// the next free number.

const FORM = Symbol.for("galley.form-number");

/**
 * A section's own render, which draws numbers, or one of its versions,
 * which reuses them in order.
 *
 * @typedef {{ version: false; drew(id: string, number: number): void } | { version: true; reuse(id: string): number | undefined }} Scope
 */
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
    // Scopes are innermost first: the nearest version is the one a host
    // swaps this form in with.
    const at = holder.scopes.findIndex((scope) => scope.version);
    const nearest = holder.scopes[at];
    const reused = nearest?.version ? nearest.reuse(id) : undefined;

    if (reused !== undefined) holder.number = reused;
    else page.counts.set(id, (holder.number = (page.counts.get(id) ?? 0) + 1));
    // The sections it sits in, inside that version, drew it.
    for (const scope of at === -1 ? holder.scopes : holder.scopes.slice(0, at)) if (!scope.version) scope.drew(id, holder.number);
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

/**
 * The scopes of one section with versions: `section` for its own render,
 * and a new `version()` for each version's.
 */
export function sectionScopes() {
  /** @type {Map<string, number[]>} */
  const drawn = new Map();

  return {
    /** @type {Scope} */
    section: {
      version: false,
      drew(id, number) {
        drawn.set(id, [...(drawn.get(id) ?? []), number]);
      },
    },
    /** @returns {Scope} */
    version() {
      /** @type {Map<string, number>} */
      const taken = new Map();

      return {
        version: true,
        reuse(id) {
          const at = taken.get(id) ?? 0;

          taken.set(id, at + 1);
          return drawn.get(id)?.[at];
        },
      };
    },
  };
}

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
