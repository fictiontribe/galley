---
title: Settings, secrets and the Galley home
navTitle: Settings and environment
description: What Galley keeps in its home folder, how API keys are stored and which one wins, and where the environment variables are listed.
group: running
order: 3
---

This page is for developers and operators. Galley keeps no database. Per-computer state lives in one folder, the **Galley home**; per-site configuration lives in the site, in `galley.config.json`.

## The Galley home

`GALLEY_HOME`, default `~/.galley`. The CLI and the desktop app use it the same way, so they see the same sites and settings when they share a home. A hosted install's home is its **data folder** (`/data` in the image): the same settings and keys, plus its one site and its own state, and no sites list — see [what is kept where](/docs/running/hosted/#what-is-kept-where).

| Path | What | Written |
| --- | --- | --- |
| `settings.json` | model, effort, image and video choices, your name and email for publishes, theme, preview limits | from App settings |
| `secrets.json` | shared keys saved from App settings — readable by you only (0600) | from App settings |
| `usage.jsonl` | one line per assistant or image request: model, token counts, estimated cost | after each request |
| `sites.json` | the sites list: id, name, folder, group, pin, note, last opened | when a site is added, filed or opened |
| `state/<site id>/` | per site: assistant conversations (`threads/`), form submissions (`submissions/`), deployments, the redirects record, large brand material (`brand/`), the last import, review requests, send-backs and approvals (`workflow/`), scheduled releases (`releases.json`), and the site's own keys and author (`secrets.json`, 0600) | as you work |
| `schedules/` | where Galley 0.5.3 and earlier kept each site's scheduled releases. Galley 0.5.4 moves a site's list to `state/<site id>/releases.json` and leaves a folder with a note (`README.txt`) in its place | the first time a site's scheduled releases change or run |
| `sites/<repository name>/` | sites cloned or created here, unless `GALLEY_SITES_DIR` points elsewhere | clone, create |
| `plugins/` | plugins added with `galley plugin add` | `galley plugin` |
| `tmp/candidates/` | generated images not saved to a site yet | image generation |
| `session.key` | the key session cookies are signed with — 0600 | first start |
| `install.json`, `keys/`, `site/` | a hosted install only: its state (the accounts, with their passwords' hashes), its own deploy key, the site's copy | first run |

Removing a site from the list (`DELETE /api/sites/<id>`) forgets its entry, its own keys and author; its folder stays on disk.

Every copy of Galley that shares a home must be 0.5.4 or later once one of them is: the desktop app, the CLI, a server, and any job that runs `galley schedule --run-due`. An earlier copy finds no scheduled releases in the folder left in their old place, so it publishes nothing from there, and it can't schedule new ones. Leave that folder where it is.

## Secrets

The keys Galley uses: Anthropic for the assistant; OpenAI or Google for images (the Google key also [runs the assistant on Gemini](/docs/reference/assistant/#run-it-on-gemini-instead), if you choose that); Cloudflare or Vercel for putting sites online; OpenRouter (through its plugin) for images and videos. For every key the order is:

1. **the site's own key** (Site settings › Connections), so a client's site bills the client;
2. **the environment** the app was started from;
3. **the shared key** saved in App settings.

| Secret | Environment | Shape checked when saved |
| --- | --- | --- |
| Assistant | `ANTHROPIC_API_KEY` | starts with `sk-ant-` |
| OpenAI images | `OPENAI_API_KEY` | starts with `sk-` (and isn't an Anthropic key) |
| Google images, and the assistant on Gemini | `GEMINI_API_KEY`, then `GOOGLE_API_KEY` | one word, 20 characters or more |
| Cloudflare | `CLOUDFLARE_API_TOKEN` | checked with Cloudflare before it is saved |
| Vercel | `VERCEL_TOKEN` | checked with Vercel before it is saved |

Secrets never cross the HTTP boundary: Settings receives whether each key is configured, where it came from, and its last four characters. Every value the process has handled is scrubbed from error messages and logs, along with anything shaped like a key. Keys are kept in owner-only files, **not yet in the operating system's keychain** — the desktop app included ([Desktop app](/docs/running/desktop/)).

## Environment variables

Every variable the server, the engine, the CLI, the plugins and the site kit read is in [Environment variables](/docs/reference/environment/), checked against the source on every build of this site. Command-line options beat variables; variables beat defaults.

A hosted install's own variables — its three addresses, the starting values first run would otherwise ask for, health, logs, stopping and backups — have a section of their own there: [A hosted install](/docs/reference/environment/#a-hosted-install). Its starting values are used once, so what someone changes in the app afterwards stays changed. The variables for creating one from this computer are under [Hosting the editor online](/docs/reference/environment/#hosting-the-editor-online).

For development inside the repository, `pnpm dev` runs the server from source and opens the site in `GALLEY_SITE` (or the current folder), with state in `./.galley-home` unless `GALLEY_HOME` is set.

## Next

- [Security model](/docs/running/security/).
- [Run a hosted install](/docs/running/hosted/).
