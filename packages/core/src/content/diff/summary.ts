/**
 * One plain sentence describing a file's change, for the Proof list:
 * "Changed the heading and 2 other fields.", "Moved the logo row, added an
 * FAQ section and changed 1 other field." No file, YAML or git words.
 *
 * Said in the language of the work in progress (the request that asked for
 * the changes). Field and section names are the site's own labels, passed as
 * values; "a" or "an" before a site's word is chosen here by its sound and
 * passed as a code, so other languages pick their own words. Nouns are the
 * site's own (a list's name for one of its items) or the app's ("section"),
 * never made from the site's words.
 */
import { speak } from "../../messages/language";
import { say, type Said } from "../../messages/said";
import type { FieldChange } from "../../types";
import { labelOfPlace } from "./fields";

export interface ChangeSummaryInput {
  status: "added" | "modified" | "deleted";
  title?: string;
  singular?: string;
  fieldChanges: FieldChange[];
  bodyChanged: boolean;
}

/**
 * Where a summary goes: "start", a sentence of its own ("Changed the
 * heading."); "inline", after a name and a colon in the Publish dialog
 * ("About: changed the heading."). Only the first words differ.
 */
export type SummaryForm = "start" | "inline";

function lowerFirst(text: string): string {
  // Keep acronyms ("SEO title") and proper-looking words as written.
  if (/^[A-Z]{2,}\b/.test(text)) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** A change's place, one step per part, each written the way its one-line label writes it ("Sections", "2 (Feature grid)", "3"). */
function partsOf(change: FieldChange): string[] {
  return change.place.map((step) => labelOfPlace([step]));
}

// i18n: Part of a change summary on Proof ("Changed the heading."): a field or section, by the site's own name for it. {type} is that name, lower-cased.
const THE = (type: string): Said => say({ id: "adlbjuup", defaultMessage: "the {type}" }, { type });

/** "Hero › Heading" → "the heading"; "Sections › 2 (Feature grid)" → "the feature grid in sections". */
function nameOf(change: FieldChange): Said {
  const parts = partsOf(change);
  const last = parts[parts.length - 1] ?? change.label;
  const parent = parts.length > 1 ? lowerFirst(parts[parts.length - 2]!.replace(/ \(.+\)$/, "")) : null;
  const typed = /^(\d+) \((.+)\)$/.exec(last);

  if (typed) {
    if (!parent) return THE(lowerFirst(typed[2]!));
    // i18n: Part of a change summary on Proof ("Added the feature grid in sections."): a section and the list it is in. {type} is the section's type and {parent} the list, both the site's own names, lower-cased.
    return say({ id: "edmr950j", defaultMessage: "the {type} in {parent}" }, { type: lowerFirst(typed[2]!), parent });
  }
  if (/^\d+$/.test(last)) {
    // i18n: Part of a change summary on Proof ("Changed item 2 of links."): a list item by its place, from 1. {parent} is the list, by the site's own name, lower-cased.
    if (parent) return say({ id: "cujdbm5e", defaultMessage: "item {number} of {parent}" }, { number: last, parent });
    // i18n: Part of a change summary on Proof ("Changed item 2."): a list item by its place, from 1.
    return say({ id: "riexnafa", defaultMessage: "item {number}" }, { number: last });
  }
  return THE(lowerFirst(last));
}

/** A row about a whole list item (moved, added or removed), as opposed to a field. */
function isItemRow(change: FieldChange): boolean {
  return change.kind !== "changed" && typeof change.field[change.field.length - 1] === "number";
}

const typedItem = (part: string) => /^\d+ \((.+)\)$/.exec(part)?.[1] ?? null;

/** "a" or "an" by sound, letters of an acronym read one by one (“an FAQ”). */
function article(phrase: string): "a" | "an" {
  if (/^[A-Z]{2,}\b/.test(phrase)) return /^[AEFHILMNORSX]/.test(phrase) ? "an" : "a";
  return /^[aeio]/i.test(phrase) ? "an" : "a";
}

/** A new thing of the site's naming: "a link", "a hero section"; with no name at all, "an item". */
function aNew(thing: string | null): Said {
  /* i18n: Part of a change summary on Proof ("Added a link."): something new, by the site's own name for its kind (one item of a list,
     or a type of section whose name already says section). {thing} is that name, lower-cased; {article} is a code for English only (an
     or a, by the name's first sound). */
  if (thing) return say({ id: "cbq8ehov", defaultMessage: "{article, select, an {an {thing}} other {a {thing}}}" }, { article: article(thing), thing });
  // i18n: Part of a change summary on Proof ("Added an item to the feature tabs."): a new list item the site gives no name.
  return say({ id: "ko6vx9li", defaultMessage: "an item" });
}

/**
 * The item a row is about, the way an editor would say it: "the logo row",
 * "an FAQ section", "a link in the footer". A new item of a type is a
 * section ("a metrics section": an acronym or a plural type name doesn't
 * read as a thing on its own); a new list item takes the site's name for one
 * item of its list, else "an item"; items that existed take "the".
 */
function itemPhrase(change: FieldChange): Said {
  const parts = partsOf(change);
  const step = change.place[change.place.length - 1];
  const type = typedItem(parts[parts.length - 1] ?? "");
  const ownerPart = parts.length > 2 ? parts[parts.length - 3]! : null;
  const owner = ownerPart ? (typedItem(ownerPart) ?? ownerPart) : null;

  if (type) {
    const name = lowerFirst(type);

    if (change.kind !== "added") return THE(name);
    // A type the site already calls a section ("Hero section") is said by its own name, not "a hero section section".
    if (/(^| )section$/i.test(name)) return aNew(name);
    /* i18n: Part of a change summary on Proof ("Added an FAQ section."): a new section of a page. {type} is the site's own name for the
       section's type, lower-cased; {article} is a code for English only (an or a, by the type's first sound). */
    return say({ id: "qn1e9xxg", defaultMessage: "{article, select, an {an {type} section} other {a {type} section}}" }, { article: article(name), type: name });
  }
  const thing = aNew(step?.kind === "item" && step.item ? lowerFirst(step.item) : null);

  if (!owner) return thing;
  /* i18n: Part of a change summary on Proof ("Added an item to the feature tabs."): a list item and the section it is in. {thing} is the
     item ("an item"); {owner} is the section, by the site's own name, lower-cased; {kind} is a code: added, removed, or other (moved). */
  return say({ id: "abc6ob7f", defaultMessage: "{kind, select, added {{thing} to the {owner}} removed {{thing} from the {owner}} other {{thing} in the {owner}}}" }, { kind: change.kind, thing, owner: lowerFirst(owner) });
}

/** "2 sections" when every row is in the same list, "2 items" otherwise. */
function itemsPhrase(changes: FieldChange[], verb: "moved" | "added" | "removed", form: SummaryForm): Said {
  const lists = new Set(changes.map((change) => partsOf(change).slice(-2, -1)[0] ?? ""));
  const list = lists.size === 1 ? [...lists][0]! : "";

  if (list) {
    /* i18n: The start of a change summary on Proof, or a part after it ("Moved 2 sections, …"): several items of one list moved, added or
       removed. {list} is the list, by the site's own name, lower-cased; {count} how many. {verb} is a code. {form} is a code: start, the
       summary's first words (a capital in English); other, later in a sentence or after a name and a colon (“About: moved 2 sections.”). */
    return say(
      {
        id: "uxezr8g3",
        defaultMessage:
          "{form, select, start {{verb, select, moved {Moved {count, plural, other {# {list}}}} added {Added {count, plural, other {# {list}}}} other {Removed {count, plural, other {# {list}}}}}} other {{verb, select, moved {moved {count, plural, other {# {list}}}} added {added {count, plural, other {# {list}}}} other {removed {count, plural, other {# {list}}}}}}}",
      },
      { form, verb, count: changes.length, list: lowerFirst(list.replace(/^\d+ \((.+)\)$/, "$1")) }
    );
  }
  /* i18n: The start of a change summary on Proof, or a part after it ("Moved 2 items, …"): several list items moved, added or removed.
     {count} is how many; {verb} is a code. {form} is a code: start, the summary's first words (a capital in English); other, later in a
     sentence or after a name and a colon (“About: moved 2 items.”). */
  return say(
    {
      id: "psavhqh3",
      defaultMessage:
        "{form, select, start {{verb, select, moved {Moved {count, plural, one {# item} other {# items}}} added {Added {count, plural, one {# item} other {# items}}} other {Removed {count, plural, one {# item} other {# items}}}}} other {{verb, select, moved {moved {count, plural, one {# item} other {# items}}} added {added {count, plural, one {# item} other {# items}}} other {removed {count, plural, one {# item} other {# items}}}}}}",
    },
    { form, verb, count: changes.length }
  );
}

/* i18n: The end of a change summary on Proof: the summary's words, and a full stop. {summary} is the summary ("Changed the heading",
   "Moved the logo row, added an FAQ section and edited the main text"). */
const SENTENCE = (summary: Said): Said => say({ id: "nsljjc7a", defaultMessage: "{summary}." }, { summary });

// i18n: Joins the last part of a change summary on Proof to the ones before it ("moved the hero, changed 2 other fields and edited the main text"). {list} is the parts before; {item} the last.
const AND_LAST = (list: Said, item: Said): Said => say({ id: "odzg7zxm", defaultMessage: "{list} and {item}" }, { list, item });
// i18n: Joins one more part of a change summary on Proof to the ones before it, before the last ("moved the hero, changed 2 other fields"). {list} is the parts before; {item} this one.
const THEN = (list: Said, item: Said): Said => say({ id: "e9au6icc", defaultMessage: "{list}, {item}" }, { list, item });

/** "a, b and c" */
function listOf(phrases: Said[]): Said {
  let list = phrases[0]!;

  for (const [at, item] of phrases.slice(1).entries()) list = at === phrases.length - 2 ? AND_LAST(list, item) : THEN(list, item);
  return list;
}

/** The summary as a Said, in `form`: the person's language is chosen when it is said. */
export function summarizeChangeSaid(input: ChangeSummaryInput, form: SummaryForm = "start"): Said {
  if (input.status === "added" || input.status === "deleted") {
    const added = input.status === "added";
    const { title, singular: thing } = input;

    if (title && thing) {
      /* i18n: A change summary on Proof: a page or entry added or deleted. {singular} is what the site calls one of its kind (“blog post”),
         {title} its title. {status} is a code. {form} is a code: start, a sentence of its own; other, after a name and a colon in the Publish
         dialog (“Night watch: added the blog post “Night watch”.”), lower case in English. */
      return say(
        {
          id: "uuc8gdyk",
          defaultMessage:
            "{form, select, start {{status, select, added {Added the {singular} “{title}”.} other {Deleted the {singular} “{title}”.}}} other {{status, select, added {added the {singular} “{title}”.} other {deleted the {singular} “{title}”.}}}}",
        },
        { form, status: input.status, singular: thing, title }
      );
    }
    if (title) {
      // i18n: A change summary on Proof: a page or entry added or deleted. {title} is its title. {status} is a code. {form} is a code: start, a sentence of its own; other, after a name and a colon in the Publish dialog, lower case in English.
      return say({ id: "tefd3n5g", defaultMessage: "{form, select, start {{status, select, added {Added the “{title}”.} other {Deleted the “{title}”.}}} other {{status, select, added {added the “{title}”.} other {deleted the “{title}”.}}}}" }, { form, status: input.status, title });
    }
    // Only an absent kind reads "item" or "file": one set to "" is said as set.
    if (thing !== undefined) {
      // i18n: A change summary on Proof: an entry with no title added or deleted. {singular} is what the site calls one of its kind (“blog post”). {status} is a code. {form} is a code: start, a sentence of its own; other, after a name and a colon in the Publish dialog, lower case in English.
      return say({ id: "wmg9itpj", defaultMessage: "{form, select, start {{status, select, added {Added a new {singular}.} other {Deleted a {singular}.}}} other {{status, select, added {added a new {singular}.} other {deleted a {singular}.}}}}" }, { form, status: input.status, singular: thing });
    }
    if (added) {
      // i18n: A change summary on Proof: an item added that has no title and no kind. {form} is a code: start, a sentence of its own; other, after a name and a colon in the Publish dialog, lower case in English.
      return say({ id: "c83iiayr", defaultMessage: "{form, select, start {Added a new item.} other {added a new item.}}" }, { form });
    }
    // i18n: A change summary on Proof: a file deleted that has no title and no kind. {form} is a code: start, a sentence of its own; other, after a name and a colon in the Publish dialog, lower case in English.
    return say({ id: "lgxdqvlf", defaultMessage: "{form, select, start {Deleted a file.} other {deleted a file.}}" }, { form });
  }
  const changes = input.fieldChanges;

  if (changes.length === 0) {
    // i18n: A change summary on Proof: only a page's main text (the text below its fields) changed. {form} is a code: start, a sentence of its own; other, after a name and a colon in the Publish dialog, lower case in English.
    if (input.bodyChanged) return say({ id: "hc7j7ne6", defaultMessage: "{form, select, start {Edited the main text.} other {edited the main text.}}" }, { form });
    // i18n: A change summary on Proof: the file changed, but only in how it is written, not in what it says. {form} is a code: start, a sentence of its own; other, after a name and a colon in the Publish dialog, lower case in English.
    return say({ id: "w4ubbbww", defaultMessage: "{form, select, start {Made formatting changes only.} other {made formatting changes only.}}" }, { form });
  }
  const items = changes.filter(isItemRow);

  if (items.length > 0) {
    // Whole sections moved, added or removed are named; the rest are counted.
    const phrases: Said[] = [];

    for (const verb of ["moved", "added", "removed"] as const) {
      const rows = items.filter((change) => change.kind === verb);
      const at: SummaryForm = phrases.length === 0 ? form : "inline";

      if (rows.length === 1) {
        /* i18n: The start of a change summary on Proof, or a part after it ("Moved the logo row, …"): one section or item moved, added or
           removed. {item} names it ("the logo row", "an FAQ section"); {verb} is a code. {form} is a code: start, the summary's first words
           (a capital in English); other, later in a sentence or after a name and a colon (“About: moved the logo row.”). */
        const phrase = say(
          {
            id: "c2md65s0",
            defaultMessage:
              "{form, select, start {{verb, select, moved {Moved {item}} added {Added {item}} other {Removed {item}}}} other {{verb, select, moved {moved {item}} added {added {item}} other {removed {item}}}}}",
          },
          { form: at, verb, item: itemPhrase(rows[0]!) }
        );

        phrases.push(phrase);
      } else if (rows.length > 1) phrases.push(itemsPhrase(rows, verb, at));
    }
    const others = changes.length - items.length;

    if (others > 0) {
      // i18n: A part of a change summary on Proof, after others ("Moved the hero, changed 2 other fields and …"): fields changed besides the sections named. {count} is how many.
      const changed = say({ id: "ae42267r", defaultMessage: "changed {count, plural, one {# other field} other {# other fields}}" }, { count: others });

      phrases.push(changed);
    }
    if (input.bodyChanged) {
      // i18n: The last part of a change summary on Proof ("Moved the hero and edited the main text."): the page's main text (the text below its fields) changed too.
      const edited = say({ id: "p7l1wu2q", defaultMessage: "edited the main text" });

      phrases.push(edited);
    }
    return SENTENCE(listOf(phrases));
  }
  const kinds = new Set(changes.map((change) => change.kind));
  const verb = kinds.size === 1 ? changes[0]!.kind : "changed";
  const others = changes.length - 1;
  /* i18n: The start of a change summary on Proof ("Changed the heading …"). {name} is the field or section ("the heading", "item 2 of
     links"); {verb} is a code. {form} is a code: start, the summary's first words (a capital in English); other, after a name and a colon
     in the Publish dialog (“About: changed the heading.”). */
  const clause = say(
    {
      id: "o3s8zonf",
      defaultMessage:
        "{form, select, start {{verb, select, added {Added {name}} removed {Removed {name}} moved {Moved {name}} other {Changed {name}}}} other {{verb, select, added {added {name}} removed {removed {name}} moved {moved {name}} other {changed {name}}}}}",
    },
    { form, verb, name: nameOf(changes[0]!) }
  );

  if (input.bodyChanged) {
    // i18n: A change summary on Proof: one field changed, and others, and the main text (the text below the fields). {clause} says the first ("Changed the heading"); {count} is how many other fields.
    if (others > 0) return say({ id: "aqbyexwc", defaultMessage: "{clause} and {count, plural, one {# other field} other {# other fields}}, and edited the main text." }, { clause, count: others });
    // i18n: A change summary on Proof: one field changed, and the main text (the text below the fields). {clause} says the field ("Changed the heading").
    return say({ id: "xpa3q2uu", defaultMessage: "{clause} and edited the main text." }, { clause });
  }
  // i18n: A change summary on Proof: one field changed, and others. {clause} says the first ("Changed the heading"); {count} is how many other fields.
  if (others > 0) return say({ id: "hqsj1u6r", defaultMessage: "{clause} and {count, plural, one {# other field} other {# other fields}}." }, { clause, count: others });
  return SENTENCE(clause);
}

/** The summary in the language of the work in progress. */
export function summarizeChange(input: ChangeSummaryInput, form: SummaryForm = "start"): string {
  return speak(summarizeChangeSaid(input, form));
}
