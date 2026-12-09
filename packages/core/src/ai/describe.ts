/**
 * One plain sentence for a publish message. A small model writes it when a key
 * is configured; otherwise — or when that call fails or takes longer than three
 * seconds — a deterministic summary does. Never throws.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { PSEUDO_LANGUAGE, SOURCE_LANGUAGE } from "../app-language";
import { currentLanguage, inSharedLanguage, speak } from "../messages/language";
import { say, type Said } from "../messages/said";
import type { ChangeSet, FileChange } from "../types";
import { safeDetail } from "./errors";
import { costFor, SUMMARY_MODEL } from "./models";
import { languageLine } from "./prompt";

export const DESCRIBE_TIMEOUT_MS = 3_000;

// i18n: In the suggested publish note: the site's home page, named in place of its title (which is usually the whole site's name).
const HOME_PAGE = say({ id: "irsik808", defaultMessage: "Home page" });

/**
 * A page as the rest of the app names it: the site's root is "Home page"
 * (its title is usually the whole site's name and strapline, which made a
 * message about "the Caddow page"); otherwise the title before any " — "
 * strapline; otherwise the file's name.
 */
function pageName(file: Pick<FileChange, "path" | "title" | "url" | "kind">): Said | string {
  // The same rule as the app's page names (web: features/preview/clickToEdit entryName), or the address itself.
  const home = file.url === "/" || (/(^|\/)index\.[a-z0-9]+$/i.test(file.path) && /\/pages\/index\.|^src\/content\/index\.|^content\/_?index\./i.test(file.path));

  if (home) return HOME_PAGE;
  if (file.title) {
    const short = file.title.split(/ [—–|·] /)[0]?.trim() ?? file.title;

    return short.length >= 3 ? short : file.title;
  }
  return file.path.split("/").pop() ?? file.path;
}

/** The page's name in the language of the work in progress, for the model that writes the note. */
export function pageNameOf(file: Pick<FileChange, "path" | "title" | "url" | "kind">): string {
  const name = pageName(file);

  return typeof name === "string" ? name : speak(name);
}

/** "a", "a and b", "a, b, and c": up to three page names. */
function namesOf(names: Array<Said | string>): Said | string {
  if (names.length === 1) return names[0]!;
  // i18n: In the suggested publish note: two page names ("Home page and About"). {first} and {second} are the names, as the site titles them.
  if (names.length === 2) return say({ id: "rprq4535", defaultMessage: "{first} and {second}" }, { first: names[0]!, second: names[1]! });
  // i18n: In the suggested publish note: three page names in a list ("Home page, About, and Pricing").
  return say({ id: "tv54t86x", defaultMessage: "{first}, {second}, and {third}" }, { first: names[0]!, second: names[1]!, third: names[2]! });
}

type Verb = "update" | "add" | "remove";
type Form = "start" | "inline";

/** "Update Home page and About page", "Add 2 images and update Pricing", "Update 7 pages". */
function noteOf(changes: ChangeSet): Said {
  const files = changes.files;

  // i18n: The suggested publish note when nothing is waiting.
  if (files.length === 0) return say({ id: "pfi46xm9", defaultMessage: "No changes" });
  const media = files.filter((f) => f.kind === "media");
  const other = files.filter((f) => f.kind !== "media");
  // Each part with whether it already joins two things with "and": then a comma keeps the parts apart.
  const parts: Array<(form: Form) => Said> = [];
  let compound = false;

  if (other.length > 0) {
    const added = other.filter((f) => f.status === "added");
    const removed = other.filter((f) => f.status === "deleted");
    const changed = other.filter((f) => f.status === "modified");
    const phrase = (verb: Verb, group: FileChange[]) => {
      if (group.length === 0) return;
      if (group.length <= 3) {
        const names = group.map(pageName);

        compound ||= names.length > 1 || names.some((name) => typeof name === "string" && name.includes(" and "));
        /* i18n: A part of the suggested publish note ("Update Home page and About"): pages changed, added or removed. {names} is up to
           three page names; {verb} is a code. {form} is a code: start, the note's first words (a capital in English); other, later in it. */
        parts.push((form) => say({ id: "l9o854f2", defaultMessage: "{form, select, start {{verb, select, add {Add {names}} remove {Remove {names}} other {Update {names}}}} other {{verb, select, add {add {names}} remove {remove {names}} other {update {names}}}}}" }, { form, verb, names: namesOf(names) }));
        return;
      }
      if (group.every((f) => f.kind === "content")) {
        compound = true;
        /* i18n: A part of the suggested publish note ("Update 5 pages and posts"): more than three pages and posts changed, added or
           removed. {count} is how many; {verb} is a code. {form} is a code: start, the note's first words (a capital in English); other, later in it. */
        parts.push((form) => say({ id: "h9ujabi5", defaultMessage: "{form, select, start {{verb, select, add {Add {count, plural, other {# pages and posts}}} remove {Remove {count, plural, other {# pages and posts}}} other {Update {count, plural, other {# pages and posts}}}}} other {{verb, select, add {add {count, plural, other {# pages and posts}}} remove {remove {count, plural, other {# pages and posts}}} other {update {count, plural, other {# pages and posts}}}}}}" }, { form, verb, count: group.length }));
        return;
      }
      /* i18n: A part of the suggested publish note ("Update 5 files"): more than three of the site's files changed, added or removed.
         {count} is how many; {verb} is a code. {form} is a code: start, the note's first words (a capital in English); other, later in it. */
      parts.push((form) => say({ id: "mh7n36lm", defaultMessage: "{form, select, start {{verb, select, add {Add {count, plural, other {# files}}} remove {Remove {count, plural, other {# files}}} other {Update {count, plural, other {# files}}}}} other {{verb, select, add {add {count, plural, other {# files}}} remove {remove {count, plural, other {# files}}} other {update {count, plural, other {# files}}}}}}" }, { form, verb, count: group.length }));
    };

    phrase("update", changed);
    phrase("add", added);
    phrase("remove", removed);
  }
  if (media.length > 0) {
    const verb: Verb = media.every((f) => f.status === "added") ? "add" : media.every((f) => f.status === "deleted") ? "remove" : "update";

    /* i18n: A part of the suggested publish note ("Add 2 images"): images added, removed or replaced. {count} is how many; {verb} is a
       code. {form} is a code: start, the note's first words (a capital in English); other, later in it. */
    parts.push((form) => say({ id: "of1sdq3y", defaultMessage: "{form, select, start {{verb, select, add {Add {count, plural, one {# image} other {# images}}} remove {Remove {count, plural, one {# image} other {# images}}} other {Update {count, plural, one {# image} other {# images}}}}} other {{verb, select, add {add {count, plural, one {# image} other {# images}}} remove {remove {count, plural, one {# image} other {# images}}} other {update {count, plural, one {# image} other {# images}}}}}}" }, { form, verb, count: media.length }));
  }
  const [first, ...rest] = parts.map((part, index) => part(index === 0 ? "start" : "inline"));

  if (rest.length === 0) return first!;
  if (rest.length === 1) {
    // "Update Home and About, and add 1 image": a comma keeps compound parts apart.
    // i18n: In the suggested publish note: joins two parts when the first already joins two names with “and” ("Update Home page and About, and add 1 image").
    if (compound) return say({ id: "da3lp6fx", defaultMessage: "{first}, and {second}" }, { first: first!, second: rest[0]! });
    /* i18n: In the suggested publish note: joins two parts, each with its own verb ("Update About and add 1 image"). {first} and {second}
       are the parts ("Update About", "add 1 image"). */
    return say({ id: "k5zx7f0s", defaultMessage: "{first} and {second}" }, { first: first!, second: rest[0]! });
  }
  // i18n: In the suggested publish note: three parts in a list ("Update About, add Pricing, and remove 1 image").
  if (rest.length === 2) return say({ id: "bm9cu9ih", defaultMessage: "{first}, {second}, and {third}" }, { first: first!, second: rest[0]!, third: rest[1]! });
  // i18n: In the suggested publish note: four parts in a list ("Update About, add Pricing, remove Team, and add 2 images").
  return say({ id: "ijjdxpo6", defaultMessage: "{first}, {second}, {third}, and {fourth}" }, { first: first!, second: rest[0]!, third: rest[1]!, fourth: rest[2]! });
}

/**
 * The note in the shared language (the install's default; a local app's own
 * language), whoever asks: a commit message is read by everyone, in the
 * site's history. "Update Home page and About page", "Update 7 pages and posts".
 */
export function deterministicSummary(changes: ChangeSet): string {
  return inSharedLanguage(() => speak(noteOf(changes)));
}

/** What the model is told about the note's language: nothing in English, so the English request stays as it was. */
function languageAsk(): string {
  const language = currentLanguage();

  return language === SOURCE_LANGUAGE || language === PSEUDO_LANGUAGE ? "" : `\n${languageLine(language)}. Write the sentence in that language.`;
}

export interface DescribeDeps {
  client: Anthropic | null;
  record(usage: { model: string; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; cost: number | null }): Promise<void>;
  log(line: string): void;
}

/**
 * The note for `changes`, in the shared language like `deterministicSummary`.
 * The changes' own summaries should be said in it too: the server reads them
 * in the shared language before asking (routes' publish/message).
 */
export async function describeChangeSet(changes: ChangeSet, deps: DescribeDeps): Promise<string> {
  return inSharedLanguage(() => describeInScope(changes, deps));
}

async function describeInScope(changes: ChangeSet, deps: DescribeDeps): Promise<string> {
  const fallback = deterministicSummary(changes);

  if (!deps.client || changes.files.length === 0) return fallback;
  const listing = changes.files.slice(0, 40).map((file) => ({
    // The page's name as the app shows it, never its full title: the home page's title is the site's own name.
    what: pageNameOf(file),
    kind: file.kind,
    status: file.status,
    summary: file.summary,
    // A moved section is named as moved, or the label alone would read as an edit.
    ...(file.fieldChanges?.length ? { fields: file.fieldChanges.slice(0, 6).map((c) => (c.kind === "moved" ? `${c.label} (moved)` : c.label)) } : {}),
  }));

  try {
    const message = await deps.client.messages.create(
      {
        model: SUMMARY_MODEL,
        max_tokens: 1024,
        output_config: { effort: "low" },
        system:
          "You write the one-line message saved with a website update when it is published. Write a single plain sentence in the imperative, under 72 characters, naming what changed the way an editor would (pages, posts, images, sections) — no file names, no technical words, no quotes, no full stop at the end. Reply with the sentence only.",
        messages: [{ role: "user", content: `These are the changes being published:\n${JSON.stringify(listing)}${languageAsk()}` }],
      },
      { signal: AbortSignal.timeout(DESCRIBE_TIMEOUT_MS), maxRetries: 0, timeout: DESCRIBE_TIMEOUT_MS }
    );
    const usage = {
      model: SUMMARY_MODEL,
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
      cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
    };

    await deps.record({ ...usage, cost: costFor(SUMMARY_MODEL, usage) });
    if (message.stop_reason === "refusal") return fallback;
    const text = message.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^["“']|["”']$/g, "")
      .replace(/\.$/, "");

    return text && text.length <= 120 ? text : fallback;
  } catch (error) {
    deps.log(`describeChanges fell back: ${safeDetail(error, 300)}`);
    return fallback;
  }
}
