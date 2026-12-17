// `@galleycms/astro/components`. <Variants> is in `@galleycms/astro/variants`
// (./variants.js): it brings a second forms script, and a site that imports
// it builds the forms code in two parts. A site with forms and no versions
// keeps one.
export { default as Form } from "./Form.astro";
export { default as Scripts } from "./Scripts.astro";
export { default as ConsentBanner } from "./ConsentBanner.astro";
export { default as LanguageSelector } from "./LanguageSelector.astro";
export { default as LocaleHead } from "./LocaleHead.astro";
