---
title: Publishing
description: Which branch and remote a publish goes to, commit or pull-request mode, pushing, the live addresses the proof compares with, and every message a publish can end with.
group: configuration
order: 3
---

This page is for developers. Publishing is `git commit` — and `git push`, or a branch and a pull request — so its settings are git settings, kept under `publish` in `galley.config.json`. The live addresses the proof compares with are under `urls`. The code is [`workspace/publish.ts`]({repository}/blob/main/packages/core/src/workspace/publish.ts).

## The settings

| Key | Default | Meaning |
| --- | --- | --- |
| `publish.mode` | `commit` | `commit`: commit on the current branch and push. `pull-request`: commit on a new branch, push it and open a pull request. |
| `publish.branch` | the branch checked out | Commit mode: publishing is refused unless the site is on this branch. Pull-request mode: the branch the pull request targets. |
| `publish.remote` | `origin` if it exists, else the first remote, else `null` | Which remote to push to. A name the repository doesn't have counts as no remote. |
| `publish.push` | `true` when there is a remote | `false`: commit only, never push. |
| `urls.production` | from the framework (`site` in the Astro config), `CNAME`, or `homepage` in `package.json` | The live site. |
| `urls.staging` | none | A staging deployment. When set, the side-by-side view compares with it instead of production. |

```json galley.config.json
{
  "urls": { "production": "https://www.harbourbakery.example", "staging": "https://staging.harbourbakery.example" },
  "publish": { "mode": "pull-request", "branch": "main" }
}
```

`publish.mode` can also be chosen per publish (`POST /api/sites/<id>/publish` takes `mode`), which is how the UI offers **Send for review** next to **Publish**.

## What a publish does

1. **Chooses the files**: the paths asked for, or everything pending. Paths under `.git/` or `node_modules/` and `.env` files are never committed, whatever is selected.
2. **Commits them** as the person publishing — App settings › You, which starts from this computer's git `user.name` and `user.email` (a site's own author in Site settings › Connections wins) — with the message they wrote (or one suggested from the changes) and a `Galley-Publish: 1` trailer. The site's own git hooks run, for up to five minutes.
3. **Pushes** to `publish.remote`, when there is one and `push` is on.

In pull-request mode, step 2 commits onto a new branch named from the message and the commit — `galley/reword-the-home-page-heading-1a2b3c4` — without touching the branch you are on; step 3 pushes that branch. Then Galley opens the pull request with the GitHub CLI if `gh` is installed and signed in for that host, and otherwise returns a compare link for GitHub, GitLab or Bitbucket (`pullRequestUrl` in the result).

```json
{"ok":true,"commit":"e594efa7066139db2a34144b7f06a3a7ecdb9c97","branch":"main","files":["src/content/blog/opening-hours.md"],"pushed":false}
```

**Undo this publish** is `git revert --no-edit` on that commit, committed as *Undo “…”* with the trailer, and pushed the same way.

A [scheduled release](/docs/editing/scheduling/) is committed from its files as they were scheduled, not from the working copy, so none of the site's commit hooks run and `commit.gpgsign` is ignored. It is pushed the same way, so a pre-push hook still runs. In pull-request mode it goes on a branch of its own.

## Who a version is recorded as

On your own computer it is the author above. On a [hosted editor](/docs/running/hosted/) where people sign in, author and committer are the signed-in person, by name and e-mail.

Some hosts refuse a commit whose author they don't know. Vercel, for one, can refuse to deploy a commit to a private repository when its author isn't a GitHub account in the Vercel team. The publish then succeeds and is pushed, and the live site doesn't change. For such a host, an owner of the hosted editor opens **Site settings › Advanced › Publishing author**, presses **Use one author for every version…** and gives the name and e-mail of an account the host accepts. It is off until then. With it on:

- Every publish, scheduled publish, version sent for review and undo has that author and committer.
- The person is named in a second trailer, under the first. Version history reads it back and shows them, not the shared author:

```text
Reword the home page heading

Galley-Publish: 1
Galley-Published-By: Robin Park
```

- Only the name is written, not the e-mail. Commits travel with every copy of the repository and can't be taken back.
- Lines that look like either trailer are taken out of the note a person writes, so a note can't name someone else. Someone who can push to the repository directly can write any trailer, as they can any author.

Versions published before it was turned on keep the author they had. The setting is kept by the editor, not in `galley.config.json`, and does nothing on your own computer.

## When it doesn't work

A failed publish never loses work: either nothing was committed and the files are as they were, or the commit was made and only the push failed (`pushError`). The messages, as the person sees them:

| Message | Means |
| --- | --- |
| There's nothing to publish. | No pending changes. |
| None of those files have changes to publish. | The paths asked for are clean. |
| This folder isn't under version control yet, so there's nowhere to publish to. … | No `.git`. Run `git init`. |
| The site isn't on a branch right now (someone checked out an older version), so there's nowhere to publish. … | Detached `HEAD`. |
| The site's version history is in the middle of another operation that was started outside the app. … | A merge, rebase, cherry-pick or revert is in progress. |
| Publishing is set to go to “main”, but the site is on “draft” right now. … | `publish.branch` differs from the checked-out branch (commit mode). |
| The site's own checks stopped the publish, so nothing was published. Fix what they report, then try again. | A git hook failed; its output is in `detail`. |
| The site's own checks took too long, so nothing was published. Try again. | A hook ran for over five minutes. |
| Someone else published first — pull the latest and try again. | The push was rejected as non-fast-forward. `POST /api/sites/<id>/pull` runs `git pull --ff-only`. |
| The code host doesn't allow changes to go straight to this branch. Publish as a pull request instead. | Branch protection. Use pull-request mode. |
| The code host didn't accept your sign-in. Make sure you're signed in to it on this computer, then publish again. | No or bad credentials for the remote. |
| Couldn't reach the code host. Your change is saved on this computer — check your connection and publish again. | Network. |
| The very first version of a site can't be sent as a pull request. Publish it directly once, then pull requests will work. | Pull-request mode in a repository with no commits. |
| Pull requests need the site to be connected to a code host, and this one isn't. … | Pull-request mode without a remote. |

## Next

- [The working tree is the draft](/docs/concepts/working-tree/).
- [Media](/docs/configuration/media/).
