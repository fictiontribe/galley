# Locales

The web app's message catalogs. The English lives in the source, in message descriptors: an object
with a `defaultMessage` (in `intl.formatMessage(…)`, `message({…})`, a module constant, or any
helper's argument) or a JSX element with a `defaultMessage` attribute. `scripts/i18n/messages.mjs`
at the repo root makes these files from it.

- `en.json` holds every English message by id, with its description for translators and the files
  that use it. Generated.
- `messages.d.ts` lists the values each message takes, so `intl.formatMessage` type-checks them.
  Generated.
- `en-XA.json` is the pseudo-locale: every message accented, about 40% longer and in brackets, to
  show text that isn't translated or doesn't fit. Generated.
- `<tag>.json` (`es`, `fr`, `pt-BR`, `ru`, `uk`, `ja`, `zh-Hans`) are the translations.
- `converted.txt` lists the areas whose text has moved here (see `scripts/check-literal-text.mjs`).

## Commands

Run them in `packages/web`.

- `pnpm i18n:extract` writes an id into each new descriptor, then `en.json` and `messages.d.ts`.
- `pnpm i18n:compile` writes `en-XA.json`.
- `pnpm i18n:check` runs in `pnpm test`. It fails when the extraction is out of date, or a
  translation is malformed, doesn't parse, or takes other values or tags than its English. With
  `--strict` it also fails on missing, extra, stale and draft translations. A missing translation
  falls back to English at runtime.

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
When the English changes, the check counts the translation as stale until someone updates it and
its `source`. `draft: true` marks a translation still to be reviewed; drop it once it is. Plural
categories follow the language (Russian uses one, few, many and other), but the values and tags
must match the English.

## The server

The server's messages get their own catalogs in its `src/locales`, made by the same tool with the
same kind of ids, so they never ship to the browser.
