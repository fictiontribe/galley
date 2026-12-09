/**
 * The words for a move of the site's files: what it will do, and how it
 * ended. A file that stays in the repository because something the site is
 * built from still uses it is the move working as meant, so only `problems`
 * make it an error.
 */
import { PRODUCT } from "@galley/core/brand";
import type { MediaMovePlan, MediaMoveResult } from "@galley/core/media-storage/contract";
import { bytes, joinClauses, sentences } from "@/lib/format";
import { currentIntl } from "@/lib/intl";

/** The heading over how a move ended. */
export function moveTitle(result: Pick<MediaMoveResult, "request" | "state" | "problems">): string {
  const intl = currentIntl();
  const { request } = result;

  if (result.state === "error") {
    if (request.kind === "address") return /* i18n: Heading on the Media screen when changing the address of the files in the bucket failed. */ intl.formatMessage({ id: "xi9frlnw", defaultMessage: "The address wasn’t changed" });
    return result.problems.length
      ? /* i18n: Heading on the Media screen when a move of the site's files ended with problems, listed below it. */ intl.formatMessage({ id: "gjfmtybt", defaultMessage: "The move finished with {count, plural, one {# problem} other {# problems}}" }, { count: result.problems.length })
      : /* i18n: Heading on the Media screen when a move of the site's files stopped before the end. */ intl.formatMessage({ id: "j85zkjfc", defaultMessage: "The move stopped" });
  }
  if (request.kind === "address") return /* i18n: Heading on the Media screen after every page was changed to the bucket's new address. */ intl.formatMessage({ id: "om8bwgno", defaultMessage: "The files’ address was changed" });
  if (request.to === "repository") return /* i18n: Heading on the Media screen after files kept in the bucket or Cloudflare Images were brought back into the site's repository. */ intl.formatMessage({ id: "oe2rs111", defaultMessage: "The files are back in the repository" });
  return request.to === "images"
    ? /* i18n: Heading on the Media screen after the site's pictures were moved to Cloudflare Images (a product name). */ intl.formatMessage({ id: "mgmslhlr", defaultMessage: "The pictures were moved to Cloudflare Images" })
    : /* i18n: Heading on the Media screen after the site's files were moved to its storage bucket. */ intl.formatMessage({ id: "htupl2l3", defaultMessage: "The files were moved to the bucket" });
}

/** What opens the list of the files that stayed in the repository. */
export function stayedLabel(result: Pick<MediaMoveResult, "stayedFiles">): string {
  return currentIntl().formatMessage(
    // i18n: On the Media screen, opens the list of files a move left in the site's repository because a page still uses them. {count} is how many.
    { id: "ig1w8ouq", defaultMessage: "{count, plural, =1 {The file that stayed} other {The # files that stayed}}" },
    { count: result.stayedFiles },
  );
}

/** "a, b, c and 2 more", as the result of a move lists them ("a、b、c ほか 2 件"). */
function someOf(paths: string[], most = 5): string {
  const intl = currentIntl();

  if (paths.length <= most) return intl.formatList(paths, { style: "narrow" });
  return intl.formatMessage(
    // i18n: A list of file paths cut short: {paths} is the first few, joined with commas; {count} is how many more there are.
    { id: "dora34j2", defaultMessage: "{paths} and {count, plural, one {# more} other {# more}}" },
    { paths: intl.formatList(paths.slice(0, most), { style: "narrow" }), count: paths.length - most },
  );
}

/**
 * A file that keeps a copy, with what reads it when that is why it counts:
 * one outside the folders the site is built from that a file of the site's
 * source reads ("data/team.json (read by src/lib/team.ts)").
 */
function withReaders(path: string, readBy: MediaMovePlan["readBy"]): string {
  const readers = readBy?.[path];

  if (!readers?.length) return path;
  return currentIntl().formatMessage(
    // i18n: A file path in a list of what still uses a file, with the source files that read it. {path} is a file path; {readers} is a list of file paths.
    { id: "f0reitck", defaultMessage: "{path} (read by {readers})" },
    { path, readers: someOf(readers, 2) },
  );
}

/** One file that stayed, and what still uses it. */
export function stayedLine(item: MediaMoveResult["stayed"][number], readBy?: MediaMoveResult["readBy"]): string {
  const intl = currentIntl();

  return intl.formatMessage(
    // i18n: One line in the list of files a move left in the repository. {path} is the file; {pages} is a comma list of the files that still use it.
    { id: "wl8rs0ld", defaultMessage: "{path}: still used by {pages}" },
    { path: item.path, pages: intl.formatList(item.pages.map((path) => withReaders(path, readBy)), { style: "narrow" }) },
  );
}

/**
 * The line of its own for files that name what is moving but that nothing
 * the site is built from reads (a README, a record, a script outside its
 * source): they aren't changed and keep no file. Galley can't follow every
 * way a build reads a file, so the line says what to do when it missed one.
 * Null when there are none.
 */
export function alsoMentionedWords(plan: Pick<MediaMovePlan, "alsoMentioned">): string | null {
  const paths = plan.alsoMentioned ?? [];

  if (!paths.length) return null;
  return currentIntl().formatMessage(
    /* i18n: In the dialog before a move of the site's files. {paths} is a comma list of file paths (a README,
       a script) that name the files being moved; {count} is how many; {product} is the app's name, Galley. build.sources is a setting's name: keep it as it is. */
    {
      id: "i5czov44",
      defaultMessage:
        "Also mentioned in {paths}. {count, plural, =1 {Nothing the site is built from reads it, as far as {product} can follow, so it isn’t changed and keeps no copy. If the build does read it, name it in build.sources first.} other {Nothing the site is built from reads them, as far as {product} can follow, so they aren’t changed and keep no copy. If the build does read one, name it in build.sources first.}}",
    },
    { paths: someOf(paths), count: paths.length, product: PRODUCT.name },
  );
}

/**
 * What the repository's copies will do, counted as the move itself will: how
 * many are removed, how many stay, what keeps them there, and what to do
 * about it.
 */
function copiesWords(plan: MediaMovePlan): string {
  const intl = currentIntl();
  const stay = plan.stillMentioned ?? [];

  if (plan.keepCopies) return /* i18n: In the dialog before moving the site's files out of its repository, when Keep the repository's copies too is ticked. */ intl.formatMessage({ id: "nif3gy7a", defaultMessage: "The repository keeps its copies." });
  if (!stay.length) return /* i18n: In the dialog before moving the site's files out of its repository, after what will be copied. */ intl.formatMessage({ id: "w5fv9rxk", defaultMessage: "Then the repository’s copies are removed; they leave the site when you publish." });
  const using = [...new Set(stay.flatMap((item) => item.pages))].sort();
  const alone = (plan.leftAlone ?? []).filter((path) => using.includes(path));
  const users = someOf(using.map((path) => withReaders(path, plan.readBy)));
  const why = alone.length
    ? intl.formatMessage(
        /* i18n: In the dialog before a move, after the files that still use some of the files being moved. Build mode is
           the assistant's mode that changes the site's code. {count} is how many of those files the move doesn't change. */
        {
          id: "uxkeiw5q",
          defaultMessage:
            "{count, plural, =1 {The site is built from that file and a move doesn’t change it. To move what it uses too, put the new addresses there by hand or in build mode, then run the move again.} other {The site is built from those files and a move doesn’t change them. To move what they use too, put the new addresses there by hand or in build mode, then run the move again.}}",
        },
        { count: alone.length },
      )
    : null;
  const kept =
    plan.removes === 0
      ? intl.formatMessage(
          /* i18n: In the dialog before moving the site's files out of its repository, when every copy stays.
             {count} is how many files stay; {users} is a comma list of the files that still use them. */
          { id: "v4cwwcdk", defaultMessage: "None of the repository’s copies are removed: {count, plural, =1 {the file is} other {all # are}} still used by {users}." },
          { count: stay.length, users },
        )
      : intl.formatMessage(
          /* i18n: In the dialog before moving the site's files out of its repository. {removes} is how many copies are
             removed, {stays} how many stay; {users} is a comma list of the files that still use the ones that stay. */
          {
            id: "zz7l688w",
            defaultMessage:
              "Then {removes, plural, one {# of the repository’s copies is removed (it leaves the site when you publish)} other {# of the repository’s copies are removed (they leave the site when you publish)}} and {stays, plural, one {# stays} other {# stay}}: still used by {users}.",
          },
          { removes: plan.removes, stays: stay.length, users },
        );

  return why ? sentences([kept, why]) : kept;
}

/** What a move will do, before it does anything: the sentences of the dialog that asks. */
export function planWords(plan: MediaMovePlan): string {
  const intl = currentIntl();

  if (plan.kind === "address") {
    return intl.formatMessage(
      /* i18n: In the dialog before changing the address the bucket's files are loaded from. {references} is how many
         places, {pages} how many pages; {url} is the new address; {product} is the app's name, Galley. */
      {
        id: "mk28988d",
        defaultMessage:
          "{references, plural, one {# place} other {# places}} in {pages, plural, one {# page} other {# pages}} will use {url} instead. {product} first checks the new address serves the bucket’s files; nothing changes if it doesn’t.",
      },
      { references: plan.references, pages: plan.pages, url: plan.publicUrl, product: PRODUCT.name },
    );
  }
  const parts = [
    intl.formatMessage(
      /* i18n: In the dialog before a move of the site's files. {files} is how many files, {size} their size (such as
         “2.4 MB”); {to} says where they go (Cloudflare Images is a product name); {done} is how many an earlier run already copied. */
      {
        id: "uxc1l04e",
        defaultMessage:
          "{files, plural, one {# file} other {# files}} ({size}) will be copied to {to, select, repository {the repository} images {Cloudflare Images} other {the bucket}}{done, plural, =0 {} one {, # of them already there from an earlier run} other {, # of them already there from an earlier run}}.",
      },
      { files: plan.files, size: bytes(plan.bytes), to: plan.to ?? "other", done: plan.done },
    ),
    intl.formatMessage(
      /* i18n: In the dialog before a move of the site's files. {references} is how many places in the site's text,
         {pages} how many pages, {templates} how many of Galley's page templates; {to} says where the files go. */
      {
        id: "mkphxhyx",
        defaultMessage:
          "{references, plural, one {# place} other {# places}} in {pages, plural, one {# page} other {# pages}}{templates, plural, =0 {} one { and # page template} other { and # page templates}} will point at {to, select, repository {the site’s own addresses} other {their full addresses}}.",
      },
      { references: plan.references, pages: plan.pages, templates: plan.templates ?? 0, to: plan.to ?? "other" },
    ),
  ];

  if (plan.to !== "repository") parts.push(copiesWords(plan));
  else {
    parts.push(
      intl.formatMessage(
        // i18n: In the dialog before bringing files back into the site's repository. {from} says where they are kept now (Cloudflare Images is a product name).
        { id: "azr7xjgw", defaultMessage: "{from, select, images {Cloudflare Images keeps its pictures} other {The bucket keeps its files}}; remove them once the pages are published." },
        { from: plan.from ?? "other" },
      ),
    );
  }
  if (plan.unpublished) {
    parts.push(
      intl.formatMessage(
        // i18n: In the dialog before a move of the site's files. {count} is how many of the files aren't published yet. Proof is the screen of changes waiting to be published.
        {
          id: "jerfg5ma",
          defaultMessage:
            "{count, plural, one {# of them isn’t published yet: once copied, it is public at its address, and waits in Proof.} other {# of them aren’t published yet: once copied, they are public at their addresses, and wait in Proof.}}",
        },
        { count: plan.unpublished },
      ),
    );
  }
  if (plan.staying) {
    parts.push(
      intl.formatMessage(
        // i18n: In the dialog before a move of the site's files. {count} is how many files won't move; {reason} is why, in the server's words.
        { id: "rnxo60wr", defaultMessage: "{count, plural, one {# stay where they are: {reason}} other {# stay where they are: {reason}}}" },
        { count: plan.staying.files, reason: plan.staying.reason },
      ),
    );
  }
  if (plan.problems.length) {
    parts.push(
      intl.formatMessage(
        // i18n: In the dialog before a move of the site's files. {count} is how many files can't be moved; {problems} lists each file with the server's reason (English parts them with semicolons).
        { id: "wedm8qpx", defaultMessage: "{count, plural, one {# can’t be moved: {problems}.} other {# can’t be moved: {problems}.}}" },
        {
          count: plan.problems.length,
          problems: joinClauses(
            // i18n: One file a move of the site's files can't take, in a list of them. {path} is the file's path; {reason} is why, in the server's words.
            plan.problems.map((problem) => intl.formatMessage({ id: "np6c2ldx", defaultMessage: "{path} ({reason})" }, { path: problem.path, reason: problem.reason })),
          ),
        },
      ),
    );
  }
  return sentences(parts);
}
