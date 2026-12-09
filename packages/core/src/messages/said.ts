/**
 * What the engine tells a person, before it is put into anyone's language.
 *
 * A message is written where it is used, as `say({ defaultMessage }, values)`:
 * the English, in ICU form, with its note for translators in an `i18n:`
 * comment right before it (scripts/i18n/messages.mjs, the web's tool, writes
 * its id and keeps the catalogs in src/locales). What comes back is a `Said`,
 * which is formatted where a person reads it, in their language
 * (messages/language.ts), and in English for logs, the command line and
 * agents (`englishOf`). `english(text)` is for text only developers and
 * operators read: never extracted, the same in every language.
 *
 * Safe to import anywhere, the web included: no catalogs here.
 */
import { IntlMessageFormat } from "intl-messageformat";
import type { MessageValues } from "../locales/messages";

/** A message as the code writes it: its English, and its id once extract has written one. Notes are comments, never a field. */
export interface Descriptor {
  readonly id?: string;
  readonly defaultMessage: string;
  readonly description?: never;
}

/** A value a message takes. A nested Said is a whole sentence of its own, formatted in the same language. */
export type MessageValue = string | number | Date | Said;
export type Values = Readonly<Record<string, MessageValue>>;

export type Said =
  | { readonly kind: "message"; readonly id: string | undefined; readonly defaultMessage: string; readonly values: Values }
  | { readonly kind: "english"; readonly text: string };

type KnownId = Extract<keyof MessageValues, string>;
/** The values a named message takes, from the registry extract writes; before it has an id, any. */
type ValuesOf<D extends Descriptor> = D["id"] extends KnownId ? MessageValues[D["id"]] : Values;
type ValuesArg<D extends Descriptor> = {} extends ValuesOf<D> ? [values?: ValuesOf<D>] : [values: ValuesOf<D>];

/** A message kept in a constant, said where it is used (`say(PASSWORDS_OFF)`). Returns the descriptor as written, so extract finds it. */
export function message<const D extends Descriptor>(descriptor: D): D {
  return descriptor;
}

export function say<const D extends Descriptor>(descriptor: D, ...[values]: ValuesArg<D>): Said {
  // Spread, not a `defaultMessage:` key: extract would read a key with a value that isn't text as a broken message.
  return { kind: "message", id: undefined, ...descriptor, values: (values ?? {}) as Values };
}

/** Text only developers and operators read (a command, a flag, a setting's name): the same in every language. */
export function english(text: string): Said {
  return { kind: "english", text };
}

/** Whether two Saids are the same sentence, values aside: `error.says(SITE_CLOSED)`, never a comparison of English. */
export function sameMessage(a: Said, b: Said): boolean {
  if (a.kind === "english") return b.kind === "english" && a.text === b.text;
  if (b.kind === "english") return false;
  return (a.id !== undefined && a.id === b.id) || a.defaultMessage === b.defaultMessage;
}

/** The same sentence with `change` applied to every string value, nested ones included (scrubbing a secret out of a value). */
export function mapStrings(said: Said, change: (text: string) => string): Said {
  if (said.kind === "english") return english(change(said.text));
  const values = Object.fromEntries(
    Object.entries(said.values).map(([name, value]) => [name, typeof value === "string" ? change(value) : isSaid(value) ? mapStrings(value, change) : value]),
  );
  return { ...said, values };
}

export function isSaid(value: unknown): value is Said {
  return typeof value === "object" && value !== null && "kind" in value && (value.kind === "message" || value.kind === "english");
}

const formats = new Map<string, IntlMessageFormat>();

/** `text` formatted with `values` under `locale`, or null when it can't be (a malformed message, a value missing or of the wrong kind). */
export function formatText(text: string, locale: string, values: Readonly<Record<string, string | number | Date>>): string | null {
  const key = `${locale}\u0000${text}`;
  try {
    let format = formats.get(key);
    if (!format) {
      format = new IntlMessageFormat(text, locale);
      formats.set(key, format);
    }
    const result = format.format(values);
    return Array.isArray(result) ? result.join("") : String(result);
  } catch {
    return null;
  }
}

/** The English, values in. Never throws (a GalleyError's constructor calls it): a message that can't be formatted comes back as written. */
export function englishOf(said: Said): string {
  if (said.kind === "english") return said.text;
  const values = Object.fromEntries(Object.entries(said.values).map(([name, value]) => [name, isSaid(value) ? englishOf(value) : value]));
  return formatText(said.defaultMessage, "en", values) ?? said.defaultMessage;
}
