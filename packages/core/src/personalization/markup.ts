/**
 * The names a page's markup and a site's build share with any host that
 * shows a section's versions. A section's root carries SECTION_ATTRIBUTE
 * (its `_key`). One inert `<template>` with VARIANTS_ATTRIBUTE (the same
 * `_key`) follows the root, possibly after a script the section's component
 * wrote, so a host finds both by key, not by position. It holds one
 * `<template>` per version with VARIANT_ATTRIBUTE (its audience), and
 * HIDDEN_ATTRIBUTE as well when that audience doesn't see the section.
 */

export const SECTION_ATTRIBUTE = "data-galley-section";
export const VARIANTS_ATTRIBUTE = "data-galley-variants-of";
export const VARIANT_ATTRIBUTE = "data-galley-variant";
/** Not `data-galley-hidden`: forms use that. */
export const HIDDEN_ATTRIBUTE = "data-galley-variant-hidden";
/** Where a build writes its VariantsIndex (kit.ts), from the root of its output. */
export const VARIANTS_INDEX = "_galley/variants.json";
/** The most versions a section may have. */
export const MAX_VARIANTS = 5;
