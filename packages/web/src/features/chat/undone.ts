/**
 * What the chat says under a reply once it has been undone. An undo puts
 * back only the pages still as the reply left them; a page changed again
 * since is left as it is, and named here, because putting the whole page
 * back would take the later change with it.
 */

import type { ChatMessage } from "@galley/core/types";
import { currentIntl } from "@/lib/intl";

/** "Home", "Home and Pricing", "Home, Pricing and 2 more". */
function listed(names: readonly string[]): string {
  const intl = currentIntl();
  const [first = "", second = "", third = ""] = names;
  if (names.length <= 1) return first;
  if (names.length === 2) return /* i18n: Two page names in a sentence after an undo in chat ("Undone, except Home and Pricing."). */ intl.formatMessage({ id: "s6i6ajpl", defaultMessage: "{first} and {second}" }, { first, second });
  if (names.length === 3) return /* i18n: Three page names in a sentence after an undo in chat ("Undone, except Home, Pricing and About."). */ intl.formatMessage({ id: "dloqcsam", defaultMessage: "{first}, {second} and {third}" }, { first, second, third });
  // i18n: Page names in a sentence after an undo in chat: two names, then how many more ("Undone, except Home, Pricing and 3 more.").
  return intl.formatMessage({ id: "s4pwca4m", defaultMessage: "{first}, {second} and {count, plural, one {# more} other {# more}}" }, { first, second, count: names.length - 2 });
}

/** `left`: the names of the pages an undo left as they are. `putBack`: whether it put any page back. */
export function undoneNote(left: readonly string[], putBack: boolean): string {
  const intl = currentIntl();
  if (left.length === 0) return /* i18n: Under a chat reply after Undo, when every page it changed is back as it was. */ intl.formatMessage({ id: "tced1n4g", defaultMessage: "Undone. Everything this reply changed is back to how it was." });
  if (!putBack) {
    return intl.formatMessage(
      /* i18n: Under a chat reply after Undo, when no page could be put back. {pages} names the pages
         (“Home”, “Home and Pricing”, “Home, Pricing and 3 more”); {count} is how many there are. */
      {
        id: "ghc53jtv",
        defaultMessage:
          "Nothing was put back: {pages}. {count, plural, one {It was changed again after this reply, so it was left as it is.} other {They were changed again after this reply, so they were left as they are.}}",
      },
      { pages: listed(left), count: left.length },
    );
  }
  return intl.formatMessage(
    /* i18n: Under a chat reply after Undo, when some pages were put back and others weren't. {pages}
       names the ones left (“Home”, “Home and Pricing”, “Home, Pricing and 3 more”); {count} is how many there are. */
    {
      id: "e6pzpz0q",
      defaultMessage:
        "Undone, except {pages}. {count, plural, one {It was changed again after this reply, so it was left as it is.} other {They were changed again after this reply, so they were left as they are.}}",
    },
    { pages: listed(left), count: left.length },
  );
}

/**
 * Why this person isn't offered Undo under a reply, in the words the server
 * would refuse it with; null when they are. A reply made in build mode
 * changed the site's code and templates, and putting those back needs the
 * level build mode needs.
 */
export function undoRefusal(message: Pick<ChatMessage, "mode">, mayBuild: boolean): string | null {
  if (message.mode !== "build" || mayBuild) return null;
  return currentIntl().formatMessage(
    /* i18n: Under a chat reply made in build mode, in place of Undo, for someone whose role may not use build
       mode. The same words as the server's refusal. Owner and editor are roles; this editor is this Galley app. */
    { id: "ecx1821p", defaultMessage: "Your account can't undo this reply: it changed the site's code and templates (build mode). Ask an owner or an editor of this editor." },
  );
}

