// `@galleycms/astro/variants`: <Variants>, which renders a section and its
// other versions (apps/site/src/content/docs/astro/personalized-sections.md).
// It has a module of its own because it brings the forms script that follows
// a section's versions. A site that imports only
// `@galleycms/astro/components` then builds <Form>'s script as one module,
// with the forms code in it.
export { default as Variants } from "./Variants.astro";
