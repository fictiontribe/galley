/**
 * The language a request is answered in, decided once, before anything else
 * reads it (core app-language.ts `resolveLanguage`, the rule the web follows
 * too): the person's own choice (hosted: their account; local: the app's
 * settings), else the install's default (hosted: the settings an owner sets),
 * else the first of the browser's Accept-Language that the app has finished
 * (a preview language is used only when chosen), else English.
 *
 * The rest of the request runs inside it (core messages/language.ts): the
 * guards' refusals, the route, `app.onError`, and the work the request starts
 * (an assistant turn, a job). The person is the one the session cookie names,
 * whatever else authorizes the request: they are who reads the answer.
 */
import type { Context, MiddlewareHandler } from "hono";
import { acceptedLanguages, FINISHED_LANGUAGES, resolveLanguage, type AppLanguage, type SavedLanguage } from "@galley/core/app-language";
import { withLanguage, type LanguageScope } from "@galley/core/messages";
import type { RouteContext } from "./routes";
import { personFromCookie } from "./who";

async function savedLanguage(c: Context, ctx: RouteContext): Promise<SavedLanguage> {
  const { settings } = ctx.services;
  const stored: AppLanguage | null = await (settings.language ? settings.language() : settings.get().then((all) => all.language)).catch(() => null);

  // A local app has one person: their choice is also what work shared across requests (a site's notes, a cache) speaks.
  if (ctx.options.mode !== "hosted") return { own: stored, installDefault: stored };
  const install = ctx.options.install ?? null;
  const caller = install ? personFromCookie(c, ctx) : null;
  const own = caller?.kind === "person" ? (install!.store.account(caller.account.id)?.language ?? null) : null;

  return { own, installDefault: stored };
}

/** The request's language and the install's default; English when anything about it can't be read. `finished`: the languages a browser's may pick. */
export async function requestLanguage(c: Context, ctx: RouteContext, finished: ReadonlySet<AppLanguage> = FINISHED_LANGUAGES): Promise<LanguageScope> {
  try {
    const saved = await savedLanguage(c, ctx);

    return { language: resolveLanguage(saved, acceptedLanguages(c.req.header("accept-language")), finished), installDefault: saved.installDefault };
  } catch {
    return { language: "en", installDefault: null };
  }
}

/** Runs the rest of the request in its language. */
export function inRequestLanguage(ctx: RouteContext): MiddlewareHandler {
  return async (c, next) => withLanguage(await requestLanguage(c, ctx), next);
}

/** The language an account chose for itself, on a hosted install: what its e-mails are written in first (core `recipientLanguage`). */
export function accountLanguage(ctx: RouteContext, accountId: string): AppLanguage | null {
  const install = ctx.options.mode === "hosted" ? (ctx.options.install ?? null) : null;

  return install?.store.account(accountId)?.language ?? null;
}
