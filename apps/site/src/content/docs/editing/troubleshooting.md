---
title: When something goes wrong
description: The situations editors meet most — the preview stopped, a change didn't save, publishing didn't finish — what each means and what to do. Your work is almost always safe.
group: editing
order: 9
---

For people who edit a site. First, your work is almost certainly safe: changes are kept in the site on this computer as you make them, not in the browser window. Closing the app, losing the connection or a failed publish doesn't lose them — they wait in Proof.

Many messages have a **Technical details** line. You don't need to read it, but copy it when you ask for help.

## The page in the middle is blank or stopped

The preview is your site running on this computer.

- **The preview is off.** Press **Start preview** in the editor, or find it with **Search** (⌘K). It starts by itself when you open the editor.
- **Preparing the preview…** or **Starting the preview…** The first start can take a few minutes. Wait.
- **The preview stopped.** Press **Restart preview** once. If it stops again, a recent change to the site's design or settings is usually the cause: send the technical details to whoever looks after the site. You can keep editing in the form meanwhile.
- **Waking the preview…** Previews nobody has used for a while are stopped to keep the computer quick; it starts again by itself.

## A change didn't save

- **"This file changed since you opened it, so your edit wasn't saved."** Someone — or the assistant — changed the same page at that moment. Reopen the page and make the change again.
- **A field shows a red message under it.** It says what's wrong — a required field is empty, a link leads nowhere. Fix it there.

## Publishing didn't finish

- **"Couldn't publish."** Your changes are safe. The window says why; **Try again**.
- **"Saved, not live yet."** The version is saved here but didn't reach the site's host. **Send now** in the status bar sends it when the connection is back.
- **"Publishing is paused."** The repository has newer versions: someone published from elsewhere, and nothing was overwritten. Press **Get the latest**, then publish again. If the newer versions change a page you have changed too, the window names it and offers **Review in Proof** instead: discard your change to that page (Proof shows it, so you can copy what you wrote first), get the latest, then make the change again.

## The app itself

- **"Can't reach the app's server."** The part of the app that does the work stopped. Start it again (or ask whoever runs it), then **Try again**.
- **Live updates paused — reconnecting.** The connection dropped for a moment and comes back by itself.
- **Live updates paused — move the pointer or press a key to reconnect.** The connection dropped while nobody had touched the window for five minutes, so the app stopped asking for it. It asks again as soon as you are back.
- **"Sign in to continue."** On a hosted editor, sign in again, with your e-mail and password or **Sign in with …** ([Sign in to a hosted editor](/docs/editing/signing-in/)). On your own computer: **"Open the link printed when the app started to continue."**

## Still stuck

Every message, grouped by situation, is in [Messages in the app](/docs/reference/messages/). For the assistant: [Ask the assistant](/docs/editing/assistant/#if-somethings-different). For whoever looks after the site: [Troubleshooting for developers](/docs/reference/troubleshooting/).
