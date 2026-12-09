# Server-side locales

The catalogs for what the engine and the server tell people: errors, refusals, e-mails. One catalog
for core, server and import-wordpress (`"i18n"` in core's package.json names the other two), made by
the web's tool, `scripts/i18n/messages.mjs`, with the same ids, notes, stale hashes and checks as
`packages/web/src/locales` (its README says how they work). Run the commands in `packages/core`:
`pnpm i18n:extract`, `pnpm i18n:compile`, `pnpm i18n:check` (part of `pnpm test`),
`pnpm i18n:restamp`.

These files never reach the browser: only `src/messages/language.ts` imports them, and the web never
imports it. `scripts/i18n/check-web-bundle.mjs` fails CI if a server translation shows up in the
built web app.

## Writing a message

```ts
// i18n: {limit} is a number of characters.
throw new GalleyError("invalid", say({ defaultMessage: "Keep the name under {limit} characters." }, { limit: NAME_LIMIT }));

export const LINK_REFUSED = say({ defaultMessage: "This link doesn't work any more." });
if (error instanceof GalleyError && error.says(LINK_REFUSED)) …

throw new GalleyError("invalid", english("--from and --to are the same issuer: nothing to move."));
```

`say` makes a `Said`, a sentence not yet put into anyone's language; `english` is text only an
operator reads at a terminal (start-up settings, the `galley accounts` commands, MCP), never
extracted. A `GalleyError` keeps its `Said` for the person and its English as `message`, so logs,
the command line and agents read English. Whole sentences only: a count is an ICU plural, another
sentence is a nested `Said` value, and no English words are passed as values. Compare errors with
`says`, never by their English.

## Which language

`server/src/language.ts` decides each request's language once: the person's own choice (their
account on a hosted install; the app's settings locally), else the install's default, else the
browser's Accept-Language among the app's languages, else English. The request, and the work it
starts, run in it (`withLanguage`). An error is said in it where the server answers; text kept for
later (a job's status) is said when it is written (`speak`). Text kept for everyone (a site's notes,
a cache, the preview) is said in the shared language (`inSharedLanguage`): the install's default (on
a local app, its own language), else English. So is every commit message the app writes: the
suggested publish note, the one made when someone publishes without writing one, and a scheduled
release's, whoever publishes, since the site's history is read by everyone. An e-mail is written in
its recipient's language (`recipientLanguage`): their own choice, else the install's default, else
the language of the request that sent it. Outside any request: English.
