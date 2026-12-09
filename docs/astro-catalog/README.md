# Galley + Astro on Astro's catalogs: submission kit

Everything needed to list Galley where Astro developers look: the four
starters on [astro.build/themes](https://astro.build/themes/), the
`@galleycms/astro` Dev Toolbar integration on
[astro.build/integrations](https://astro.build/integrations/), and a Galley
page among the [CMS guides](https://docs.astro.build/en/guides/cms/) in
Astro's docs. Each step says what to do, what only you can do, and what has
already been checked.

| File | What it is |
| --- | --- |
| `README.md` | This plan, the review checklist and what only you can do |
| `theme-listing-lowfield.md`, `theme-listing-ferrow.md`, `theme-listing-caddow.md`, `theme-listing-sarking.md` | Every portal field for each starter, in order, ready to paste, and its images (written by `covers/write-listings.mjs` from `covers/copy.mjs`) |
| `covers/` | Captures the demos and Galley's editor and makes each starter's cover and gallery images |
| `integration-listing.md` | What the integrations catalog will show, and the avatar request |
| `cms-guide-galley.mdx`, `cms-guide-pr.md`, `galley-logo.svg` | The docs page, its pull-request text and its logo |
| `template/` | Files only a public template repository has (Pages workflow, issue templates, editor settings); `__REPOSITORY__` is filled in by the export |
| `../../scripts/export-starter.mjs` | Writes any starter's template repository tree |

Galley is independent of Astro. Everywhere in this kit it is "built for
Astro", never "official", "partner" or "endorsed", and Houston appears
nowhere. Galley Cloud is mentioned only as far as the public
https://galleycms.com/cloud/ page goes; the listings don't mention it.

---

## 1. The starters and their demos

| Starter | Folder ("Get started") | Demo | In the catalog |
| --- | --- | --- | --- |
| Lowfield | [`starters/astro-starter`](https://github.com/fictiontribe/galley/tree/main/starters/astro-starter) | https://lowfield.galleycms.com/ | [Listed](https://astro.build/themes/details/lowfield-studio/) |
| Ferrow | [`starters/astro-saas`](https://github.com/fictiontribe/galley/tree/main/starters/astro-saas) | https://ferrow.galleycms.com/ | [Listed](https://astro.build/themes/details/ferrow/) |
| Caddow | [`starters/astro-editorial`](https://github.com/fictiontribe/galley/tree/main/starters/astro-editorial) | https://caddow.galleycms.com/ | Not yet |
| Sarking | [`starters/astro-blog`](https://github.com/fictiontribe/galley/tree/main/starters/astro-blog) | https://sarking.galleycms.com/ | Not yet |

The storefront is left out until it is finished.

Every address above answered `200` on 2026-12-09
(`node docs/astro-catalog/covers/check-copy.mjs --online` checks them again).
"Get started" is the starter's folder in this repository, which is public.
The GitHub Pages addresses an earlier version of this kit used
(`fictiontribe.github.io/galley-astro-starter/` and the like) answer `404`,
because the template repositories they belong to were never made. Don't use
them.

No workflow in this repository deploys the demos. When a starter changes,
deploy its demo again before you make new images, so the images and the
listing describe the same site.

**Optional: a template repository per starter.** `scripts/export-starter.mjs`
writes a starter as the tree of a public template repository
(`fictiontribe/galley-astro-starter`, `galley-astro-saas`, …): the starter
without anything installed or built, plus `template/` (a GitHub Pages
workflow, issue templates, editor settings), and its `starter-notice.json`
merged into `src/data/site.json`. It checks the vendored site kit against
`packages/astro` first, refuses anything that only resolves inside this
monorepo, and gives byte-identical trees on every run.

```sh
node scripts/export-starter.mjs --list
node scripts/export-starter.mjs astro-saas
```

To use one: create the empty public repository, push the export, tick
*Template repository*, set Pages to *GitHub Actions* and run the workflow,
then change the listing's "Get started" and demo links to it.

## 2. Make the images

Each starter gets five images, 1600 × 900 PNG, in the order the listing
shows them (a theme page shows its cover and at most four more):

| File | What it shows | Captured from |
| --- | --- | --- |
| `01-cover.png` | The name, what it's for, and the home page on a laptop and a phone, over the starter's own paper and type, with the Galley band | The demo |
| `02-made-for-galley.png` | The site open in Galley's editor with one heading changed, and that change as Proof shows it | Galley built from this repository, on a site made with `galley new` |
| `03-pages.png` | Two inner pages on a desktop (Lowfield: pricing and a journal post; Ferrow: pricing and the changelog; Caddow: a lookbook and the journal; Sarking: a post and a chart in it) | The demo |
| `04-phones.png` | Three pages on a phone | The demo |
| `05-looks.png` | The home page in each of the three looks (Sarking: each light and dark) | The starter built once per look, because the demo shows only the first |

Every screen in them is a real capture; only the devices, the frame and the
blue "Made for Galley" band are drawn, in CSS. The band runs along the foot
of every image, so the four starters read as one series in the catalog.

Run from the repository root, with Node 22.23.4 or newer. The scripts load
Playwright from `PLAYWRIGHT_CORE` (a `playwright-core` folder) or from
beside them; to put it there:

```sh
npm install --no-save --prefix docs/astro-catalog/covers playwright-core
docs/astro-catalog/covers/node_modules/.bin/playwright-core install chromium
```

Then:

```sh
pnpm install --frozen-lockfile
pnpm --filter @galley/web build
node docs/astro-catalog/covers/capture-demos.mjs
node docs/astro-catalog/covers/capture-looks.mjs
node docs/astro-catalog/covers/capture-editor.mjs lowfield
node docs/astro-catalog/covers/capture-editor.mjs ferrow
node docs/astro-catalog/covers/capture-editor.mjs caddow
node docs/astro-catalog/covers/capture-editor.mjs sarking
node docs/astro-catalog/covers/build-images.mjs
node docs/astro-catalog/covers/check-copy.mjs --online
node docs/astro-catalog/covers/write-listings.mjs
```

The images land in `docs/astro-catalog/covers/out/final/<theme>/` with that
theme's `listing.md`; `out/` is ignored by git. `capture-editor.mjs` makes
the site with `galley new` the first time, points its live address at the
demo so Proof compares with it, and throws away the previous run's edit on
every run. `build-images.mjs` also writes each image at 600 and 297 px wide
to `out/check/`: 600 is what a catalog card loads, 297 the width a card is
shown at on a 1440 px screen. Look at both; the name and the band must still
read.

What could be confirmed about the catalog: a theme page shows the cover plus
at most four images, at 1600 × 900, cropped to 16:9 from the top; animated
images are refused; an upload error means too many images or too large a
total. Astro's reviewers ask that screenshots be "of the deployed demo
theme". Images 01, 03 and 04 are; 02 shows the starter in Galley's editor
and 05 shows looks the demo doesn't, both captured from the starter on
`main`. One approved theme shows its CMS editor in its gallery, but it is a
reviewer's call. No cover uses the Astro logo (Astro's press page asks for
written consent); "Astro" appears as a word only.

## 3. Submit or update the listings

**Only you:** sign in at https://portal.astro.build/ with GitHub. For
Lowfield and Ferrow, open the existing listing and replace every field and
image; for Caddow and Sarking, submit a new theme at
https://portal.astro.build/themes/submit. Each `theme-listing-<theme>.md`
has the fields in order: title, summary, description (plain text),
categories, technology, price, the repository and demo links, then the five
images. The portal's form needs a sign-in, so its own order and limits
couldn't be checked from here.

The copy follows the catalog's rules and the kit's, and
`covers/check-copy.mjs` checks them: plain text, English, no install steps,
no link to our own site and no company named (the reviewers' guide says
"You must not link to your own website, socials, or otherwise advertise
your company"), "Galley" inside the first 95 characters of the summary
(what a card shows), and categories and technology the catalog offers.

### Review checklist

| Guideline | Status |
| --- | --- |
| Runs the current major version of Astro (`package.json`) | **Pass**: `astro ^7.4.13` in all four |
| Live public demo of the repository as a new user gets it | **Pass**: the four demos above; **owner check** that each was deployed from `main` |
| Demo is not a production site, a marketing site or an advertisement | **Pass**: made-up studio, company, label and blog; Lowfield, Ferrow and Sarking show a template notice that links to the README |
| No sign-up or friction; nothing broken | **Pass** on the pages the images were taken from; re-check each demo before submitting |
| Light/dark mode works | Sarking: **pass**, its switch was used to capture the dark looks. The others have no switch; a dark look ships as a tokens file |
| "Get started" points at the open-source repository | **Pass**: the starter's folder in this public repository |
| README is the project's own and helps set it up | **Pass**: each starter has its own |
| Description is short, plain text, English, no install steps | **Pass**: `covers/check-copy.mjs` |
| Static screenshots from the deployed demo, sensible size and number | **Pass** for 01, 03 and 04; 02 and 05 come from the starter on `main` (see step 2) |
| No Houston in repository, pages or images | **Pass**: `grep -ri houston` finds only the rule itself |
| Placeholder content: `example.com` URLs and e-mails, root-domain social links, nothing real | **Pass**: the demos link out only to bare social domains and `example.com`; people, places and companies are invented |
| Not a duplicate listing | **Pass**: Lowfield and Ferrow are updated in place, not submitted again |

## 4. Publish `@galleycms/astro`

The integrations catalog has no form: it syncs from npm weekly. See
`integration-listing.md` for what it will show and the optional avatar.

**Only you:** own the `@galleycms` scope on npm, set the version in
`packages/astro/package.json`, run `node packages/astro/build.mjs`, then
`cd packages/astro/dist && npm publish --access public` (or let
`.github/workflows/release.yml` publish it on a version tag). Publish the Galley
repository and site first, so the homepage and repository links answer.

**Verified:** `npm pack --dry-run` ships 9 files (`src/`, README, LICENSE,
NOTICE; 12 kB). Unit tests cover the hooks, the status route and the toolbar
app; a real `astro dev` on a copy of the starter registers the app and
answers `/__galley/status` with and without a Galley server listening; and
`astro build` output is byte-identical with and without the integration.

### What the server must add: `/open`

The toolbar's **Edit this page in Galley** opens
`<galleyUrl>/open?root=<absolute project folder>&url=<pathname>` in a new
tab. Galley does not serve that yet. The integration is useful without it
(status and start command), but the button needs it.

- **`GET /open`** is a web-app route (the server's SPA fallback already
  serves `index.html` for it). It reads `root` and `url` from the query and
  calls a new endpoint:
- **`GET /api/open?root=…&url=…`** — session required, like every API route.
  - Validate: `root` is an absolute path, resolved with `realpath`, inside
    the same allowed area as `POST /api/sites/open` (the home folder locally;
    `confineSitesTo` when hosted), and looks like a site. `url` is a path
    only — starts with `/`, no scheme or host, at most 2,048 characters;
    query and fragment dropped. Invalid input → 400 with a plain message.
  - **Registered site** (a site in the registry has this real path) →
    `200 { state: "ready", siteId, entry: { path, title } | null }`, where
    `entry` is `site.entryForUrl(url)`. The page then replaces itself with
    `/sites/<siteId>/edit?path=<entry.path>` — or, with no entry for that
    URL, `/sites/<siteId>` and the note "No page here is served at /x/, so
    the site's home is open instead."
  - **Not registered** → `200 { state: "unregistered", name, root }` (name
    from detection) and **no side effect**. The page asks: "Open
    “Lowfield Studio” in Galley? Folder: /Users/…/lowfield" with **Open this
    site** (which calls the existing `POST /api/sites/open`, Origin-checked,
    then continues as above) and **Not now**. A GET must never add a site:
    any web page can send a browser to a URL.
  - **No session** → 401 as today, and the page says what to do instead of
    failing. Local mode: "This browser isn't signed in to Galley yet. Open
    the link Galley printed when it started, then press Try again." (keep
    `root` and `url` in the page's URL so Try again resumes). Hosted mode:
    go to `/login?next=<this /open URL>` and return after signing in.
    Before authentication the server says nothing about `root` — not
    whether it exists, not whether it is registered.
- The URL carries no token, deliberately: a session token must never appear
  in a link built by a page on another origin.

## 5. Open the docs pull request

`cms-guide-galley.mdx` follows the existing community stubs (Pages CMS,
Vault CMS and Sitepins), and `cms-guide-pr.md` has the pull-request title,
text and the three files it changes.

**Only you:** open it from your GitHub account once the `npx galley-cms`
command and the three linked pages work — reviewers click them.

---

## What only you can do

1. **Upload the images and paste the listings** (step 3), from
   `covers/out/final/<theme>/`.
2. **Confirm each demo was deployed from `main`**, so the images and the
   copy describe the starter people get.
3. **Publish `@galleycms/astro`** (step 4). `galley-cms` and
   `create-galley` are already on npm.
4. **Open the docs pull request** to `withastro/docs` (step 5).
5. **Confirm the starters' licence**: MIT was chosen for the starters
   (people copy them into client work, where Apache-2.0's NOTICE duties are
   awkward); Galley and `@galleycms/astro` stay Apache-2.0.
