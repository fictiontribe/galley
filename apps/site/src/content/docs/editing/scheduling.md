---
title: Schedule a publish
navTitle: Schedule a publish
description: Schedule a page or post from its own page, or the rest from the Publish window. A scheduled release goes live as it was when you scheduled it, and later edits wait. Or filter future-dated posts automatically with @galleycms/astro.
group: editing
order: 7.5
---

For people who edit a site. You can publish changes straight away or choose a future date and time so a launch, announcement or campaign goes live on schedule.

## Schedule a page or post

1. Open the page or post, and press **Schedule…** beside **Publish** in its top bar.
2. Pick a **Day**, a **Time** in steps of 15 minutes, and a **Time zone** (your browser's, to start with). A time less than a minute away is refused.
3. The window says when it goes live and what goes: *Goes live Fri 18 Dec, 09:00 (Europe/Berlin, UTC+1). Publishes it and the 1 image it uses, nothing else.*
4. Press **Schedule for Fri 18 Dec, 09:00**.

It goes live as it is now, with the new images it uses, read at that time. When it links to new posts that aren't live yet, the window offers **Schedule both** for the same time, and they go live together. Open a scheduled post and its buttons read **Publish now** and **Reschedule…**. The window shows *Now: Fri 18 Dec, 09:00.* and offers **Move to** a new time.

## Schedule the rest from Publish

Proof's Schedule covers what isn't a page's or a post's own file: data files, forms, settings, code and new images no waiting page or post uses.

1. Make your edits as usual. Each change that isn't a page or post lands in **Proof**.
2. Press **Publish** in the top bar, on any screen but a page's or a post's.
3. Press **Schedule…** at the bottom left of the window. **Back** returns to publishing now.
4. Pick a **Publish date** and **Publish time** (shown in your browser's local timezone).
5. Check the note for Version history. With more than one change, untick any under **What goes** that you want to leave in Proof.
6. If the site is connected to Cloudflare or Vercel, leave **Deploy automatically after publishing** ticked so the live site rebuilds as soon as the release commits.
7. Press **Schedule 3 changes** (the number is yours).

Galley seals the chosen files into a scheduled release, as they are at that moment. Your files stay as they are. In Proof they move from the list of changes to the **Scheduled** list, so you can keep editing and publishing other pages without sending the release out early.

## Edit a scheduled page

You can keep editing a page after you schedule it. The release still goes live as it was when you scheduled it, and your later edit waits in Proof for the next publish. Proof marks the release **Changed since it was scheduled**, and marks the file too when you open the release's file list, so you see it before its time. To put your latest edit live at that time instead, unschedule the release and schedule it again.

While a release is scheduled, its files are its own. **Publish** and **Discard all** leave them alone, and publishing or discarding one of them by itself is refused with the release's time. **Undo this publish** and **Get the latest** stop too when they would change a scheduled file. Unschedule the release first, or use **Publish now** on it.

## Manage scheduled releases

Upcoming scheduled releases appear in a **Scheduled** section on both **Proof** (even when no other changes are waiting) and **Version history**. A page's or post's release is named by its title, and links to it. Each release shows its note, local publish time and timezone, author, and the list of included files.

- **Publish now** puts the release live straight away, as it was when you scheduled it.
- **Reschedule** opens a dialog to pick a new future date and time.
- **Unschedule** cancels the release. Its changes, with any edits you made since, wait in Proof as ordinary changes. A release saved by an earlier version of Galley may have a file that isn't in Proof. Unschedule puts it back there, and if other changes wait in that file, it says so and changes nothing.

A release that couldn't be published shows **Failed**, with the reason under it, and its first button reads **Try again**. If the changes were published but the deploy after them failed, the release shows **Not live yet**. Its changes are in Version history, but the live site wasn't updated. **Try again** then runs only the deploy, and the release can't be rescheduled or unscheduled.

A release that was going live when the editor stopped shows as failed too, ready to try again. A running editor settles it at its next check, and one that starts again does so as it starts. If its changes had already been published, it shows as published instead, or as **Not live yet** when it was still to be deployed. When it was going live on another computer, the release is settled 15 minutes after that computer last showed it was still at work, which it does every minute while a release goes live.

## How due releases publish

When a Galley server (local or hosted) is running, a background scheduler checks for due releases every 15 seconds. When a release's time arrives, Galley publishes that release's files as they were when you scheduled them, and nothing else. It never writes over the files you're editing: edits made since, and every other change in Proof, keep waiting. Then it deploys the site when the release is set to.

If someone published one of the release's files after you scheduled it, the release doesn't go live, so their version isn't written over. It shows **Failed** with the reason.

On a site set to **Send for review**, a release is sent for review at its time instead: a pull request of its own, with the files as they were scheduled. Nothing goes live until a developer approves it, and Galley runs no deploy for it.

You can also inspect or run due releases from the terminal or CI:

```sh
galley schedule --list
galley schedule --run-due
```

A job that runs these beside the editor, with the same Galley home, needs Galley 0.5.4 or later too. An earlier version can't see the scheduled releases a later one keeps, and can't schedule new ones ([The Galley home](/docs/running/settings/#the-galley-home)).

## Future-dated entries in Astro (`publishAt` and `scheduledAt`)

If your site uses date fields in front matter (`publishAt` or `scheduledAt`), `@galleycms/astro/schedules` provides helpers to hide future-dated entries until their timestamp passes:

```ts
import { getCollection } from "astro:content";
import { filterPublished } from "../galley/schedules/index.js"; // vendored ("@galleycms/astro/schedules" is not on npm yet)

const posts = filterPublished(await getCollection("blog"));
```

`@galleycms/astro`'s visibility step automatically leaves future-dated entries — and rendered pages carrying `<meta name="galley:publish-at" content="2026-12-01T09:00:00Z">` — out of `sitemap.xml`, `llms.txt`, `llms-full.txt`, and Markdown twins until that date arrives.

For fully static sites that rely on front matter `publishAt` dates without a running Galley server, you can generate an hourly GitHub Actions rebuild workflow (`.github/workflows/galley-schedule.yml`) via `POST /api/sites/:siteId/schedules/workflow`.

## Next

- [Check and publish](/docs/editing/proof-and-publish/) — how Proof and Publish work.
- [Undo a publish and get the latest](/docs/editing/history/) — Version history and reverting releases.
- [The site kit](/docs/astro/site-kit/#scheduled-publishing) — `@galleycms/astro/schedules` reference.
