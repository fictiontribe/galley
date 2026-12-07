# Locales

The web app's message catalogs. The English lives in the source, in message descriptors: an object
with a `defaultMessage` (in `intl.formatMessage(…)`, `message({…})`, a module constant, or any
helper's argument) or a JSX element with a `defaultMessage` attribute. `scripts/i18n/messages.mjs`
at the repo root makes these files from it.

- `en.json` holds every English message by id, with its note for translators and the files that
  use it. Generated.
- `messages.d.ts` lists the values each message takes, so `intl.formatMessage` type-checks them.
  Generated.
- `en-XA.json` is the pseudo-locale: every message accented, about 40% longer and in brackets, to
  show text that isn't translated or doesn't fit. Generated.
- `<tag>.json` (`es`, `fr`, `pt-BR`, `ru`, `uk`, `ja`, `zh-Hans`) are the translations.
- `converted.txt` lists the areas whose text has moved here, and `literal-text-baseline.txt` how
  much literal text each folder still has. `scripts/check-literal-text.mjs` fails on any text left
  in a converted area, and on a folder whose count is off its baseline: more fails, and so does
  less until the same change lowers the number with
  `node scripts/check-literal-text.mjs --update-baseline`.

## Commands

Run them in `packages/web`.

- `pnpm i18n:extract` writes an id into each new descriptor, then `en.json` and `messages.d.ts`.
  It also moves a `description` field into an `i18n:` comment (see below), and names the messages
  whose English changed since the last `en.json`: their translations need doing again.
- `pnpm i18n:compile` writes `en-XA.json`.
- `pnpm i18n:check` runs in `pnpm test`. It fails when the extraction is out of date, or a
  translation is malformed, doesn't parse, takes other values or tags than its English, or is stale
  without being a draft. It also fails an English plural whose `one` branch says no number
  (`one {Read it}`): that means exactly one, but in Russian and Ukrainian `one` also covers 21, 31
  and 101, so write `=1 {Read it}`. A `one` branch with `#` is right. A word that agrees with a
  number shown outside the message takes `=1` too, with a note asking for every plural form. With `--strict` it also fails on missing, extra, stale and draft
  translations. A missing translation falls back to English at runtime.
- `pnpm i18n:restamp <tag> <id>…` is for a reviewer who checked those translations against
  today's English: it sets their `source` to its hash, and with `--reviewed` drops their `draft`.
  `--all` instead of ids takes the whole catalog. It refuses a translation that doesn't parse or
  takes other values than its English.

## Notes for translators

Give each message a note: what it is (a button, a toast title, a screen reader label), where it
shows, and what each value holds. Write it as a comment that starts with `i18n:`, right before
the descriptor or the call that takes it, or above the property, JSX attribute, constant or
`return` it is given to:

```tsx
// i18n: Toast title after Discard all.
title: intl.formatMessage({ defaultMessage: "Changes discarded" }),

label={/* i18n: Top bar button that opens Proof. */ intl.formatMessage({ defaultMessage: "Proof" })}

/* i18n: Where the Publish button would be, for a Contributor (who may not publish). Editor and
   owner are roles. */
export const NO_PUBLISH_LINE = message({ defaultMessage: "An editor or owner publishes." });
```

A note is one comment: one `//` line, or a `/* i18n: … */` block (a JSDoc block works too) when
it needs more lines. A comment on the next line, like a `// TODO` or a directive, is not part of
it. The marker is exactly `i18n:`, in lower case with the colon right after it; the check fails
on `I18n:` or `i18n :`, which would otherwise be plain comments. Extract puts the note in
`en.json`, and the minifier drops the comment, so it never reaches the people using the app.
Don't use a `description` field: it would ship to every one of them. The check fails on one
(extract moves it into a comment), and on an `i18n:` comment that sits anywhere else, where no
message would claim it.

## Ids

Extract writes an id once, and the id never changes after that, even when the English does. Don't
edit one. To give a changed meaning a new id, so every translation gets redone, delete the id and
run extract again. A copied descriptor keeps its id: with the same English the two merge, with
different English extract fails until you delete the copy's id.

## Translations

```json
{ "k3x9q2mf": { "message": "Сохранено", "source": "1a2b3c4d", "draft": true } }
```

`source` is the first 8 hex digits of the SHA-256 of the English the translation was made from.
When the English changes, the translation is stale until someone updates it and its `source`
(`pnpm i18n:restamp` writes the hash, so nobody computes it by hand). A stale translation would
show the old meaning as if someone had checked it, so the check fails on one, unless it is a
draft. When you change English, either get it translated again, mark the stale translations
`draft: true` (they still show), or delete them (the English shows). `draft: true` marks a
translation still to be reviewed; `pnpm i18n:restamp <tag> <id>… --reviewed` drops it once it
is. Plural categories follow the language (Russian uses one, few, many and other), but the
values and tags must match the English.

## When a language doesn't load

Each catalog is its own chunk, loaded the first time its language shows. If it doesn't arrive
(offline, or a newer build replaced it), the app shows English, a toast says so in English, and
the next focus of the window or choosing the language again tries again. Some browsers keep a
failed dynamic import for the life of the page, and a chunk a newer build replaced never comes
back, so a retry can keep failing: the toast tells people to reload the page if it does.

## The server

The server's messages have their own catalogs, in `packages/core/src/locales` (its README), made by
the same tool with the same kind of ids from core's, the server's and import-wordpress's sources.
They never ship to the browser: `scripts/i18n/check-web-bundle.mjs` fails CI if one does.
