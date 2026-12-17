---
title: What Arrange needs from a site
navTitle: What Arrange needs
description: The two attributes that let editors arrange a page's sections on the page itself, what happens without them, and the pictures and descriptions the section panel shows.
group: astro
order: 7
---

This page is for developers. **Arrange**, the on-page page builder ([Build a page from sections](/docs/editing/page-builder/)), links here when it can't arrange a page.

Arrange works on pages whose content has a `blocks` field — a list of sections, each with a type — which Galley detects from the content schema or the files. To arrange them *on the page*, Galley must know which element is which section.

## Mark each section: two attributes

On each section's outermost element, its place in the list and its type:

```astro
{sections.map((section, index) => (
  <section data-galley-block={`sections.${index}`} data-galley-block-type={section.type}>…</section>
))}
```

- `data-galley-block` is `<field key>.<index>` — `sections.0`, `sections.1` — where the key is the field holding the list.
- `data-galley-block-type` is the section's type, so Galley notices when the page hasn't caught up with the content yet.
- Don't nest marked sections of the same list. The attributes cost nothing in production.

When each section is its own component, pass the marker down from the loop and write it in one place — the starters do (the B2B / SaaS starter's `Sections.astro` hands each component `block={{ key, type }}`).

## Without the attributes

Galley looks for evidence instead: text and images that only one section holds, each on exactly one element of the page. It uses that mapping only when **every** section resolves to its own element, none inside another, in the content's order. Otherwise Arrange is not offered for the page — the panel says **Sections can't be arranged on this page**, with the reason under **Technical details**, and the form keeps working. (It says that only of a page that drew. A page the dev server answered with an error is "This page couldn't be drawn", below.) It never uses a partial or "probable" mapping. Typical reasons: two sections show the same words (a duplicated section), a section shows nothing of its own, or the page renders sections out of order or nested.

## Pictures and descriptions in the panel

The panel shows each section type's label, a one-line description and a picture, from the blocks field in `galley.config.json`:

```json galley.config.json
{
  "collections": [
    {
      "id": "pages",
      "fields": [
        {
          "key": "sections",
          "blocks": [
            {
              "type": "hero",
              "label": "Hero",
              "description": "The opening statement of a page: a large heading, a line of text, the main buttons.",
              "thumbnail": "galley/sections/hero.webp"
            }
          ]
        }
      ]
    }
  ]
}
```

`thumbnail` is a path in the site to a WebP or PNG of about 800 × 500 — keep thumbnails outside `public/` so they aren't deployed. The starters make theirs with `scripts/make-thumbnails.mjs`. Without a picture the panel draws a plain card.

A new section starts from the most complete existing one of its type (or the config's `example`), with its words, links and images empty and its settings kept.

## Options

A selected section's **options** are its short, closed choices: `select` fields with two to six values become a segmented control, `boolean` fields a switch. Everything else is edited in the form.

How it works underneath — the overlay protocol, the drag, the edit queue: [`docs/visual-builder.md`]({repository}/blob/main/docs/visual-builder.md).

## Two keys are reserved on a section

On any site, `_key` and `_variants` on a section belong to Galley. Don't use them as field names.

- `_key` is a stable id for the section, unique on its page, across all of the page's lists. Galley writes one only when a section needs it, so many sections have none. It keeps the `_key` when the section is moved or rewritten, and gives a copy its own.
- `_variants` holds other versions of the section, which a host can choose between. Its format is below.

The form, search, translation and the SEO checks never take either for the page's content. The SEO checks still look at the images and links in a section's other versions, since a visitor may see them. A page where two sections share a `_key`, or where a section has `_variants` and no `_key`, is flagged, so you can fix it in the file.

## Versions of a section

A section can carry up to five other versions, each for an audience a host names. A host shows a visitor at most one of them in place of the section. They are plain data in the page's file, so any site or host can read them. How a site renders them for a host: [Personalized sections](/docs/astro/personalized-sections/).

```yaml
sections:
  - type: hero
    _key: k7mq2xab
    heading: Welcome
    cta: { label: Start, href: /start/ }
    _variants:
      - audience: returning
        fields:
          heading: Welcome back
          cta: { label: Pick up where you left off }
        writtenAgainst: 66e9ec202b8cb937
  - type: newsletter
    _key: p4zr8wnc
    heading: Get our letter
    _variants:
      - audience: subscribers
        hidden: true
        writtenAgainst: 09612b07b5ecb5a5
```

Each version has:

- `audience`, who it is for, in the host's words. Each audience appears once per section.
- `fields`, optional: the section's fields this version changes, by name.
- `hidden: true`, optional: this audience doesn't see the section at all.
- `writtenAgainst`, a hash of the section's values this version changes, as they were when it was written.

**How a version merges.** The section is shown with the version's `fields` laid over it. Where both hold a plain object, the two merge key by key, at any depth. So a later edit to the section's `cta.href` reaches a version that only changed `cta.label`. A list or any other value replaces the section's own. The section's type, `id`, `_key` and `_variants` are ignored in `fields`, and the result never has `_variants`. Nothing inside a version is a section, so `_key` and `_variants` are dropped at any depth in `fields`, and the sections nested in a version have no keys of their own.

**What Galley checks.** These are flagged as problems: `_variants` that isn't a list of versions, more than five versions, and an audience that is missing, empty, not text or used twice in the section. Two audiences that differ only in case, or in spaces at the ends, are the same one. A key in `fields` that isn't one of the section's fields is a problem too. A key in `fields` that is the section's type, `id`, `_key` or `_variants` gets a warning, since the merge ignores it. Versions never change prices, so a number field, or a line whose name contains "price", is a problem anywhere in `fields`, however deep it sits in a group or a list, when its value differs from the section's own at the same place or the section has none there. A version replaces a list whole, so one that renames a tier can carry the tier's price as it is. Every other field a version changes is checked like the section's own, except that the sections nested in it follow no `_key` or `_variants` rule, and their `_key`s never clash with the page's. The first section of a list at the top of the page's data holds the page's heading, so it can't be hidden. When the section's own values change where a version overrides them, Galley warns "Original changed, check this."

**How `writtenAgainst` is computed.** Take the paths the version overrides. Each leaf of a plain object in `fields` is a path, and so is each list or other value. An empty object overrides nothing, so it adds no path, and a `_key` or `_variants` is never part of a path, at any depth. A hidden version, or one without `fields`, overrides nothing and never goes out of date. For each path write `[path, value]`, with the section's own value there, or `[path]` where the section has none. Sort these by the JSON text of their path. Write the list as JSON, with every object's keys sorted, no spaces, and no `_key` or `_variants` at any depth. They show nothing, so a nested section given a new `_key` doesn't put a version out of date. The hash is FNV-1a 64 of that text's UTF-8 bytes, as 16 lowercase hex digits. For the `returning` version above, the text is `[[["cta","label"],"Start"],[["heading"],"Welcome"]]`.

## Every section must draw when it is new

People add sections on the page, so each section's component must draw with its fields empty — a blank heading, no picture, no video. A new section's words start blank; a required picture, video or file starts with the one a section of the same type already uses (or the `examples` your config or zod's `.meta({ examples })` declares), and stays blank when there is none. If the component throws, the whole page stops drawing: Galley says **This page couldn't be drawn**, names the change it began with and offers **Undo**, with the framework's first line under **Technical details** — but the person can't see their page until they take the section back out.

For a picture or file read from disk, check before you read, and show the section's words without it:

```astro
const file = s.image ? join(process.cwd(), "public", s.image) : "";
const size = file && existsSync(file) ? imageSize(file) : null;
```

Render the picture only when `size` is set — in the preview (`import.meta.env.DEV`), a marked placeholder that says to add it in the form helps. Keep one such guard per site, in the helper every section uses for pictures, rather than a check in each section.
