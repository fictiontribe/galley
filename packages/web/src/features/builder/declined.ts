/**
 * Why a page can't be arranged, told truthfully. The overlay says what it
 * found (`arrange-status` with a cause) and whether the page was drawn at all
 * (`page-state`); this turns both into one of four plain cases, and only says
 * "this site hasn't marked its sections" when a page that drew really carries
 * no marks. A page that failed to draw is the site's error, not the site's
 * markup, and it usually follows a change made a moment ago — so the note
 * names that change and offers its Undo.
 */
import type { ArrangeDeclineCause, PageDrawState } from "@galley/core/types";
import { nounValues, type LastListAction, type ListActionDone } from "@/features/content/fields/items/listActions";
import { currentIntl } from "@/lib/intl";

/** The four cases a person is told apart. */
export type DeclineKind = "unmarked" | "failed" | "unavailable" | "other";

/** What the page is known to be: the overlay's word, with when it was heard. */
export interface PageReport extends PageDrawState {
  /** When the app heard it (Date.now()). */
  at: number;
}

/**
 * The case, from the overlay's cause and the page's drawn state. A failed or
 * unavailable page wins over any cause (an error page has no marks to find);
 * an unknown or absent cause is "other", never "unmarked".
 */
export function declineKind(cause: ArrangeDeclineCause | null | undefined, page: PageDrawState | null): DeclineKind {
  if (page?.state === "failed" || cause === "page-failed") return "failed";
  if (page?.state === "unavailable" || cause === "preview-unavailable") return "unavailable";
  if (cause === "unmarked" && (page === null || page.state === "drawn")) return "unmarked";
  return "other";
}

/**
 * The change the failure began with: the last undoable change, when the page
 * was last seen drawn before it was made (so the page drew until then). Null
 * when the page was already failing, or nothing was changed here.
 */
export function failureCause(last: LastListAction | null, drawnAt: number | null): LastListAction | null {
  if (!last || drawnAt === null) return null;
  return drawnAt <= last.at ? last : null;
}

/** Why a page stopped drawing, when a list action made here came just before: one sentence per action, with its Undo. */
function failedAfter(action: ListActionDone): string {
  const intl = currentIntl();
  switch (action.kind) {
    case "add":
      if (action.added === null) {
        return intl.formatMessage(
          /* i18n: Under “This page couldn’t be drawn.” when it broke right after a section or list item was added; an Undo button
             follows. {kind} is section for a section of the page, other for an item of a list, whose name {one} comes from the
             site's config, in lower case, such as “question”. */
          {
            id: "eax2c70x",
            defaultMessage:
              "{kind, select, section {It stopped drawing after adding a section. Undo takes the section away again, or fill it in using the form. Your other changes are safe.} other {It stopped drawing after adding a {one}. Undo takes the section away again, or fill it in using the form. Your other changes are safe.}}",
          },
          nounValues(action.noun),
        );
      }
      // English says "an" before a kind that starts with a vowel: two messages with one meaning, translated alike.
      return /^[aeiou]/i.test(action.added)
        ? intl.formatMessage(
            /* i18n: Under “This page couldn’t be drawn.” when it broke right after a section was added; an Undo button follows.
               {added} is the kind of section added, a name from the site's config (“Image”); {kind} and {one} as in the message
               without a kind. English has this message twice only for “an” and “a” before {added}: give both the same translation. */
            {
              id: "or13vinp",
              defaultMessage:
                "{kind, select, section {It stopped drawing after adding an {added} section. Undo takes the section away again, or fill it in using the form. Your other changes are safe.} other {It stopped drawing after adding an {added} {one}. Undo takes the section away again, or fill it in using the form. Your other changes are safe.}}",
            },
            { ...nounValues(action.noun), added: action.added },
          )
        : intl.formatMessage(
            /* i18n: Under “This page couldn’t be drawn.” when it broke right after a section was added; an Undo button follows.
               {added} is the kind of section added, a name from the site's config (“Film”); {kind} is section for a section of the
               page, other for an item of a list, whose name {one} comes from the site's config, in lower case. */
            {
              id: "u9ybcf25",
              defaultMessage:
                "{kind, select, section {It stopped drawing after adding a {added} section. Undo takes the section away again, or fill it in using the form. Your other changes are safe.} other {It stopped drawing after adding a {added} {one}. Undo takes the section away again, or fill it in using the form. Your other changes are safe.}}",
            },
            { ...nounValues(action.noun), added: action.added },
          );
    case "move":
      return intl.formatMessage(
        // i18n: Under “This page couldn’t be drawn.” when it broke right after a section or list item was moved; an Undo button follows. {name} is its label (“Hero”). {kind} is section for a section of the page, other for an item of a list.
        { id: "bbr57oob", defaultMessage: "{kind, select, section {It stopped drawing after moving “{name}”. Undo puts the page back as it was. Your other changes are safe.} other {It stopped drawing after moving “{name}”. Undo puts the page back as it was. Your other changes are safe.}}" },
        { name: action.name, kind: nounValues(action.noun).kind },
      );
    case "duplicate":
      return intl.formatMessage(
        // i18n: Under “This page couldn’t be drawn.” when it broke right after a section or list item was duplicated; an Undo button follows. {name} is its label (“Hero”). {kind} is section for a section of the page, other for an item of a list.
        { id: "o7lq7r3w", defaultMessage: "{kind, select, section {It stopped drawing after duplicating “{name}”. Undo puts the page back as it was. Your other changes are safe.} other {It stopped drawing after duplicating “{name}”. Undo puts the page back as it was. Your other changes are safe.}}" },
        { name: action.name, kind: nounValues(action.noun).kind },
      );
    case "remove":
      return intl.formatMessage(
        // i18n: Under “This page couldn’t be drawn.” when it broke right after a section or list item was removed; an Undo button follows. {name} is its label (“Hero”). {kind} is section for a section of the page, other for an item of a list.
        { id: "tfu0sbaf", defaultMessage: "{kind, select, section {It stopped drawing after removing “{name}”. Undo puts the page back as it was. Your other changes are safe.} other {It stopped drawing after removing “{name}”. Undo puts the page back as it was. Your other changes are safe.}}" },
        { name: action.name, kind: nounValues(action.noun).kind },
      );
  }
}

export interface DeclineWords {
  title: string;
  body: string;
}

/** The sentences for each case. `after` is the change a failed page began with, when known. */
export function declineWords(kind: DeclineKind, options: { cause?: ArrangeDeclineCause | null; after?: LastListAction | null } = {}): DeclineWords {
  const intl = currentIntl();
  switch (kind) {
    case "unmarked":
      return {
        // i18n: Heading in the Arrange panel when the page's sections can't be arranged on the page. Arrange is the preview's tool for moving sections.
        title: intl.formatMessage({ id: "gwjejss4", defaultMessage: "Sections can’t be arranged on this page." }),
        // i18n: Under “Sections can’t be arranged on this page.” when the site's templates carry no section marks. The form is the page's form beside the preview.
        body: intl.formatMessage({ id: "ruh0pvwe", defaultMessage: "This site hasn’t marked its sections for arranging on the page, and they can’t be told apart for certain here. The form’s section list still works: add, move and remove them there." }),
      };
    case "failed":
      return options.after
        ? {
            // i18n: Heading over a page whose own code failed to render it, in the preview and the Arrange panel.
            title: intl.formatMessage({ id: "vr0ipv8o", defaultMessage: "This page couldn’t be drawn." }),
            body: failedAfter(options.after.action),
          }
        : {
            // i18n: Heading over a page whose own code failed to render it, in the preview and the Arrange panel.
            title: intl.formatMessage({ id: "pjbc3yjc", defaultMessage: "This page couldn’t be drawn." }),
            // i18n: Under “This page couldn’t be drawn.” when no change made here is to blame.
            body: intl.formatMessage({ id: "s03xyoan", defaultMessage: "The site ran into a problem drawing this page, so its sections can’t be arranged here. Your changes are safe, and the form still works." }),
          };
    case "unavailable":
      return {
        // i18n: Heading in the Arrange panel while the site's preview doesn't answer.
        title: intl.formatMessage({ id: "l6spjk1e", defaultMessage: "The preview isn’t answering." }),
        // i18n: Under “The preview isn’t answering.” in the Arrange panel.
        body: intl.formatMessage({ id: "sg44nyjk", defaultMessage: "It may be starting or restarting. The page reloads by itself when it answers." }),
      };
    case "other":
      return options.cause === "page-missing"
        ? {
            // i18n: Heading in the Arrange panel when the preview has no page at this address (it shows a not-found page).
            title: intl.formatMessage({ id: "ebbytt89", defaultMessage: "This page isn’t in the preview." }),
            // i18n: Under “This page isn’t in the preview.” in the Arrange panel.
            body: intl.formatMessage({ id: "ddyrsrg2", defaultMessage: "The preview has no page at this address yet, so there are no sections to arrange. The form’s section list still works." }),
          }
        : {
            // i18n: Heading in the Arrange panel when the page's sections can't be arranged on the page. Arrange is the preview's tool for moving sections.
            title: intl.formatMessage({ id: "gah9grnd", defaultMessage: "Sections can’t be arranged on this page." }),
            // i18n: Under “Sections can’t be arranged on this page.” when the sections drawn don't match the page's content.
            body: intl.formatMessage({ id: "aeggognf", defaultMessage: "The sections on the page don’t match this page’s content, so they can’t be told apart for certain. The form’s section list still works: add, move and remove them there." }),
          };
  }
}
