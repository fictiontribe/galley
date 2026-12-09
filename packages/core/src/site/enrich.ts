/**
 * Turning raw file changes into the human proof: which page changed, which
 * fields, in the form's own words — and the default publish message built
 * from the same facts.
 */
import { buildEntry, collectionForPath, diffFields, formatForPath, parseDocument, summarizeChange, type SummaryForm } from "../content/index";
import { inSharedLanguage, speak } from "../messages/language";
import { say, type Said } from "../messages/said";
import type { ChangeEnricher } from "../workspace/index";
import { isMediaFile } from "../workspace/index";
import type { ChangeKind, ChangeSet, Collection, FileChange, SiteModel } from "../types";

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?|heic)$/i;
const VIDEO = /\.(mp4|webm|mov|m4v)$/i;

/** What kind of media file a path is, as a code. */
function mediaKind(path: string): "image" | "video" | "pdf" | "file" {
  if (IMAGE.test(path)) return "image";
  if (VIDEO.test(path)) return "video";
  if (/\.pdf$/i.test(path)) return "pdf";
  return "file";
}

function leaf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1) || path;
}

/** The media root a path sits under, if any. "" roots (the whole site) never count. */
export function mediaRootOf(model: SiteModel, path: string): { dir: string; publicPath: string } | null {
  for (const root of model.media.roots) {
    const dir = root.dir.replace(/^\.?\/+|\/+$/g, "");

    if (dir !== "" && path.startsWith(`${dir}/`)) return root;
  }
  return null;
}

/** "Added the image hero.png", in the words of whoever asked; `form` as in content/diff/summary.ts. */
function mediaSummary(status: FileChange["status"], path: string, form: SummaryForm): string {
  /* i18n: A media file in a change summary on Proof ("Added the image hero.png"). {name} is the file's name; {kind} is a code: image,
     video, pdf, or other (any other file). Translate it together with m1syxy8r, which puts this phrase right after its verb: keep every
     branch starting the same way, so whatever joins the two (an elision such as « d’ ») fits them all. */
  const thing = say({ id: "ddakolzy", defaultMessage: "{kind, select, image {the image {name}} video {the video {name}} pdf {the PDF {name}} other {the file {name}}}" }, { kind: mediaKind(path), name: leaf(path) });

  /* i18n: A change summary on Proof for a media file: added, removed or replaced. {thing} is the file ("the image hero.png"); {status} is
     a code (modified: replaced). {form} is a code: start, a line of its own; other, after a name and a colon in the Publish dialog, lower
     case in English. Translate it together with ddakolzy, which says {thing}: {thing} comes right after the verb, so whatever joins
     them (an elision such as « d’ ») must fit every branch of ddakolzy. */
  return speak(say({ id: "m1syxy8r", defaultMessage: "{form, select, start {{status, select, added {Added {thing}} deleted {Removed {thing}} other {Replaced {thing}}}} other {{status, select, added {added {thing}} deleted {removed {thing}} other {replaced {thing}}}}}" }, { form, status, thing }));
}

function contentChange(model: SiteModel, collection: Collection, file: FileChange, before: string | null, after: string | null): Partial<FileChange> {
  const format = formatForPath(file.path) ?? collection.format;
  const beforeDoc = before !== null ? parseDocument(before, format) : null;
  const afterDoc = after !== null ? parseDocument(after, format) : null;
  // The title comes from the version that exists: the new one, or the old one when deleted.
  const shown = after ?? before;
  const entry = shown !== null ? buildEntry(model, file.path, shown, { mtimeMs: 0 }) : null;
  const fieldChanges = diffFields(collection, beforeDoc?.data ?? null, afterDoc?.data ?? null);
  const bodyChanged =
    file.status === "modified" ? (beforeDoc?.body ?? null) !== (afterDoc?.body ?? null) : Boolean((afterDoc ?? beforeDoc)?.body?.trim());
  const summaryInput = { status: file.status, ...(entry ? { title: entry.title } : {}), singular: collection.singular, fieldChanges, bodyChanged };
  const out: Partial<FileChange> = {
    kind: "content",
    collection: collection.id,
    fieldChanges,
    bodyChanged,
    url: entry?.url ?? null,
    summary: summarizeChange(summaryInput),
    summaryInline: summarizeChange(summaryInput, "inline"),
  };

  if (entry) out.title = entry.title;
  return out;
}

export function createEnricher(model: () => SiteModel): ChangeEnricher {
  return (file, before, after) => {
    const current = model();
    const collection = collectionForPath(current, file.path);

    if (collection && formatForPath(file.path) !== null) return contentChange(current, collection, file, before, after);
    if (mediaRootOf(current, file.path) && isMediaFile(file.path)) return { kind: "media", summary: mediaSummary(file.status, file.path, "start"), summaryInline: mediaSummary(file.status, file.path, "inline") };
    return {};
  };
}

const KIND_ORDER: Record<ChangeKind, number> = { content: 0, media: 1, code: 2, config: 3, other: 4 };

/** Content first (by title), then media, then code and config — the order a person reads a proof in. */
export function sortChanges(set: ChangeSet): ChangeSet {
  const files = [...set.files].sort((a, b) => {
    const kind = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];

    if (kind !== 0) return kind;
    if (a.kind === "content") {
      return (a.title ?? a.path).localeCompare(b.title ?? b.path, undefined, { sensitivity: "base", numeric: true }) || a.path.localeCompare(b.path);
    }
    return a.path.localeCompare(b.path);
  });

  return { ...set, files };
}

// i18n: The site's home page, named in the publish message made when someone publishes without writing one (in place of its title).
const HOME_PAGE = say({ id: "ipso8tky", defaultMessage: "Home page" });

/**
 * A short name for a page in a publish message. Entry titles are often long
 * SEO titles ("Lowfield Studio — architecture for…"); a commit subject wants
 * "Home page" or "Pricing".
 */
function shortName(file: FileChange): Said | string {
  const slug = file.path.replace(/\.[^./]+$/, "").split("/");
  const last = slug[slug.length - 1] === "index" || slug[slug.length - 1] === "_index" ? slug[slug.length - 2] : slug[slug.length - 1];

  // The app's name for it everywhere (Proof, the editor, the assistant's publish note).
  if (file.url === "/") return HOME_PAGE;
  if (file.title && file.title.length <= 40) return file.title;
  const words = (last ?? leaf(file.path)).replace(/[-_]+/g, " ").trim();

  return words ? words.charAt(0).toUpperCase() + words.slice(1) : leaf(file.path);
}

/** "Home page", "Home page and Pricing", "About, Team and Pricing", "About, Team, Pricing and 2 more". */
function names(files: FileChange[]): Said | string {
  const [first, second, third] = files.slice(0, 3).map(shortName);

  if (files.length === 1) return first!;
  // i18n: In the publish message made when someone publishes without writing one: two page names ("Home page and Pricing").
  if (files.length === 2) return say({ id: "frha8jb9", defaultMessage: "{first} and {second}" }, { first: first!, second: second! });
  // i18n: In the publish message made when someone publishes without writing one: three page names ("About, Team and Pricing").
  if (files.length === 3) return say({ id: "m7jxnlkz", defaultMessage: "{first}, {second} and {third}" }, { first: first!, second: second!, third: third! });
  /* i18n: In the publish message made when someone publishes without writing one: three page names and how many more pages there
     are ("About, Team, Pricing and 2 more"). {count} is that number, at least 1. */
  return say({ id: "it4qerik", defaultMessage: "{first}, {second}, {third} and {count, plural, one {# more} other {# more}}" }, { first: first!, second: second!, third: third!, count: files.length - 3 });
}

type Clause = (form: "start" | "inline") => Said;

/**
 * "Update Home page and Pricing; add 2 images": the publish message made when
 * someone publishes without writing one, in the shared language (the
 * install's default; a local app's own language), as a commit message is read
 * by everyone in the site's history. Empty when nothing changed.
 */
export function describeChanges(files: FileChange[]): string {
  const content = files.filter((file) => file.kind === "content");
  const media = files.filter((file) => file.kind === "media");
  const rest = files.filter((file) => file.kind !== "content" && file.kind !== "media");
  const clauses: Clause[] = [];
  const byStatus = (list: FileChange[], status: FileChange["status"]) => list.filter((file) => file.status === status);

  for (const [status, verb] of [["modified", "update"], ["added", "add"], ["deleted", "remove"]] as const) {
    const list = byStatus(content, status);

    if (list.length === 0) continue;
    /* i18n: A part of the publish message made when someone publishes without writing one: pages updated, added or removed. {names} is
       one to three page names, or three and how many more; {verb} is a code. {form} is a code: start, the message's first words (a
       capital in English); other, after a “;”. */
    clauses.push((form) => say({ id: "p3lju1w9", defaultMessage: "{form, select, start {{verb, select, add {Add {names}} remove {Remove {names}} other {Update {names}}}} other {{verb, select, add {add {names}} remove {remove {names}} other {update {names}}}}}" }, { form, verb, names: names(list) }));
  }
  for (const [status, verb] of [["added", "add"], ["modified", "replace"], ["deleted", "remove"]] as const) {
    const list = byStatus(media, status);

    if (list.length === 0) continue;
    const kinds = new Set(list.map((file) => mediaKind(file.path)));
    const kind = kinds.size === 1 ? [...kinds][0]! : "file";
    /* i18n: In the publish message made when someone publishes without writing one: how many media files (“2 images”). {kind} is a
       code: image, video, pdf (a PDF document) or file; {count} is how many. */
    const things = say({ id: "q5ne042s", defaultMessage: "{kind, select, image {{count, plural, one {# image} other {# images}}} video {{count, plural, one {# video} other {# videos}}} pdf {{count, plural, one {# PDF} other {# PDFs}}} other {{count, plural, one {# file} other {# files}}}}" }, { kind, count: list.length });

    /* i18n: A part of the publish message made when someone publishes without writing one: media files added, replaced or removed.
       {things} is how many and what (“2 images”); {verb} is a code. {form} is a code: start, the message's first words (a capital
       in English); other, after a “;”. */
    clauses.push((form) => say({ id: "zwgd5vao", defaultMessage: "{form, select, start {{verb, select, add {Add {things}} replace {Replace {things}} other {Remove {things}}}} other {{verb, select, add {add {things}} replace {replace {things}} other {remove {things}}}}}" }, { form, verb, things }));
  }
  if (rest.length) {
    /* i18n: A part of the publish message made when someone publishes without writing one: other files of the site changed (its
       code or settings). {count} is how many. {form} is a code: start, the message's first words (a capital in English); other,
       after a “;”. */
    clauses.push((form) => say({ id: "n0m9jgej", defaultMessage: "{form, select, start {Change {count, plural, one {# site file} other {# site files}}} other {change {count, plural, one {# site file} other {# site files}}}}" }, { form, count: rest.length }));
  }
  if (clauses.length === 0) return "";
  const [first, ...more] = clauses.map((clause, index) => clause(index === 0 ? "start" : "inline"));
  // i18n: In the publish message made when someone publishes without writing one: joins one more part to the ones before it ("Update About; add 2 images"). {list} is the parts before; {item} this one.
  const sentence = more.reduce((list, item) => say({ id: "gl9l21jr", defaultMessage: "{list}; {item}" }, { list, item }), first!);

  return inSharedLanguage(() => speak(sentence));
}
