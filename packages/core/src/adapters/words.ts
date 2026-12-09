/**
 * The app's own words a built-in adapter writes into the site model, for
 * what it finds that the site doesn't name: route files as pages, a data
 * file's list of items. Everyone reads the model, whoever's request detected
 * the site, so they are said in the shared language.
 */
import { inSharedLanguage, speak } from "../messages/language";
import { say } from "../messages/said";
import type { Field } from "../types";

/** The label and the one-of-them noun of a collection of route files that are pages. */
export function pageNames(): { label: string; singular: string } {
  return inSharedLanguage(() => ({
    // i18n: The name of a collection of a site's pages, in the sidebar and in Site settings (a Next.js or SvelteKit site's route files written in Markdown).
    label: speak(say({ id: "id77ap7i", defaultMessage: "Pages" })),
    // i18n: One of the site's pages, used inside sentences such as “Added the page “About”.” and “New page”. Lower case in English.
    singular: speak(say({ id: "xpibf5wr", defaultMessage: "page" })),
  }));
}

/** The one field of a data file that holds a list of objects shaped by `fields`. */
export function itemsField(fields: Field[]): Field {
  return inSharedLanguage(() => {
    // i18n: The label of one item in a data file's list, in the form and in change summaries (“Added an item.”).
    const item = speak(say({ id: "b1um5kn0", defaultMessage: "Item" }));

    return {
      key: "items",
      // i18n: The label of the one field of a data file that holds a list, above its items in the form.
      label: speak(say({ id: "nw2hq630", defaultMessage: "Items" })),
      type: "list",
      required: true,
      source: "schema",
      of: { key: "item", label: item, type: "object", required: true, source: "schema", fields },
    };
  });
}
