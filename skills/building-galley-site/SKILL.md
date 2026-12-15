---
name: building-galley-site
description: Build and structure Astro and static websites so they work seamlessly with Galley CMS, including auto-detection, galley.config.json, content collections, Arrange visual section blocks, starters, i18n, SEO, redirects, and forms. Use when creating, configuring, or adapting a site for Galley.
---

# Building a Site for Galley CMS

Galley is a Git-native CMS where **the site is just files** in a git repository and drafts are the working tree (*Prompt it. Proof it. Publish it.*). It auto-detects Astro, Eleventy, Hugo, Jekyll, Next.js, Nuxt, SvelteKit, Docusaurus, and generic static sites — with deepest first-class support for Astro.

## 1. Starting from an Official Starter

Scaffold a ready-to-edit Astro site with Arrange sections, templates, and looks:

```sh
galley new my-site --starter astro-starter --look lowfield
```

Built-in starters (`galley starters`):
- `astro-starter` (Lowfield — small business, 17 section types, looks: `lowfield`, `sage`, `evening`)
- `astro-saas` (Ferrow — B2B software, 29 section types, looks: `meridian`, `signal`, `night-shift`)
- `astro-blog` (Sarking — long-form editorial blog, 18 section types, looks: `almanac`, `ledger`, `fieldbook`)
- `astro-editorial` (Caddow — photography-led fashion editorial, 20 sections, looks: `chalk`, `paper`, `night`)
- `astro-storefront` (Caddow — storefront with optional Shopify integration, looks: `paper`, `chalk`, `night`)

For an existing site, generate a minimal config from what Galley detects:

```sh
galley init ./my-site
galley doctor ./my-site
```

## 2. Auto-Detection & `galley.config.json`

Galley infers collections, fields, URL patterns, and media roots from your framework config (e.g. Astro's `src/content.config.ts`) and existing files. Only override what detection cannot infer in `galley.config.json` (run `galley schema` to print the JSON Schema):

```json
{
  "name": "Acme Studio",
  "ai": {
    "instructions": ["CONTENT-GUIDE.md"],
    "allowBuild": true
  },
  "media": {
    "dir": "public/images",
    "publicPath": "/images"
  },
  "collections": [
    {
      "id": "pages",
      "label": "Pages",
      "singular": "page",
      "url": "/{slug}/"
    },
    {
      "id": "blog",
      "label": "Journal",
      "singular": "post",
      "url": "/blog/{slug}/"
    }
  ]
}
```

Key guidelines:
- Put your editorial voice and rules in a Markdown file referenced by `ai.instructions` (e.g. `CONTENT-GUIDE.md`). Both the built-in assistant and MCP clients load it via `get_site`.
- Keep `media.dir` inside the site's static assets folder (default `public/images`, served at `/images`) or connect external storage (Cloudflare R2, Amazon S3, Cloudflare Images) with `galley media connect`.
- Store page templates under `galley/templates/` (outside collections) and declare them in `templates` so editors can create pre-structured pages.
- Set `ai.allowBuild: false` on sites where agents should only edit content and media, never source code or layouts.

## 3. Arrange Visual Page Builder (Section Blocks)

Arrange lets editors reorder, insert, duplicate, and configure page sections directly on the live preview — with every change recorded as a surgical front-matter diff.

### Required DOM attributes

On pages with a `blocks` field (e.g. `sections`), mark each section's **outermost** root element:

```astro
{sections.map((section, index) => (
  <section
    data-galley-block={`sections.${index}`}
    data-galley-block-type={section.type}
  >
    {/* render section component */}
  </section>
))}
```

- `data-galley-block` must be `<blocksFieldKey>.<0-based-index>` (never nest marked sections of the same list).
- `data-galley-block-type` must match the block's discriminator value (`type`, `_component`, or `_type`).

### Section resilience & palette metadata

- **Every section component MUST render safely when newly added with empty fields.** Guard image reads (`existsSync`) and optional text/arrays so adding a blank section never crashes the preview.
- Declare `label`, `description`, and `thumbnail` (repo-relative path outside `public/`, e.g. `galley/sections/hero.webp`, ~800x500) under the `sections` field's `blocks` array in `galley.config.json`.

## 4. Forms, Scripts & AI-First Visibility (`@galleycms/astro`)

Forms are plain JSON files in `src/content/forms/<id>.json` rendered with `<Form id="contact" />` from the vendored kit's `src/galley/components/index.js` (`@galleycms/astro/components` is not on npm yet).
- Built-in destinations: `galley` (Galley inbox capture), `hubspot`, `marketo`, `salesforce`, `pardot`, `webhook`, `mailto`.
- Third-party scripts and consent banner live in `src/data/scripts.json` rendered with `<Scripts placement="head|body-start|body-end" />`.
- Galley's Astro integration (`galley()` in `astro.config.*`) also publishes `llms.txt` and Markdown page copies configured via `src/data/visibility.json`.
- Use the app's **Set it up for me** button on Forms/Scripts screens (or configure manually) so everything lands as reviewable changes in Proof.

## 5. Redirects

- Store redirect rules in a single JSON file (`src/data/redirects.json` by default) with `{ "redirects": [{ "from": "/old/", "to": "/new/", "status": 301 }] }`.
- Configure `redirects.host` (`cloudflare`, `netlify`, `vercel`, or `other`) in `galley.config.json` (or via deploy target).
- **Never hand-edit `public/_redirects`** when Galley manages redirects — Galley automatically regenerates `public/_redirects` (with a checksum header) or the `redirects` array in `vercel.json` whenever rules change via the UI or MCP tools (`add_redirect`, `remove_redirect`).

## 6. Multilingual / i18n

Configure languages in `galley.config.json` under `i18n` (or let Galley detect `i18n` from `astro.config.*`):

```json
{
  "i18n": {
    "defaultLocale": "en",
    "locales": [
      { "code": "en", "label": "English" },
      { "code": "es", "label": "Español" }
    ],
    "strategy": "folder",
    "prefixDefaultLocale": false,
    "localizeSlugs": true
  }
}
```

- `strategy`: `"folder"` (`es/about.md`) or `"suffix"` (`about.es.md`).
- Translation links, source hashes, translation memory, and the terminology glossary are Git-tracked under `galley/i18n/` (`manifest.json`, `memory.json`, `glossary.json`).

## 7. Brand & SEO Readiness

- Optional site brand kit lives under `galley/brand/` (`brand.json` + voice guide) so agents can follow colors, typography, imagery direction, and tone via `get_brand` and `check_brand`.
- Keep every page equipped with distinct `title`, `description`, meaningful image `alt` text, and a configured production URL (`urls.production`) so canonical tags, sitemaps, and `audit_site` / `audit_entry` checks stay clean.
- Always run `galley doctor` and the site's build (`npm run build` / `pnpm build`) before shipping structural changes.
