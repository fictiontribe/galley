/**
 * The app's words in the language it is shown in. There is one IntlShape for
 * the whole app: React reads it through the provider App puts at its root
 * (`useIntl()`), plain functions through `currentIntl()`. Which language to
 * show is decided elsewhere (lib/language.ts, app/language.ts); this module
 * loads that language's catalog and swaps the words.
 *
 * A message is written where it is used, as `{ defaultMessage }` (the
 * English), with its note for translators in a comment that starts with
 * `i18n:` right before it: en.json keeps the note, and the built app doesn't.
 * The extract step gives each an `id` in the source; the catalogs under
 * src/locales are keyed by those ids.
 * Formatting never throws: a message without an id yet shows its English, a
 * missing translation shows the English (the catalog check reports it), and a
 * translation that can't be formatted shows the English too.
 */
import { createIntl, createIntlCache, ReactIntlErrorCode, type IntlConfig, type IntlShape, type MessageDescriptor } from "react-intl";
import { SOURCE_LANGUAGE, formatLocale, isAppLanguage, type AppLanguage } from "./language";

/** A message as the code writes it: its English, and its id once the extract step has written one. */
export interface Descriptor {
  id?: string;
  defaultMessage: string;
  /** The note for translators is an i18n comment before the message: a field would ship to everyone. */
  description?: never;
}

/**
 * A message kept in a constant at module level, formatted later where it is
 * shown (`intl.formatMessage(NO_PUBLISH_LINE)`). It returns the descriptor as
 * written, so the extract step finds it and its id's type stays exact.
 */
export function message<const D extends Descriptor>(descriptor: D): D {
  return descriptor;
}

/** One language's translations, keyed by message id: ICU messages, as src/locales/<language>.json carries them. */
type Messages = Readonly<Record<string, string>>;

/**
 * What the app formats with, read from a catalog file as the message tools
 * write it: `{ [id]: { message, source, draft? } }` (the translation, the
 * English it was made from, and whether a person has yet to check it). Drafts
 * are shown: a rough translation reads better than English. An entry that
 * isn't one is skipped, so a damaged file costs only its own messages.
 */
export function catalogMessages(file: unknown): Messages {
  const messages: Record<string, string> = {};
  if (typeof file !== "object" || file === null) return messages;
  for (const [id, entry] of Object.entries(file)) {
    if (typeof entry === "object" && entry !== null && "message" in entry && typeof entry.message === "string" && entry.message !== "") messages[id] = entry.message;
  }
  return messages;
}

/** Every catalog file but the English one (the English is in the code), each its own chunk, loaded the first time its language is shown. */
const CATALOG_FILES: ReadonlyMap<AppLanguage, () => Promise<unknown>> = new Map(
  Object.entries(import.meta.glob<unknown>(["../locales/*.json", "!../locales/en.json"], { import: "default" })).flatMap(([path, load]) => {
    const language = /([^/]+)\.json$/.exec(path)?.[1];
    return isAppLanguage(language) ? [[language, load] as const] : [];
  }),
);

/** Tests only: what loads in place of a language's file. */
const testCatalogs = new Map<AppLanguage, () => Promise<unknown>>();

/**
 * Tests only: what loading `language` finds instead of its file under
 * src/locales, in the file's own shape (null: as if it had none), or a
 * function that loads it (one that rejects: as if the chunk didn't arrive).
 * Forgets what was loaded for it before, so the next `showLanguage` reads this.
 */
export function setCatalogForTests(language: Exclude<AppLanguage, typeof SOURCE_LANGUAGE>, file: unknown): void {
  // A catalog is JSON, so it is never a function.
  testCatalogs.set(language, typeof file === "function" ? (file as () => Promise<unknown>) : () => Promise.resolve(file));
  ready.delete(language);
  loading.delete(language);
  failed.delete(language);
}

/**
 * Dates and numbers follow the browser's regional form of the language ("en-GB"), else the language
 * itself (lib/language.ts `formatLocale`); the words are the language's catalog either way.
 */
function formattingLocale(language: AppLanguage): string {
  return formatLocale(language, typeof navigator === "undefined" ? [] : (navigator.languages ?? []));
}

const cache = createIntlCache();
let warnedUnnamed = false;

const onError: NonNullable<IntlConfig["onError"]> = (error) => {
  // Untranslated messages show their English; the catalog check is where they are counted.
  if (error.code === ReactIntlErrorCode.MISSING_TRANSLATION) return;
  if (import.meta.env.DEV) console.warn(error.message);
};

/** A message without an id is known by its English until the extract step names it: no catalog has that key, so it shows in English. */
function named(descriptor: MessageDescriptor): MessageDescriptor {
  if (descriptor.id) return descriptor;
  const english = typeof descriptor.defaultMessage === "string" ? descriptor.defaultMessage : "";
  if (import.meta.env.DEV && !warnedUnnamed) {
    warnedUnnamed = true;
    console.warn(`Messages without an id show their English until the extract step gives them one. The first: "${english}"`);
  }
  return { ...descriptor, id: english };
}

function makeIntl(language: AppLanguage, messages: Messages): IntlShape {
  const intl = createIntl({ locale: formattingLocale(language), defaultLocale: SOURCE_LANGUAGE, messages, onError }, cache);
  const format = intl.formatMessage;
  // formatMessage is a set of overloads no single typed function implements; this one takes and returns exactly what it does, naming an unnamed message first.
  const formatMessage = ((descriptor: MessageDescriptor, values?: unknown, options?: unknown) => {
    const message = named(descriptor);
    return message.id ? Reflect.apply(format, undefined, [message, values, options]) : "";
  }) as IntlShape["formatMessage"];
  return { ...intl, formatMessage, $t: formatMessage };
}

/** A language ready to show: its tag and the IntlShape holding its words. */
interface Shown {
  readonly language: AppLanguage;
  readonly intl: IntlShape;
}

const ENGLISH: Shown = { language: SOURCE_LANGUAGE, intl: makeIntl(SOURCE_LANGUAGE, {}) };

/** Languages whose catalog is in, or known to have none (those show as English). */
const ready = new Map<AppLanguage, Shown>([[SOURCE_LANGUAGE, ENGLISH]]);
const loading = new Map<AppLanguage, Promise<Shown | null>>();
/** Languages whose last finished try didn't bring their catalog. */
const failed = new Set<AppLanguage>();
const warnedMissing = new Set<AppLanguage>();

/** Null only while the language the app starts in is loading: App shows its skeleton rather than English for that moment. */
let shown: Shown | null = ENGLISH;
/** Each `showLanguage` takes a ticket: a load that finishes after a newer choice is dropped, so the last choice wins. */
let latest = 0;
const listeners = new Set<() => void>();

function tell(): void {
  for (const listener of listeners) listener();
}

/** Null when the catalog didn't arrive (offline, or a newer build replaced its chunk): nothing is kept, so the next try loads it again. */
function load(language: AppLanguage): Promise<Shown | null> {
  const pending = loading.get(language);
  if (pending) return pending;
  if (failed.delete(language)) tell();
  const file = testCatalogs.get(language) ?? CATALOG_FILES.get(language);
  const next = (file ? file() : Promise.resolve(null)).then(
    (contents) => {
      if (contents === null || contents === undefined) {
        if (import.meta.env.DEV && !warnedMissing.has(language)) {
          warnedMissing.add(language);
          console.info(`There is no catalog for ${language} yet (src/locales/${language}.json), so the app shows English.`);
        }
        ready.set(language, ENGLISH);
        return ENGLISH;
      }
      const shownLanguage: Shown = { language, intl: makeIntl(language, catalogMessages(contents)) };
      ready.set(language, shownLanguage);
      return shownLanguage;
    },
    () => {
      failed.add(language);
      tell();
      return null;
    },
  );
  loading.set(language, next);
  void next.finally(() => loading.delete(language));
  return next;
}

function put(next: Shown): void {
  if (shown === next) return;
  shown = next;
  tell();
}

/**
 * Show the app in `language`: its catalog is loaded the first time (each is
 * its own chunk), then the words swap everywhere at once and subscribers
 * hear of it (App re-renders; BrandEffects sets `<html lang>` and `dir`). A
 * language already loaded swaps before this returns. A language with no
 * catalog yet shows English. Resolves false when its catalog didn't arrive:
 * English shows instead (unless a later call has overtaken this one), and the
 * next call for it tries again.
 */
export function showLanguage(language: AppLanguage): Promise<boolean> {
  const ticket = ++latest;
  const known = ready.get(language);
  if (known) {
    put(known);
    return Promise.resolve(true);
  }
  return load(language).then((next) => {
    if (ticket === latest) put(next ?? ENGLISH);
    return next !== null;
  });
}

/**
 * The language the app opens in, before anything renders: one that has to
 * load first shows nothing (App's skeleton) until it is in, never English for
 * a moment. Resolves as `showLanguage` does.
 */
export function startIn(language: AppLanguage): Promise<boolean> {
  if (!ready.has(language) && shown !== null) {
    shown = null;
    tell();
  }
  return showLanguage(language);
}

/** The words in the language showing, for plain functions (helpers, stores, toasts). */
export function currentIntl(): IntlShape {
  return (shown ?? ENGLISH).intl;
}

/**
 * Where a language's words are: `ready` (in, or it has no catalog, so it is
 * English), `loading` (a try is on its way, or none has started) or `failed`
 * (the last try didn't bring them). Subscribers hear when this changes.
 */
export function languageState(language: AppLanguage): "ready" | "loading" | "failed" {
  if (ready.has(language)) return "ready";
  return failed.has(language) ? "failed" : "loading";
}

/** The language showing: English while a chosen language has no catalog yet, or its catalog didn't arrive. */
export function currentLanguage(): AppLanguage {
  return (shown ?? ENGLISH).language;
}

/** App's snapshot: the IntlShape to provide, or null while the starting language loads. */
export function shownIntl(): IntlShape | null {
  return shown?.intl ?? null;
}

export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
