/**
 * Which language the work in progress speaks, and the catalogs that say a
 * message in it. Server-side only: this module holds every language's words,
 * so nothing the web imports may import it (scripts/i18n/check-web-bundle.mjs
 * fails the build if any of them reaches the browser).
 *
 * The server decides a request's language once (server/src/language.ts) and
 * runs the request in `withLanguage`, the way it runs it in `withCaller`: the
 * work the request starts (an assistant turn, a job) keeps it. An error stays
 * a Said until the server answers, and is formatted there; text kept for later
 * (a job's status) is formatted when it is written, by `speak`, in the
 * language of whoever's work it is. Outside any request: English.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { PSEUDO_LANGUAGE, SOURCE_LANGUAGE, type AppLanguage } from "../app-language";
import es from "../locales/es.json" with { type: "json" };
import fr from "../locales/fr.json" with { type: "json" };
import ja from "../locales/ja.json" with { type: "json" };
import ptBR from "../locales/pt-BR.json" with { type: "json" };
import ru from "../locales/ru.json" with { type: "json" };
import uk from "../locales/uk.json" with { type: "json" };
import zhHans from "../locales/zh-Hans.json" with { type: "json" };
import pseudo from "../locales/en-XA.json" with { type: "json" };
import { englishOf, formatText, isSaid, type Said } from "./said";

/** One language's translations, keyed by message id. */
export type Catalog = Readonly<Record<string, string>>;

/** The message strings of a catalog file (`{ [id]: { message, source, draft? } }`); an entry that isn't one is skipped. Drafts count: a rough translation reads better than English. */
export function catalogMessages(file: unknown): Catalog {
  const messages: Record<string, string> = {};
  if (typeof file !== "object" || file === null) return messages;
  for (const [id, entry] of Object.entries(file)) {
    if (typeof entry === "object" && entry !== null && "message" in entry && typeof entry.message === "string" && entry.message !== "") messages[id] = entry.message;
  }
  return messages;
}

const FILES: ReadonlyArray<readonly [Exclude<AppLanguage, "en">, unknown]> = [
  ["es", es],
  ["fr", fr],
  ["ja", ja],
  ["pt-BR", ptBR],
  ["ru", ru],
  ["uk", uk],
  ["zh-Hans", zhHans],
  [PSEUDO_LANGUAGE, pseudo],
];
const catalogs = new Map<AppLanguage, Catalog>(FILES.map(([language, file]) => [language, catalogMessages(file)]));

/** Tests only: what `language` says instead of its catalog file (null: the file's again). */
export function setCatalogForTests(language: Exclude<AppLanguage, "en">, catalog: Catalog | null): void {
  const file = FILES.find(([tag]) => tag === language)?.[1];
  catalogs.set(language, catalog ?? catalogMessages(file));
}

/** Dates, numbers and plural rules come from the language itself; the pseudo-language is English underneath. */
function formattingLocale(language: AppLanguage): string {
  return language === PSEUDO_LANGUAGE ? SOURCE_LANGUAGE : language;
}

/**
 * `said` in `language`. Never throws: a message with no translation, or one
 * that can't be formatted with these values, is said in English; English that
 * can't be formatted comes back as written. Nested sentences are said in the
 * same language.
 */
export function format(said: Said, language: AppLanguage): string {
  if (said.kind === "english") return said.text;
  const translated = said.id === undefined ? undefined : catalogs.get(language)?.[said.id];
  if (translated === undefined) return englishOf(said);
  const values = Object.fromEntries(Object.entries(said.values).map(([name, value]) => [name, isSaid(value) ? format(value, language) : value]));
  return formatText(translated, formattingLocale(language), values) ?? englishOf(said);
}

/** Whose language the work in progress speaks, and the install's default (for e-mails, and work shared by everyone). */
export interface LanguageScope {
  readonly language: AppLanguage;
  readonly installDefault: AppLanguage | null;
}

const ENGLISH: LanguageScope = { language: SOURCE_LANGUAGE, installDefault: null };
const storage = new AsyncLocalStorage<LanguageScope>();

/** Runs `run` in `scope`; the asynchronous work it starts keeps it. */
export function withLanguage<T>(scope: LanguageScope, run: () => T): T {
  return storage.run(scope, run);
}

/** The scope of the work in progress; English outside any (start-up, the command line, tests). */
export function currentScope(): LanguageScope {
  return storage.getStore() ?? ENGLISH;
}

export function currentLanguage(): AppLanguage {
  return currentScope().language;
}

/** `said` in the language of the work in progress: for text kept for later, such as a job's status. */
export function speak(said: Said): string {
  return format(said, currentLanguage());
}

/** For what is made during someone's request and serves everyone after (an open site's preview, its watcher): the install's default, else English. */
export function inSharedLanguage<T>(run: () => T): T {
  const { installDefault } = currentScope();
  return storage.run({ language: installDefault ?? SOURCE_LANGUAGE, installDefault }, run);
}

/**
 * An e-mail's language: the recipient's own choice, else the install's
 * default, else the language of the request that sent it (the inviting
 * person's, for an invitation; the asking browser's, for a forgotten
 * password), else English.
 */
export function recipientLanguage(own: AppLanguage | null, scope: LanguageScope = currentScope()): AppLanguage {
  return own ?? scope.installDefault ?? scope.language;
}
