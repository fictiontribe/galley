/**
 * The Publish dialog's small print about who a version is recorded as:
 * which setting chose the name, and where to change it.
 */
import type { GitStatus } from "@galley/core/types";
import { currentIntl, message, type Descriptor } from "@/lib/intl";

export interface AuthorLine {
  /** "Recorded as Ana Ruiz (ana@example.com), from this site’s own author." */
  text: string;
  /** Where to change it, as a link — or null when it is set outside the app. */
  change: { label: string; to: string } | null;
  /** The sentence that holds the link when it isn't CHANGE_IT_IN, formatted where shown with the link as `{link}`. */
  note?: Descriptor;
}

/* i18n: Publish dialog small print, after “Recorded as …”. {link} is a link to where the name is set (“App settings › You”, “Site
   settings › Connections”, “Your account”). */
export const CHANGE_IT_IN = message({ id: "luttr09j", defaultMessage: "Change it in {link}." });

/* i18n: Publish dialog small print, after “Recorded as … from the site’s own version settings.” Those settings are the
   repository's, outside Galley. {link} is a link to the place to set the site's own author: “Site settings › Connections”, or
   “App settings › You” on a server install, which has one site. */
const DEVELOPER_NOTE = message({ id: "b3hfava1", defaultMessage: "A developer can change those, or set this site’s own author in {link}." });
/* i18n: Publish dialog small print, after “Recorded as … from this computer’s settings.” {link} is a link to App settings, its You
   section (“App settings › You”). */
const ANOTHER_NAME_NOTE = message({ id: "ghihssmd", defaultMessage: "To use another name, set it in {link}." });
// i18n: Publish dialog small print when no publishing name is set yet. {link} is a link to App settings (“App settings”).
const SET_NAME_NOTE = message({ id: "bxqcsbph", defaultMessage: "Set your name in {link}." });

/** `hosted`: a hosted install has one site, so its author is always changed in App settings › You. */
export function authorLine(author: NonNullable<GitStatus["author"]>, siteId: string, hosted = false): AuthorLine {
  const intl = currentIntl();
  const { name, email, person } = author;
  const app = {
    // i18n: Link in the Publish dialog's small print to the You section of App settings, where the publishing name is set. Screen names.
    label: intl.formatMessage({ id: "ipdwaziq", defaultMessage: "App settings › You" }),
    to: "/settings#you",
  };
  const site = hosted
    ? app
    : {
        // i18n: Link in the Publish dialog's small print to the Connections section of Site settings, where the site's own author is set. Screen names.
        label: intl.formatMessage({ id: "lbdqpvmt", defaultMessage: "Site settings › Connections" }),
        to: `/sites/${siteId}/settings#connections`,
      };
  // The site's own author stands for everyone here: the person is named in the version instead.
  if (person) {
    return {
      /* i18n: Publish dialog small print on a server install whose owner chose one author for every version. {name} and {email} are that
         author's; {person} is the name of the signed-in person who is publishing. Version history is a screen name (glossary). */
      text: intl.formatMessage({ id: "fnynkgza", defaultMessage: "Recorded as {name} ({email}), this site’s own author. Version history shows your name, {person}." }, { name, email, person }),
      change: null,
    };
  }
  if (hosted && (author.from === "site" || author.from === "app")) {
    return {
      // i18n: Publish dialog small print on a server install: who the version is recorded as. {name} and {email} are the publishing name and address; this editor is this Galley app.
      text: intl.formatMessage({ id: "dmtvip1t", defaultMessage: "Recorded as {name} ({email}), this editor’s publishing name." }, { name, email }),
      change: app,
    };
  }
  // A hosted install with accounts: whoever publishes, under their own name.
  if (author.from === "account") {
    return {
      // i18n: Publish dialog small print: the version is recorded under the signed-in person's account. {name} and {email} are theirs.
      text: intl.formatMessage({ id: "cnlxz3jt", defaultMessage: "Recorded as {name} ({email}), from your account." }, { name, email }),
      change: {
        // i18n: Link in the Publish dialog's small print to the person's own account page. Screen name.
        label: intl.formatMessage({ id: "xt2u1la7", defaultMessage: "Your account" }),
        to: "/account",
      },
    };
  }
  switch (author.from) {
    case "site":
      return {
        // i18n: Publish dialog small print: the version is recorded under the author set for this site. {name} and {email} are that author's.
        text: intl.formatMessage({ id: "lmpdcc9v", defaultMessage: "Recorded as {name} ({email}), this site’s own author." }, { name, email }),
        change: site,
      };
    case "repository":
      return {
        // i18n: Publish dialog small print: the version is recorded under the author set in the site's repository (outside Galley). {name} and {email} are that author's.
        text: intl.formatMessage({ id: "bgw7b8f1", defaultMessage: "Recorded as {name} ({email}), from the site’s own version settings." }, { name, email }),
        change: site,
        note: DEVELOPER_NOTE,
      };
    case "app":
      return {
        // i18n: Publish dialog small print: the version is recorded under the name set in App settings. {name} and {email} are that name and address.
        text: intl.formatMessage({ id: "jnn72bb6", defaultMessage: "Recorded as {name} ({email}), from your app settings." }, { name, email }),
        change: app,
      };
    case "machine":
      return {
        text: intl.formatMessage(
          /* i18n: Publish dialog small print: the version is recorded under the name set on the machine Galley runs on. {name} and
             {email} are that name and address. {place} is hosted when this editor runs on a server, other on a person's own computer. */
          { id: "ob5eksqu", defaultMessage: "Recorded as {name} ({email}), from {place, select, hosted {the server’s} other {this computer’s}} settings." },
          { name, email, place: hosted ? "hosted" : "other" },
        ),
        change: app,
        note: ANOTHER_NAME_NOTE,
      };
    default:
      return {
        // The placeholder's address (site-editor@localhost) names nobody: leave it out.
        // i18n: Publish dialog small print when no publishing name is set: {name} is the placeholder name versions get (“Site editor”).
        text: intl.formatMessage({ id: "smp5ue4p", defaultMessage: "Recorded as {name}." }, { name }),
        change: {
          // i18n: Link in the Publish dialog's small print to App settings, where the publishing name is set. Screen name.
          label: intl.formatMessage({ id: "gizo0sva", defaultMessage: "App settings" }),
          to: app.to,
        },
        note: SET_NAME_NOTE,
      };
  }
}
