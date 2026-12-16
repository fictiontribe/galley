---
name: wordpress-to-galley
description: Migrate WordPress websites into Galley CMS using either a WXR XML export file or the live WordPress REST API (`galley import wordpress`), preserving SEO metadata, redirects, media, and rebuilding page-builder layouts safely through Proof. Use when planning or executing a WordPress migration to Galley.
---

# Migrating WordPress to Galley CMS

Galley's WordPress importer brings posts, pages, custom post types, media, SEO metadata, and redirect maps into your Galley site as **pending changes** — nothing is published until reviewed in Proof.

## 1. Choose the Import Source

| Source | Command | Best For |
| --- | --- | --- |
| **WXR XML export** (WP Admin › Tools › Export › All content) | `galley import wordpress ./export.xml` | Complete migrations: includes drafts, Yoast/Rank Math/AIOSEO meta, and raw Elementor layout data (keep live WP online so images download). |
| **Live WordPress REST API** | `galley import wordpress https://example.com` | Public content without admin access. Resumable cache; handles non-pretty permalinks automatically. |
| **Authenticated REST API** | `WORDPRESS_APP_PASSWORD='…' galley import wordpress https://example.com --user ana` | Bringing drafts and private posts over HTTPS using a WordPress Application Password (pass via env var, never as a CLI flag). |

## 2. Step-by-Step Migration Workflow

### Step 1: Prepare target Galley site
Start from an official starter (`galley new my-site --starter astro-starter`) or an existing site, and run `galley doctor` first.

### Step 2: Dry-run plan (writes nothing)

```sh
galley import wordpress https://example.com --plan
# or with an export file:
galley import wordpress ~/Downloads/site.wordpress.xml ./my-site --plan
```

Inspect the plan for **Questions to answer first**:
- Multiple candidate collections → pass `--posts-into <id>` and/or `--pages-into <id>`.
- Required fields WordPress cannot supply (e.g. cover image or author reference) → pass `--default <collection>.<field>=<value>` (e.g. `--default blog.image=/images/cover.png`).
- Custom post types (portfolios, events, case studies) → map with `--type <wp-slug>:<galley-collection>` (e.g. `--type portfolio:projects`).

### Step 3: Run a small test batch, then full import

```sh
# Test 20 newest items first
galley import wordpress https://example.com --posts-into blog --limit 20

# Full import with redirect files generated
galley import wordpress https://example.com --posts-into blog --write-redirects --json > migration-report.json
```

Useful flags:
- `--only posts,pages,media` — scope the import.
- `--since YYYY-MM-DD` — incremental import of recently changed content.
- `--max-file-mb <n>` / `--max-total-mb <n>` — raise media download caps (defaults: 25 MB/file, 1 GB total).
- `--fresh` — discard cached fetch state from an interrupted run.

Re-running is **idempotent**: `wordpress-import/manifest.json` tracks imported items so unchanged posts are skipped, updated WP posts refresh cleanly, and entries edited in Galley are never overwritten.

## 3. Preserving SEO & Redirects

- **Slugs & permalinks:** Slugs are preserved verbatim. Whenever a URL changes (e.g. `/2024/05/post-name/` → `/blog/post-name/`), the importer records a 301 redirect.
- **Redirect files:**
  - In the app, the importer writes `wordpress-import/_redirects` and `wordpress-import/redirects.mjs`, and the **Redirects** screen offers them for one-click review/import.
  - On the CLI, `--write-redirects` writes `public/_redirects` (or alongside the manifest if one already exists) plus `wordpress-import/redirects.mjs`.
  - Use Galley's Redirects screen or MCP tools (`list_redirects`, `add_redirect`, `check_redirects`) to check for loops, chains, broken targets, and add rules for high-traffic category/tag/author archives.
- **SEO metadata:** Yoast, Rank Math, and All in One SEO titles, descriptions, canonicals, and `noindex` flags map into matching collection fields (items missing excerpts fall back to the opening paragraph and are flagged in the report).

## 4. Rebuilding Page-Builder Pages (Elementor, Divi, WPBakery, Beaver Builder)

Page-builder pages arrive in two forms:
1. **Safe plain import:** Words, headings, lists, links, and downloaded images in document order with builder wrappers stripped.
2. **Rebuild brief (`rebuilds[].brief` in `--json` report):** Section-by-section outline mapped to your site's own Arrange block types (hero, features, split, pricing, FAQ, testimonials, gallery, CTA).

Rebuild them page-by-page using Galley's **Rebuild this page** flow or over MCP (`read_entry` + `update_entry` with `sections` blocks), preserving the original wording verbatim and removing the temporary raw prose once sections hold it.

## 5. Media, Shortcodes & Out-of-Scope Items

- **Downloaded automatically:** Featured images (originals, not thumbnails) and inline images, PDFs, MP4 videos, and Office files (`.docx`, `.xlsx`, `.pptx`) are deduplicated into `media.dir` with all URLs rewritten.
- **Flagged in report ("What needs a person"):**
  - Unconverted plugin shortcodes (e.g. `[contact-form-7 ...]`) → replace with Galley `<Form id="..." />` sections.
  - Unsupported file types (`.docx`, `.zip`, `.mp3`) → host permanently before retiring WordPress.
  - Internal links to unimported pages → update or redirect.
  - Out of scope by design: comments, WooCommerce checkout/carts, member logins, password-protected posts, and WP theme/menus.

## 6. Go-Live Verification Checklist

1. Review imported content in **Proof** (`get_changes`) and run `validate` + `audit_site`.
2. Resolve every item under **What needs a person** (shortcodes, forms, missing images, fallback descriptions).
3. Verify redirects (`check_redirects` with sample legacy WordPress URLs).
4. Set `urls.production` in `galley.config.json` (and `site` in `astro.config.*`) so canonicals and sitemaps resolve accurately.
5. Run the site build (`run_build` or `npm run build`) and deploy a preview (`galley deploy --preview`).
6. Publish, point DNS (`galley domain`), submit the new sitemap in Search Console, and keep the WordPress export/uploads backup until 404 logs are quiet.
