---
title: Check and publish
description: A page or post goes live from its own page, on its own. Proof lists every other change waiting to be published, marked up beside the live site; put back what you don't want, then publish the rest.
group: editing
order: 7
---

For people who edit a site. A page or post goes live from its own page, on its own: **Publish** or **Schedule…** in its top bar. Every other change, yours, a colleague's or the assistant's, waits in **Proof** until someone presses **Publish** there. That covers data files, forms, settings, code and new images no waiting page or post uses.

## Publish a page or post

A page or post goes live with the new images it uses and nothing else that waits, so another writer's half-finished post stays where it is.

1. Open the page or post, and press **Publish** in the top bar.
2. The window says where it goes live and what goes: *Goes live now at lowfield.studio/blog/roof/. Publishes it and the 1 image it uses, nothing else.* With an assistant key set, it suggests a **Note for version history**.
3. Press **Publish**. A draft field that is on is turned off, both in what goes live and in the page itself.

When it links to new posts that aren't live yet, such as an author you have just added, it can't go live alone. The window names them and offers **Publish both**, or **Publish all 3** when there are more. They go live together, in one version. When one of them can't go yet, the window says why and links to it.

Forms publish from Proof, with the site's other files. A page that shows a new form can't go live before it: publish the form from Proof first. An edit to a form that is live already stays in Proof when a page that shows it goes live.

To throw away a page or post's work, press **Discard changes…** in its top bar. The window says what goes: a new page goes with the new images only it uses, an edited one goes back to its live version, and a deletion is undone. New images that other work uses stay. A page in a scheduled release can't be discarded: unschedule it first, from its release in Proof.

A deleted page or post still opens on its own screen, from its collection, from site home or from Proof. It shows the page as it is live now, read-only, with its **Publish** and **Discard changes…**: publishing takes it off the site, and discarding brings it back.

If the post changed while the window was open, or another release holds an image it uses, nothing goes live and the window says why. Only editors and owners publish: a contributor sees **Only editors and owners publish posts.** where the buttons would be. [Schedule a publish](/docs/editing/scheduling/) covers **Schedule…**.

## Check your changes

1. Press **Proof** in the top bar (its number is how many changes are waiting).
2. The list on the left has one row per file: **Edited**, **New** or **Deleted**, and for a code file how many lines changed. Choose one. Under it, **Waiting on their own pages** lists the pages and posts that wait, each a link to its own page, where it is published. Proof's **Publish** leaves them as they are.
3. **What changed** shows each field in the site's own words — the section and field, the old words struck through and the new ones written in.

<figure class="frame" style="padding: clamp(12px, 3vw, 28px); margin-block: 0 1.15em"><img src="/docs/proof-what-changed@1x.webp" srcset="/docs/proof-what-changed@1x.webp 1x, /docs/proof-what-changed.webp 2x" alt="Proof's detail for The atelier, Edited — Changed the heading: under What changed, Photo and text › Heading with the word three struck through and two written in, beside the Show as stored and Put back buttons." width="870" height="260" loading="lazy" decoding="async"></figure>

4. **On the page** shows the page with your changes beside the live site — once the site's live or staging address is set in **Site settings › Addresses**. Until then it says **No live site to compare with.** **Source** shows the file itself.

## Put back what you don't want

- **Put back**, beside a field, undoes just that change.
- **Discard**, on a row, throws away every change to that file.
- **Discard all** throws away everything waiting. It asks first — **Discard 8 changes?** — and says what goes; what's already published stays.

## Publish the rest

1. Press **Publish** in the top bar, on any screen but a page's or a post's.
2. Check the window: **Note for version history** is one line in plain words (with an assistant key set, it suggests one). With more than one change, untick under **What goes** anything you'd rather keep back.
3. Press **Publish 3 changes** (the number is yours), or Enter in the note. **Not yet** closes the window and publishes nothing.

<figure class="frame" style="padding: clamp(12px, 3vw, 28px); margin-block: 0 1.15em"><img src="/docs/publish-dialog@1x.webp" srcset="/docs/publish-dialog@1x.webp 1x, /docs/publish-dialog.webp 2x" alt="The Publish 3 changes? window: a line saying it saves the changes as a new version on this computer, a suggested note for version history, three ticked changes under What goes — Home page, Journal and The atelier — and the buttons Not yet and Publish 3 changes." width="520" height="473" loading="lazy" decoding="async"></figure>

What happens next depends on how the site is set up. When the publish goes through, the window closes and a note in the corner says which, with **Undo** and **Version history** beside it:

- **Published** — the changes are live; the site usually updates within a minute.
- **Published on this computer** — saved as a new version here; the site isn't set up to send versions to a host yet. [Put the site online](/docs/editing/online/) to give it an address.
- **Sent for review** — on sites set to **Send for review**, a developer approves the changes before they go live. The button reads **Send for review**.
- **Published here** — on a site that is online but puts changes live only when asked, the window stays open and says so, with **Put live** beside it.

Every publish is a version you can undo, from that note or later: [Undo a publish](/docs/editing/history/).

## Share before you publish

On a site that is [online](/docs/editing/online/), **Share a preview link** puts the site as it is now — your changes included — at an address of its own, without touching the live site.

## If something's different

- **"Couldn't publish."** Your changes are safe here. The window says why; **Try again** once it's fixed.
- **"Saved, not live yet."** The new version is saved here but didn't reach the site's host. The status bar offers **Send now** when it can.
- **"Publishing is paused."** The repository has newer versions: someone published from elsewhere. Publishing waits so nothing is overwritten; press **Get the latest**, then publish again.
- **"Publishing is paused"**, naming a page. The newer versions change a page you have changed too, and Galley can't join the two. Getting the latest would be refused for the same reason, so the window offers **Review in Proof** instead: discard your change to that page (Proof shows it, so you can copy what you wrote first), get the latest versions, then make the change again.
- **"Nothing to publish."** Everything already matches the live site.
