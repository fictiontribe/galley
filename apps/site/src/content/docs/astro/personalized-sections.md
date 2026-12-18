---
title: Personalized sections
description: How a site renders the other versions of a section next to it, so a host can show each visitor the version for their audience, and the file the build writes for hosts.
group: astro
order: 7.5
---

This page is for developers. A section can carry up to five other versions, each for an audience a host names. [Versions of a section](/docs/visual-builder/#versions-of-a-section) has their format. The site kit renders each section's versions next to it in an inert `<template>`, and the build lists them in `_galley/variants.json`. A browser shows the section as it is. A host that knows who is visiting can show one of the versions in its place.

## Set up a site

Three changes, all in the site's own files. All five starters come with all three. The examples use the vendored kit in `src/galley/`. With the package, import from `@galleycms/astro/schema` and `@galleycms/astro/variants`.

**1. Read the versions in the content schema.** Wrap the item of the sections list in `personalized`:

```ts
// src/content.config.ts
import { personalized } from "./galley/schema.js";

// …the section types, then:
sections: z.array(personalized(section)).default([]),
```

`personalized` reads `_key` and `_variants`, and parses each version with the section's own schema. Images, references, coercion and defaults work in a version as they do in the section. A version that doesn't fit fails the build with its path, such as `sections.0._variants.0.fields.count: Invalid input`. To accept the two keys without parsing the versions, spread `personalizable` into each section's object instead: `z.object({ ...personalizable, type: z.literal("hero") })`. Wrap every sections list the loop renders: the storefront starter wraps the lists of its pages, lookbooks and product stories. `personalized` parses versions asynchronously, so a site's own code that parses the page schema, such as the starters' section gallery, must call `parseAsync`, not `parse`. Astro's content collections already do.

**2. Render each section through `<Variants>`.** In the loop that renders the list, give each section's `_key` to its block marker, and render `<Variants>` in place of the section's component:

```astro
---
import { Variants } from "../galley/components/variants.js";
---

{sections.map((section, index) => {
  const Component = components[section.type];
  const block = { key: `sections.${index}`, type: section.type, section: section._key };

  return <Variants section={section} component={Component} index={index} block={block} />;
})}
```

`<Variants>` takes the section, the component that renders it, and every prop the loop gives the section. It renders the section with them, then its versions. A section without a `_key` or without versions renders as the component alone would.

**3. Mark the section's root.** Where the root element gets its block attributes (the starters' `Section.astro`), add the key. Write the attribute on every root that has a block marker, empty when the section has no key, so the page shows that the site can render versions of any of its sections:

```astro
<section data-galley-block={block?.key} data-galley-block-type={block?.type} data-galley-section={block ? (block.section ?? "") : undefined}>
```

`_galley/variants.json` is written only when the Galley integration is in `astro.config`, as `integrations: [galley()]`. The starters have it there.

## What the page contains

```html
<section class="section tone-default" data-galley-block="sections.0" data-galley-block-type="hero" data-galley-section="k7mq2xab">…Welcome…</section>
<template data-galley-variants-of="k7mq2xab" data-pagefind-ignore="all">
  <template data-galley-variant="returning"><section class="section tone-default" data-galley-block="sections.0" data-galley-block-type="hero" data-galley-section="k7mq2xab">…Welcome back…</section></template>
  <template data-galley-variant="subscribers" data-galley-variant-hidden></template>
</template>
```

Each version is built by the section's own component with the version's fields laid over the section, so its root is the same element as the section's. A hidden version is an empty template. Nothing inside a template shows or runs: its images don't load and its scripts don't start. Pagefind skips the template, and the kit's markdown versions of pages and `llms-full.txt` hold only the section.

- **Versions are public.** Every version is in the page's source, where anyone can read it. Don't put anything in a version you wouldn't publish.
- **Check sibling selectors.** The template sits between a section and the next one, and so does the forms script after it (see the next point). So can a component's own script, which Astro writes after the first section built with that component, before the template. A rule like `.section.tone-muted + .section.tone-muted` no longer matches across them. Match across up to three templates or scripts in any order, as the starters do. Write the slots with `:where()`, which adds nothing to a selector's weight, so a site's own rule that wins against two adjacent sections still wins with anything between them:

  ```css
  .section.tone-muted + .section.tone-muted,
  .section.tone-muted + :where(template[data-galley-variants-of], script) + .section.tone-muted,
  .section.tone-muted + :where(template[data-galley-variants-of], script) + :where(template[data-galley-variants-of], script) + .section.tone-muted,
  .section.tone-muted + :where(template[data-galley-variants-of], script) + :where(template[data-galley-variants-of], script) + :where(template[data-galley-variants-of], script) + .section.tone-muted
  ```

  `:last-child` and `:nth-child()` count the template and the script too.
- **Forms work in versions.** A form in a version reuses only the numbers its own section drew, matched in order for each form: the version's first contact form gets the ids of the section's first contact form. A form in a version with no such match takes the next free number, so the ids on the page stay unique whichever version a host shows. When a section's component renders its form to a string first (with `Astro.slots.render`, or through a framework or custom-element slot), a form in a version doesn't keep the id it replaces: it takes the next free number, so the ids still stay unique. A form in a version carries the form CSS as every form does. When the section or one of its versions names a form, the forms script follows the template. The forms on the page then start whichever version a host picks, or when it takes the section out ([Forms](/docs/forms/)). A field read with `reference("forms")` names a form, as in the starters, however deep it sits in the section. A form field with a default holds only the form's id while it's empty, so declare the default with `.prefault("contact")` or pass `forms` for that section type (next point).
- **Tell `<Variants>` about a form the data doesn't name.** `<Variants>` decides from the section's data, not from what the component draws. If a component draws a form of its own, pass `forms` for it in the loop, such as `forms={section.type === "signup"}`. A section inside another section with versions leaves the script to the outer one, so when the inner component draws a form of its own, pass `forms` to the outer one.

## For hosts: `_galley/variants.json`

When some page has versions, the build writes `_galley/variants.json`:

```json
{ "v": 1, "pages": { "/pricing/": [{ "section": "k7mq2xab", "audiences": ["returning", "subscribers"] }] } }
```

Pages are keyed by their address, with the site's base path. Audiences are in the order the section lists its versions. A page that isn't in the file has no versions, so a host can serve it without reading it.

To show a visitor a version, find the element with `data-galley-section="<key>"` outside any template. Replace it with the first element of the `<template data-galley-variant="<audience>">` inside `<template data-galley-variants-of="<key>">`, and remove the outer template. For a hidden version, remove the section and the outer template. Leave a script right after the outer template where it is. Swap only that root element: a script or style that the component wrote next to it stays, and a copy of it inside the version is left out.

A host that swaps a version in the browser after the page has loaded then calls `window.galleyForms?.init()`, which starts the forms the version brought. Only the forms start again: a component's own script ran once, when the page loaded, and doesn't run for a version swapped in later. So a highlighted Statement in the editorial and storefront starters, swapped in that way, shows its sentence in ink without the words lighting up as it scrolls. A page without forms has no `window.galleyForms`. A host that picks the version before the page reaches the browser needs no call: the forms script starts every form on the page when it runs, and each component's own script runs as on any page.

The build leaves a section out of the file, with a note naming the page and the key, when a host couldn't swap it safely. That is when no element on the page has its key (step 3 is missing), or when more than one section on the page has it. The page then shows as it is. It leaves out a single version the same way, with a note that names its audience too, when the version isn't hidden and its template holds no element: the section's component rendered nothing for the version's fields, such as a product the shop doesn't have. A host then shows that audience the section. A hidden version's template is empty on purpose, and it stays in the file.
