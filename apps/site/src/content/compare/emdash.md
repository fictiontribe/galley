---
title: "Galley vs EmDash CMS: Git files or an Astro database CMS"
description: EmDash is an open-source, Astro-native CMS backed by a SQL database and sandboxed plugins; Galley edits plain files in Git across nine frameworks. Architecture, editing, AI, plugins, teams, and when to choose EmDash.
kind: versus
product: EmDash
heading: EmDash rebuilds WordPress inside Astro over a database. Galley edits the files already in Git.
name: Galley and EmDash
lead: EmDash is an MIT-licensed, full-stack TypeScript CMS built by Cloudflare specifically for Astro, storing Portable Text in a SQL database with Worker-sandboxed plugins, passkeys, and an OpenAPI and MCP surface. Galley is an AI-first, open-source CMS (Apache-2.0) with optional managed hosting on Galley Cloud — editing Markdown, MDX, YAML and JSON files in Git across nine frameworks with zero database behind the live site, visual section building, built-in AI, translations, search intelligence and brand tools.
published: "2026-12-01"
updated: "2026-12-01"
checked: December 2026
order: 11
draft: false
short:
  - EmDash runs inside a server-rendered Astro app and stores its content model, entries and Portable Text rich text in a SQL database (Cloudflare D1, SQLite, libSQL or PostgreSQL). Galley edits the plain Markdown, MDX, YAML and JSON files in your Git repository across nine frameworks, with no database or server runtime behind the live site.
  - "Both are open source and free to self-host: EmDash under MIT on Cloudflare Workers (D1 + R2) or Node.js (sandboxed plugins on Workers need the Workers Paid plan, Dec 2026), and Galley under Apache-2.0 locally or with Docker. [Galley Cloud](/cloud/) (opening by invitation) adds a dedicated editor machine, Cloudflare edge hosting, monthly AI credits and Search intelligence from $35 a month per site, with no per-seat fees."
  - "EmDash takes an external-agent approach to AI: 78 built-in MCP tools, six published Agent Skills, OAuth 2.1 and optional Cloudflare AI Search and AI Moderation plugins, with no built-in editor writing assistant or generative media (Dec 2026). Galley is AI-first inside the editor on every edition: a page-aware assistant that never publishes, image and short video generation, whole-site AI translations with a Git-tracked Translation Memory and Glossary, live Google rankings and keyword-gap intelligence, `llms.txt` and Markdown twins, and MCP."
  - "Galley adds visual section building ([Arrange](/docs/editing/page-builder/)) and zero-markup click-to-edit on static pages, a Brand system, consent-aware Script manager, native CRM forms, a multi-site agency switcher and an Apple-signed macOS desktop app. EmDash explicitly isn't a visual page builder, though it offers versioned block fields and an inline toolbar."
  - Choose EmDash if you are building a dynamic Astro SSR site that wants WordPress-style features — sandboxed plugins from a signed registry, in-editor margin comments with `@mentions`, a visual editorial calendar, 5-tier RBAC, passkey auth, an OpenAPI 3.1 REST API, built-in full-text search, reader comments, or a 36-language admin UI.
table:
  heading: Galley and EmDash, side by side.
  text: Where EmDash does more, the table says so.
  caption: Galley compared with EmDash
  columns: [What differs, Galley, EmDash]
  rows:
    - label: Your content
      ours: Plain Markdown, MDX, YAML and JSON files in your Git repository
      theirs: Structured Portable Text JSON and typed tables in SQL (D1, SQLite, libSQL or PostgreSQL)
      better: even
    - label: Open source & price
      ours: Free Apache-2.0 locally or self-hosted; optional Galley Cloud from $35/mo w/ site hosting & $0/seat
      theirs: Free MIT self-hosted on Cloudflare (Workers, D1, R2) or Node.js; Workers sandboxed plugins need Workers Paid plan (Dec 2026)
      better: even
    - label: Framework support
      ours: 9 frameworks — Astro deepest, plus Next.js, Nuxt, SvelteKit, Hugo, Eleventy, Jekyll, Docusaurus and Generic
      theirs: Astro only (requires output "server" and React for the admin panel)
      better: ours
    - label: Behind the live site
      ours: Pre-built static pages; zero database or CMS runtime on the live domain
      theirs: Server-rendered Astro app backed by SQL database, media storage and Cron Triggers
      better: ours
    - label: Page building & editing
      ours: Visual Arrange section builder, click-to-edit on the page (zero markup), forms & built-in assistant
      theirs: TipTap Portable Text & versioned block forms; floating visual toolbar (needs entry.edit spreads); docs note "not a visual page builder"
      better: ours
    - label: AI & search intelligence
      ours: Built-in page-aware assistant (never publishes), image/video gen, AI translations w/ TM & glossary, live Google rankings/keyword gaps, llms.txt & Markdown twins, MCP
      theirs: External-agent-first (78 MCP tools, 6 Agent Skills, Docs MCP) + optional AI Search & AI Moderation plugins; no built-in editor AI or live rank tracking (Dec 2026)
      better: ours
    - label: Checking a change
      ours: Word-by-word Proof beside the live site, put back any single change, Git commit or PR publish & commit-level undo
      theirs: Database drafts, signed preview links, per-entry color-coded revision diffs & one-click entry restore
      better: ours
    - label: Scheduling & languages
      ours: Built-in i18n w/ Translation Memory, Glossary & AI translate + scheduled publishing (free & Cloud zero-latency edge deploys)
      theirs: Row-per-locale i18n (menus, taxonomies, hreflang), Cron scheduling, visual Month/Agenda calendar & 36-language admin UI w/ RTL
      better: even
    - label: Marketing, brand & forms
      ours: Built-in Brand system, consent-aware Script manager & Form builder (HubSpot, Marketo, Salesforce, Pardot, webhooks, inbox)
      theirs: First-party forms plugin (submissions, email, digest & webhooks); no built-in brand system, consent banner or native CRM destinations (Dec 2026)
      better: ours
    - label: Editorial workflow & admin UI
      ours: Proof & Git pull-request review, 3 fixed roles (owner, editor, contributor), English admin UI; live co-editing on Galley Cloud
      theirs: In-editor margin comments w/ @mentions, visual editorial calendar, Trash bin, bulk actions, 5-tier RBAC, opt-in OSS co-editing & 36-language admin UI
      better: theirs
    - label: Plugin isolation & ecosystem
      ours: In-process Node/JS plugins (@galleycms/plugin-kit) and built-in first-party plugins; no sandbox or remote registry yet
      theirs: Sandboxed plugins (Cloudflare Dynamic Worker Loaders / workerd), capability consent dialogs, Block Kit UI & signed Plugin Registry
      better: theirs
    - label: Developer API & auth
      ours: OIDC SSO & session auth self-hosted, MCP server; built for static websites rather than a public content REST API
      theirs: Passkeys (WebAuthn), GitHub/Google/Microsoft/Atmosphere OAuth, Cloudflare Access, OpenAPI 3.1 REST API, scoped tokens, OAuth 2.1/Device Flow, 78 MCP tools, FTS5 search & reader comments
      better: theirs
    - label: Multi-site, desktop & hosting
      ours: Multi-site agency switcher, Apple-signed macOS desktop app, Docker self-host & turnkey Galley Cloud ($0/seat)
      theirs: Single-site web admin deployed inside each Astro app; self-deployed on Cloudflare or Node.js
      better: ours
    - label: Leaving
      ours: No export or conversion; keep your plain Git repository as-is
      theirs: Portable .emdash site transfer package or SQL/Portable Text export; moving off Astro/EmDash means converting Portable Text and queries
      better: ours
    - label: Community traction
      ours: First released November 2026 (version {version})
      theirs: MIT open source by Cloudflare (v1.6.0); 14,671 GitHub stars and 1,421 forks (Dec 2026)
      better: theirs
faq:
  - q: Is Galley an alternative to EmDash?
    a: For a static website or multi-framework agency portfolio, yes. Both are open source, work well with Astro and include WordPress migration paths, but they make opposite architectural bets. Galley keeps your content as plain Markdown, MDX, YAML and JSON files in Git with no database behind the live site, supports nine frameworks, and builds in visual section building ([Arrange](/docs/editing/page-builder/)), a page-aware AI assistant, AI translations with Translation Memory, live Google rankings, brand management and CRM forms. EmDash is the stronger choice if you want a dynamic, database-backed Astro SSR site with sandboxed plugins, in-editor margin comments, a visual editorial calendar, reader comments, built-in full-text search or an OpenAPI REST API.
  - q: Does EmDash need a database and server rendering?
    a: "Yes. EmDash runs inside an Astro app configured with `output: \"server\"` and stores its content model, entries, users, settings and plugin data in a SQL database — Cloudflare D1 on Workers, or SQLite, libSQL or PostgreSQL (including PostgreSQL via Cloudflare Hyperdrive). Media lives in R2, S3 or local storage. Galley has no database and adds no runtime to the live site: your static site builds straight from files in Git."
  - q: How do Galley and EmDash handle AI differently?
    a: "EmDash is external-agent-first. It exposes a 78-tool MCP server at `/_emdash/api/mcp` with OAuth 2.1 and scoped tokens, publishes six Agent Skills for coding assistants, and offers optional first-party plugins for Cloudflare AI Search and Workers AI comment moderation — with no built-in writing assistant, image generation or AI translation inside its admin panel (as of December 2026). Galley puts AI inside the editor on every edition: a page-aware assistant that never publishes, multi-provider image and short video generation, whole-site AI translations with a Git-tracked Translation Memory and Glossary, live Google search rankings and AI citation checks, `llms.txt` and Markdown twins, and an MCP server."
  - q: Does EmDash have a visual page builder?
    a: "EmDash's own documentation states plainly: \"EmDash manages structured content; it is not a visual page builder.\" It supports versioned `blocks` fields edited in admin forms and mapped to Astro components, plus a floating visual editing toolbar on the site when templates spread `{...entry.edit}` attributes onto elements. Galley includes the visual [Arrange](/docs/editing/page-builder/) page builder — drag, reorder, duplicate and drop real site sections from a thumbnail palette directly onto static pages, plus zero-markup click-to-edit — with every change waiting in Proof."
  - q: Is EmDash free?
    a: Yes. EmDash is MIT-licensed (Copyright 2026 Cloudflare Inc.) and free to self-host on Cloudflare Workers or Node.js. You pay only for the infrastructure you run it on — D1, R2, Workers, or your own Node server and database — and Cloudflare's Workers Paid plan is required if you enable Worker-sandboxed plugins on Cloudflare Workers (as of December 2026). Galley is free under Apache-2.0 locally or self-hosted with Docker (using your own AI keys), or managed on [Galley Cloud](/cloud/) (opening by invitation) from $35 a month per site with Cloudflare edge site hosting, monthly AI credits and zero per-seat fees.
  - q: Can two people edit the same page at once?
    a: "Yes, in different editions. EmDash includes opt-in real-time co-editing (`coEditing: true`) directly in its open-source release using Yjs rooms (Cloudflare Durable Objects on Workers, or Node.js), falling back to edit locks in single-editor mode. Galley includes built-in real-time co-editing and live presence (faces, active field outlines, simultaneous Markdown typing, per-author Proof) on every [Galley Cloud](/cloud/) plan; on local or self-hosted Galley installs, editors share one copy and a conflicting save is refused rather than overwritten."
sources:
  - label: "EmDash, home page"
    href: https://emdashcms.com/
  - label: "EmDash on GitHub (README, LICENSE, repository metadata)"
    href: https://github.com/emdash-cms/emdash
  - label: "EmDash documentation, Why EmDash"
    href: https://docs.emdashcms.com/why-emdash/
  - label: "EmDash documentation, Getting Started"
    href: https://docs.emdashcms.com/getting-started/
  - label: "EmDash documentation, Architecture"
    href: https://docs.emdashcms.com/concepts/architecture/
  - label: "EmDash documentation, The Admin Panel"
    href: https://docs.emdashcms.com/concepts/admin-panel/
  - label: "EmDash documentation, Working with Content"
    href: https://docs.emdashcms.com/guides/working-with-content/
  - label: "EmDash documentation, Build Pages with Blocks"
    href: https://docs.emdashcms.com/guides/blocks/
  - label: "EmDash documentation, Preview Mode"
    href: https://docs.emdashcms.com/guides/preview/
  - label: "EmDash documentation, Media Library"
    href: https://docs.emdashcms.com/guides/media-library/
  - label: "EmDash documentation, Authentication"
    href: https://docs.emdashcms.com/guides/authentication/
  - label: "EmDash documentation, Internationalization (i18n)"
    href: https://docs.emdashcms.com/guides/internationalization/
  - label: "EmDash documentation, Built-in SEO Features"
    href: https://docs.emdashcms.com/guides/seo/
  - label: "EmDash documentation, AI Tools"
    href: https://docs.emdashcms.com/guides/ai-tools/
  - label: "EmDash documentation, Site Transfer"
    href: https://docs.emdashcms.com/guides/site-transfer/
  - label: "EmDash documentation, Plugins Overview"
    href: https://docs.emdashcms.com/plugins/overview/
  - label: "EmDash documentation, Plugin Registry"
    href: https://docs.emdashcms.com/plugins/registry/
  - label: "EmDash documentation, Block Kit"
    href: https://docs.emdashcms.com/plugins/creating-plugins/block-kit/
  - label: "EmDash documentation, AI Search Plugin"
    href: https://docs.emdashcms.com/plugins/ai-search/
  - label: "EmDash documentation, Deploy to Cloudflare"
    href: https://docs.emdashcms.com/deployment/cloudflare/
  - label: "EmDash documentation, Database Options"
    href: https://docs.emdashcms.com/deployment/database/
  - label: "EmDash documentation, Plugin Sandbox"
    href: https://docs.emdashcms.com/deployment/plugin-sandbox/
  - label: "EmDash documentation, Migrate from WordPress"
    href: https://docs.emdashcms.com/migration/from-wordpress/
  - label: "EmDash documentation, REST API Reference"
    href: https://docs.emdashcms.com/reference/rest-api/
  - label: "EmDash documentation, MCP Server Reference"
    href: https://docs.emdashcms.com/reference/mcp-server/
  - label: "EmDash documentation, Agent Skills"
    href: https://docs.emdashcms.com/agent-skills/
  - label: "EmDash documentation, Translating EmDash"
    href: https://docs.emdashcms.com/contributing/translating/
  - label: "EmDash Plugin Registry"
    href: https://plugins.emdashcms.com/
  - label: "EmDash Agent Skills on GitHub"
    href: https://github.com/emdash-cms/skills
  - label: "Galley, the FAQ for developers"
    href: /docs/project/faq/
  - label: "Galley, page builder"
    href: /docs/editing/page-builder/
  - label: "Galley, languages"
    href: /docs/editing/languages/
  - label: "Galley over MCP"
    href: /docs/integrations/mcp/
  - label: "Galley, running a hosted editor"
    href: /docs/running/hosted/
  - label: "Galley, the tour: what is built and what isn't yet"
    href: /tour/
  - label: "Galley Cloud"
    href: /cloud/
  - label: "Galley for enterprise and security teams"
    href: /enterprise/
related: [keystatic, payload, types-of-cms]
---

## What is EmDash CMS, and how does it differ from Galley?

EmDash is a full-stack TypeScript CMS built by Cloudflare on top of [Astro](https://astro.build/). Its README describes it plainly: "EmDash takes the ideas that made WordPress dominant -- extensibility, admin UX, a plugin ecosystem -- and rebuilds them on serverless, type-safe foundations." It is MIT-licensed (Copyright 2026 Cloudflare Inc.), reached stable 1.x (version 1.6.0 as of December 2026), and had 14,671 stars and 1,421 forks on GitHub on 1 December 2026.

EmDash and Galley share a lot of audience — teams leaving WordPress for modern TypeScript and Astro websites — but they make opposite architectural bets:

- **EmDash puts the CMS inside a server-rendered Astro app over a SQL database.** You configure Astro with `output: "server"`, add React for the `/_emdash/admin/` panel, and connect Cloudflare D1 (or SQLite, libSQL, PostgreSQL or Hyperdrive) plus R2, S3 or local media storage. Collections live as real SQL tables, rich text is stored as [Portable Text](https://www.portabletext.org/) JSON, and Astro pages query published entries at request time through Astro's Live Content Collections (`getEmDashCollection()` and `getEmDashEntry()`).
- **Galley keeps the live site purely static and edits the files already in Git.** There is no database, no server runtime behind the live domain, and no framework lock-in: Galley reads Markdown, MDX, YAML and JSON directly in your repository across nine frameworks (Astro deepest, plus Next.js, Nuxt, SvelteKit, Hugo, Eleventy, Jekyll, Docusaurus and Generic). Publishing is a Git commit or pull request.

That one architectural split — a dynamic SQL application versus plain files in Git — drives almost every other trade-off between [these two kinds of CMS](/compare/types-of-cms/).

## How much does each cost?

Both are open source and free to run yourself, with different infrastructure footprints:

| | Galley | EmDash |
| --- | --- | --- |
| Licence | Apache-2.0 | MIT (Copyright 2026 Cloudflare Inc.) |
| Local / self-hosted | Free (`npx galley-cms`, Apple-signed macOS desktop app, or Docker `ghcr.io/fictiontribe/galley`) | Free (`npm create emdash@latest`), self-deployed on Cloudflare Workers or Node.js |
| What runs behind the live site | Static files only; no database or Node server | Server-rendered Astro app + SQL database (D1, SQLite, libSQL or PostgreSQL) + media storage + Cron Trigger |
| Paid hosting or platform extras | Optional [Galley Cloud](/cloud/) (opening by invitation) from $35/mo per site with Cloudflare edge hosting, AI credits & **$0/seat** | No separate EmDash SaaS tier; on Cloudflare Workers, sandboxed plugins (`worker_loaders`) require the Workers Paid plan (Dec 2026) |

EmDash's own [Why EmDash](https://docs.emdashcms.com/why-emdash/) page is candid about the operational side: "the team is responsible for the database, media storage, backups, upgrades, and the application that serves the admin panel."

With Galley, running locally or self-hosting with Docker includes visual section building, AI translations, scheduled publishing and OpenID Connect SSO at zero licence cost (bringing your own AI keys and static hosting). For teams that don't want to manage servers or API keys, [Galley Cloud](/cloud/) (opening by invitation) runs an isolated editor machine per site, serves the published static site from Cloudflare's global edge, and includes monthly AI credits, pre-built scheduled publishing and Search and AI intelligence — with **no per-seat fees** (up to 500 named people per workspace, 100 per site): Partner is $0 a month for agencies whose clients pay directly, Site is $35 a month, Agency is $99 a month (5 live sites included, then $15–$12 per extra site), and Business is $149 a month.

## How do setup, frameworks and page building compare?

EmDash is built exclusively for Astro. `npm create emdash@latest` scaffolds an Astro project with `output: "server"`, React for the admin UI, `src/live.config.ts`, database and storage adapters, and `seed/seed.json`. Administrators define and evolve collections, fields, versioned block types, relations, taxonomies, menus, widget areas and bylines right inside the admin panel, and developers generate TypeScript types with `npx emdash types`.

For page editing, EmDash pairs a TipTap Portable Text editor and form-based versioned `blocks` fields with an inline floating visual toolbar on the site (which requires spreading `{...entry.edit}` and `{...entry.edit.title}` attributes in your Astro templates). Its own docs draw a clear boundary: "EmDash manages structured content; it is not a visual page builder."

Galley works across nine frameworks — Astro fits deepest, and Docusaurus, Nuxt, Next.js, SvelteKit, Eleventy, Hugo and Jekyll are recognised by their conventions — and starts by reading the site's existing schemas and files without running its code. A `galley.config.json` file only corrects what Galley detected. On-page click-to-edit requires zero template markup, and Galley's visual [Arrange](/docs/editing/page-builder/) page builder lets editors select, drag, reorder, duplicate and drop real site sections from a visual thumbnail palette directly onto static pages, toggle layout options live and undo safely — with zero database or SSR required.

Where EmDash beats Galley in admin ergonomics: EmDash lets administrators create content types, fields, taxonomies, nested navigation menus, widget areas and multi-author bylines without touching repository files, and its Media Library includes an in-app image cropper, focal-point picker and virtual folders. Galley models content in your repository's own schemas and currently focuses media management on library search, "Used on" reference protection, R2/S3/Cloudflare Images connectors and AI image/video generation.

## How does each one handle AI, search intelligence and marketing tools?

EmDash is **external-agent-first**. Out of the box, it mounts a stateless Streamable HTTP [MCP server](https://docs.emdashcms.com/reference/mcp-server/) at `/_emdash/api/mcp` with **78 static tools** covering content CRUD, scheduling, revisions, editorial comments, schemas, media, taxonomies, menus, bylines, settings and site transfer — authenticated via OAuth 2.1 with PKCE, OAuth 2.0 Device Flow or scoped personal access tokens (`ec_pat_`). It also publishes six official [Agent Skills](https://docs.emdashcms.com/agent-skills/) (`emdash-cms/skills`) for coding assistants, a Docs MCP server, a `<WebMcpSearch>` component for browser agents, and optional first-party plugins for [Cloudflare AI Search](https://docs.emdashcms.com/plugins/ai-search/) and Workers AI comment moderation (`@emdash-cms/plugin-ai-moderation`). As of December 2026, EmDash has no built-in writing assistant inside the editor, no generative image or video tools, no AI translation memory, and no live search-ranking intelligence.

Galley is **AI-first inside the editor** on every edition (open source and [Galley Cloud](/cloud/)):

- **Page-aware built-in assistant.** Ask in plain words beside the page; it reads the site before it edits, builds and arranges sections, reads brand and voice guidelines from your materials or live site, rebuilds WordPress imports, touches only content and media in content mode, has no shell or network tool, and **never publishes**.
- **Multi-provider image and short video generation.** Generate images and short video clips across OpenAI, Google Gemini and OpenRouter straight into the media library.
- **Whole-site and per-page AI translations.** Configure target languages, localized URL slugs, `hreflang` alternates and Astro `<LanguageSelector />` / `<LocaleHead />` components ([Languages](/docs/editing/languages/)); edit side by side with automatic out-of-sync flags, or translate pages and entire sites with AI using a Git-tracked **Translation Memory** (0-credit reuse), a brand/product **Glossary** and an upfront cost estimate — every translated page waiting in Proof.
- **Built-in Search and AI intelligence.** Beyond per-entry SEO metadata, sitemaps and redirects (which both CMSs include — EmDash also logs live 404 hits in its database and offers a `robots.txt` "Disallow AI training" switch), Galley adds on-site SEO and structured-data audits, live Google search rankings, striking-distance (`#4–#15`) quick wins, keyword research, competitor content gaps, broken-404 backlink recovery with one-click redirects, and AI search answer citations — included on Galley Cloud (at zero AI credits for lookups) or self-hosted with your own search data key.
- **AI-first published output and MCP.** Publishes `llms.txt`, `llms-full.txt`, `agent.md`, Markdown twins of every page and per-AI-crawler `robots.txt` switches ([AI-first websites](/ai-first/)), plus [Galley's MCP server](/docs/integrations/mcp/) (stdio and HTTP, with publishing over MCP switchable off).

Galley also ships marketing tools EmDash leaves out of core: a built-in **Brand system** (colours, typography, logos and voice guide), a **consent-aware Script manager** with a built-in consent banner, and a **Form builder** with native destinations for HubSpot, Marketo, Salesforce, Pardot, webhooks and Galley's inbox (EmDash's first-party forms plugin handles form submissions, email notifications, digests and webhooks, without native CRM connectors as of December 2026).

## How do checking changes, scheduling and editorial workflows compare?

This is where the two products feel genuinely different to content teams.

**EmDash has a richer database-native editorial suite.** It includes:

- **In-editor margin comments with `@mentions`** (and email notifications when email is configured), plus the ability to view and reply to comment threads directly on the site in Edit mode.
- **Visual Editorial Calendar** with Month and Agenda views, collection/status/locale filters, and a detail side panel for rescheduling or publishing overdue items.
- **Per-entry revision history** with color-coded inline diffs and one-click restore, plus a **Trash** soft-delete bin and multi-select **bulk actions** (publish, return to draft, move to Trash).
- **Opt-in real-time co-editing in open source** (`coEditing: true` via Yjs + Cloudflare Durable Objects or Node.js) with single-editor **edit locks** as fallback.
- **Scheduled publishing** driven by a minute-by-minute Node sweep or a Cloudflare Cron Trigger, plus **row-per-locale i18n** (with translated menus, taxonomies and `hreflang`, though Astro's `prefixDefaultLocale: true` breaks `/_emdash/admin`).

**Galley centers review on [Proof](/how-to/proof-and-publish/) and Git.** Every change — from a form, on-page edit, visual Arrange move, AI translation or the built-in assistant — waits in Proof beside the live site with word-by-word markup where any single change can be put back. Publishing is a Git commit or pull request with unlimited history, and undo adds a new commit. Galley's **scheduled publishing** works both in free open source (server scheduler, `galley schedule` CLI, entry `publishAt` matching and a one-click GitHub Actions workflow) and on every [Galley Cloud](/cloud/) plan, where scheduled versions are pre-built ahead of time with a shareable preview link and promoted live at Cloudflare's edge at the exact scheduled minute — even while the editor machine is asleep — with instant version rollback without rebuilding.

## How do plugins, APIs and authentication compare?

EmDash clearly leads on plugin sandboxing and developer API surface.

- **Sandboxed plugins and signed registry.** EmDash offers two plugin formats: native plugins (in-process, with React admin pages and Portable Text components) and **sandboxed plugins** running in Cloudflare Dynamic Worker Loaders on Workers (Paid plan, `DB` D1 binding) or a `workerd` child process on Node.js. Sandboxed plugins declare capability manifests (`content:read`, `email:send`, host allowlists), show an explicit consent dialog on install and permission-expanding updates, render admin UI through declarative JSON **Block Kit** (`@emdash-cms/blocks`) so no plugin JavaScript runs in the admin browser, and can be installed from the signed [Plugin Registry](https://plugins.emdashcms.com/) (`@handle/slug` backed by Atmosphere identities with checksum and provenance verification). Galley's plugins (`@galleycms/plugin-kit`) run in-process inside the Node server with no sandbox or remote registry yet.
- **Developer APIs and dynamic site features.** EmDash serves an **OpenAPI 3.1** REST API (`/_emdash/api/openapi.json`), scoped personal access tokens, OAuth 2.1 + Device Flow, built-in full-text search (FTS5 on SQLite/D1/libSQL; unavailable on PostgreSQL/Hyperdrive), threaded **reader comments** with reactions, and standalone `@emdash-cms/x402` HTTP 402 micropayments. Galley is built for static websites rather than acting as a headless content API or visitor comment backend.
- **Authentication, roles and admin UI languages.** EmDash is passkey-first (WebAuthn) with magic links, GitHub/Google/Microsoft/Atmosphere OAuth providers, and an exclusive **Cloudflare Access** mode in production with IdP group-to-role mapping. It enforces **five roles** (`Subscriber`, `Contributor`, `Author`, `Editor`, `Admin`) with entry ownership checks, and translates its admin panel into **36 enabled languages** including right-to-left layouts (`ar`, `fa`, `he`).
- **Galley's team model.** Self-hosted Galley (`ghcr.io/fictiontribe/galley`, one isolated container per site) includes three roles (`owner`, `editor`, `contributor`) and free **OpenID Connect (OIDC) SSO** (Authorization Code + PKCE, IdP role-claim mapping, `GALLEY_OIDC_ONLY`, Back-Channel Logout; see [`/enterprise/`](/enterprise/)). [Galley Cloud](/cloud/) adds real-time multiplayer co-editing, live presence and per-author Proof with **$0 per-seat fees** (up to 500 named people per workspace, 100 per site), plus a multi-site agency switcher and an Apple-signed macOS desktop app.

## Where does Galley fall short?

Against EmDash, in clear places:

- **No sandboxed plugin runtime or signed registry.** EmDash's Worker-isolate sandboxing, capability consent dialogs, Block Kit UI and Atmosphere-verified Plugin Registry are far ahead of Galley's in-process plugin system.
- **Fewer editorial workflow and media-editing tools.** Galley does not yet ship in-editor margin comments with `@mentions`, a visual editorial calendar, a Trash soft-delete bin, bulk collection actions, an in-app image cropper/focal-point picker, or a visual content-type/menu builder in the UI.
- **No public content REST API, reader comments or built-in FTS search.** Galley edits static sites; EmDash brings a full OpenAPI 3.1 REST API, 78 MCP tools, FTS5 search and reader comments out of the box.
- **Coarser roles, English-only admin UI, and Cloud-only co-editing.** Galley has three fixed roles (no `Author` own-entry tier or `Subscriber` role), an English admin UI (versus EmDash's 36 enabled locales with RTL), and real-time co-editing only on Galley Cloud (EmDash includes opt-in co-editing in open source).
- **Smaller community today.** Galley (version {version}) was first released in November 2026; EmDash already has 14,671 GitHub stars and Cloudflare's backing.

## When is EmDash the better choice?

Choose EmDash when you are building a server-rendered **Astro** site that needs a WordPress-style dynamic runtime: reader comments, built-in full-text search, an OpenAPI REST API, or sandboxed third-party plugins installed from a registry with capability consent. Choose EmDash when your editorial team relies on in-editor margin comments with `@mentions`, a visual editorial calendar, Trash recovery, five-tier RBAC, passkey/Cloudflare Access login, opt-in open-source co-editing, or a localized admin UI in 36 languages. And choose EmDash if your developers want external AI agents operating over a 78-tool OAuth MCP server and official Agent Skills.

Choose Galley when you want **pure static pages with zero database** behind the live site, when your agency or team builds across **frameworks beyond Astro** (Next.js, Nuxt, SvelteKit, Hugo, Eleventy, Jekyll, Docusaurus), or when non-developers need visual section building ([Arrange](/docs/editing/page-builder/)) with zero template markup, a built-in page-aware AI assistant that never publishes, AI image/video generation, whole-site AI translations with Translation Memory and a Glossary, live Google search rankings and keyword-gap intelligence, a Brand system, consent-gated scripts, native CRM forms, a multi-site desktop app, or turnkey **$0-per-seat** hosting on [Galley Cloud](/cloud/).

## Can you move from one to the other?

Moving between them takes real work because the content changes shape — SQL tables with Portable Text JSON on one side, plain Markdown/MDX/YAML/JSON files in Git on the other.

- **From EmDash to Galley:** EmDash exports a portable `.emdash` site package (collections, entries, revisions, menus, redirects and media) or database backups, and exposes all entries through its REST API, CLI and MCP server. Moving into Galley means converting Portable Text JSON to Markdown/MDX files in your Git repository and replacing `getEmDashCollection()` / `getEmDashEntry()` calls with Astro's standard file-based Content Collections. Galley has no EmDash importer; its only guided move is from WordPress (new, in final checks).
- **From Galley to EmDash:** Because Galley keeps plain files in Git, you already have every word and asset on disk. A developer defines matching collections in an EmDash seed file or via the CLI/MCP/REST API, converts Markdown to Portable Text, uploads media, and switches Astro routes to `output: "server"` with `getEmDashCollection()`.
- **Coming from WordPress:** Both offer guided WordPress migrations — EmDash imports via WXR or its WordPress companion plugin (EmDash Exporter) plus Agent Skills for porting themes and plugins, while Galley imports posts, pages, media, SEO data and redirects into a static Git repository in four steps ([From WordPress](/wordpress/)).

## Three questions to ask before you choose

**Do you want a live database behind your website, or static files in Git?** EmDash gives you instant dynamic writes, full-text search and reader comments in exchange for running and backing up a database and SSR app. Galley removes the database and runtime from the live site completely.

**Where do you want AI to work — in external developer tools, or inside the editor for marketers?** EmDash shines when developers and external agents drive a 78-tool MCP server and coding skills. Galley puts a page-aware assistant, image/video generation, Translation Memory and live Google ranking intelligence right beside the page for editors, gated by Proof.

**Are you standardizing on Astro SSR alone, or managing multiple static frameworks and marketing sites?** If every site is a dynamic Astro app on Cloudflare, EmDash fits like a glove. If your team ships Astro, Next.js, Hugo or Eleventy sites and wants visual section building, brand guardrails, CRM forms and multi-site management in one app, Galley was built for that job.
