# Changelog

All notable changes to Galley, newest first. Versions follow
[Semantic Versioning](https://semver.org); while Galley is 0.x, a minor version
may change the configuration file, the HTTP API or the adapter API, and the
entry says how.

## 0.5.7 — 2026-12-23

**Pages and posts publish and schedule from their own page, both assistant
prompts accept images and documents, and collections can nest in collapsible
sidebar groups.** A page's own **Publish** and **Schedule…** put it live
with the new images it uses and any new linked posts it depends on, while
Proof holds site-wide changes, enforces live form dependencies and fires
same-time releases in a set order. Both the Site home prompt and the editor's
assistant pane now accept images and documents (PDF, PPTX, DOCX, TXT, MD and
CSV) with a configurable per-file limit, and `collections[].group` groups or
nests collections in collapsible branches in the sidebar.
`galley-cms` and `create-galley` are on npm as before. The kits
(`@galleycms/astro`, `@galleycms/adapter-kit` and `@galleycms/plugin-kit`)
and the `galleycms` alias aren't on npm yet.

### Added

- **A page or post publishes from its own page.** Its top bar has
  **Publish** and **Schedule…**, which put it live with the new images it uses
  and nothing else that waits. It publishes the version the window read, so a
  post that changed since is refused. A draft field that is on is turned off,
  in what goes live and in the page. When the post links to new posts that
  aren't live yet, such as a new author, the window offers to publish or
  schedule them together, in one version. The API does the same with
  `POST /entries/publish` and `POST /entries/schedule`, and the assistant with
  `publish_post` and `schedule_post`. Proof names a post's scheduled release
  by its title, with a link to it.
- **Attach images and documents in both assistant prompts.** The Site home
  prompt and the editor's assistant pane accept up to 6 files (25 MB total) by
  picker, paste or drop: images (PNG, JPEG, GIF, WebP, AVIF, SVG) with a
  **Save to Media** toggle, plus documents (PDF, PPTX, DOCX, TXT, MD, CSV)
  kept out of Media, with PDF pages and PPTX slides rendered in the browser.
  Administrators can set the per-file size limit (1 to 25 MB, default 10 MB)
  in **App settings → Assistant**.
- **Collapsible sidebar grouping (`collections[].group`).** Set `group` on a
  collection in `galley.config.json` to a group name, or to the `id` or
  `label` of another collection, to group or nest it under a collapsible
  branch in the sidebar.

### Changed

- **Proof holds what isn't a page or a post.** Its list, its counts and its
  Publish cover data files, settings, code and new images no waiting page or
  post uses. `POST /publish` and `POST /schedules` refuse a page's or post's
  own file, and with no paths they leave pages and posts out. So do the
  assistant's `publish` and `schedule_publish`. Releases scheduled before
  still go live as they were saved. When the content config moves a
  collection to another folder, the pages that moved go live with it from
  Proof, and their own **Publish** points there. A page counts as moved only
  when it reads as it did, so a new post that shares a deleted page's name
  stays a post. A page edited as its folder moved waits as a post, and Proof
  holds the move until that page is published from its own page.
- **A form a live page uses can't be deleted.** Proof's Publish and
  Schedule, and the assistant's `publish` and `schedule_publish`, refuse the
  deletion and name the pages. A section that leaves its form to the
  schema's default uses that form. The deletion can be scheduled for the time
  the last scheduled release that stops using the form goes live, or later.
  Rescheduling it runs the same check, and a page's release that stops using
  the form can't be rescheduled to after the deletion. At its time, a
  scheduled deletion fails while a live page still uses the form, such as
  when that page's release was unscheduled or failed. It names the pages, and
  **Try again** checks again.
- **Releases set for the same time go live in a set order.** Those that
  delete nothing go first, the site's before posts', so a new form is live
  before the page that uses it. Those that delete a file go last. So a
  release that deletes a file can't also put live a new file a page's release
  at the same time needs: it is refused, scheduled or rescheduled, and says to
  schedule the deletion on its own.

## 0.5.6 — 2026-12-18

**All five starters now render the other versions of a section, managed AI
keys stay on the server, and a change made right after an Undo is kept.** The
astro-editorial and astro-storefront starters join the other three. In
managed AI mode, no part of a key the deployment supplies reaches the app,
and a plugin shows "Included" only for a service the deployment offers.
Galley no longer refuses a change made right after an Undo as if someone else
had edited the page, and going back to the form from Source view waits until
what you typed is saved. The build leaves a version that renders
nothing out of `_galley/variants.json`, and the Shopify plugin checks the
products a version names before a publish.
`galley-cms` and `create-galley` are on npm as before. The kits
(`@galleycms/astro`, `@galleycms/adapter-kit` and `@galleycms/plugin-kit`)
and the `galleycms` alias aren't on npm yet.

### Added

- The start-up log names any id in `GALLEY_AI_MANAGED_PROVIDERS` that no
  enabled plugin offers, and says so when the variable is set while managed
  AI mode (`GALLEY_AI_MANAGED`) is off.
- The astro-editorial and astro-storefront starters render the other versions
  of a section too, so all five starters come with `personalized()`,
  `<Variants>` and `data-galley-section`. The sections of a lookbook (both
  starters) and of a product story (astro-storefront) take versions as well.

### Fixed

- **A change made right after an Undo is no longer lost.** If you moved,
  duplicated, added or removed a section or a list item, pressed Undo, and
  made another change before the Undo had saved, Galley refused that change
  as if someone else had edited the page. Now the form shows the list as the
  Undo leaves it straight away, and your next change saves after the Undo.
  Going back to the form from Source view now waits until what you typed
  there is saved.
- In managed AI mode, Settings, a site's connections and the plugin settings
  no longer carry any part of a key the deployment supplies, OpenRouter's
  included, and that key can't be replaced in the app. Nor does the live
  search data key when it is managed (`GALLEY_SEARCH_DATA_MANAGED`). A plugin
  whose service isn't offered there says "Not included with your Galley AI
  credits" instead of "Included", and one whose key the server hasn't been
  given says "Not set up on this server yet". The refusals there are said in
  the person's language.
- Google image requests refuse a redirect instead of following it with the
  key.
- The starters keep a single gap between two sections of the same tone when
  up to three templates or scripts sit between them, in any order: the first
  section's other versions, the forms script, or a component's own script.
- The build leaves a version out of `_galley/variants.json` when its
  component rendered nothing for it, such as a featured product that names a
  product the shop doesn't have, and says so in a build note that names the
  page, the section's key and the audience. A host then shows that audience
  the section. A hidden version stays in the file.
- The Shopify plugin warns about a missing product in a version too. Before a
  publish it checks the products and collections a section's other versions
  name, as it does the section's own, and a version that leaves the product
  to the section gets no warning of its own. Like the section's warning, it
  lets the publish go on.

## 0.5.5 — 2026-12-18

**Personalized sections (`_key` and `_variants`), per-post publish and schedule
API routes, pull-based release update checks for hosted installs, managed AI
provider allowlisting, and translation and sidebar fixes.** Scheduled releases
use a new list format that Galley 0.5.4 refuses, so update every copy of
Galley that shares a site's schedule together (see the upgrade note under
Changed).
`galley-cms` and `create-galley` are on npm as before. The kits
(`@galleycms/astro`, `@galleycms/adapter-kit` and `@galleycms/plugin-kit`)
and the `galleycms` alias aren't on npm yet.

### Added

- The API can publish or schedule one post on its own, with the new images
  it uses and nothing else that waits. It publishes the version the caller
  read, so a post that changed since is refused. Nothing in the app uses it
  yet.
- Sections can carry two reserved keys. `_key` is a stable id that Galley
  keeps when a section is moved or rewritten, and a copy of a section gets its
  own. `_variants` holds other versions of a section that a host can choose
  between, and an edit that would drop them is refused. Search, translation,
  the SEO checks and Proof leave both out of a page's content, though the SEO
  checks still look at the images and links in a section's other versions. A
  page where two sections of one list share a `_key`, or where a section has
  `_variants` and no `_key`, is flagged. A translated page keeps its own
  `_variants`, and a new translation starts without any. In the editor,
  Duplicate gives the copy its own `_key`, a new section never copies either
  key, and the form doesn't list them as fields.
- A section's other versions have a documented format: up to five, each for
  an audience a host names, with the fields it changes laid over the section.
  Galley checks them and warns when the section changes under one. A `_key`
  is now unique on the whole page, not just in its list, and the form shows
  a problem with a whole section on its card.
- The site kit renders the other versions of a section. A site renders each
  section through `<Variants>` (from `@galleycms/astro/variants`, or
  `src/galley/components/variants.js` in a vendored kit) in its loop, which
  renders the section and builds each version with the section's own
  component, inside an inert template next to it. A browser shows only the
  section. The build writes `_galley/variants.json`, which lists the pages
  and sections that have versions and their audiences, so a host can choose
  between them. In the content schema, `personalized()` reads a section's
  `_key` and `_variants` and parses each version with the section's own
  schema, and `personalizable` only accepts them. The guide is
  "Personalized sections" in the docs.
- The astro-starter, astro-saas and astro-blog starters render the other
  versions of a section. Their content schema reads `_key` and `_variants`
  with `personalized()`, their section loop renders each section through
  `<Variants>`, and the root of each section it renders carries
  `data-galley-section`: the section's `_key`, or empty when it has none. The
  loop tells `<Variants>` which section types draw a form, so a section with a
  form left to its default keeps the forms script outside its versions. The
  "Personalized sections" guide writes the attribute the same way.
- **A hosted install can tell its owners about a newer release.** People and
  server shows the version it runs and a **Check now** button. Pressing it
  reads `https://galleycms.com/releases.json` (or `GALLEY_UPDATE_FEED_URL`)
  and, when a newer release is out, links its notes and says how to upgrade,
  with a warning to download a backup first when the release changes the data
  folder. Nothing is looked up on its own unless the operator sets
  `GALLEY_UPDATE_CHECK=1`, which adds a check every six hours; `0` hides it.
  The request carries no install identifier, site address or version.
- **Managed AI provider allowlist (`GALLEY_AI_MANAGED_PROVIDERS`).** Operators
  running managed AI mode (`GALLEY_AI_MANAGED=1`) can allowlist installed
  assistant provider plugins (such as `gemini`) alongside Anthropic. Keys for
  allowlisted providers are read only from environment variables, and the
  setup, plugins and app-settings screens follow the allowlist.
- **Sidebar context menu and workspace view label.** Right-clicking a sidebar
  row opens a menu to move items up or down or toggle Customize mode, and the
  workspace view switcher shows the active view's label.

### Changed

- **Each form carries its own CSS, and form numbers stay put.** The site kit
  wrote the form CSS inside the first form on a page only, so a host that
  took that form's section out of the page left the other forms unstyled.
  Now each styled form has the form CSS in a `<style>` right before it, and
  a page without a form has none. None of it applies to `<Form unstyled />`.
  A form that appears more than once on a page is numbered in page order,
  the same on every build. A form in another version of a section reuses
  only the numbers its own section drew, matched in order, and otherwise
  takes the next free number. When a section or one of its versions
  names a form, the forms script also follows the section's versions, so the
  forms on the page still start whichever version a host picks. A component
  that draws a form its data doesn't name gets the same with
  `<Variants forms />`. Sites gain this once they update or re-vendor the
  kit. A site that used `<Form unstyled />` with its own import of
  `@galleycms/astro/forms.css` now gets no form styles: take `unstyled` off
  and drop the import.
- Starting the forms a second time leaves a visitor's remembered campaign
  landing as the first start wrote it.
- The starters keep a single gap between two sections of the same tone when
  the first has other versions, or a script follows it.
- **The list of scheduled releases is saved in a new format again.** Galley
  reads a list 0.5.4 saved as it is, and saves it in the new format the next
  time one of the site's releases changes. Galley 0.5.4 refuses a list in the
  new format and publishes none of its releases, since it would put a post
  scheduled on its own live still marked as a draft and without its new
  images. So update every copy of Galley that works on a site's schedule
  together again.
- **`GALLEY_GOOGLE_BASE_URL` takes an `https://` address, or `http://` on
  this machine only, and its requests don't follow a redirect.** The address
  can't hold a user name or password either. Image and assistant requests
  through any other address fail and say why. A gateway reached over plain
  `http://` on another host, such as a name on a Docker network, needs
  `https://` in front of it or has to run on the same machine. A gateway that
  answers with a redirect has to be given the address it redirects to.
  (The image requests still followed a redirect in 0.5.5; see 0.5.6.)

### Fixed

- **A translation a page partly refused no longer counts as done.** When a
  page refused part of a translation, Galley wrote the rest and marked the page
  current. Now nothing on the page changes, the translation fails with a
  sentence that says why, and the page stays out of date.
- **Translation pre-flight writeability checks and flat-glob fallback.**
  Galley now checks whether each target entry can be written before calling
  the AI provider, so unwritable pages make no API calls or spend credits,
  and jobs where 0 pages succeed report a failure state instead of done.
  Flat-glob collections (such as `*.md`) fall back to the suffix layout
  (`about.fr.md`), and `normalizeSlug` preserves single-dot suffixes.
- **Sidebar drag-and-drop reordering.** Dragging rows in the sidebar now
  reorders them reliably both directly and in Customize mode.
- In managed AI mode, the Gemini plugin's errors no longer tell people to
  change an API key in Settings, which they can't do there.
- A `<template>` inside another one no longer lets the text after it into
  the site kit's markdown versions of pages, `llms-full.txt` or Galley's SEO
  checks.

## 0.5.4 — 2026-12-17

**A scheduled release now goes live as it was scheduled, and an edit made
after scheduling is kept.** Before, scheduling took the release's files out
of the site's copy and wrote them back at its time, over any later edit.
Scheduled releases are also no longer lost or stuck, and a failed deploy
shows on its release. They move to a new place, where an earlier version of
Galley sees none of them, so read the upgrade note under Changed before you
update.
`galley-cms` and `create-galley` are on npm as before. The kits
(`@galleycms/astro`, `@galleycms/adapter-kit` and `@galleycms/plugin-kit`)
and the `galleycms` alias aren't on npm yet.

### Added

- Word, Excel and PowerPoint files can go in media, as downloads, and a link
  field can pick or upload one. Galley takes `.docx`, `.xlsx` and `.pptx`,
  and refuses files with macros or a password, and the older formats. The
  WordPress import brings them in too, and assistants can add them to media.
- The last step of setting up a hosted editor can connect the assistant to
  Gemini with a Google AI API key, not only to Anthropic.
- **A hosted editor can record every version under one author.** Some hosts
  deploy a version only when they know its author. Vercel, for one, can
  refuse to deploy a commit to a private repository when its author isn't in
  the Vercel team. The publish then succeeds, and the live site doesn't
  change. An owner can now set one name and e-mail in **Site settings ›
  Advanced › Publishing author**. Publishes, scheduled publishes, versions
  sent for review and undos are then recorded under it. Version history and
  the Publish dialog still name the person who published, and a version's
  note can't change that name. It stays off until an owner sets it, and
  nothing changes on a person's own computer.
- The HTTP API has a new `schedules.updated` event, and
  `PUT /api/sites/:siteId/author` takes `forAccounts`, which sets the one
  publishing author.

### Changed

- **Scheduled changes stay in Proof, under Scheduled.** Scheduling no longer
  takes a release's files out of the site's copy. They leave the list of
  changes and show under their release, and Publish and Discard leave them
  out. A file can be in only one waiting release. If you edit one after
  scheduling, it is marked “Changed since it was scheduled”. The release
  still goes live as it was scheduled, and your edit waits in Proof for the
  next publish. If one of its files was published again after it was
  scheduled, the release fails rather than undo that publish. Undo publish
  and Get the latest stop when they would change a scheduled file. They say
  which release has it, and Unschedule frees it.
- **Put back in Proof is now Unschedule.** The release's changes stay in
  Proof as they are, with any edits made since. It writes no file, except
  for a release saved by an earlier version, as below.
- **Scheduled releases move to a new place, in a new format.** A site's list
  moves from `schedules/<site>.json` to `state/<site>/releases.json` in the
  data folder the first time Galley starts, runs
  `galley schedule --run-due`, or changes one of the site's releases.
  `galley schedule --list` changes nothing. Where the old list was, Galley
  leaves a folder with a short note. Leave it there. An earlier version of
  Galley then finds no scheduled releases for the site and can't schedule
  one, so it can't put a release live over an edit made since. Nothing is
  lost. The releases wait in the new list for Galley 0.5.4 or later, and a
  `galley schedule --run-due` job on an earlier version publishes none of
  them. So update every copy of Galley that works on a site's schedule
  together. While an earlier version is still putting one of the site's
  releases live, the list stays where it is until that is done, or for 15
  minutes after that version last saved it. Meanwhile due releases wait, and
  a change to the site's scheduled releases is refused, saying to try again
  in a few minutes. If the folder is removed and an earlier version saves a
  list there again, Galley takes that list's releases in at its next check,
  which a running Galley makes every 15 seconds, and puts the folder back.
  For a release on both lists, Galley keeps the new list's record, unless
  that one is still waiting and the earlier version put the release live,
  was putting it live, or published it and couldn't deploy it. What the move
  does to each release:
  - A release still waiting keeps waiting, with its files back in Proof,
    under Scheduled.
  - It fails instead, with the reason, when going live would write over
    something. That is a file edited after it was scheduled, a file
    published again since, or a file that a release due before it also
    changes.
  - A failed release, whether it failed before the update or in it, has its
    files that nothing changed since back in Proof as pending changes.
  - When two releases change the same file, Try again puts the later one
    live once the earlier one is. Proof then shows that file as a change
    that would undo the later release. Discard it.
  - A file that can't be put back in Proof stays with its release, and a
    release still waiting with such a file fails. Unschedule brings the file
    back, and until it can, it says which file or release is in the way.
  - A release that was published and was still to be deployed fails at its
    deploy, so Try again deploys it. One whose files can't be read fails on
    its own, and Unschedule still works on it.
- **Plugins judge a scheduled release as it was scheduled.** `beforePublish`
  gets the release's own files. There, and in `afterPublish` once the
  release is live, `ctx.site`'s `readFile`, `readEntry`, `diff`, `changes`
  and `pendingPaths` answer from the release. Its other reads, such as
  `validate`, `listEntries` and `readConfig`, read the files as they are now.
  A refusal fails the release with the plugin's sentence. Warnings aren't
  shown, since nobody is there to read them.
- **On a site that sends changes for review, a scheduled release's pull
  request is made from its files as they were scheduled.** An edit made
  since stays in Proof. Try again after a stop finds the branch that run
  sent instead of opening a second pull request.
- **A scheduled release is recorded without the site's own commit hooks or
  commit signing**, since it no longer goes through the site's copy. Pushing
  it still runs the pre-push hook. Its version names the release in a
  `Galley-Release` trailer, which Version history hides.
- **Assistants see what is scheduled.** `get_changes` lists scheduled files
  apart, each with its release's time and whether it changed since.
  `list_schedules` shows a release's pull request and details, and
  `schedule_publish` names the release that already has a file. Older
  editors and assistants that send `holdOutOfWorkingTree` or
  `restoreToProof` keep working. The server and the MCP tools ignore those
  fields.

### Fixed

- **A scheduled release whose deploy failed no longer shows as published.**
  It shows as not live yet, with the deploy's own reason under it, where
  before the reason only went to the server's log. Its changes are already
  in Version history, so it can't be rescheduled or unscheduled, and Try
  again deploys it or says why it can't. On a site that deploys itself after
  each publish, a release still doesn't wait for that deploy, so a failure
  there doesn't show on it.
- **A stop or a restart no longer leaves a scheduled release stuck.** One cut
  short while publishing stayed “publishing” for ever, with every action
  hidden. Now it shows as failed, with Try again. One whose changes had
  already gone out shows as published, or as not live yet with Try again
  when it was still to be deployed. A release left going live by a process
  that stopped, such as `galley schedule --run-due`, is settled at the
  running server's next check. When that process ran on another machine,
  or its process id now belongs to another process, it is settled 15
  minutes after the process last showed it was at work, which it does every
  minute, so a slow publish is never cut short.
- **Two scheduled releases due at the same time each wait for their own
  deploy.** The second was marked published with the first one's deploy,
  and its own changes went out in a later deploy that nobody checked.
- **Two scheduled releases saved at the same moment are both kept.** One of
  them could vanish when `galley schedule --run-due` and the server, or two
  people, changed a site's releases together. Changes to a site's releases
  now take turns. One that waits more than 30 seconds gives up with a plain
  message and changes nothing.
- **A list of scheduled releases that can't be read is no longer emptied.**
  A damaged list was read as empty and written over at the next change. Now
  it is kept beside the list, renamed with `.unreadable-` and the time, and
  nothing in it is published. A list that can't be opened, for a permission
  or disk problem, stays where it is, and the app says so. A list saved by a
  newer version is left alone.
- **`galley schedule --run-due` refuses a release whose account may no longer
  publish, as the server already did.**
- The preview opens at a site's home page when the site is served under a
  path, such as Next.js's `basePath` or Astro's `base`. Before, it opened at
  `/`, where such a site has no page. Adapters say where the home page is
  with a new optional `homeUrl`, and the Next.js, Nuxt, SvelteKit,
  Docusaurus, Jekyll and Astro adapters fill it in. Leaving it out means
  `/`, as before. Hugo and Eleventy sites served under a path aren't covered
  yet.
- An assistant service added by a plugin can no longer give a tool call an
  id the conversation already has. Such a reply is refused, so a result
  can't be matched to the wrong call. A tool name it makes up with other
  characters, such as a dot, is stored with only letters, digits, dashes and
  underscores, so the conversation can go on with another service.
- Google's newer API keys, which start with “AQ.”, can be saved. Galley took
  the dot for a mistake and refused them. They are also cut from error
  details, like the older ones.
- Putting an editor online on Fly.io no longer stops at the first step.
  Galley sent the app's name twice, which Fly.io refuses with “name and
  app_name params conflict”, so nothing was created.
- Site home no longer offers to put a site online that already is. A site
  counts as online when it publishes to a code host and its address is
  known. The Online screen still offers it.
- A folded section with no text of its own, such as a row of buttons, shows
  the first text inside it instead of “Empty”.

## 0.5.3 — 2026-12-16

**A security fix for installs that run plugins other than the built-in
ones.** `galley-cms` and `create-galley` are on npm as before. The kits
(`@galleycms/astro`, `@galleycms/adapter-kit` and `@galleycms/plugin-kit`)
and the `galleycms` alias aren't on npm yet. Sites use the site kit
vendored, as the starters do.

### Security

- Galley no longer gives a key meant for one of its built-in plugins, such
  as the OpenRouter key, to a plugin that isn't built in. A plugin that needs
  such a key asks for it in its own settings.

## 0.5.2 — 2026-12-15

**The seven beta languages now cover nearly all of the editor and what its
server says, and the assistant can run on Google's Gemini models.** Spanish,
French, Brazilian Portuguese, Russian, Ukrainian, Japanese and Simplified
Chinese came with 0.5.1 as previews, with only a few parts translated, as
drafts. This release brings reviewed translations of nearly everything else.
They stay in beta. The assistant can now run on another service through a
plugin, and Gemini is the first, as a plugin that comes with Galley. An
install that keeps English and Anthropic works as before, apart from the
changes and fixes below.

### Added

- **The editor in Spanish, French, Brazilian Portuguese, Russian, Ukrainian,
  Japanese and Simplified Chinese, nearly throughout.** Each language now has
  a reviewed translation of the editor's screens, the accounts, install and
  hosting screens included, and of the server's messages. The translations
  were made with AI and reviewed against the English, and corrections from
  people who speak these languages are welcome. A few things are still in
  English: the newest lines, about choosing the assistant's service; the
  assistant's step lines in the chat; conversation titles; form notification
  e-mails; and some names and notes the server writes. Longer labels wrap,
  so the translations fit. Every language but English stays in beta. The
  Language setting marks it **(beta)**, and the editor uses it only when it
  is chosen, by the person or by an owner as a hosted install's default,
  never because of the browser.
- **The server answers in the person's language.** Errors and refusals, job
  progress, the e-mails it sends (invitations, new-password links, the
  notices to an account's address), change summaries, Search & AI's
  findings, redirect checks, the WordPress import's notes, and hosting and
  set-up are said in the language each person chose, else the install's
  default, else English. A browser's language never picks a beta language.
  An e-mail goes in its recipient's language; an invitation in the install's
  default, else the inviting person's. The assistant answers in the
  person's language unless they write in another. Error codes, logs, the
  command line and MCP stay English. The HTTP API: an error's `message`
  follows the request's language; `code` and `detail` don't change, and a
  new `reason` says why it failed, in English, for code to act on. Several
  answers carry codes beside their text, so the app no longer reads the
  English: `reasonCode` when resolving a click to edit; `place` on a field's
  location and change; `summaryInline` on a file's change; `target` on a
  validation issue; `code` on an import report's items; `reason`, `intent`,
  `automatic` and `editorHost` on a job, with `install-failed` as a reason;
  `reason: "nothing"` on a publish that had nothing to publish;
  `namedInDetail`, `organization` and `detailAsWritten` on a hosted editor's
  resources; `listPrice` on an image or video model; `evidence.image` on an
  alt-text finding; and `SourceRef.owner`, `AgentReadableReport.served`,
  `ForwardResult.said` and `ParsedRedirect.adjusted`. `galley import
  wordpress --json` prints each note's `code`, and its `heading` where it
  has one, beside its `note`.
- **Text everyone reads is written in the install's shared language.** The
  suggested publish note, the message written when someone publishes
  without one, and a scheduled release's message are in the install's
  default language, whoever publishes, since everyone reads the site's
  history. Without a default they are English. On a local app the default
  is the app's own language, which work shared across requests (the
  preview, a media move, a deployment's note) now speaks too.
- **A plugin can add a service for the assistant to run on.** A new plugin
  contribution, `assistantProviders`: a service with its models, its key and
  one `reply` function. The engine keeps the conversation, the tools, Undo
  and Proof. Settings has a new value, `ai.provider`, and lists the services
  as `ai.providers`; `anthropic`, the built-in one, stays the default, and
  nothing changes for an install that adds no such plugin. A service can't
  be chosen before its key is there, and none is offered on an install whose
  AI is paid for in credits. A plugin's card under Plugins counts the
  services it adds. `@galleycms/plugin-kit` checks a provider with a
  scripted reply. [Plugins](docs/plugins.md#assistant-providers) has the
  contract and a worked example.
- **The assistant can run on Google's Gemini models**, with your own Google
  AI API key: the same key Galley already uses for making images, so there
  is one key to add. A new first-party plugin that comes with Galley,
  `@galley/plugin-gemini`, adds Gemini as an assistant provider with five
  models (Gemini 4 Hydrogen, the default, Gemini 4 Neon and Carbon, Gemini
  3.8 Flash and Gemini 3.5 Flash Lite). Nothing changes until Gemini is
  chosen: Anthropic stays the default. Requests go straight from the Galley
  server to Google and are billed to that Google account, and each asks
  Google not to store it. With Gemini chosen, the assistant works without
  an Anthropic key. Translation, Search & AI's written fixes and the Brand
  screen's voice guide still need one. Without it, the suggested publish
  note is a plain list of what changed, and the **Rebuild all** dialog
  still asks for an Anthropic key. `GALLEY_GOOGLE_BASE_URL` now covers the
  assistant's requests too. To switch, add the Google key (or start the app
  with `GEMINI_API_KEY` or `GOOGLE_API_KEY`) and choose **Gemini** under App
  settings › Assistant › Service; the choice only appears once that key is
  there.

### Changed

- The Language setting marks a language that isn't fully translated yet
  **(beta)**, not **(preview)**, which read like the site's Preview.
- **Prices and numbers follow the reader's language, English included.**
  Model prices, video costs, hosting prices, contrast ratios and a PDF's
  size are formatted for the language. English keeps the "$" sign under
  every regional setting, and the number follows the region, as percents
  do, so English (Germany) shows "42 %". Amounts round as the browser's number
  formatting does, so 1.005 dollars shows as "$1.01", not "$1.00", and large
  amounts are grouped ("$1,234.50"). Prices show their cents ("$0.10 to read
  · $0.50 to write", where it said "$0.1 to read"), OpenRouter's included,
  and a video cost under a cent reads "Under $0.01". Lists, quotation marks
  and sentences built around a value read right in each language.
- **Uploaded and generated media keep the letters of every script in their
  names** (`привет-мир.png`, `春の庭.jpg`) instead of falling back to
  `image.png`. Latin accents are still dropped (`cafe-creme`).
- A hosted editor's resources name their place in the HTTP API's answer
  ("3 GB in London (UK)", where it said "3 GB in lhr"). The screens read as
  before, except a Google Cloud zone, which now reads "Iowa (us-central1-a)"
  instead of "Iowa (us-central1)-a".
- Some English reads differently. A custom role's list of screens has no
  "and" ("Shows Media, Forms, Search & AI"). Brand says "accent, pressed",
  not "accent hover", and the site's ready-made entries are "templates", not
  "page templates".
- The plugin kit and the adapter kit leave the server's translations out
  and say everything in English.
- The WordPress import report no longer repeats a note under every item when
  the group's heading already says it.
- **The kits and the `galleycms` alias didn't reach npm with this
  release.** 0.5.1 stopped before the kits when npm refused `galleycms` as
  too similar to `galley-cms`. The release workflow now publishes the kits
  before the alias. This time npm refused the first kit, `@galleycms/astro`,
  because the `@galleycms` scope didn't exist on npm, and the release stopped
  there. `galley-cms` and `create-galley` 0.5.2 are on npm, so Galley is
  installed as before, with `npx galley-cms` or `npm create galley@latest`.

### Fixed

- **Publishing a Next.js site built with Turbopack works.** It failed with
  "Could not find the Next.js package" even though the preview worked,
  because the build's temporary copy of the site linked to packages outside
  it. A Next.js build now gets its own copy of the installed packages, which
  takes more temporary disk space and time. Other frameworks build as
  before.
- A `list` field in `galley.config.json` can leave out its item's `key`, as
  the docs say (it defaults to `item`). The check refused it, so the file
  was ignored. The JSON Schema matches.
- When the assistant sends a step that a tool can't read, the step says in
  words that nothing changed, instead of showing the JSON.
- Broken English is mended, among it "the colour colour", "brand guide"
  where the voice guide was meant, "your the service account" on the video
  cost line, "about under $0.01" in the import's estimate, and a count of
  one in the server's messages ("1 item", not "1 items"). A rejected push
  says it didn't reach the code host, not "the site's host". App settings ›
  You says so when the git settings lack a name or an e-mail address, where
  it showed an empty "()".
- Search & AI counts the words of a page in Japanese, Chinese or Thai, so a
  long page no longer reads as thin, and looks for a Japanese or Chinese
  site name whole on the home page.
- The FAQ no longer lists scheduled publishing as a reason Galley isn't the
  right fit, and says a hosted install signs people in through OpenID
  Connect instead of saying it has no single sign-on.

### Security

- The repository's lockfile takes `cross-spawn` 7.1.2, which clears the
  critical and high advisories `pnpm audit` reported against 7.0.6. Galley's
  own code never calls it. It comes in through the MCP SDK's client, which
  Galley doesn't use.

## 0.5.1 — 2026-12-09

**The first published release of 0.5. It has everything in 0.5.0, which was
tagged but never reached npm, and the changes below.** This release adds
custom roles and sidebar views, and, on a hosted editor, access tokens that
expire and the editor's own copy of the site's repository. The storefront
starter is now downloaded when a site is made from it, which brings
`galley-cms` back under its size limit. With 0.5.0's security fixes and
the ones below, everyone should update. If you run a hosted editor, read
**Upgrading a hosted editor** under Changed first.

### Added

- **Custom roles** on a hosted editor with accounts. On People, **New role**
  names a role ("Writer"), gives it an Editor's or a Contributor's access,
  fixed once the role is made, and chooses the screens it shows. An owner
  gives it to someone beside their name or when inviting them, and it reads
  *Writer (Contributor)*. Their sidebar and the command palette leave the
  other screens out, and a screen opened by its address says **This isn't
  part of your account.** Site home, Proof and the site's collections always
  show. A custom role changes what people see, not what they may do. They
  keep an Editor's or a Contributor's access, through the API and the
  assistant too. Deleting a role leaves its people with that access. The
  HTTP API: `POST /api/people/roles` and `PATCH`/`DELETE
  /api/people/roles/:roleId` (owners), and `customRoleId` on
  `POST /api/people/invitations` and `PATCH /api/people/:accountId`.
- **Sidebar views.** **Sidebar view**, at the foot of a site's sidebar,
  shows **Everything**, **Simple** (your content and Media), **Content &
  Marketing**, **Publisher & Review**, or a view saved with **Save this
  view**. **Customize sidebar** arranges it in place. Drag a row within its
  group, or use **Move up**, **Move down** and **Hide**. Hidden rows wait
  under **Hidden**, and Search still finds them. On a hosted editor the
  arrangement is kept with your account (`sidebar` on `PATCH /api/account`);
  elsewhere this browser keeps it.
- **Access tokens that expire.** A hosted install can get the site's
  repository token from a program (`GALLEY_SITE_TOKEN_COMMAND`, with
  `GALLEY_SITE_TOKEN_COMMAND_ENV` and `GALLEY_SITE_TOKEN_COMMAND_HOME`), set
  in the server's environment only. It runs without a shell, from `/`, with
  a short list of environment variables, 10 seconds and 16 KB of output, and
  its paths are checked at start and at every run. It prints the token alone
  or in git's credential format; the editor keeps the token in memory until
  shortly before its stated expiry (an hour at most), runs the program at
  most once at a time, and asks again once when the code host refuses a
  token. With the program set, every start needs `GALLEY_SITE_REPOSITORY`
  (an `https://` address) and `GALLEY_MIRROR_DIR`, and refuses
  `GALLEY_SITE_TOKEN`, an SSH address and a deploy key. A token the install
  had stored is deleted at the first start with the program, so revoke it at
  the code host too; backups made before still hold it. The program isn't
  available on Windows.
- **The editor's own copy of the repository** (`GALLEY_MIRROR_DIR`). A hosted
  editor whose repository is on another machine now reaches the code host
  only from its own copy of the repository, outside the data folder, at an
  address pinned the first time it is needed. The pin comes from
  `GALLEY_SITE_REPOSITORY` when it is set, else from the install's record,
  and after that only `GALLEY_SITE_REPOSITORY` in the environment changes it
  (`GALLEY_SITE_REPOSITORY_REPIN` confirms the pin when the record
  differs). The site's repository exchanges versions with that copy, checked
  object by object, with no key in reach, and the editor runs the site's
  pre-push hook before a push. A missing or damaged copy is made again from
  the pinned address, at most once an hour while that fails. The image keeps
  the copy in a `/mirror` volume. Outside the image, set `GALLEY_MIRROR_DIR`
  to a folder on a lasting disk, outside the data folder, that only the
  server's user can write; without it the copy goes under the system's
  temporary folder and is made and pinned again whenever that is cleared. An
  editor hosted on Fly.io from the app has a volume at `/data` only, so its
  copy is on the machine's own disk. The desktop app, local mode and
  repositories on the server's own disk work as before.
- `GALLEY_SITE_STARTER_LOOK` and `GALLEY_SITE_STARTER_NAME` give a starter's
  look and name from the environment, beside `GALLEY_SITE_STARTER`.

### Changed

- **Upgrading a hosted editor.** Download a backup first, as before every
  upgrade. If the editor's environment (`.env`, with Docker) has no
  `GALLEY_SITE_REPOSITORY`, add it, with the repository address the install
  already uses. Without it, the editor's new copy of the repository takes
  its address from the install's record in the data folder, at the first
  start and again whenever the copy starts over on an empty folder. With
  Docker, set the image in `compose.yaml` to
  `ghcr.io/fictiontribe/galley:0.5.1`, then run
  `docker compose pull && docker compose up -d`. An editor the desktop app
  hosts on Fly.io or Google Cloud is upgraded from the app.
- **The image keeps the editor's copy of the repository in `/mirror`.** It
  sets `GALLEY_MIRROR_DIR=/mirror` and declares `/mirror` a volume. A
  `compose.yaml` written by 0.5.0 or before has no volume there, so Docker
  makes an unnamed one. `docker compose up -d` keeps it when it recreates
  the container, but `docker compose down` and then `up` starts a new one.
  Give it a name. Add `- mirror:/mirror` under the editor's `volumes:` and
  `mirror:` under the file's own `volumes:`, as `galley host recipe` and
  the repository's `docker-compose.yml` now have them. With `docker run`,
  mount a named volume at `/mirror` beside the one at `/data`. On a new
  volume the copy is made again from the code host. Nothing in `/data`
  changes.
- **The storefront starter (`storefront`) is downloaded each time a site is
  made from it**, as Sarking is, instead of travelling inside `galley-cms`.
  Making a storefront site now needs an internet connection; offline, Galley
  says it can't download the starter. The Caddow editorial starter, Ferrow
  and Lowfield still work offline, and the `galley-cms` package is smaller.
- The Caddow editorial starter's description and README now say its
  photographs are AI-generated.
- **More of the editor is ready for translation.** The editing loop (the
  assistant, publishing, the preview, Arrange, Proof, content and media),
  Forms and the inbox, Scripts, Redirects, Search & AI, Brand, Plugins,
  Themes, Languages, the WordPress import, the sidebar and the command
  palette now take their words from the message catalog. They stay in
  English in every language until their translations arrive. English
  changes only where a sentence had to become whole, or a number now follows
  the app's language: counts of 1,000 or more get a thousands separator
  ("Item 1,500"), a count of one takes the singular ("1 character"),
  Redirects lists three hosts as "a, b, and c", a price under a cent shows
  as "<$0.01", and a date in Search & AI from another year shows its year.
- On a hosted editor, git no longer reads `/etc/gitconfig`, `~/.gitconfig`
  or `~/.netrc` in the calls with the code host. Move a proxy, a CA bundle
  or a sign-in into `GIT_CONFIG_*` or the environment. On an install with
  an access token, settings in `GIT_CONFIG_*` are no longer replaced in
  those calls.
- On a hosted editor, `GIT_SSL_NO_VERIFY` no longer turns off certificate
  checks in the calls with the code host, and the log says so at start. For
  a certificate of your own, give its CA in `GIT_SSL_CAINFO`.
- A hosted editor no longer takes an `http://` repository address. Use an
  `https://` or SSH address.
- A hosted editor running on Windows can no longer reach a repository on
  another machine, because the copy's checks rest on file owners and modes,
  which Windows doesn't keep. Run it on Linux or macOS, or in the image.
- When the code host moves a repository to a new address on the same host,
  the editor follows it and says once in the log where to point
  `GALLEY_SITE_REPOSITORY`.

### Fixed

- A desktop app built on macOS or Windows no longer refuses the Sarking
  starter it downloads. Starter archives now come out the same on every
  system; before, one byte of the gzip header named the system that built
  them, so the hash the app recorded didn't match the published one.
- A program the editor runs can no longer hold it up by leaving a process
  behind that keeps its output open.
- A plugin card's chips no longer split their line at a colon, so a hook
  whose name has one shows in full.
- A page of brand material from a source without a name reads "page 3 of
  your material", not "page 3 of undefined".
- A tenth copy of a theme no longer gets a name over 40 characters.

### Security

- **On a hosted editor, the site's own code and files no longer decide where
  the repository's key or token goes.** Once the editor's copy of the
  repository is pinned, the key or token goes only to the code host at that
  address. Site code that runs as the server's user can still reach what
  the server can, as before. **If you run a hosted editor, update, and set
  `GALLEY_SITE_REPOSITORY`** (see **Upgrading a hosted editor**).
- **The server's secrets are kept from the programs the editor runs for a
  site**, the GitHub command line included.
- **More tokens are kept out of what the editor writes and shows.** Current
  GitHub token shapes are cut out of logs, and kept tokens out of every
  message the app shows.

## 0.5.0 — 2026-12-08

*Tagged, but never published to npm, because the `galley-cms` package was
over its size limit. 0.5.1 is the first release with these changes.*

**A redesigned, simpler admin: a shorter sidebar, a site home with three
things on it, a quieter editor, and settings that fold away what is set once.
Also new: scheduled publishing, search data in Search & AI, translating a
site's content into other languages, the editor's own screens in other
languages (as previews for now) with type that suits Cyrillic, Japanese
and Chinese, and the site kit, adapter kit and plugin kit packaged for npm.**
This release also fixes security problems in the hosted editor, the desktop
app, the preview and the site kit: everyone should update. Two things work
differently: changing a site's Brand needs an editor or an owner, and the
desktop app runs a site's own plugins and adapters only when allowed.

### Added

- **Scheduled publishing.** **Schedule…** in the Publish dialog sets a time.
  Scheduled changes wait under **Scheduled** in Proof and Version history,
  where they can be published now, moved to another time or put back in
  Proof, and other changes can still be published meanwhile. Galley
  publishes them on time while it is running, and only if the person who
  scheduled them can still publish; `galley schedule --run-due` does the same
  from a terminal. The site kit leaves a page with a future `publishAt` out
  of the sitemap and `llms.txt`.
- **Sites in more than one language.** Name the languages under `i18n` in
  `galley.config.json`, or let Galley read them from the Astro config.
  **Languages** shows what is translated, missing or out of date, and keeps a
  translation memory and a glossary with the site. **Translate site…** shows
  the cost before anything is sent, reuses translations the memory already
  has, and puts the translated pages, addresses and links in Proof. The site
  kit's `<LocaleHead />` and `<LanguageSelector />` add the links between
  languages and a language menu.
- **Search & AI can show how the site does in search.** Once search data is
  connected in App settings, it shows rankings, pages close to the first
  page, topics competitors cover that the site doesn't, backlinks to pages
  that are missing, and AI answers that cite the site. On a server the key is
  `GALLEY_SEARCH_DATA_KEY`. A finding becomes a change in Proof with **Tune
  in Proof**, **Draft page → Proof** or **Add 301 → Proof**.
- **The kits are packaged for npm**: the site kit as `@galleycms/astro`, the
  adapter kit as `@galleycms/adapter-kit` and the plugin kit as
  `@galleycms/plugin-kit`, so a site, an adapter or a plugin can depend on a
  version once they are published. Sites can still carry the site kit
  vendored. **`galleycms`** is an alias that runs the same `galley` command
  as `galley-cms`. Neither the kits nor the alias reached npm with this
  release.
- **An assistant connected over MCP can do more**: find a page by its
  address, duplicate an entry, see where a file is used and delete it, list
  and change redirects, read the site's languages, glossary and forms, and
  schedule or cancel a publish. Five Agent Skills for working with Galley
  install with `npx skills add fictiontribe/galley`.
- **The editor's own screens can be shown in another language.** A
  **Language** setting in App settings switches them at once, without a
  reload. On a hosted install each person chooses theirs in Your account, and
  an owner can set a default for everyone else in App settings. Only a few
  parts are translated so far: the Language setting itself, the top bar's own
  buttons, Proof's Discard all dialog, heading, counts and empty states, Site
  settings apart from its connections, assistant use and plugins, and the
  status chips and counts on the Sites screen and in the site switcher. They come in Spanish, French, Brazilian Portuguese,
  Russian, Ukrainian, Japanese and Simplified Chinese, as drafts still to be
  reviewed. Everything else is still in English, including the rest of those
  screens: the publish dialog, Proof's list of changes and Site settings'
  connections. It gets translated in the changes that follow. Until a
  language is fully translated and reviewed, the Language setting marks it
  **(preview)** and the editor never picks it from the browser: it is used
  only when chosen, by the person or by an owner as a hosted install's
  default, so nobody opens a half-translated editor because of their browser.
  Today every language but English is a preview. The HTTP API:
  `GET`/`PATCH /api/settings` and `GET`/`PATCH /api/account` carry `language`
  (one of `en`, `es`, `fr`, `pt-BR`, `ru`, `uk`, `ja`, `zh-Hans`, the testing
  pseudo-locale `en-XA`, or null for none chosen).
- **Russian and Ukrainian are set in type made to sit beside the brand's, and
  Japanese and Chinese in the computer's own.** Cyrillic letters use Golos
  Text next to Figtree and Source Serif 4 next to Newsreader, sized to match,
  while Latin words, numbers and punctuation keep the brand fonts. The new
  fonts come with Galley, and an English screen loads them only where it
  shows Cyrillic, as the Language menu does. Japanese and Simplified Chinese
  use the system's Japanese or Chinese fonts, and in Chrome, Edge and the
  Windows app Japanese lines wrap between phrases rather than inside words.

### Changed

- **Changing a site's Brand needs an editor or an owner.** A contributor can
  still see it. In the HTTP API, the Brand routes that change something
  refuse a contributor.
- **Numbers and dates use your browser's regional format for the app's
  language, else the app's language**, as each area moves to the catalog. An
  English screen in a British browser writes "2 Nov, 14:05", in an American
  one "Nov 2, 2:05 PM"; a Russian screen in a German browser writes "2 нояб.,
  14:05". A 12-hour clock no longer writes a leading zero ("02:05 PM").
- **Site home is three things**: a place to ask for a change, what's waiting
  to be published (with the way to Version history), and a short **Set up**
  list (put the site online; on a new site, bring a WordPress site) that is
  gone once it's done. The list of
  collections, the preview card, the WordPress card and the recent versions
  are gone; the preview can still be stopped from Search (⌘K).
- **A new site without the assistant asks only for a name and a starter.** The
  brief and look steps are skipped, since nothing would read them, and the
  Starter step creates the site as the starter is, with a link to connect
  the assistant.
- **The number of waiting changes has one home: Proof, beside Publish.** The
  top bar no longer has Discard (Proof's Discard all does it), the Proof
  button isn't shown on Proof itself, and the sidebar's count is as quiet as
  a collection's.
- **The status bar says when the site was last published, and what needs a
  look.** It no longer repeats the pending count or "⌘K to jump", shows the
  preview only when it isn't running (with **Details** when it stopped on a
  problem), and shows whether the site is online only once it has a host.
- **Breadcrumbs inside a site no longer start with its name**, which the
  sidebar already shows. They show depth only ("Forms › Become a stockist").
- **Version history marks only the latest version.** The "Published here" and
  "First version" tags and the row's "Put this site online" button are gone.
- **"Preview running" is green everywhere**, the Sites screen included.
- **The sidebar's Settings is called Site settings**, as its page is, and the
  command palette now offers every screen the sidebar does (Search & AI,
  Languages, Online, Redirects and Inbox were missing), by the same names.
- **The Sites screen is plainer with a few sites.** Search, the filters and the
  cards-or-list switch appear from six sites on; a group heading appears once
  there is a group; New group is in the Add sites menu.
- **Online is offered to whoever can use it.** Until the site has a host,
  only an owner sees the Online row and the offer to put the site online; an
  editor gets Online once there is a host to put the site live on, and a
  contributor never does.
- **On a hosted editor with accounts, the avatar menu holds the editor's own pages**: Your
  account, App settings, People and server, Plugins and Sign out. The site's
  sidebar no longer has an Editor group below the fold. The Install page is
  now called **People and server**, with People first; the publishing name
  that repeated your own account's is gone from it.
- **A new site is made on a page of its own**, outside the app's sidebar and
  bars, like first run. Its look step is called "Sound and look", and the
  offer to host the editor while the site is set up is gone (the Online page
  has it).
- **In Forms, "Inbox" beside a form opens its submissions**, with how many are
  unread.
- **On your own computer the Forms list no longer opens with a banner**
  saying the live site can't reach the inbox; each form's Where it goes says
  it. A hosted editor still offers its inbox address for the live site there.
- **The inbox's Capture settings no longer ask for the Turnstile secret**; it
  sits beside the site key in the form builder.
- **Words.** Online's list of what was put online is called History, and two
  account messages say "email".
- **Plugins is one page for the app and each site.** A site's Plugins (in
  its sidebar, the palette, or an old link) opens it showing what is on for
  that site.
- **A shorter site sidebar.** Version history sits under Proof; Forms joins
  the content and carries the inbox's unread count (each form's Inbox opens
  its submissions); Online, Brand, Redirects, Scripts, Plugins and the site's
  own settings (Advanced) are under one **Site settings** row that opens when
  you need them.
- **The sidebar's foot keeps only the light/dark switch.** Themes are chosen
  in App settings › Themes.
- **Site home says when the assistant isn't connected.** Instead of an ask box
  that led to a locked chat, one line links to where the key goes, or says to
  ask an owner.
- **Site settings** shows what people change: addresses, publishing and
  build mode. Everything set once (the preview, media folders, assistant
  instructions, the settings file, how the site was read, connections,
  assistant use and plugins) is in one closed **Advanced** fold. Field keys
  are gone, and so is the Online section, which the Online page already has.
  The save bar says saved settings wait in Proof.
- **Site settings › Advanced › Connections** lists only the keys and author a site has
  of its own, with one **Use a different key for this site…** picker. Keys
  that host the editor itself (Fly.io, Google Cloud) are no longer offered
  for one site.
- Without an assistant key, Scripts, the form builder and Brand say so in
  one line with a link to connect it in App settings, or, for someone who
  can't, who can.
- **Languages** is framed like every other screen. With one language it
  shows that language and one way to add another; **Translate site…**
  appears once there is a second.
- **Search & AI** shows the site checks without tabs until search data is
  connected; connected, the tabs have short names. The checks' counts are
  one line.
- The **AI crawlers** panel asks two questions (may AI assistants find and
  quote the site, may AI companies train on it), shows a split set as mixed,
  and keeps the per-crawler choices in a fold.
- Search data has one name everywhere.
- **Redirects** says in one line where redirects are written for the host
  it found, and saves that host with the first redirect; **Try an address** appears once there is a redirect.
- The **Plugins** page shows which plugins are on for the open site, and
  that site's own plugins sit under its name. **Create with AI** is in the
  **Add plugin** menu, search and filters show only on a long list, and a
  card that needs setup says so once.
- **App settings** shows "Saved" for a moment beside each setting that saves
  by itself. Your name and email save together when you leave them or press
  Enter, once both are filled (or both cleared). Preview limits are folded
  away, and usage says "No assistant use yet." until there is some.
- A theme row shows **Use**, and its menu holds the rest.
- **Brand**'s start screen drops its repeated introduction, eyebrows and
  file-size note.
- **Scripts**: move a script by dragging its handle, or with Alt and an
  arrow key on its row, which says where it went; the up and down buttons
  are gone. Off scripts say
  Off, the lettered tiles are gone, and the consent card shows one preview.
- **Form builder**: Appearance and Spam protection start folded, and Spam
  protection says On or Off. The Turnstile secret key can be set beside the
  site key.
- The Scripts, Import and Search & AI breadcrumbs no longer start with the
  site's name.
- **Search and sharing.** On a page built from sections, the title,
  description, share image and the search switch (now called **Hide from
  search engines**) fold into one card after the sections, named by the
  title. The title never showed on such a page, so the first field in the
  form no longer looks like the page's heading.
- **The preview shows the desktop layout in any pane.** Desktop draws the page
  1280 pixels wide and shrinks it to fit; tablet and phone shrink the same way
  in a narrow pane. The width choice is always in reach, and one **Compare
  with live site** switch, shown once the site has a live address, replaces
  Proposed, Live site and Side by side.
- Below 1200 pixels the editor, Proof and the form builder open with the
  sidebar as its icon rail; its expand button still opens the full sidebar.
- Without an assistant key the assistant starts folded, and opened shows only
  how to connect it.
- **Edited** is marked with the transpose, in the change color, in the form
  as in the top bar and Proof; the caret now means new only.
- A field's name in the file shows beside its label only when it says
  something the label doesn't.
- Section cards show their grip, arrows and menu when pointed at, reached with
  the keyboard or open.
- Long one-line fields wrap so they read whole; Enter still adds no line.
- A collection shows search and sort past 12 entries, and its Edited / New
  filter only while something in it is edited or new. **New** is a secondary
  button there, leaving Publish the one blue button.
- The editor names the home page **Home page**, as Proof does.
- **The Publish dialog asks one question.** One change reads as a line, not a
  checkbox; scheduling sits behind **Schedule…**; Enter in the note publishes;
  and a successful publish closes the dialog with a toast offering **Undo**
  and **Version history**, with focus on Undo. The Undo belongs to the site
  it was published on and goes when another site opens. On a site whose host
  waits to be told, the result stays open with **Put live**.
- In the shrunk desktop preview, Arrange's toolbar, labels and add buttons
  and click to edit's tag and outlines keep their real size.
- Pages and images in Proof and on site home say what changed in words; only
  code files show line counts. Site home names pages the way Proof does.
- Proof's **What changed** drops the wordless mark beside each change, and
  Proof drops its eyebrow and the "1 change" chip in the top bar; on Proof
  the title and the sidebar's count say it.
- **Media** leads with **Upload**, shows a file's details once one is chosen,
  and says where new files are kept without the word "repository"; its
  storage button is **Storage settings**.
- The image picker opens on the field's current image, and choosing that
  same image again changes nothing.
- **One blue button per screen.** Publish is the blue button; a screen's own
  actions (New form, Add a script and the like) are outlined. A dialog's next
  step, the next step of Import, and **Put this site online** on Online stay
  blue.
- **Section titles look the same on every screen**, Settings, Brand, Import,
  Scripts and the form builder included, and titles inside cards and panels
  share one smaller style.
- **Side columns are one width** on site home, Media, Search & AI,
  Redirects, Scripts, a form's After sending and the theme editor.
- The editor's form no longer shows the page's file name; the Source tab
  still has the path.

### Fixed

- **"Needs attention" no longer counts the site you're in, or changes being
  made.** Inside a site, the status bar counts only the other sites, and
  unpublished changes alone don't make a site need attention.
- **Your account › Connect with nothing waiting** shows "Nothing to connect."
  and the way back to your account, instead of a red "Not found."
- **Screen readers find the sign-in, first-run, one-time link and open
  screens' content as the main part of the page**, and notifications as a
  named region.
- **First run on a hosted editor scrolls** in a short window: the site step's
  last fields and its button were out of reach at 768 pixels high. The
  sign-in and open screens scroll too.
- Off scripts no longer fail color contrast.
- The page select on Search & AI has a name for screen readers, and the
  settings file's contents in Site settings can be scrolled by keyboard.
- Plugin group titles render in the intended font.
- Brand says "color".
- A page's share image is an image field with **Choose…** even before any
  page has one.
- Proof and site home show the end of a file's path, never cutting the file
  name.
- Proof no longer promises "Nothing goes live until you publish" on a site
  that isn't online; it says publishing saves a version here.
- The selected change row in Proof meets contrast in dark.
- Spacing on Languages, the Inbox, Search & AI and Brand pointed at sizes
  the app doesn't have; it uses the app's own spacing, and a form's setup
  steps show their plus in green.
- Row actions at rest, a disabled option's label, a skipped test step and an
  ignored brand source are drawn in a lighter ink instead of faded, so they
  keep their contrast.
- Media says a file kept with the site is in the site, not "the
  repository".
- **Screen readers hear an error notification once**, and a notification's
  Undo says what it undoes. Closing a dialog that was opened from nowhere in
  particular puts focus back on the screen. Version history's and the
  Inbox's headings are in order.
- The preview ignores a scale too small to use.
- **Pointing at or selecting something in the preview no longer changes the
  page's own markup**, so a React site (Next.js, say) no longer reports a
  hydration error.

### Security

- **A hosted editor no longer fetches addresses inside its own network** when
  it imports from WordPress, runs Search & AI's checks or compares a page with
  the live site. **If you run a hosted editor, update.**
- **A web page open in your browser can no longer reach the preview Galley
  runs on your computer**, and the preview is shown only inside the editor.
  **If you run Galley on your computer, update.**
- **The desktop app asks before a `galley:` link opens a folder, and no longer
  runs a site's own plugins or adapters** unless it was started with
  `GALLEY_ALLOW_SITE_PLUGINS=1`. **If you use the desktop app, update.**
- **The site kit no longer lets a link's address run script** in forms, the
  consent banner and scripts, and Galley refuses a contributor's or the
  assistant's change that adds one. **If your site uses the site kit,
  update, then run Update the site kit's files from Forms or Scripts in each
  site.**
- **Someone who can't use build mode can no longer discard changes that only
  build mode may make.** **If you run a hosted editor, update.**
- **An uploaded PDF, MP4 or SVG must be the kind of file its name says**, and
  a backup is read the same way when it is checked as when it is restored.
  **If you take uploads or backups from people you don't fully trust,
  update.**

## 0.4.9 — 2026-11-26

**Full built-in adapters for seven more frameworks, putting an earlier version
back live and holding multiple custom domains, idempotent form delivery for
trusted relays, a multi-arch container image published to GitHub Container
Registry, and standalone kit tarballs checked in CI.** Existing Astro sites,
single-domain deploy configurations and unauthenticated browser form posts keep
working as before.

### Added

- **Full built-in adapters beyond Astro.** Docusaurus, Nuxt, Next.js,
  SvelteKit, Eleventy, Hugo and Jekyll now read each framework's own
  configuration statically (never running site code), written against the
  public adapter API and checked by `@galley/adapter-kit`:
  - **Docusaurus** reads `docusaurus.config.{ts,js,mjs,cjs}` (`url`, `baseUrl`,
    `trailingSlash`, `staticDirectories`, classic preset `docs`, `blog` and
    `pages` options including docs-only and blog-only `"/"` modes, and
    standalone multi-instance `@docusaurus/plugin-content-{docs,blog,pages}`
    plugins).
  - **Nuxt** reads `nuxt.config.*` (`srcDir`, `dir.public`,
    `nitro.output.publicDir`, `app.baseURL`, `router.options.strict`,
    `devServer.port`, `site.url`), `@nuxt/content` v2 `content.sources`, and
    `@nuxt/content` v3 `content.config.*` (`defineCollection` page and data
    collections with their Zod schemas). Its `forgetPreviewSaves` clears
    `.data/content/contents.sqlite` (and its `-wal` and `-shm` files) before
    preview restarts so a fresh schema or content change isn't masked by an
    older cache.
  - **Next.js** reads `next.config.{ts,mjs,js,cjs}` (including wrapped configs
    such as `withMDX` and `withContentlayer`: `output`, `distDir`,
    `trailingSlash`, `basePath`, `pageExtensions`), MDX route pages
    (`pages/**/*.{md,mdx}`, `app/**/page.{md,mdx}`), Contentlayer
    (`contentlayer.config.*`) and Velite (`velite.config.*`).
  - **SvelteKit** reads `svelte.config.*` and `vite.config.*` (custom
    `kit.files.routes`, `kit.files.assets`, `kit.paths.base`, `outDir`,
    `server.port`, MDsveX `.svx` extensions and `+page.{md,mdx,svx}` route
    pages).
  - **Eleventy** reads `eleventy.config.*` and `.eleventy.*` (object configs
    and Eleventy 3 fluent `set*Directory` and `setPathPrefix` calls),
    `addPassthroughCopy` media folders, and directory data files
    (`*.11tydata.{json,js,cjs,mjs}` and `<dir>/<name>.json`) for tags and
    permalinks.
  - **Hugo** reads root (`hugo.*`, `config.*`) and split `config/_default/`
    configs (`baseURL`, `contentDir`, `publishDir`, `staticDir`, `dataDir`,
    `archetypeDir`, `uglyURLs`), multilingual `[languages]` with separate
    `contentDir` folders, and `[permalinks]` rules.
  - **Jekyll** reads `_config.yml` and `_config.yaml` (`url`, `baseurl`,
    `source`, `destination`, `collections_dir`, `data_dir`, `layouts_dir`,
    `includes_dir`, `exclude`, and `collections:` with `output` and
    `permalink` rules).
- **Putting an earlier version back live.** The Online screen lists recent
  versions from Cloudflare and Vercel (and any custom deploy target that
  provides `list`), with **Make live** to roll back or promote a previous
  version without rebuilding
  (`POST /api/sites/:siteId/deployments/:deploymentId/promote`, available to
  owners and editors).
- **Multiple custom domains per site.** `deploy.domains` in
  `galley.config.json` holds up to 20 custom domains while keeping
  `deploy.domain` as the primary domain.
  `POST /api/sites/:siteId/deploy/domain/check` and
  `DELETE /api/sites/:siteId/deploy/domain` accept an optional `hostname` so
  additional domains can be checked and detached one by one.
- **Source-based and secret-free deploy targets.** A custom deploy target can
  implement `deployFromSource` to build and deploy directly from a published
  commit or branch on the host rather than uploading a local build, and can
  leave `credentials` empty when the host handles authentication outside stored
  secrets.
- **Idempotent authenticated form delivery.** `POST /f/:siteId` authenticated
  with `X-Capture-Key` accepts `X-Capture-Id` and `X-Captured-At` (strict
  ISO-8601 with timezone, or positive epoch milliseconds, up to 5 minutes ahead
  of clock skew) so a trusted relay can retry delivery without storing
  duplicates or re-sending notifications. Re-delivering a known id answers
  `{ ok: true, id, duplicate: true }`.
- **Container image on GitHub Container Registry.** `.github/workflows/release.yml`
  builds `Dockerfile` for `linux/amd64`, smoke-tests `GET /healthz`, and pushes
  a multi-arch (`linux/amd64`, `linux/arm64`) image to
  `ghcr.io/fictiontribe/galley:<version>` (plus `<major>.<minor>` and `latest`
  for non-prerelease tags).
- **Standalone kit tarball verification.** `pnpm verify:kits`
  (`scripts/verify-kits-pack.mjs`), run in CI, packs and verifies standalone
  tarballs of `@galley/astro`, `@galley/adapter-kit` and `@galley/plugin-kit`
  outside the workspace.

## 0.4.8 — 2026-11-26

**Embedding, fourth part (experimental): an extension can follow what
happens to a site, refuse a discard and hold a file's turn; an edition's
additions can draw in twelve more places of the app and outline sections
of the previewed page in a colour.** For anyone who doesn't build their own
edition, nothing changes: with no extensions and no additions, the editor
works as before.

### Added

- **Embedding, fourth part: following what happens to a site
  (experimental).** `host.hooks` gives an extension four things. Each
  returns a function that stops it, and all of them stop with the
  extension:
  - `onFileWrite(listener)` is told right after a file is written or
    removed on any open site: `{ siteId, path, origin, beforeHash,
    afterHash, removed, actor }`. `origin` is `user`, `agent` or `undo` for
    the editor's own writes, and `external` for changes from outside the
    app (another program, Get latest, catching up), which come with no
    `beforeHash` and with the actor `outside`. A hash is the first 16 hex
    digits of the file's SHA-256. Files that a discard or an undone publish
    puts back are not told one by one. Secrets files (`.env…`) and `.git/`
    are never told, as the site an extension is handed never reads them,
    and while no extension listens, nothing is hashed for it.
  - `onActivity(listener)` is told when a publish, a discard, an undone
    publish (`revert`), Get latest (`pull`), a look at what is new on the
    code host (`check`) or a catch-up starts, and when it ends: `{ siteId,
    kind, phase, actor }`, with the paths and the commit where there are
    some, and `failed: true` when it stopped with an error, or, for a
    publish or an undone publish, when it answered that it failed without
    one: refused, or committed here and not pushed.
  - `beforeDiscard(guard)` is asked before a discard, with the site, the
    paths (every waiting path for "discard all") and the actor. A guard
    that answers with a sentence refuses it: nothing is discarded, and the
    person is shown that sentence (403), as one line of at most 500
    characters with the extension's declared secrets taken out. Guards are
    asked one after another, and the first refusal wins. A guard may answer
    with a promise; one that throws, or doesn't answer within five seconds,
    refuses the discard with a plain sentence, and the log says why.
  - `onAssistantTurn(listener)` is told when an assistant's turn starts
    (`start`), each time one of its tools starts or finishes once the turn
    has changed a file (`write`, with every file changed so far), and when
    the turn ends, however it ended (`end`, with the same): `{ siteId,
    threadId, turnId, phase, actor, paths }`.

  `actor` says who did it: a person (`accountId`, `role`, and `viaPreview`
  for a change asked from the previewed page), the operator's token, the
  engine, or `outside`. Listeners are handed a copy, run as nobody, and
  must answer at once: a file's listeners are called while its write
  waits, a promise is logged and not waited for, and an error is logged.
  None of them can fail a write or an action.
- **Embedding: holding a file's turn (`host.sites.withPathLock`,
  experimental).** `withPathLock(siteId, path, run)` runs `run(site)` while
  it holds the turn that the editor's own edits of that file take (saving
  an entry, making or deleting one, saving or deleting a file), so those
  wait until `run` has finished. Inside `run`, the site's own edits of that
  file go straight through, as does `withPathLock` again on it. The site is
  handed as `host.sites.get` hands it. It is refused inside a GET, once the
  extension has stopped, for a path under `.git/`, a secrets file or a path
  that climbs out of the site, and for a site that isn't open. It doesn't
  keep the file still: a discard, Get latest, an undone publish, an
  assistant's Undo and edits made outside the app don't take that turn.
- **Embedding: twelve more places in the app (experimental).** Beside
  `root`, `topBar` and `listRow`, an addition can now draw:
  - in an open entry's form: `entrySession` (once for the open entry, for
    what keeps going while it is open; it should draw nothing), `entryTop`
    (at the top of the form, under the mode bar), `fieldHeader` (beside a
    field's label), `fieldNotice` (under a field's control), `fieldFrame`
    (around a field's control, handed it as `children`), `sectionHeader`
    (on the head of each section or list item) and `bodyAddon` (above the
    main text);
  - in Proof: `proofRow` (in each changed file's row, beside its button,
    so what it draws may take a click of its own) and `proofDetail` (in the
    head of a change);
  - `publishNotice`, in the Publish dialog above the files, handed the
    paths chosen;
  - `arrangePanel`, in the Arrange panel once the page's sections are
    found;
  - `previewHost`, beside the preview of the page that can be edited.

  Each is handed the site and the entry's or the file's path; a field's
  places are handed its path and its definition too. `listRow` is now also
  drawn in the list of changes on a site's home. A `fieldFrame` that waits
  shows the control without it; one that fails leaves the control as it
  was. `entrySession`, `entryTop` and `bodyAddon` are handed the form's
  store, which can now tell its edits as they are made, an immediate one
  (a switch, a picker) included, and a newer copy once it is in place
  (`store.actions.onEvent`), put edits it didn't send onto its saved copy
  while keeping what the person is still typing (`applyRemote`), send its
  edits and read the entry back another way (`setTransport`, and
  `setTransport(null)` to put its own back), and stop taking newer copies
  of the entry (`setSuppressReceive`). `bodyAddon` is
  also handed the main text's CodeMirror view, and can add CodeMirror
  extensions, make the text read-only (its formatting buttons too), or
  take its text over, so that the form neither saves what is typed there
  nor replaces it. `@galley/web/additions` also exports `useServerEvent`,
  `useConnection`, `useChanges`, `useSite`, `notify`, `pathKey`, and the
  types `FormStore`, `FormStoreEvent` and `BodyAdditionProps`.
- **Embedding: outlines on the previewed page (experimental).** A
  `previewHost` addition can outline sections of the page in the preview
  with `postMarks([{ field, index, color }])`: a 2-pixel line in that
  colour around each section named, drawn over the page, which never takes
  a click and holds no text. A colour is `#rgb` or `#rrggbb` and nothing
  else, an index a whole number from 0, a field at most 200 characters. A
  message with more than 32 marks, or with one mark that isn't so, is
  ignored whole. The outlines follow scrolling and resizing; an empty list
  takes them away, and nothing is drawn while the page's sections can't be
  matched to the entry's. The page beside it that shows the site as it is
  online ignores them. The preview's overlay script grows by about 1.2 KB.
- **The embedding guide covers all of it:** the hooks, `withPathLock`, the
  fifteen places, the form's store and its main text, and the outlines
  ("Embedding the editor").

## 0.4.7 — 2026-11-26

**The preview says in plain words why it failed, `galley doctor` checks
more and has a `--cloud` mode, the app opens in the right light or dark,
and new settings send AI requests through a proxy.** On your own computer or
your own server the AI part changes nothing unless you set the new
variables. `galley doctor` does report more for everyone, and it now exits
with 1 for an invalid `galley.config.json` or a broken local dependency.

### Added

- **The preview explains common failures in plain words.** These messages
  replace "The log below says why" when installing, when starting, when the
  time to start runs out, and when a running preview stops:
  - a package whose entry files are missing (for example a local `file:`
    dependency whose `dist/` is ignored by git or not built);
  - a lockfile that is out of date with `package.json`;
  - the package registry refusing a package (401, 403), not finding it
    (404), or not answering (`ENOTFOUND`, `EAI_AGAIN`);
  - running out of memory, which includes a dev server ended by `SIGKILL`
    or exit code 137;
  - a port already in use;
  - content that doesn't match an Astro content collection schema;
  - a missing environment variable;
  - a missing package or file;
  - an error in `astro.config.*` or `vite.config.*`.

  Any other failure keeps the message from before. The last 20 lines of the
  log stay in the details.
- **`galley doctor --cloud` checks a site before it is put online from a
  fresh clone.** It runs every `galley doctor` check (below), with two
  differences. A file over 25 MiB in `public/`, `dist/` or the site's build
  folder is a failure instead of a warning; that is Cloudflare's per-file
  limit, and the five largest files are named. A site with no lockfile gets
  a warning. When no file is over the limit, it says so.
- **Settings that send image and video requests to another address**, as
  `GALLEY_ANTHROPIC_BASE_URL` already does for the assistant:
  - `GALLEY_OPENAI_BASE_URL` (default `https://api.openai.com/v1`);
  - `GALLEY_GOOGLE_BASE_URL` (default
    `https://generativelanguage.googleapis.com`; `/v1beta/interactions` is
    added unless the address already ends with it);
  - `GALLEY_OPENROUTER_BASE_URL` (default `https://openrouter.ai/api/v1`),
    for the OpenRouter plugin's images, videos and model lists.

  When one is set, every request to that service goes to that address,
  including the service's API key. A trailing `/` is dropped. The address is
  read on each request, and OpenRouter's model lists are fetched again when
  its address changes. When none is set, requests go where they always did.
- **A managed AI mode, `GALLEY_AI_MANAGED=1`**, for an install whose AI
  services are supplied and counted by whoever runs it. It is off by
  default, and while it is off nothing changes. When it is on, signed-in
  people see:
  - no API key forms for the assistant, the image services or the OpenRouter
    plugin, in App settings, Site settings › Connections and Plugins. The
    keys must still reach the server, for example through its environment;
  - prices, usage, estimates and costs in credits instead of US dollars;
  - an **AI credits** section at the top of App settings.

  `GALLEY_AI_CREDIT_MILLICENTS` sets what one credit is worth, in thousandths
  of a cent. It must be a positive whole number; anything else, or no value,
  gives 250. Amounts round up, and any cost of more than zero is at least 1
  credit. `GALLEY_AI_MANAGE_URL` adds a link from that section, and from
  wherever AI is unavailable; it, like `GALLEY_AI_CREDITS_URL` below, is
  taken only as an `https://` address, or plain `http://` to `127.0.0.1`,
  `localhost` or `[::1]`, with no name or password in it, and anything else
  counts as not set. With managed mode on, `GALLEY_AI_OFF=1` shows
  AI as switched off: chat, the Search and AI writer, and image and video
  services other than the placeholders can't be started from the app. This
  only changes the app. The server doesn't refuse AI requests itself; a
  proxy in front of the services has to. These flags take `1` or `true`.
  `GET /api/meta` gives signed-in callers an `ai` field while managed mode
  is on.
- **`GET /api/ai/credits`** (any signed-in person) returns three things:
  - whether managed mode is on and whether AI is off;
  - what a credit is worth;
  - a balance read from `GALLEY_AI_CREDITS_URL`.

  To get the balance, the server sends a `GET` to that address with the
  install's shared assistant key as `Authorization: Bearer` and waits up to
  5 seconds; a redirect is refused rather than followed with the key. It does this only when managed mode is on, AI isn't off, and
  both the address and the key are set. Otherwise, or when the address fails
  or answers in another shape, `balance` is `null` and the section shows no
  figures. The section shows credits left, used, included and added, about
  how many typical changes are left, when the balance renews, and a limit
  for this site. A note appears once 80% are used, and another when AI is
  paused.

### Changed

- **When a proxy refuses an AI request for one of its own reasons, the app
  shows the proxy's message.** This covers the assistant, OpenAI and Google
  images, and OpenRouter's images and videos. An error that carries
  `galley_ai_allowance_used`, `galley_ai_paused_unpaid` or
  `galley_ai_switched_off` shows the message that came with it, with
  anything shaped like a key removed, instead of Galley's own message.
- **`galley doctor` checks more, with or without `--cloud`:**
  - `galley.config.json` is validated the way the editor reads it. A file
    with problems is now a failure (exit 1) naming them. Before, it showed as
    found, with a note that it was ignored.
  - Each local dependency (`file:` or `link:` in `dependencies`,
    `devDependencies` or `optionalDependencies`) is followed. It fails (exit
    1) if its target doesn't exist, or its `package.json` is missing. It also
    fails if an entry file named in `main`, `module` or `exports` is
    missing, ignored by git, or (once the repository tracks files) not
    committed.
  - A file over 25 MiB in `public/`, `dist/` or the build folder is a
    warning.
  - Lockfiles from more than one package manager are a warning, as is a
    lockfile that doesn't match `packageManager` in `package.json`, or a
    lockfile whose package manager isn't installed. To find out, `doctor`
    looks for the manager on `PATH` (with `PATHEXT` on Windows) without
    running it, so nothing of the site's runs (a Yarn `yarnPath`, say).
- **On a hosted editor, once someone has chosen their own light or dark,
  returning to the window no longer reads the editor's settings again.**

### Fixed

- **The Search & AI screen keeps working when managed AI is switched off or
  on while it is open.** It broke ("calling Hooks conditionally") until it
  was opened again.
- **Managed AI's messages say what is true.** A setting switched off by
  whoever runs the editor says "Switched off for this site", not "in site
  settings", which has no such switch. The assistant panel tells "AI is
  switched off for this site" from "The assistant isn't connected for this
  site yet" (AI on, no assistant key set).
- **The app opens in the right light or dark from the first paint.**
  `/theme.js` now carries the install's appearance setting (`theme` in
  `self.galleyStart`, next to `keeper` and `look`), read on every request.
  - On your own computer and in the desktop app, this setting wins over the
    copy saved in this browser. A new browser, or a change made in another
    one, no longer shows the wrong appearance first.
  - On a hosted editor, someone who hasn't chosen their own starts from it.

  The page's `color-scheme` is set at the same time, so the browser's
  scrollbars and form controls match from the start.
- **The theme no longer flips to the default while the app loads.** The
  theme painted before the app starts stays until the editor's details have
  loaded. If the chosen theme is one saved on the server rather than built
  in, it stays until the saved themes have loaded too. Before this, the app
  could remove the painted theme while loading, along with this browser's
  saved copy of a theme the person had chosen.

## 0.4.6 — 2026-11-26

**Connecting your own account to the identity provider in the app, and
People showing how everyone signs in**, for a hosted editor with its own
identity provider, with the guide to running one covering it step by step.
**A security fix:** with a provider set up, an account linked to it now
never signs in with a password. Update if you ever took the provider away
and set it up again: the first start of 0.4.6 with the provider set up takes
off any password such an account was given meanwhile, and ends its
sessions.

### Added

- **Connecting your own account to the identity provider in the app**
  (Your account → Sign in with …), with passwords on: your current password
  (held to the same limits as a password change), a fresh sign-in at the
  provider (`prompt=login`, `max_age=0`, and its `auth_time` checked), then a
  page showing whom it signed in (an e-mail only when the provider confirmed
  it) to Connect or Cancel. Nothing is bound before Connect, which needs this
  browser still signed in as you; it takes the role the provider gives (the
  last owner stays an owner, and the page says so), drops your password and
  open links, signs you out everywhere and starts a session through the
  provider. The provider's refusals apply as at a sign-in, and a back-channel
  logout for that subject before Connect stops it. A subject with an
  account of its own, or removed, is refused: two accounts are never merged.
  Each link is logged naming the subject, and where this server e-mails, the
  account's address is told. From the link `serve --reset-password` makes, an
  account connected to the wrong person can take the provider off and choose
  a password, and that subject is remembered as removed (when the list of
  removed accounts is full, it says to let some back first).
- **People shows how each person signs in, and offers only what can be
  done.** Someone who signs in through the identity provider shows their
  subject, and has no role picker, new-password link or e-mail change (their
  role and e-mail come from the provider); they are removed by switching them
  off, then deleted. With passwords off there are no invitations. A
  **Removed** list shows who was removed, when and by whom, with **Let them
  back** (`DELETE /api/people/tombstones/:id`).
- **The address an account had is told when its e-mail changes**, where this
  server e-mails: an owner changing their own, or anyone's from People. The
  message says the address it signs in with was changed and that links to
  choose a new password now go to the new one; it holds no link and doesn't
  name the new address.

### Changed

- **`galley accounts link --replace` remembers the subject it replaces as
  removed**, as taking the provider off from a recovery session does: it
  can't sign in again (as a new account) or be linked until
  `galley accounts unremove` or **Let them back** takes it off the list.
  When the list of removed accounts is full, nothing changes and the command
  says to let some back first.
- **`galley accounts link` refuses a `GALLEY_OIDC_ISSUER` that isn't, byte
  for byte, the issuer the install's accounts and removed accounts already
  hold**, as a server's start does, and points to `galley accounts rekey`.
  Nothing is linked.
- **The docs cover signing in through your own identity provider**: the
  guide to running a hosted install has it step by step (setting it up,
  passwords beside it or off, moving an install that had passwords, a wrong
  link put right, taking someone's access away, back-channel logout, taking
  the provider away), and the security pages, `SECURITY.md`,
  `galley serve --help` and its start-up line say people may sign in through
  one.

### Security

- **With an identity provider set up, an account that signs in through it
  never signs in with a password**, not even one it was given while no
  provider was set up, so removing someone at the provider takes their way
  in away. Such a password is taken off at the next start with the provider,
  with that account's open new-password links and sessions (a notice says
  how many).

## 0.4.5 — 2026-11-26

**Signing in through your own identity provider**, for a hosted editor: an
OpenID Connect provider beside the passwords or in their place, back-channel
logout, and `galley accounts` to link the accounts you have. Not in this
release yet: linking an account from People, and People showing owners an
account's identity at the provider or the accounts that were removed; on
the server, `galley accounts removed` and `unremove` do that part.

### Added

- **Signing in through your own identity provider (OpenID Connect)**, on a
  hosted install, beside the passwords. Set `GALLEY_OIDC_ISSUER` and
  `GALLEY_OIDC_CLIENT_ID` in the server's environment (never in the
  starting-values file), with `GALLEY_PUBLIC_URL` on `https://`. The sign-in
  screen gets a "Sign in with …" button. It uses the authorization code flow
  with PKCE, checks every ID token in full (one algorithm, the issuer, this
  editor as its only audience, its age, its nonce), finds each person by the
  provider's issuer and subject (never by e-mail), and starts a session of
  `GALLEY_OIDC_SESSION_HOURS` (12 by default). The provider sets the role at
  every sign-in, from `GALLEY_OIDC_ROLE_CLAIM`, or `GALLEY_OIDC_DEFAULT_ROLE`
  — except that the last owner who can sign in stays an owner — and an owner
  can't change it in People (refused). `GALLEY_OIDC_OWNER` names the first
  owner by subject; with the site and the author given too, first run
  finishes by itself (`GALLEY_OWNER_NAME` and `GALLEY_OWNER_EMAIL` are then
  ignored). Someone who signs in through the provider gets no password
  ("forgot my password" and new-password links don't apply to them, and Your
  account doesn't offer to change a password or e-mail), so once they are
  removed at the provider they can't sign in here again; sessions they
  already have end when they run out, or at once through a back-channel
  logout (below) or by switching them off here. Deleting such an account
  puts its identity on a list of removed accounts, so it can't sign in or be
  linked again until `galley accounts unremove` (below) takes it off. A
  server started with another `GALLEY_OIDC_ISSUER` than its accounts
  were made with refuses to start until `galley accounts rekey` (below)
  moves them. The variables are in the environment reference.
- **Passwords can be turned off** with `GALLEY_OIDC_ONLY=1` beside an
  identity provider: the sign-in screen has the provider's button alone;
  signing in with a password, invitations, "forgot my password", an owner's
  new-password links and choosing a password at first run are refused, and
  open links stop working. Sessions not started through the provider (or by
  a `galley serve --reset-password` link) are refused when read, and once passwords have been off, those from before stay
  refused even if they are turned back on. `GALLEY_PASSWORD` is ignored with
  a notice (and refused while the install has no owner: name it with
  `GALLEY_OIDC_OWNER`).
- **`galley serve --reset-password` lets back in an owner who signs in
  through the provider, or any owner while passwords are off**: its link signs
  them in once, without a password, with a session as long as the provider's,
  and sets none. `--account <id>` and `--subject <subject>` name the owner
  when there are several; with none named, they are listed on the console.
- **`galley accounts`** (list, link, rekey), run on the server with the
  server stopped: `link` binds existing accounts to their subjects at the
  identity provider (`GALLEY_OIDC_ISSUER`), one pair or a file of them, and
  each loses its password and open links and is signed out everywhere;
  `--replace` puts a wrong link right; a subject another account has, or one
  that was removed, is refused. `rekey` moves every account and removed
  account to a new issuer in one write, or none if one would clash.
  `removed` lists the removed accounts that signed in through the provider
  (subject, when, by whom), and `unremove <subject>` takes one off the list,
  so that identity may sign in again or be linked. Link, rekey and unremove
  refuse while a server holds the data folder. An account id or subject that
  starts with `-` goes after `--`; new account ids never start with one.
- **Back-channel logout** from the identity provider
  (`POST /api/auth/oidc/backchannel-logout`, OpenID Connect Back-Channel
  Logout 1.0): a logout token for a subject ends every one of their sessions,
  open streams included, holds across a restart, and refuses a sign-in begun
  before it, also for someone with no account here yet. The token is checked
  as an ID token is (the same keys and algorithm, this editor alone) and as a
  logout token (the event, `iat`, `jti`, no `nonce`, no older than 30 days, a
  subject). The route reads no cookie and needs no Origin, by its exact path;
  its body is capped at 16 KB; it shares no limit with signing in. It
  answers `200` once the logout is written; `503` means send it again (it
  couldn't be checked or written just then, or a backup is being put back);
  `400` means the token will never be taken. RSA keys under 2,048 bits are
  never used. While the provider's keys address fails, keys read in the last
  hour still check logouts; one signed with a key just rotated in is answered
  `503` until the keys are read again, within a minute.
- **The server's access token can sign one person out**
  (`POST /api/people/:accountId/sign-out`), logged as the token. It could
  already sign everyone out; the rest of People still needs a person signed
  in in a browser. Where an identity provider is set up (above), it may
  also switch someone off, delete an account already switched off, list the
  people without names or e-mails, and look one up by subject
  (`GET /api/people/by-identity`). None of them ever switches someone on,
  changes a role or an e-mail, or makes a link.

### Changed

- **The preview no longer passes the editor's known-browser cookie on to the
  site's dev server**, and the preview's entry tickets take one spelling of
  their signature only.

## 0.4.4 — 2026-11-26

**Security.** If you run a hosted editor, or extensions or plugins you
didn't write, update: a request is now read by the name in its Host header
alone however its request line is written, and an extension or a plugin is
handed only what it is meant to use.

### Added

- **Sarking (`sarking`, `starters/astro-blog`), a blog starter for long-form
  writing with evidence.** Posts are plain Markdown, never MDX — so on a
  hosted install contributors can edit them — with twelve fenced-block YAML
  embeds (`chart`, `compare`, `stats`, `verdict`, `proscons`, `timeline`,
  `steps`, `faq`, `gallery`, `pullquote`, `video`, `takeaways`) validated
  against schemas in `content.config.ts` and rendered on the server without
  JavaScript. Eighteen section types, four templates, three looks (Ledger,
  Fieldbook, Almanac, each light and dark), authors, series, topics, archive,
  search, full-text RSS and JSON feeds, and a Markdown copy of every page via
  the site kit. Travels as a downloaded starter (`"download": true`), fetched
  and hash-checked each time a site is made from it.
- **A starter can travel apart from `galley-cms`, downloaded whenever a site
  is made from it.** A starter whose `starter.json` says `"download": true`
  is published as `starters-<id>.tgz` on its version's starters release; the
  package keeps what shows it in the wizard and `galley starters`, with the
  archive's size and SHA-256. Making a site from it (the wizard, `galley
  new`, a hosted editor's first run, the desktop app) downloads the archive
  each time — nothing is kept between uses, so it needs the computer to be
  online, and the `tar` program to unpack it — refuses one that isn't exactly
  what was recorded, and says plainly when it can't be downloaded. The four
  starters that shipped before stay inside the package and work offline as
  before. `GALLEY_STARTER_DOWNLOADS` points the download at a mirror.

### Security

- **What an extension or a plugin is handed is narrowed to what it is meant
  to use.** A checkpoint or a preview controller taken from a site is now its
  public members only, and what they answer is a copy; a plugin's site no
  longer has members the engine keeps for itself, and can't be changed
  through. Before, an extension or a plugin could reach past the limits it
  was given (its read-only scope, the mode, the site being closed). **If you
  run extensions or plugins you didn't write, update.**
- **A request is read by the name in its Host header alone, however its
  request line is written.** 0.4.3 left some request lines that the preview
  could still read another way; they are now refused (400) before the preview
  or the app sees them. **If you run a hosted editor, update.**

### Changed

- **The Plugins screen is laid out anew.** Each installed plugin is a card
  with its status, a switch, what it adds and one action (Configure, Set up
  or Details), and its settings, problems and details open in a panel of
  their own. **Create with AI** starts a plugin from an idea, in the
  assistant's build mode or as a prompt to copy for another coding agent.
  A **Directory** tab lists the plugins that ship with the app, the example
  plugin in Galley's repository, and ideas the assistant can build. It
  offers to install a package only from a list of plugins Galley publishes
  on npm, which is empty for now, so the plugins listed there say "Built in"
  or link to their source rather than offering an npm name. Adding a plugin
  by hand is a command shown in its own window, as before.
- **A session's end is signed into its cookie.** On a hosted install, a
  sign-in cookie made from this version on carries when the session ends and how it was started,
  under its signature, and every place that reads a session (a request, the
  event stream, the preview, an extension asking whether a sign-in counts)
  ends it at that moment; a sign-out is remembered until then. A password
  sign-in still lasts 30 days, and cookies from before stay good until their
  30 days are up. Changing your password keeps this browser signed in until
  the same time as before, rather than for 30 days more. The preview's
  viewer cookies from before are refused once: the preview asks the editor
  for a new one, which it gets by itself.
- **The install's data layout goes from 2 to 3** at the first start of this
  version, to make room for accounts that sign in through an identity
  provider, which a later version adds. Nothing changes for anyone: every
  account keeps its password, and open invitations and links keep working.
  As with every upgrade of the layout, an older version refuses the folder
  afterwards; the state file from before is kept as
  `install.json.schema-2.bak`, and the copy from the upgrade before
  (`install.json.schema-1.bak`, from the upgrade to accounts, holding the old
  shared password's hash) is removed, as the guide to running an install
  always said.
- **A site with an assistant's Undo still offered stays open.** The editor
  closes a site nobody has used for an hour, and Undo's memory went with it:
  Undo of an assistant's reply an hour later said it couldn't be done any
  more. A site isn't closed for lack of use now while a reply's Undo is still
  offered. There is no time limit: a reply that changed something offers its
  Undo until it is undone, its conversation is deleted, or it is pushed out by
  20 newer replies in that conversation. So a site the assistant has changed
  usually stays open, with its file watcher, until the app stops. Measured on
  the Astro starter (24 entries; a larger site costs more), each site kept
  open beyond the first costs about 1.3 MB of memory, plus what its Undo
  keeps, about 15 KB for a typical reply; a site's Undo keeps at most 32 MB of
  earlier copies of files in memory, and further copies go to temporary
  files. A batch of search fixes, whose Undo is offered for a few seconds,
  doesn't keep a site open, and it now lets go of what it kept once undone
  or pushed out. A checkpoint an extension or a plugin opens and never lets
  go of (`release()`) is let go about an hour after its `close()`; one never
  closed is kept until its site closes.
- **A site that has been closed refuses whoever kept it.** A site closes after
  an hour without use (as above), when it is removed, when a backup is put
  back, and when the app stops. Something that kept it from before (an
  extension or a plugin that held on to it, a preview controller, a save
  still on its way) used to go on reading stale copies and writing the
  site's folder behind the site opened since, where two edits of one file
  could each answer "saved" while one was lost. It now gets *This site has
  been closed, so it can't be used from here any more. Open it again to go
  on.* (403) for anything it asks after the close: a file save still on its
  way and git work still waiting its turn are refused the same way, a preview
  taken from it doesn't start again, and an Undo asked of a checkpoint taken
  from it says the site was closed. Work already running when the site
  closes (a discard, a publish) runs to its end unless it has to wait its
  turn again, and the site isn't opened again until it has. For an
  extension: ask `host.sites.get(siteId)` each time you need a site.

### Fixed

- **A save the previewed page asked for, when refused, no longer tells an
  owner or an editor to ask an owner or an editor.** Someone at build-mode
  level is told only what they can do: make the change in the form. An
  account below that level is still told who can help.
- **A backup can be restored when the site's files share a file with the
  install's own.** A file with names in two of the data folder's top-level
  folders is now carried under the names in one of them only, never the
  site's when another holds it, so the site's own name for such a file isn't
  in the restored site; before, the restore refused such a backup.

## 0.4.3 — 2026-11-25

**Security.** 0.4.3 is for anyone who runs a hosted editor, above all one
with contributors or a reverse proxy on the same machine. Below build-mode
level the editor no longer changes content that the site's framework runs as
code — through the form, the previewed page or the assistant. A proxy on the
same machine can reach the editor over a Unix socket, the only place
forwarded headers are then believed. Smaller fixes keep the preview, Search,
backups and stopping a preview to what is the site's own. If you run a hosted
editor, update. None of this makes the roles a wall: the preview still runs
the site's own code for whoever may change that code.

### Added

- **Embedding, third part: places in the app (experimental).** A program
  that builds its own edition of the editor can draw in three places of the
  app: once inside the signed-in app (`root`), at the right of the top bar
  (`topBar`), and after the title in each row of a collection's list
  (`listRow`). Additions are given to the root component when the program
  is built, `<App additions={[…]} />`, and nowhere else; with none, every
  place renders nothing and the app is as it ships. `@galley/web/additions`
  gives an addition a client for its extension's own routes, its events by
  name, the value its window's stream carries, the open site, the signed-in
  person's name and role, and two components for showing other people's
  words safely. An addition that fails while it draws shows nothing in that
  place and the rest of the screen stays, and one that waits shows nothing
  there while it waits. It is not a sandbox: an addition is part of the one bundle. The web package now has
  entry points (`./app`, `./additions`, `./ui`, `./styles`) and a small Vite
  preset (`./vite`): the two aliases its source is written with, one copy of
  React and the router, and the app's public folder and build target. An
  edition starts its page from the app's own `index.html`.
- **The server can listen on a Unix socket for the proxy in front
  (`GALLEY_SOCKET`, `galley serve --socket`).** With a reverse proxy on the
  same machine, `GALLEY_TRUST_PROXY=1` believes the `X-Forwarded-For` and
  `X-Forwarded-Proto` of every connection that reaches the port — the proxy's,
  or anything else that can reach it (another user's program on that machine,
  another container, a neighbour on the network), which can then claim any
  client address and slip past the per-address sign-in limits. With
  `GALLEY_SOCKET` set, a hosted editor also listens on that socket, made for
  its own user alone, or for its group too with `GALLEY_SOCKET_MODE=0660`
  (as the image sets, for a proxy in another container); the proxy connects
  to it, and forwarded headers are believed for requests on the socket
  alone, never for those on the port. That keeps out other users (with
  `0660`, all but the group's members), other containers and the network. It doesn't
  keep out code that runs as the server's own user — which, until the editor
  runs the site's code as a user of its own, includes the site's preview and
  build. The same app answers on both, `/healthz`, `/readyz` and the preview's
  WebSocket upgrades included. It is for a hosted editor (`galley serve`)
  and not on Windows; a local editor ignores the setting and says so. The
  server refuses a socket in a folder other users could change. Existing
  installs are unchanged: without a socket, `GALLEY_TRUST_PROXY` works as it
  did.

### Changed

- **One part of the app that fails on a live update no longer costs the
  others theirs.** The app has one live connection to the server, and each
  screen listens on it. When one listener failed on an update, the listeners
  after it never heard that update, so another screen could stay stale until
  it was reloaded. The same held for what each screen does when the
  connection comes back after a drop. Each listener now runs on its own, and
  a failure is reported as an uncaught error, once for each listener, and
  not again while it keeps failing the same way.

### Fixed

- **Changing content a framework runs needs build mode.** The preview and the
  build run the site's own code for everyone, and on many sites some content
  is part of that code: MDX, the template languages of frameworks like
  Docusaurus, Eleventy and Jekyll, and on Astro the layout and the images a
  Markdown page names. On a hosted install an account below build-mode level
  could change such content, and so run code on the editor's server through
  the preview. Below that level content mode is now a short list. Such an
  account may edit and add Markdown on an Astro site, on a Markdown site where
  the editor sees no build tool, and in a collection the owner marks `plain`;
  add pictures, PDFs and MP4 videos in the media folder (on Astro, also
  beside a collection's entries); edit a data file in a collection (on Astro, JSON
  only; never a build tool's or a host's settings file, or one in a
  framework's template folder); and edit the redirects. On Astro it may not
  add or change a page's layout, or add an image that isn't a picture, PDF or
  MP4 video in the site. It may not change MDX, other frameworks' content, the
  site's settings or source, or the files assistants read as their
  instructions (STYLE.md, the brand folder, AGENTS.md and the like). It may
  not turn a script on, or change what one that is on runs; it may turn one
  off, remove it, or change where it loads and how consent is asked. It may
  delete only what it may write. On a hosted install the same list holds,
  whoever is signed in, for a save the previewed page asks for (click to
  edit, Arrange), and for the assistant outside build mode: a content
  conversation, a writing batch, and an AI client over MCP in content mode,
  the operator's own token included. A plugin's writes count as the
  assistant's, whatever the plugin says. **If you run a hosted editor with
  contributors, update.** This does not wall the roles off: the preview runs
  the site's own code for every role, content can still make it run code that
  is already in the site, and HTML written into Markdown runs in the browser
  of whoever views the page.

  What changes for ordinary use on a hosted install, whoever is signed in:
  click to edit and Arrange, and the assistant outside build mode (a content
  conversation, the writing batch, an MCP client in content mode), now change
  only what an account below build-mode level could. They can't change MDX; on
  Astro, anything but Markdown, JSON and media, a page's layout (a new page
  from a template that sets one included), an image that isn't a picture, PDF
  or MP4 video in the site, or a page whose settings at the top aren't one
  plain block; on other frameworks, their Markdown and templates; on a site
  the editor doesn't recognise, its Markdown once its folder shows a build
  tool (a package.json with scripts or dependencies, a generator's or host's
  settings, a CI workflow) or its settings give a dev or build command; or,
  anywhere, a page named like an assistant's instructions (agents.md,
  claude.md, gemini.md and the like). For now the writing batch is stricter
  still: on a site the editor doesn't recognise, it leaves the Markdown pages
  alone. An owner or editor can still make these changes in the form or over
  the HTTP API, and the assistant and MCP clients can in build mode; where
  build mode is off, only the form and the HTTP API can. An
  owner can declare a collection `plain` in `galley.config.json` when the site
  runs no code in its Markdown; its Markdown can then be changed these ways
  again (MDX never can). That is the owner's word: if the site does run code
  there, anyone who can edit the collection can run code.

  Turning a script on, or changing what one that is on runs (its settings,
  such as an ID or custom code, or whether it runs in the preview), now asks
  what a form's custom code asks, for everyone and locally too: the site must
  allow build mode (where it doesn't, nobody can, owners included, until an
  owner turns on “Allow build mode” in Site settings › Assistant), and the
  assistant and MCP clients need build mode for it, as does a write of the
  whole file over the HTTP API (`PUT …/file` with `"mode": "build"`); an edit
  through the form, as on the Scripts screen, counts as build mode for someone
  at build-mode level. Turning a script off, removing it, and changing where
  it loads and how consent is asked stay as they were. Where the person may
  use build mode, a request typed in the Scripts screen's Ask line opens in
  build mode, ready to send. For someone who may not turn a script on, the
  Scripts screen hides Add a script and the switch that turns one on, and
  says why a change was refused; undoing the removal of a script that was on
  brings it back turned off. The docs for `ai.allowBuild` now say that it
  holds for everyone, as it already did.

- **Undo no longer says it undid something when it could not.** The editor
  closes a site that nobody has used for an hour (one whose preview isn't
  running), and what Undo keeps for the assistant's replies and for a batch
  of search fixes is let go with it. Undo after that put nothing back, yet
  answered as if it had: the chat said "Undone. Everything this reply
  changed is back to how it was." and marked the reply, with the pages
  still changed. Undo now says that it can't be undone from here any more
  and why, the reply stays as it was, and the changes are still in Proof to
  discard. Most likely on your own computer, after an hour away from the
  window; a hosted editor keeps its site open while it keeps up with the
  repository.
- **The preview checks that what answers on its port is the site's own dev
  server.** When a preview starts, Galley chooses a free port for the site's
  dev server. If another program got that port in the moment before the dev
  server asked for it, the preview could come up showing that program's
  pages as the site's — on a hosted editor too, where the preview is passed
  on to the people signed in — or it stopped with "The preview stopped
  before it was ready". Now, before a page that answers on the port is used,
  Galley checks that every program listening on that port, on whichever
  address, is the dev server it started (by process, or by running in the
  site's folder). If something else has it, the dev server is started again
  on another port, up to twice; if the dev server moved to a port of its own
  and said so, it is followed there; if it stopped for a reason of its own,
  it isn't started again.
  When another program holds the port and the dev server neither stops nor
  moves, the preview gives up with a sentence that says what to do. A
  listener this computer can see but can't attribute (another user's, on a
  shared server) is not taken for the dev server's. Where the computer can't
  say which program has a port at all — Windows, or a Mac without `lsof` —
  the answer is taken as before, and the log says so; Linux needs
  neither tool. A dev command that runs its server where it can't be seen as
  the site's own, such as in a container, needs `dev.trustPort` in the
  site's settings, which an owner sets to take the port on trust. The
  preview still runs the site's own code: this keeps one site's preview from
  showing another program's pages, it is not a wall around what a site's own
  code may do.
- **Search and the assistant read built pages only from inside the build
  output.** When a site has been built, Search and the assistant read its
  built pages to check links and to find where a text lives, and could read
  files outside the build output while doing so — a secrets file (`.env…`)
  or one of the version history's own among them. Now each built page is
  resolved before it is read, and one that leaves the build output, is a
  secrets file, or sits in the repository's `.git` reaches nothing — the same
  rule the editor's other reads already follow. The list of built pages
  leaves those out too. The content index and a collection's listing check each
  file the same way as it is read, not only when it is listed.
- **A dev server that moves itself to the background is checked on its port
  like any other.** Some dev commands start their server and then exit,
  leaving it running in the background; Galley took whatever answered on the
  port that server announced, so another program's pages could be shown as
  the site's. Now the announced port is checked the same way as a foreground
  server — that what
  listens there is the server Galley started (by the process it named, or by
  its running in the site's folder) — and a port another program shares is
  not shown. A background server isn't started again, so the preview reports
  that it didn't start in time rather than showing the wrong pages.
- **A preview keeps checking, while it is used, that its port is still its own
  dev server's.** The checks above happen while a preview starts. A dev server
  can also let go of its address after the preview is ready — on a restart, say
  — and another program can take it, with the dev server's own process still
  running, so nothing noticed. Now, before serving a request, the preview
  re-confirms (at most once every fifteen seconds of use, never while idle)
  that the port is still its dev server's; if another program has taken it, the
  preview is stopped with a plain message rather than showing that program's
  pages. A check that can't tell keeps the preview as it is, and only after
  several in a row that can't does it stop. A port an owner set `dev.trustPort`
  for is not re-checked, as it isn't checked to begin with, and neither is
  one taken without a check (on Windows, say).
- **The default author is the computer's git identity, not a repository's.**
  When no author is set, the app falls back to the name and email in this
  computer's git settings. It read them from whatever folder the editor was
  started in, so starting it inside a repository with an identity of its own
  gave every site that repository's author. It now reads them from the
  editor's own folder, the same way as every other git call it makes.
- **A backup and a restore keep links inside their own folder.** A backup
  could carry, and a restore put back, a link from the site's files to the
  install's own files beside them. Now a link has to stay in the folder it is
  in (the site's files, the state, and so on): a backup leaves out a
  symbolic link that doesn't, and a restore refuses an archive with any link,
  hard links too, that doesn't.
- **Stopping a preview signals only what the editor itself started.**
  Stopping a preview could signal a process the editor hadn't started, on a
  site whose dev command moves its server to the background. Now the editor
  stops only the process group it started the command in: a background
  server that stayed in it is stopped with the preview; one that moved to a
  group of its own is left running, and the preview says so (stop it the way
  its dev tool says). On Windows such a server is now always left running,
  and the preview says so too.
- **A request is taken to have come over HTTPS only when it did, and to the
  name in its Host header only.** The protocol a request arrived over now
  comes from its connection, or from the proxy in front where its word is
  believed, never from how the request itself was written. And the app checks
  the name a request is for in its Host header alone — the one the preview's
  addresses are told apart by — so the two can't disagree about where a
  request is going. The protocol and the name decide which page addresses
  count as the app's own for a change, and whether a session cookie is marked
  secure.
- **The starters' Deploy buttons deploy the starter.** The Cloudflare and
  Vercel buttons in each starter's README pointed at repositories that don't
  exist; each now deploys that starter's own folder of Galley's repository,
  and the `create astro` commands in the READMEs name the folder too. The
  editorial starter (Caddow) gains the buttons and a `wrangler.jsonc`, so the
  Redirects screen takes a site made from it for a Cloudflare site; delete
  the file if the site is hosted elsewhere. Its README and the storefront's
  show their sections and home page.

## 0.4.2 — 2026-11-25

**Security.** 0.4.2 closes several ways a signed-in person on a
hosted editor, or the assistant, could see what a secrets file (`.env…`) or
the version history holds. If you run a hosted editor, update. If the
assistant may have read such a file before, change the keys in it and delete
those conversations: a conversation keeps what its tools returned.

### Changed

- **Moving media to a bucket moves it.** A move kept a repository file while
  any file at all named it, so a README, a record of the photographs or a
  script beside the site kept every picture it listed: on the fashion
  editorial starter a move copied 31 files and removed none. A copy now
  stays only while something the site is built from, and that the move can't
  update, still uses it. On the four starters a move removes 25 of 27, 29 of
  31, 35 of 37 and 30 of 52 copies, where it removed 11, 0, 16 and 20. (For
  the two fashion starters those numbers also take the change to the
  starters under Fixed below: their own source read the shot list, which
  names every photograph, so with the old code a move still removes 0 of 31
  and 20 of 52.)
  - **Galley's own page templates are updated like pages**, so a page made
    from one later doesn't carry an address that is gone. A template is not
    content: the move writes it in build mode, when the site allows build
    mode and the person may use it, and the change waits in Proof. Where
    build mode is off, templates are left and keep the files they use, as
    before. (A template kept in a folder content mode writes is content, and
    is updated either way.)
  - **What still stays, and what to do about it.** The site's code and data
    it is built from that content mode doesn't write are never changed by a
    move, so what they use stays: the favicon and share picture a layout
    names, the pictures in a catalogue file. The plan names those files and
    says how to move the rest.
  - **A file the site's source reads counts, wherever it is kept.** What a
    site is built from is its framework's folders (see `builtFrom` under
    Added). A page that imports `../../data/team.json` is built from that
    file too, so the pictures it names stay, and the plan says why: "still
    used by data/team.json (read by src/lib/team.ts)". Galley follows a
    relative path written out in the file that does the reading (an import,
    a file the code opens, a glob), one step from the site's own folders.
    It can't follow an alias, a path that starts at the site's root or is
    put together while the site builds, or a file reached through a second
    file outside those folders: name those in `build.sources`.
  - **Other mentions no longer keep a file**, on a site whose framework says
    what it is built from: Astro, today. The plan lists them on a line of
    their own before anything happens ("Also mentioned in …. Nothing the
    site is built from reads them, as far as Galley can follow, so they
    aren't changed and keep no copy"), and they are left as they are. Read
    that line before moving: if the site's build reads one of those files
    in a way Galley can't follow, add it to `build.sources` first, as the
    line says. On any other framework every file still counts, as before.
  - **What is never removed**: a copy that a file counted as above still
    uses. A removed copy is an ordinary deletion in Proof that can be put
    back, and the bucket has the file. One that was never published has no
    deletion to put back, since removing it only takes back an addition: it
    is in the bucket, and Proof lists it among the uploads.

  The plan counts only what the move updates: it used to count places in
  files it would never change. The plan's answer gains `templates`,
  `alsoMentioned` and `readBy`; a move's result gains them too (in the
  command line's `--json`, the count of templates is `rewrittenTemplates`).

- **The site's model is read-only.** The engine keeps one description of a
  site (its collections, where media lives, what content mode may write, how
  it publishes) and hands that same object to everyone who asks: a route, the
  assistant, a plugin. Whoever changed what they were
  handed changed the site's rules for everyone until the model was next
  loaded. It is now read-only all the way down. Nothing of Galley's own
  changed it. **A plugin or an adapter that did** now gets a `TypeError`
  where it makes the change ("Cannot assign to read only property…",
  "Cannot add property…, object is not extensible"); in code that doesn't
  run in strict mode an assignment is silently dropped instead (a method
  that changes one of its lists, such as `push`, throws there too). Take a copy
  (`structuredClone(model)`) and change that. The same goes for an object an
  adapter gives the engine as part of the model (a collection's fields, a
  command): it is the model's from then on, so give a new object each time
  rather than keeping one and changing it later.

### Added

- **An adapter says what a site is built from**: a new optional convention,
  `builtFrom`, globs from the site root. The Astro adapter gives the source
  folder, the public folder and the configuration at the root. An adapter
  that says nothing keeps every file counting, as before. The conformance
  kit checks that the list holds the site's collections, media folders and
  routes folder.
- **`build.sources`** in `galley.config.json`: further files a site's build
  reads, added to the adapter's list.
- **Embedding, first part: routes of your own (experimental).** A program that
  starts Galley's server can add API routes to it when it is built
  (`startServer({ extensions })`, `@galley/server/extensions`), for an edition
  of the editor with something of its own in it: a status page, a button that
  files a request. Each route lives under `/api/x/<id>/`, which no address of
  the editor's own uses, and names the level it needs (edit, publish or
  manage); the server doesn't start with a route that has none. A request has
  passed every check a request to the editor's own API passes before a handler
  sees it, and two more: with a cookie the browser must say the request is the
  editor's own page's, or that a person opened the address directly (a typed
  address, a bookmark, a link from outside a browser), on GET too; and a part
  of the address can't carry a path. A handler is handed a narrowed request
  (never the cookie or the headers) and the site with `.git/` and `.env*`
  unreadable by name; what the site answers with is copied where it is data,
  from a change as from a read, and a thing to drive (the preview's
  controller, a checkpoint) is handed behind the same guards; on GET it
  refuses whatever would change it. On an install with accounts, work a
  handler leaves running loses its caller's access once it has answered,
  though what it records still carries that person's publishing name; without
  accounts everything is the one person's. An extension names its secret
  environment variables: on a hosted install they are kept from the site's
  commands, and everywhere their values, when they are six characters or more,
  are taken out of the server's log and of the extension's error messages.
  Once an extension has been stopped, what it was handed does nothing: the
  sites it holds, and the preview's controller if it took one. It is not a
  sandbox: an extension is its author's code with the server's permissions. A
  server with extensions must be the only server in its process. The shapes
  may change in any 0.x release. The docs page is *Run Galley › Embedding the
  editor*.
- **Embedding, second part: events of your own, and knowing a window is there
  (experimental).** An extension can now send events on the editor's live
  stream. It declares each by name with a level (edit, publish or manage), and
  a reader is sent one only if their role has that level at that event; an
  optional `for` says what each reader is sent, and can narrow that but never
  widen it. A window receives `{ type: "extension", source, name, siteId,
  payload }`: `type` and `source` are the server's, and `name` and `siteId`
  are checked against what the extension declared and the sites it has, so an
  extension can't send one of the editor's own events or speak as another. A
  payload is JSON of at most 64 KB about a site the extension has been handed
  (on a hosted editor, its one site). In any one second an extension may send
  50 events and 256 KB; past either its events are dropped and counted in the
  log. A window that already has more than half of what it may have waiting
  (512 KB of 1 MB) is not sent an extension's event. So an extension's events
  never fill more than half of that and one event, and the rest is always the
  editor's own. Such a window is told what it missed once it has room again
  (`stream.missed`, with how many), because it was never disconnected and
  nothing else would tell it. Names that begin with `stream.` are the server's
  own. A stream opened with a value for an extension
  (`/api/events?x-<id>=<value>`) tells it that the window is there and, later,
  that it has gone, which replaces a heartbeat route. A value is taken only
  from the editor's own page, from an address a person opened directly, or
  with the operator's token; from anywhere else it is refused and the stream
  opens without it. An extension can refuse its value too, never the stream:
  the window is sent `stream.refused` and the stream opens as usual. The
  editor's own app does not add a value yet. A restore replaces the data
  folder under a running server: an extension's `stop` runs before it and its
  `setup` again afterwards, with a new host, so a program that embeds the
  server needn't be restarted after one. The routes it returns must be the
  ones it returned when the server started, because an address keeps the
  guards it was mounted with. One that returns others, or can't start again,
  is left stopped: its routes answer 503, and the log says why.

### Fixed

- **A window that has been signed out stops receiving live updates.** On an
  install with accounts, an open live connection was checked for its own
  sign-out and for its account being switched off, removed or signed out
  everywhere, but not for everyone being signed out at once when a backup is
  put back, and not for the sign-in's age. A window signed out that way was
  refused on its next request, yet went on receiving the assistant's replies,
  jobs and changes until it was reloaded. A connection is now held to the test
  a request is held to for as long as it is open: it ends the moment everyone
  is signed out, and at the next heartbeat (twenty seconds, unless the server
  was started with another) after a sign-in passes its thirty days. The page
  that starts a restore closes its own connection first and follows the
  restore by asking, so it still says how the restore went.
- **Crops on the two fashion starters keep their focus point when the
  pictures move.** The editorial and storefront starters anchor each crop
  on its photograph's focus point, so a head or a garment stays in frame.
  They looked the photograph up by its whole address, so once the pictures
  had moved to a bucket and the pages held the bucket's addresses, nothing
  was found and every crop that used the photograph's own point fell back
  to the middle (one with left or right chosen for it never used the
  point). Half the photographs on each starter have a focus point that
  isn't the middle (15 of 30, 15 of 31; one of them is only the share
  picture, which isn't cropped), and the rest of those were cut differently
  from then on. Since 0.4.0, when media
  in a bucket arrived. A photograph is now found by its path inside the
  address, which is the same in the repository and in a bucket. The focus
  points are read from `src/lib/focus.json`, which `npm run focus` writes
  from the shot list; the starters' source no longer reads the shot list
  itself. A site made from one of these starters before this release has
  the old code: a move's plan says so ("still used by
  galley/photography/shots.json (read by src/lib/site.ts)") and keeps what
  the shot list names. To change it, take `src/lib/site.ts` (the part about
  focus points), `src/lib/focus.json`, `scripts/focus-points.mjs` and the
  `focus` line under `scripts` in `package.json` from the starter as it is
  now.
- **A start that fails undoes everything it had started.** When a hosted
  install could not start (its port was already taken) or could not finish
  starting, the process stayed in hosted mode, and a site it had opened
  stayed open. Both are now undone, as a stop undoes them, and the error
  the start failed with is the one reported.
- **Stopping a server that can't let go of its data folder says so.** A stop
  that fails to release the folder still fails, as before; the reason is now
  also written to the log, and the rest of the stop is finished first.
- **A secrets file is any file whose name starts with `.env`.** Galley
  never shows, changes, publishes or deploys a secrets file. It knew one by
  two names, `.env` and `.env.` followed by something, so a file called
  `.envrc`, `.env-production` or `.env_local` was treated as an ordinary
  file of the site. Any file whose name starts with `.env` now counts, in
  any letter case and in any folder, and so does anything kept in a folder
  so named, however the path to it is written or whatever a link to it is
  called. One rule decides it everywhere. It errs on the side of refusing,
  so a harmless file that starts the same way (`.envoy.yaml`) is refused
  too. A folder whose name starts with `.env` is refused everywhere as
  well, Publish included: a change made by hand inside one stays among the
  waiting changes and is never published. It is a rule about names: a
  secret kept under another name (`.npmrc`, `.dev.vars`, a `.pem` or `.key`
  file) is not covered by it.
- **The assistant never reads a secrets file.** In build mode the
  assistant's file tools read any file of the site by its path, and so did
  an MCP client, which is given the same tools. So what a secrets file holds
  could go to the model's provider and into the conversation without anyone
  having meant it. No tool reads a secrets file or anything under `.git/`
  now, in any mode: asked for one, the assistant is told it isn't read here
  and to ask the person for what it needs. That includes `.env.example`:
  tell the assistant the names of the variables it should use. A secrets
  file named in the settings as guidance for the assistant
  (`ai.instructions`) is left out too, and a picture named for the image or
  video provider to work from is held to the same rule.
- **A secrets file's changes are not shown.** On a hosted editor, a
  signed-in person could see the lines of a secrets file where the site's
  changes are shown. Wherever a file or its changes are shown, in the app
  and to an AI tool connected over MCP, the rule now holds.
- **A secrets file is never read as something else.** A file can be named,
  in a request or in the site's settings, to be read as a list of
  redirects, a collection of content, a page template, a built page or a
  piece of brand material. A secrets file named so was read, which on a
  hosted editor let a signed-in person see what it holds. None of these
  reads a secrets file now, or one of the version history's own.
- **A deploy's output folder is a folder inside the site.** The folder a
  deploy puts online is named by the site's settings or its framework's
  configuration, and nothing looked at which folder that was: someone
  allowed to change the settings and deploy could put the version history's
  own folder online, or one outside the site. It has to be a folder inside
  the site now, and not the site folder itself, the version history's or
  one that holds secrets; a deploy that names another is refused with a
  sentence that says so. If your build writes outside the site (a monorepo
  whose framework is set to `../dist`), have it write to a folder inside
  the site.
- **The preview refuses an address that names a secrets file.** The preview
  is the site's own dev server, and a dev server answers for files of the
  site. On a hosted editor, a signed-in person could be shown a secrets
  file that the dev server itself would have answered for. An address that
  names a secrets file, or anything under `.git/`, is now refused before it
  reaches the dev server, on a hosted editor's preview too. The preview
  still runs the site's own code, so what a page shows is the site's to
  decide: the levels people are given keep them out of each other's way,
  and are not a wall against someone who means harm.

## 0.4.1 — 2026-11-25

### Changed

- **A window nobody is at stops asking for its connection.** When the app
  loses its live connection to the server, it asks again every few seconds, as
  before, while someone is at the window. Five minutes after the window was
  last touched, it stops asking, and asks again the moment the window is
  clicked, typed in, scrolled, pointed at or brought back to the front. A
  laptop left with the editor open no longer asks every fifteen seconds for
  a live connection to a server it can't reach, and a server that was
  restarted, or is switched off, is no longer asked for one by every window
  that was left open. (A window in view on a site still tells the server
  every half-minute that the site is open in it, as before.) A connection
  that is working is never closed by this. While it waits, the
  status bar reads "Live updates paused — move the pointer or press a key to
  reconnect".

### Fixed

- **A link to the editor can't send a browser to another site.** A link that
  carries `?token=` is answered with a redirect to the same address without
  the token. An address written to begin with two slashes made that redirect
  point at another site, so a link on the editor's own address could land
  someone somewhere else. The redirect now only ever goes to a path of the
  editor itself. No token or session was given away by it.
- **A hosted editor refuses what it doesn't do however the address is
  spelled.** The check in front of the routes a hosted editor leaves out
  (other sites, hosting the editor online) read the address as it was typed,
  while the router read it decoded, so a percent-encoded letter took a
  request past the check to a route that then asked for an owner as usual.
  Every such check now reads the address the router matched.
- **Moving media to a bucket: the plan says what the move then does.** Before
  it starts, the move said how many of the repository's files would stay
  behind, and it counted only some of the reasons: a file used by the site's
  code or by one of Galley's page templates (which a move never changes) was
  not counted until the move had run. On a starter the plan could say 30 of 31
  files would stay "still mentioned in" one file, and the result that all 31
  had, naming eight. The plan now takes the move's own steps without changing
  anything, so it gives the same count and names the same files as the result:
  how many copies are removed, how many stay, and the files that still
  mention them (the window names five and counts the rest; `galley media
  move` prints them all). The result names them too, where it used to stop
  at the first reason.
- **Looking at the code host runs none of the repository's own hooks.**
  Bringing newer versions in already ran none. The look before it did: git
  has one hook for it (`reference-transaction`), and a repository that has
  one saw it run every few minutes on a hosted editor, whenever Version
  history opened, and before a publish that then published nothing. A look
  runs no hook now, wherever the app makes it. Publishing still runs the
  site's own checks.
- **Undo of a publish no longer offers publishing while newer versions
  wait.**
  With unpublished changes to a file the undo would change, it said
  "Publish or discard those changes first". While the repository has newer
  versions, publishing is paused, so it now says to discard them (Proof
  shows them, so what you wrote can be copied first), get the latest
  versions, then try again. With nothing newer waiting it says what it
  said.
- **An undo made while newer versions wait no longer sends this copy and
  the repository separate ways.** An undo is a version of its own. Made on
  top of an older copy, the code host refused it, and the two then had to be
  brought together by a developer. Undo now looks first, as Publish does,
  and pauses while nothing has changed: "The repository has newer versions
  than this copy, so the undo is paused. Get the latest versions, then try
  again." The paused answer carries `behind`, as a paused publish's does.
- **Connecting a bucket no longer sets back a setting someone else just
  saved.** Connecting, changing or disconnecting a bucket or Cloudflare
  Images saved the whole settings file from an earlier read of it, so a key
  somebody else saved in between was put back to what it had been. They now
  save over the version they read, as Site settings, putting the site
  online and hosting the editor do: when the file changed in between, it is
  read again and the change is made to what is there.

## 0.4.0 — 2026-11-25

### Added

- **Media in a bucket.** A site can keep new pictures, PDFs and videos in a
  Cloudflare R2 or Amazon S3 bucket instead of its repository (Media › Keep
  media outside the repository, or `galley media connect`). Galley does the provider's
  steps with you, then checks for real before saving — it stores a tiny test
  picture, reads it back, lists, loads it from the public address and removes
  it — and says what to change when a step fails. Pages store each file's full
  address; names never overwrite; Proof lists what was put in the bucket since
  the last publish; a file's details say which pages use it; deleting from the
  bucket is refused while any page, published or not, uses it. Files move to
  the bucket and back, and to a new public address, safely and repeatably
  (`galley media move`). New configuration key `media.storage`; new routes
  under `/api/sites/:siteId/media/storage` and `/api/media-storage`, and
  `GET /api/sites/:siteId/media/usage`; `GET /api/sites/:siteId/media` may
  also answer `storeProblems`, and `GET /api/sites/:siteId/changes`
  `storeUploads` and `storeUploadsProblem`. Cloudflare R2 has been run end
  to end on the real service (2026-11-25, with
  `scripts/rehearse-media-storage.mjs`); Amazon S3 and other S3-compatible
  stores have not yet, and are checked against stand-ins.
- **Pictures in Cloudflare Images.** Beside a bucket or the repository, a
  site's pictures can go to Cloudflare Images, which resizes them and sends
  each browser WebP or AVIF (Media › Keep media outside the repository ›
  Cloudflare Images, or `galley media connect --connector cloudflare-images`).
  Files it doesn't take — PDFs, video, anything over 10 MB — go to the bucket
  or the repository, and each upload in Media says where it went. It can use the
  site's Cloudflare key for putting it online when that key has Cloudflare
  Images › Edit. New configuration key `media.images`; new routes under
  `/api/sites/:siteId/media/images`. Not yet run against the live service.
- **Make the bucket for me** (Cloudflare R2): with the site's Cloudflare key
  for putting it online (it needs Workers R2 Storage › Edit), Galley makes
  the bucket and its r2.dev address; the key for its files is still made by
  hand. Another S3-compatible store (Backblaze B2, Spaces, Wasabi, MinIO) is
  one of the four choices.
- **Themes for the editing app.** Quiet stays the default; **Plate** and
  **Desk** ship beside it, and anyone can make their own. A theme is a small
  file (five colours per mode and four switches; `brand/themes/README.md`)
  and changes the app only, never a site. The light/dark control is now
  called the *appearance*, and the theme picker sits beside it wherever it
  appears (the sidebar's foot, the sign-in and first-run screens), each
  theme drawn as a swatch. **App settings › Themes** makes a theme from any
  other: five colours with a colour picker and a text field, dark colours
  made from them or set by hand, the four switches drawn small, the whole app
  re-themed live in that browser until it is saved, undo, and a readability
  report in plain words. Every theme passes one check (`checkTheme`) before it
  is shown, saved or shared: colours kept in range, every pair people read
  measured as the CSS draws it (proved in a browser), small lightness repairs
  said in words, and a warning when the pencil sits near a colour that means
  something or is light. A theme the check adjusted is saved adjusted.
  Themes are saved for everyone here (in the data folder, by people who can
  manage) or, on a hosted editor, for me in this browser; each person chooses
  their own there, and the install has a default (App settings, else a
  white-label brand's `theme`, else Quiet), shown before the first paint on
  the sign-in screen too. Export, import, and **Share with the community**,
  which opens GitHub's new-file page for the repository's `themes/` folder
  with the theme filled in; the app sends nothing itself. Community themes
  are bundled when the app is built. `docs/themes.md`.
- **Routes for themes**: `GET /api/themes` (edit), `PUT` and
  `DELETE /api/themes/:themeId` (manage), and `appearance.look` in
  `PATCH /api/settings` for the default. `GET /api/meta` gains `look` (the
  default theme's colours and switches, for the sign-in screen); a new
  event, `themes.updated`. `/theme.js` is served with the default in front
  of it.
- **A `themes` contribution for plugins**, checked like any other theme; only
  plugins installed for the app add themes, never a site's own.
- **`galley theme`** `list`, `check <file>` (exit 1 when it would be
  refused), `add <file>`, `use <id>`, `export <id>`, `remove <id>`.
- **The brand file's `theme`**: the theme a white-labelled install starts
  with. Its `accent` is now the built-in themes' pencil, so the brand and a
  theme never set the same colours twice. Like any pencil it may be adjusted
  for legibility; an accent too close to grey can't be a pencil, and then the
  built-ins keep their own and the server says so when it starts.
- **`themes/`**, the community folder, with its README; a test checks every
  theme in it and in `brand/themes/`.

- **A hosted editor keeps up with its repository.** Every 5 minutes
  (`GALLEY_SYNC_MINUTES`; `0` turns it off) it asks the code host what is
  new and, when nothing here is in the way, brings newer versions in
  forward only, as **Get latest** does. It skips a round while a publish, an
  undo, a restore, a connect or other git work is under way, and while the
  assistant is working on the site (`AgentRuntime` gains `working(siteId)`)
  or the preview is installing its packages. In those two cases it still
  asks the code host what is new, so "Newer versions are waiting" stays
  true. Looking holds no save back: it asks outside the lock every save
  takes, and a round uses a look that is already going. It logs one line
  when versions come in or a look fails in a new way; rounds skipped for 30
  minutes running are logged once, with the reason, and once more when
  they run again. A restore waits for a round in progress before it closes
  the site. `galley serve` prints how often it looks. The desktop app and
  local mode never look by themselves.
- **`POST /api/sites/:siteId/git/check`**, for anyone signed in: asks the
  code host what is new without changing a file and answers the status as
  of now. `GitStatus` gains `checkedAt` (when the code host last answered),
  `checkProblem` (why the newest look couldn't reach it) and `inTheWay`
  (what stops newer versions coming in: unpublished changes to files they
  change, or the two having gone separate ways). A new event,
  `repository.checked`, tells open browsers a look found something new or
  versions came in. `SiteService` gains `checkGit()` and `catchUp()`.
- **An adapter hook, `forgetPreviewSaves`**: the files the framework's dev
  server keeps between runs and trusts on its next start. The Astro adapter
  names its content store (`.astro/data-store.json` and
  `node_modules/.astro/data-store.json`); the model carries them as
  `previewSaves`.

### Changed

- **One server to a data folder.** A hosted server takes its data folder
  before it reads or changes anything in it, keeps its hold (`server.lock`)
  fresh while it runs, and refuses to start while another server is running
  on the folder, or when it can't write its hold. Until now a second server
  started without a word. After a server that didn't stop cleanly, the next
  start takes the folder over: at once when that server's process is gone
  on the same machine, otherwise after watching its hold for about 20
  seconds. A running server that finds another server's hold on its folder
  stops by itself: it answers nobody, writes nothing more to the folder,
  says why, and `galley serve` exits 1. The hold is written whole or not at
  all, so a write that fails (a full disk) leaves the hold that was there,
  and a hold file that can't be read is written again, never taken for
  another server's. Local mode and the desktop app take no hold.
- **Names say who someone is.** A person's name is kept without characters
  a reader can't see (the controls that reorder text, characters with no
  width, blank fillers), and a name that reads as someone else's on the same
  editor — in another case or width, or with unseen characters in it — is
  refused wherever someone signed in sets a name. Someone accepting an
  invitation with such a name is let in without it and asked to choose
  one, so an invitation link says nothing about who is here. Until they
  have, they can't publish, undo a publish, send or get the latest (*Choose
  your name first…*), and anything they would record carries their e-mail
  address in the name's place, never the install's publishing name. Names
  saved
  before are cleaned when they are read, and a publishing name (the
  install's, App settings › You, a site's own author) is kept the same way.
  Names that were alike before stay until one of them changes. Look-alike
  letters from different alphabets are not caught.
- **The event stream keeps to its readers.** On a hosted editor one account
  may hold 16 streams open (16 windows of the editor; the operator's token
  counts as one identity). One more is told so in a new event,
  `stream.limit`, on a stream that then ends; the app shows it ("Live
  updates paused — too many windows open") and asks again until a place is
  free. At most once in 10 minutes the newcomer is let in instead and the
  account's other streams are ended, so windows that went without a word (a
  closed laptop) give up their place while the ones still there connect
  again. A stream whose reader has stopped reading is ended once 1 MB is
  waiting for it, not counting one event larger than that by itself; the app
  connects again and reads everything afresh, as after any drop.
- **Version history tells the truth about the repository.** It looks when
  it opens, says "Checking the repository…" until it knows, and then says
  when it last checked; it no longer says "In step" on the strength of what
  was last fetched, however long ago. It says plainly when it couldn't look,
  when newer versions are waiting and who can bring them in, and when the
  two have gone separate ways. People who open it together share one look.
  A hosted editor's status bar says "Newer versions are waiting" while they
  can't come in by themselves.
- **Getting the latest restarts the preview properly.** A running preview
  is stopped before newer versions change the files, the dev server's saved
  content store is removed, and the preview starts again — a dev server that
  saw a page and its schema change together under it went on showing the
  old entry, through any number of restarts. **Restart preview** removes
  that store too when the copy has moved to another version since the
  preview started. Newer versions that change `package.json` or a lockfile
  make the next start install the site's packages first. A preview that is
  installing is left to finish: a hosted editor's round waits for it, and
  Get latest says to try again once it has. A Start pressed while newer
  versions are coming in waits until the files are in, and the preview says
  so; when stopping the preview fails, it is still started again.
- **Bringing newer versions in runs none of the repository's own hooks**,
  and starts none of git's background tidying. That is so wherever the app
  runs: a hosted editor's own round, and **Get latest** when you press it
  on your own computer or in the desktop app. A `post-merge` hook no longer
  runs when versions come in through the app (it still does when you pull
  in a terminal). The usual reason for one is covered: when the newer
  versions change `package.json` or a lockfile, the preview installs the
  site's packages before it starts again. Publishing still runs the site's
  own checks.
- **Get latest** no longer starts when it can already tell git would refuse:
  it says which files with unpublished changes the newer versions change.
- **A quieter, more finished look, in the app and on the site.** Sheets rest
  on the desk, controls are pressed into the paper, and only menus and
  dialogs float. Pills are for buttons; chips, tags and counts are small
  rectangles and stamps. Blue Pencil marks the action, the current place and
  the fields where the assistant writes. Labels are words in sentence case
  instead of small capitals. The page preview sits on a tan table, like the
  captures on the site. Nothing moved: layout, wording and behaviour are
  as they were.
- **One drawn icon family**, shared by the app and the site
  (`brand/icons.ts`). Site details, Navigation, Scripts, Forms, Brand,
  Search & AI and Install each have a glyph of their own; three of them used
  to share a pair of braces.
- **The look is described as a theme**: five colours for light and for dark
  and four switches (`brand/themes/`), with everything else derived from
  them. Quiet is the look above; two more, Plate and Desk, are in the same
  folder.
- **A lighter, less yellow paper in the app.** The canvas, cards, wells and
  borders are a cooler bond paper, and every card on the canvas has the same
  edge and the lightest shadow, so panels lift off the page. The dark theme
  is as it was.
- **One page frame.** Every list and settings screen sits in the same column
  with its title at the same left edge and height; the page's main action
  sits level with the title. Side panels switch between beside and below by
  the room the column really has, so opening the sidebar or the assistant no
  longer squeezes them.
- **Scripts:** asking is one field with its examples under it, and "Add a
  script" appears once while there are none.
- **Redirects:** "Where is this site hosted?" lists the hosts one to a row
  instead of four small cards, and its question can no longer break a word
  at a time; the toolbar keeps to one line and the WordPress import's panel
  fits its column.
- **Empty lists** sit in a card where the list goes, with one way to start.
  Pages and other collections no longer offer "New" twice.
- **Site settings** put each section's title and note beside its fields when
  there is room. **Online** has a heading for each of its three sections.

### Fixed

- **One focus ring, not two, on the boxes where you ask the assistant.** On a
  site's home the text field drew its own ring inside the box's ring, and
  tabbing to the send button drew a second one there and in the editor's
  assistant. The box now shows the focus for its text field only, and a
  button in it keeps its own.
- **A section added on the page no longer takes the page down.** A new
  section's words still start blank, but a required field a blank can't
  draw — a picture, a video or download named by its file, a choice, a
  reference, a date — starts with what the site declares for it (a default,
  or `examples` in galley.config.json or zod's `.meta({ examples })`), else
  with the value the nearest section of the same type already has (this
  page, then this collection, then anywhere). The person is told once, with
  Undo, what was borrowed and from where ("The new Film section starts with
  the video from the “Home” page. Change it in the form."). Lists start with
  as many items as the schema asks for (`.min()`), and an optional group
  that would hold only blanks is left out. The form's **Add section** and
  Arrange share the one rule.
- **A page that fails to draw is said to have failed.** Arrange no longer
  says a site "hasn't marked its sections" when the dev server answered the
  page with an error: the panel, and the preview in every mode and in
  Proof, say "This page couldn't be drawn", with the framework's first line
  under **Technical details** and the site's own error one click away. When
  it began with a change made here, the note names it ("after adding a
  Steps section") and offers **Undo** for exactly that change; the page is
  reloaded once the file is back and Arrange carries on. A preview that
  isn't answering, and a page the preview doesn't have, are said as such.
  The overlay reports `page-state` and a `cause` with `arrange-status`; the
  preview proxy hands it the page's status on its script tag.
- **The assistant hears when its change stopped a page drawing.**
  `update_entry` loads the changed page from a running preview and, when it
  answers with an error, returns a warning with the dev server's own line,
  so the assistant fixes or undoes its change instead of reporting success.
- **The Caddow starters' form sections draw before a form is chosen**
  (editorial and storefront): a note while developing, as the other
  starters already did.
- **Undoing an assistant reply no longer undoes other people's work.** An
  undo put back every file written while the reply was being made, whoever
  wrote it, and put each one back whole. It now puts back only what that
  reply itself changed, and only the pages still as the reply left them. A
  page changed again since — by you, by someone else or by another reply —
  is left as it is, and the reply says which pages those are. A page the
  reply moved goes back as a pair or stays as a pair, never the page twice.
  The same holds for **Undo** after Search and AI fixes. `POST …/threads/:threadId/undo`
  and `POST …/visibility/undo` answer `{ restored, left }`, and a chat
  message gains `undoLeft`.
- **Get latest no longer holds up saves while it asks the code host.** It
  asked while holding the lock every save takes, so a code host that was
  slow to answer stalled saving for up to two minutes at a time. It now
  asks outside that lock, which is taken only for the moment newer versions
  change the files. Publishing, undoing a publish and sending still hold
  saves for as long as sending to the code host takes.
- **An edit never lands on top of text that was replaced under it.** An
  edit to an entry is written only over the text it was worked out from.
  When a discard, newer versions coming in, an undone publish, an undone
  reply or an edit from outside the app rewrote the file first, the edit is
  worked out again from what is there now; an edit that said which version
  it had open is refused, as before, so the person reopens it. The same now
  holds for the redirects list and the host's redirects file, the site
  kit's settings, the stylesheet a brand is applied to, and the site's own
  settings file: Site settings, putting the site online and hosting the
  editor each save their keys over the version they read, so a key someone
  else changed in between is not set back. `SiteService.saveConfig` and
  `deleteEntry` take a `baseHash`; `GET /api/sites/:siteId/config` answers
  the file's `hash`, and `PUT` takes it back as `baseHash` (409 when the
  file has changed since).
- **The assistant changes only what it has read, as it read it.** It
  changes an entry, replaces a file or saves the site's configuration only
  if it has read it in the conversation and it is still that version;
  otherwise nothing is changed and it reads again. An entry it has read is
  deleted only while it is still that version. A file that is already
  there and can't be read as text (a picture, a font) is not replaced, and
  the assistant is told so plainly. Its edits are never
  worked out again on newer text. What a conversation has read is
  remembered from one reply to the next, so versions that come in between
  two replies are not written over from the first one's reading.
- **A preview whose install was cut short installs again.** When the
  preview was stopped during an install, or the install failed, the next
  start installs again even though the packages folder is already there.
- **Get latest speaks for itself.** A refused Get latest (unpublished
  changes in the way, or the two having gone separate ways) answers 409
  `conflict` rather than 500. One that couldn't reach the code host answers
  502 and no longer borrows the words of a failed publish, bringing
  versions in that took too long no longer blames the connection, and the
  words for a site with no repository or code host no longer speak of
  fetching.
- **Publish and Get latest no longer send you to each other.** When the
  repository had newer versions that changed a file with unpublished
  changes here, Publish said to get the latest and Get latest said to
  publish. A refused Publish now names the file and the way out that works:
  discard that change (Proof shows it, so what you wrote can be copied
  first), get the latest, then make the change again. It offers **Review in
  Proof** in place of a **Get the latest** that would be refused, and so
  does Version history; Get latest and a hosted editor's log no longer
  offer publishing as a way on. The refusal is headed "Publishing is
  paused" and speaks of the repository, where it said "The live site has
  newer changes". `PublishResult` gains `inTheWay`.
- **Technical details never carry what signs in to an address.** The part
  of an address that signs in is removed wherever the address appears in a
  message, not only at its start, and from every failed git command's
  details: a password in any kind of address (one containing an `@` too),
  a query value named as a token, key, secret or signature, and GitHub's
  and GitLab's own key formats wherever they appear.
- **`galley serve`** says which site it has when that site has no
  repository behind it, instead of "not connected yet". A temporary copy of
  the install's state file, left behind when the server was stopped in the
  middle of a write, is removed at the next start.
- **Undo, in the cases that were left.** A change a reply made after it had
  ended is no longer passed over in silence: it is left and named. An undo
  that can't put a file back puts back the rest, names that file and says
  what it put back, instead of stopping half-way. Undoing a reply made in
  build mode needs the level build mode needs: a contributor reads *Your
  account can't undo this reply: it changed the site's code and templates
  (build mode). Ask an owner or an editor of this editor.* in the Undo
  button's place (a chat message gains `mode`).

## 0.3.1 — 2026-11-24

### Fixed

- **First run on a hosted editor keeps the folder a site was given.** When a
  site lives in a folder inside its repository (`apps/site`), finishing first
  run in the browser dropped the folder and connected the whole repository.
  The folder is kept, and the "Connect the site" step shows it and has a
  field for it.
- **Site settings:** the Save bar sits below the settings instead of over
  them, so it no longer cuts through a heading such as "Publishing" at the
  foot of the screen, at any window size.
- **Notifications** take a space of their own at the foot of the screen,
  above the status bar, instead of covering what is there: the "Fixed"
  message no longer sits over the AI crawlers panel, its switches or its
  confirm bar, nor over the status bar's links.
- **Forms › Use this form** no longer suggests a page that already shows the
  form (the contact form for the home page while Contact has it): it says
  where the form is, offers the pages that don't have it yet, and offers
  nothing to add when every page already has it.
- **Brand:** "Open the proof" and the exports no longer reload the whole
  app; the proof opens in place and an export downloads.
- **The demo** suggests "Update Home page" as the publish note, as the app
  does, and counts a moved section as one change instead of an edit to
  every field it passed.
- **A markdown field's** Write/Preview switch no longer lands on "Saved" or
  "Put back": on a narrow form it moves to its own line.
- **Pages and data files are named the same way everywhere:** the forms
  list, Use this form, Search & AI, redirects, page suggestions in link
  fields and search say "Home page" and "Stockists", not the home page's
  whole title or a file path.
- **Brand sources** give an SVG's size in plain words ("Drawn at 120 × 40")
  instead of its viewBox.

## 0.3.0 — 2026-11-24

A hosted install has accounts instead of one shared password. If you run a
hosted install today, read **Changed** before upgrading. The desktop app and
local mode have no accounts and are unchanged.

### Added

- **Accounts and roles on a hosted install.** Each person signs in with their
  own e-mail and password, as an **Owner** (everything), an **Editor**
  (changes the site and publishes it, reads the inbox) or a **Contributor**
  (changes the site and sees Proof; an editor or owner publishes). One table
  decides which role may call which route
  (`packages/core/src/install/route-access.ts`), and the app hides what a role
  can't use. First run now creates the owner's account; `GALLEY_OWNER_NAME`
  and `GALLEY_OWNER_EMAIL` give it a name and e-mail on an unattended start.
- **Build mode and the site's settings, by role, at every way in.** The
  engine checks both where the write happens, whichever way a request comes
  — a screen, a file write, the assistant, an AI tool. Build mode (the
  site's code and templates, custom code in a form, saving the brand
  outside the content files) needs an editor or owner; a contributor works
  in content mode, and a request for build mode is refused in plain words.
  The site's settings file — and discarding or undoing a change to it, and
  undoing a publish that changed it — is an owner's. The few values the
  editor records for itself inside an allowed action (the live address
  after putting the site online, where the redirects list lives) are
  written without opening the rest of the file. The assistant
  offers each person only the tools their role includes.
- **People**, on the Install page, for owners: invite someone (a link shown
  once, good for 7 days), change a role, change someone's e-mail, make a
  new-password link (good for 60 minutes; e-mailed to the person and not
  shown to the owner when the server can e-mail it, shown to copy when it
  can't), sign one person or everyone out, switch an account off or on,
  remove it. The last owner who can sign in always stays.
- **Your account**: your name, your password, and **Sign out everywhere**
  for yourself. An owner changes their own e-mail here, with their
  password; editors and contributors ask an owner. An account with no
  e-mail yet adds one.
- **E-mail for invitations and new-password links**, and **Forgot your
  password?** on the sign-in page, when `GALLEY_SMTP_URL`,
  `GALLEY_MAIL_FROM` and the editor's public address, `GALLEY_PUBLIC_URL`,
  are set: a link is only ever built from that address. Without the public
  address, a link is shown only on a trial on one computer (a loopback
  address), and making one anywhere else is refused until it is set.
  Without e-mail, owners send each link themselves. The `E-mail:` line
  `galley serve` prints says which case it is. Not yet tried against a real
  mail server.
- **Each publish carries its author**: a signed-in person's publishes and
  undos are recorded with their own name and e-mail.
- **Sign-in limits.** A client is an IPv4 address or a whole IPv6 `/64`,
  held, before its password is checked, to 2 checks at once, 20 attempts a
  minute (successful ones too) and 5 failures a minute; 10 failed sign-ins
  for one e-mail from one client in 15 minutes. One e-mail's sign-ins are
  checked one at a time from everywhere, 3 more waiting, and after 10
  failures each waits a delay that grows from 1 to 30 seconds: at most
  about 2,900 guesses a day at one account. A browser that has signed in
  before keeps a cookie of its own (never a session) and isn't held up; an
  unknown browser may have to wait while an account is being guessed at,
  and a one-time link always works. Password checks run 2 at a time, shared
  out client by client with known browsers first, and "wait" comes only
  past 256 waiting. Changing your password, and the password typed to
  change an e-mail, go through the same limits. Plus limits on "forgot my
  password".
- **Guarded work needs someone.** On a hosted install, publishing, the
  site's settings file and writing outside the content happen only for a
  signed-in person, the operator's token or the engine's own steps; work
  done for nobody — a plugin reacting to events, or anything it leaves
  running — is refused.
- **Sign-outs are kept within a cap** (10,000 signed-out browsers). Past it,
  a sign-out signs that person out everywhere; a longer list is trimmed at
  start-up by signing everyone out once, with a line in the log.
- The HTTP API gains `/api/account`, `/api/people/*`, `/api/auth/link`,
  `/api/auth/link/check` and `/api/auth/forgot` (`PATCH /api/people/:accountId`
  takes a `role`, `disabled` or `email`; a `OneTimeLink`'s `url` is `null`
  when the link was e-mailed to someone else); `POST /api/auth/login` takes
  an `email`; `POST /api/setup/password` takes the owner's `name` and
  `email`; `GET /api/meta` gains `account`, `install.signInWith` and
  `install.passwordEmail`.
- **Host the editor online on Google Cloud.** A fourth place for the
  editor: a virtual machine of its own in your Google Cloud project, with a
  20 GB disk, a network of its own, one firewall rule for the web ports (no
  SSH) and a fixed address, running the same compose recipe as "Any server
  with Docker" (the editor and Caddy for HTTPS). It needs a key file from
  Google Cloud (a service account's JSON key) with Compute Instance Admin
  (v1), Compute Network Admin and Compute Security Admin; the app checks the
  roles and the Compute Engine API before anything is made. About $17.88 a
  month with 2 GB, $30.11 with 4 GB (on-demand in Iowa, worked out from
  Google's hourly prices, read 2026-11-24). Also `galley host --host gcp`
  and `GOOGLE_APPLICATION_CREDENTIALS_JSON`. Run only against a stand-in for
  Google's APIs so far.
- **A light and dark switch on every screen.** One click at the foot of the
  sidebar (or in the corner of sign-in and first run) goes light ↔ dark;
  holding it, right-clicking it or pressing ↓ offers Match my system, and
  ⌘K has all three. Locally the theme is still saved for every window; on a
  hosted install each person's theme is their own, kept in their browser,
  and App settings sets the one a new person starts with. Dark link
  underlines and selected outlines are easier to see.

### Changed

- **Upgrading an install** (its data layout goes from 1 to 2): the shared
  password becomes one owner with the same password and no name or e-mail
  yet, who signs in with the password alone and is asked once for the rest.
  **Everyone is signed out once**; old cookies and the preview's old viewer
  cookies are refused. The old state file is kept as
  `install.json.schema-1.bak`.
- **`galley serve --reset-password`** now prints a one-time new-password link
  for the owner (`--email <owner>` when there are several) and no longer
  signs everyone out or forgets the password; the owner's old password works
  until the link is used. With no owner yet it still prints a setup link.
- **`POST /api/install/password`** changes the signed-in person's own
  password; with the operator's token (`GALLEY_TOKEN`) it is refused (403).
  `POST /api/auth/logout-all` signs out only the person calling it (with the
  token: everyone).
- A publish made over MCP or with the operator's token carries the install's
  publishing name, not a person's.
- The Install page is for owners. Editors and contributors don't see it;
  their password and **Sign out everywhere** are on **Your account**.
- A restore signs everyone out, and the backup's own people and passwords
  apply from then on.
- For anyone who can't read the inbox, the live event stream carries that a
  form was submitted, never what was sent.
- The last characters of a stored key are shown only to owners; everyone
  else still sees whether a key is set.
- **The macOS desktop app is signed and notarised by Apple.** It opens like
  any other downloaded app, on Apple silicon and Intel.
- **Desktop installers for Windows and Linux are built on every release**,
  unsigned, alongside the two for macOS, and gathered with their SHA-256
  sums into a draft release. On each system the packaged server is started
  and walked through a site before the installer is kept, and on Windows
  the app is installed and opened. No person has used it on Windows or Linux
  yet.


### Fixed

- A sign-in cookie whose signature was the right length but held a character
  outside plain English letters and digits made that one request fail with an
  error instead of "not signed in". It is now refused like any other.
- When a hosted editor can't save its own state (a full disk, too many open
  files), it says so in plain words instead of "unexpected problem", and
  nothing is changed.
- **On Windows, a site's preview could not start**: the command lookup found
  the plain `npm` file that ships beside `npm.cmd`, which Windows can't run.
  Names are now tried with Windows' own endings first.
- **The Mac app, started from a terminal through a path with a symbolic link
  in it** (a copy under `/tmp`, say), said "This copy is incomplete. Reinstall
  it." with nothing missing. It now finds its server from its own folder,
  and when something really is missing the details say what was looked for.
- **On Windows, the desktop app could not start**: it handed its server's
  path to Node.js in the long `\\?\C:\…` form Windows returns, which Node
  can't open, so the window said "Couldn't start" on every launch. It now
  uses the ordinary spelling.
- **On Windows, the desktop app's start-up check said git was missing** for
  every Git for Windows install (it reports itself as `2.47.1.windows.1`).
- **Building on Windows** stopped at the first file read exactly, because
  git there checked text files out with CRLF line endings. Every text file
  is now checked out with LF on every system (`.gitattributes`).
- **Next.js 16 no longer writes an AGENTS.md into the site** when Galley
  is started from Cursor's agent, GitHub Copilot's CLI, Augment or
  Antigravity: the preview's dev server no longer gets the variables those
  tools set, which `next dev` takes as an AI agent running it.
- **The preview no longer lets browsers keep its redirects.** A permanent
  redirect (301, 308) from the site's dev server, and anything it sends
  without a caching policy, now goes out as `no-store`. A browser that once
  saw a redirect through the preview (from another server answering on the
  site's port, or the site before a change to its trailing slashes) kept it
  for good, and the preview then looped ("redirected you too many times").
- **Media detection** no longer picks a `public/images` that doesn't exist
  when the site keeps its images in a folder of another name
  (`public/imagery`): new images are saved there. A site with no images
  folder still gets `public/images`.
- **A list of short values** (a list of strings, links or numbers) no longer
  gives every row the same `id`: the controls inside a group of fields take
  no id from the group, whose legend names it.

## 0.2.0 — 2026-11-24

A hosted install now looks after one site. If you run `galley serve` for
several sites today, read **Changed** before upgrading.

### Added

- **A hosted install looks after one site.** `galley serve` (and the image)
  now runs Galley for exactly one site, with its own state in one data
  folder: ten sites are ten installs that share nothing. The desktop app and
  the local command line stay multi-site. The multi-site routes answer 403 on
  a hosted install, and it has an **Install** page instead of a Sites screen.
  An older hosted data folder with one site is adopted in place; with several,
  `GALLEY_SITE_DIR` names the one to keep. The whole account:
  [`docs/cloud-install.md`](docs/cloud-install.md).
- **First run from a one-time setup link**: choose the password, connect the
  site — an existing repository, a folder inside one, or a starter sent to an
  empty repository — with the install's own deploy key or an access token,
  then the publishing name, the live address and the assistant's key. Or
  restore from a backup. Everything it asks can be given up front as starting
  values (the environment or one JSON file), used once, so restarts change
  nothing.
- **The preview through one address.** The preview and the live comparison
  are served by hostname on the server's one port (`cms-preview.example.com`,
  `cms-live.example.com`), on origins of their own, only to a browser the
  editor let in.
- **Backups**: one file sealed with a passphrase, from the Install page or
  `galley backup create|restore`, with the site's unpublished changes and
  history. Backups kept in the data folder's `backups/` are never part of a
  backup and a restore leaves them alone.
- **Operations**: `/healthz` and `/readyz`, logs with no secrets and one line
  per request, a graceful stop, a memory ceiling for the site's own commands.
- **The image and its files.** The image runs the server as `node` with no
  capabilities. `galley host recipe` writes one install's compose file,
  Caddyfile and `.env` (Caddy, a Caddy shared by several installs, or a
  Cloudflare Tunnel in front), hardened, with no port published for the
  editor; the repository's own `docker-compose.yml`, `Caddyfile` and
  `.env.example` are that output. `scripts/create-install.sh` adds one install
  per run to a server with Docker. Building the image needs Docker's
  BuildKit. The image is not on a registry yet.
- **Host the editor online**, from **Online** or `galley host`: a hosted
  install for the open site on your own Fly.io account, behind a Cloudflare
  Tunnel on a computer of yours, or as files for any server with Docker —
  planned and priced before anything is created, keys handed over only when
  you tick them, removed exactly. `--preview-address` and `--live-address`
  for addresses like `example.co.uk`. Run against strict stand-ins for
  Fly.io and Cloudflare, not yet against the real services. Plugins can add
  hosts (`editorHosts`); `galley.config.json` gains `editor` (`url`, `host`).

### Changed

- **Sign-in on a hosted install**: `galley serve` no longer needs
  `GALLEY_PASSWORD`. The password is stored as an scrypt hash, can be changed
  in the app, and **Sign out everywhere** and sign-outs survive a restart; the
  cookie is `__Host-` on `https://`. `galley serve --reset-password` replaces
  a forgotten password with a new setup link and keeps serving; a setup code
  that was used stays dead.
- On a hosted install, preview ports are no longer used, and
  `GALLEY_PREVIEW_PORTS` and `GALLEY_SITES_DIR` are ignored.
- A hosted install keeps the site's live address in its own state, never in
  the site's `galley.config.json` (the site's own `urls.production` wins), so
  first run leaves no unpublished change; and installing the site's packages
  for the preview never leaves a lockfile in a site that has none.
- `galley serve` exits by itself once it has stopped.
## 0.1.3 — 2026-11-24

Fixes for problems seen while capturing the tour and the how-to guides.

### Fixed

- **Forms**: a form used by a page section is listed as used (a page with
  several forms, a section that names its form by id, and a section showing
  its default form were all missed). **Add a destination** is a proper menu
  inside its column. **Use this form** proposes the section that shows this
  form, not the first form section it finds.
- **Proof**: a new script is named ("Scripts › Google Analytics 4 · Added"),
  and a count of details no longer looks like a link.
- **Search and AI checks**: pages are read once the preview has woken, so the
  first check no longer says pages "didn't answer"; the "Fixed" message goes
  away by itself; and changing an AI-crawler rule keeps its confirm bar in
  view, and no longer loses unsaved choices when the checks refresh.
- **Moving from WordPress**: after the import's changes are discarded or
  published, the report says so and offers to start again; "Put it online" is
  a button like its neighbours.
- **Brand**: material says where it will be kept before and after saving;
  voice examples name their page ("Home page"); colour cards line up.
- **Click to edit**: "Which one did you mean?" can be closed (a Close button,
  Escape, or a click elsewhere), and focus returns to the page. Menus and
  popovers across the app now take focus when they open.
- **Online**: set-up ends by saying its settings are a change waiting in
  Proof, with one press to publish just that; the address has a labelled
  Copy button.
- **Site settings**: the Save bar no longer covers the next section.
- **The assistant**: an empty pane offers to continue the last conversation.
- **Inbox**: "Test" means a submission from the app's own preview or "Send a
  test", not any submission from the same computer.
- Smaller things: the suggested publish note names the home page "Home
  page"; generated file names end on a whole word; the answer under "Try an
  address" has no stray space; the editor's address box shows the whole
  address.

### Changed

- Agent-readable pages and the per-crawler switch are marked built, for
  Astro sites with the site kit.

## 0.1.2 — 2026-11-24

### Fixed

- **Redirects are no longer read as page links.** The Search and AI checks
  and Proof's "things to check" reported every old address in the redirects
  list as a broken link, and **Point it at the new address** rewrote the
  redirect itself. The list and the host files written from it are now left
  out of link checks, and a fix can never edit them. A real broken link in a
  page still gets its fix.
- **Brand: material added after the brand is saved can be read.** New files
  are offered as "new files to read" whenever there are any, and stay offered
  across a restart.
- **The Brand screen opens at once** instead of staying blank while it reads
  the site's styles.
- **From a WordPress move to its redirects**: "Review redirects" opens the
  review with the import's old addresses already chosen, and a list that
  already has redirects says how many of them are still waiting.
- A command whose output is cut short (`galley starters | head`) ends quietly.
- `galley mcp config` prints the `npx -y galley-cms mcp …` form first.
- Wording: the path of a redirect loop, the contrast notes and type sample on
  the Brand screen, the summary of the Search and AI checks, and the WordPress
  report (no command-line option in the app's text; it says when entries were
  left out).

### Changed

- Redirects, the brand set-up and the Search and AI checks are no longer
  marked "new, in final checks".

## 0.1.1 — 2026-11-24

### Added

- **Your own domain** for a site that is online: **Online › Use your own
  domain…** in the app, `galley domain <hostname>` and
  `galley deploy --domain <hostname>` on the command line. Galley shows what
  will change first, never replaces a DNS record, waits until the address
  answers over HTTPS, and detaches only an address it attached itself. On
  Cloudflare the domain has to be in the same account as the site; on Vercel
  you're shown the DNS record to add. New optional settings: `deploy.domain`
  and `deploy.defaultUrl`.

### Changed

- The packages describe Galley as an open-source AI CMS **for static sites**:
  Astro fits deepest, and Docusaurus, Nuxt, Next.js, SvelteKit, Eleventy, Hugo
  and Jekyll are recognised by their conventions.
- The documentation, the quickstart and the starters' READMEs start from
  `npm create galley@latest` and `npx galley-cms`; running from a clone is in
  `CONTRIBUTING.md`, for people changing Galley itself.
- A site's live address stays the one you chose: a deploy no longer replaces
  an own domain with the host's default address.

### Known problems (fixed in 0.1.2)

- The Search and AI checks, and Proof's "things to check", read the redirects
  list as page links and report every old address as a broken link. Don't use
  **Point it at the new address** or **Fix all** on those findings: it
  rewrites the redirect.
- `galley starters | head` (any command whose output is cut short) ends with
  an error message.

## 0.1.0 — 2026-11-23

The first release, on npm as `galley-cms` and `create-galley`.

### Engine (`@galley/core`)

- **Detection without configuration**: framework, package manager, dev and
  build commands, collections, fields, page sections, URL patterns, media
  folders and the live address, read statically — no site code is run.
- **The Astro adapter**: `astro.config.*`, the content config and its zod
  schemas (glob and file loaders, legacy collections, Starlight's loaders,
  discriminated unions as page sections), and dynamic routes in `src/pages`.
- **Convention adapters** for Eleventy, Hugo, Jekyll, Next.js, Nuxt,
  SvelteKit and Docusaurus, and a generic markdown fallback.
- **The public adapter API** (`GalleyAdapter`, `AdapterContext` and its
  helpers, `defineAdapter`, `conventionAdapter`), with site adapters loaded
  only when `galley.config.json` names them.
- **Schema inference** from the files, with the precedence config > schema >
  inferred.
- **`galley.config.json`**: strict validation with readable errors, and a JSON
  Schema generated from the same definition.
- **Surgical edits**: YAML scalars spliced at their byte range, structural
  edits through the YAML document API, JSON indentation kept, body edits that
  refuse ambiguity, TOML read-only.
- **Click-to-edit resolution** that returns unique, ambiguous or none — never
  a guess.
- **The workspace**: contained paths, a closed write surface per mode, atomic
  writes, change sets with field-level changes, discard, publish (commit and
  push, or a branch and a pull request), undo a publish (`git revert`), pull,
  history, checkpoints, an outside-edit watcher.
- **The preview**: the site's own dev server behind a proxy that keeps hot
  reload, removes frame blocking and adds the overlay; a baseline proxy for the
  deployed site.
- **The assistant**: Anthropic's Messages API with tools, content and build
  modes enforced by the engine, one-question clarification, per-turn undo,
  prompt caching, a plain fallback request profile, settings, secrets and
  usage estimates.
- **Image generation**: OpenAI and Google providers (unverified against the
  live services) and an offline placeholder provider.

### Server, CLI and UI

- **`@galley/server`**: every route of the HTTP API, Server-Sent Events, the
  UI with a strict Content Security Policy, local mode (loopback and a session
  token) and hosted mode (a password, signed cookies, rate-limited sign-in),
  Host and Origin checks, white-label branding.
- **`galley-cms`**: `galley [path]`, `serve`, `init`, `doctor`, `new`, `mcp`,
  `version`, and `desktop` for the desktop app; a single-file bundle build.
- **`@galley/web`**: the shell, Sites (open, clone, create), site home,
  settings, version history and the editor's container. The content form,
  media library, chat, proof, preview pane and new-site screen are in
  progress.
- **`@galley/overlay`**: the script in the preview that outlines, reports
  clicks and allows retyping in place.

### Around it

- **The desktop app** (Tauri 2): runs the server privately, a native folder
  picker, clean shutdown of the server and its dev servers. Built and tested
  on macOS; installers unsigned.
- **`@galley/mcp`** (in progress): Galley over the Model Context Protocol —
  the built-in assistant's tools for any MCP client, over stdio
  (`galley mcp`) or Streamable HTTP at `/mcp` with a Bearer token.
- **`@galley/astro`** (in progress): an optional Astro Dev Toolbar app that
  shows whether Galley is running and opens the current page in it.
- **`@galley/adapter-kit`**: sixteen conformance checks for adapters, as a
  vitest helper and a command-line checker; a worked Eleventy example.
- **The Astro starter**: sixteen section types, a blog, a team, data files for
  every piece of interface text, one theme file and a content guide.
- **The container**: a `Dockerfile` and `docker-compose.yml` for hosted mode
  (not built yet).
- **The website and documentation**, which check themselves against the code
  on every build.
