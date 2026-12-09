/**
 * A site's screens beyond its collections, each with its place in the
 * sidebar: the one list the sidebar and the command palette are both made
 * from, so a screen has the same name in both and neither misses one.
 */
import type { ApiRouteKey } from "@galley/core/api";
import { currentIntl, message, type Descriptor } from "@/lib/intl";
import type { IconName } from "@/ui";

/**
 * Where a screen sits: beside Proof, among the content, in the site group,
 * inside the Site settings sub-list (set once, opened rarely), or only in
 * the palette.
 */
export type SitePlace = "top" | "content" | "site" | "settings" | "palette";

/** A site screen as the sidebar and the palette show it: its words in the language showing. */
export interface SiteScreen extends Omit<SiteScreenEntry, "label" | "fullName" | "hint"> {
  label: string;
  fullName?: string;
  hint?: string;
}

interface SiteScreenEntry {
  /** Kept in custom roles and people's sidebars (core `SCREEN_ID`): never renamed or reused. */
  id: string;
  label: Descriptor;
  /** The name where the sidebar's group isn't there to say it ("Advanced" is Site settings' own page). */
  fullName?: Descriptor;
  icon: IconName;
  /** Under the site's address (`/sites/:siteId/<path>`), or, starting with "/", an app page told which site (`/plugins?site=…`). */
  path: string;
  place: SitePlace;
  /** Left out for someone whose role may not call it. */
  route?: ApiRouteKey;
  /** Offered too, once the site has a host, to someone who may call this. */
  routeOnceHosted?: ApiRouteKey;
  /** A few words in the palette, beside the name. */
  hint?: Descriptor;
  /** Opened from another screen and shown with it: a custom role that shows that screen shows this one. */
  partOf?: string;
}

const SCREENS = [
  { id: "history", label: /* i18n: Sidebar item and command palette entry: the screen listing published versions, where a publish can be undone. Glossary term. */ message({ id: "km8chsmr", defaultMessage: "Version history" }), icon: "history", path: "history", place: "top" },
  { id: "media", label: /* i18n: Sidebar item and command palette entry: the site's images, videos and documents. Glossary term. */ message({ id: "zub1z7ob", defaultMessage: "Media" }), icon: "image", path: "media", place: "content" },
  { id: "forms", label: /* i18n: Sidebar item and command palette entry: the site's forms and the form builder. Glossary term. */ message({ id: "nepz21cq", defaultMessage: "Forms" }), icon: "form", path: "forms", place: "content" },
  { id: "visibility", label: /* i18n: Sidebar item and command palette entry: how the site shows up in search engines and AI answers. Glossary term; keep “&” or the language's “and”. */ message({ id: "nsne7ew7", defaultMessage: "Search & AI" }), icon: "visibility", path: "visibility", place: "site" },
  { id: "languages", label: /* i18n: Sidebar item and command palette entry: the languages the site's content is published in (not this app's own language). Glossary term. */ message({ id: "awehj3fh", defaultMessage: "Languages" }), icon: "languages", path: "languages", place: "site" },
  // Giving the site a host is an owner's; putting it live, or an earlier version back, is an editor's too once there is one.
  { id: "online", label: /* i18n: Sidebar item and command palette entry: where the site lives on the internet (its host and live address). Glossary term, an adjective used as a screen name. */ message({ id: "p9skh705", defaultMessage: "Online" }), icon: "globe", path: "online", place: "settings", route: "PUT /api/sites/:siteId/deploy", routeOnceHosted: "POST /api/sites/:siteId/deploy" },
  { id: "brand", label: /* i18n: Sidebar item and command palette entry: the site's measured colors, fonts, voice and logo. Glossary term. */ message({ id: "jjsvym4r", defaultMessage: "Brand" }), icon: "brand", path: "brand", place: "settings", hint: /* i18n: Command palette hint beside Brand: what the screen holds. A few words. */ message({ id: "tjswuw8t", defaultMessage: "Colors, fonts and voice" }) },
  { id: "redirects", label: /* i18n: Sidebar item and command palette entry: the list that sends visitors from old addresses to new ones. Glossary term. */ message({ id: "yicsvokh", defaultMessage: "Redirects" }), icon: "link", path: "redirects", place: "settings" },
  { id: "scripts", label: /* i18n: Sidebar item and command palette entry: third-party code added to the site's pages. Glossary term. */ message({ id: "vbkjz7ul", defaultMessage: "Scripts" }), icon: "scripts", path: "scripts", place: "settings", hint: /* i18n: Command palette hint beside Scripts: what the screen holds. A few words. */ message({ id: "ajqxunid", defaultMessage: "Analytics, tags and consent" }) },
  { id: "plugins", label: /* i18n: Sidebar item and command palette entry: add-ons for this site. Glossary term. */ message({ id: "sbq4s8ii", defaultMessage: "Plugins" }), icon: "plugin", path: "/plugins", place: "settings", route: "POST /api/plugins/enabled", hint: /* i18n: Command palette hint beside Plugins: which plugins are switched on for this site. A few words. */ message({ id: "wpslwink", defaultMessage: "What’s on for this site" }) },
  { id: "settings", label: /* i18n: Sidebar item under the Site settings group: the page of rarer settings. Short label. Glossary term. */ message({ id: "n4r1ud20", defaultMessage: "Advanced" }), fullName: /* i18n: Command palette entry for the same page, where no sidebar group names it: one site's settings. Glossary term. */ message({ id: "dtjga2co", defaultMessage: "Site settings" }), icon: "settings", path: "settings", place: "settings", route: "PUT /api/sites/:siteId/config" },
  // The inbox is what visitors sent, opened from each form in Forms: not offered at all to someone who may not read it.
  { id: "inbox", label: /* i18n: Command palette entry: where form submissions arrive. Glossary term. */ message({ id: "sjy2je2x", defaultMessage: "Inbox" }), icon: "inbox", path: "inbox", place: "palette", route: "GET /api/sites/:siteId/inbox", partOf: "forms" },
] as const satisfies readonly SiteScreenEntry[];

export const SITE_SCREENS: readonly SiteScreenEntry[] = SCREENS;

/** A site screen's id. */
export type SiteScreenId = (typeof SCREENS)[number]["id"];

/** Whether a custom role that shows `shows` shows this screen: by its own id, or the one it is part of. */
export function roleShows(screen: { id: string; partOf?: string }, shows: (id: string) => boolean): boolean {
  return shows(screen.partOf ?? screen.id);
}

/**
 * The screens this person may open on this site (`hosted`: it has a host to
 * be put live on), named in the language showing. `may` is what their role
 * may call; `shows`, which screens their custom role shows (every one without
 * one). Neither a person's own sidebar nor a view can bring back a screen
 * left out here.
 */
export function siteScreens(may: (route: ApiRouteKey) => boolean, hosted: boolean, shows: (id: string) => boolean = () => true): SiteScreen[] {
  const intl = currentIntl();
  return SITE_SCREENS.filter((screen) => roleShows(screen, shows) && (!screen.route || may(screen.route) || (hosted && screen.routeOnceHosted !== undefined && may(screen.routeOnceHosted)))).map(({ label, fullName, hint, ...screen }) => ({
    ...screen,
    label: intl.formatMessage(label),
    ...(fullName ? { fullName: intl.formatMessage(fullName) } : {}),
    ...(hint ? { hint: intl.formatMessage(hint) } : {}),
  }));
}

/** Where a screen is for this site. */
export function screenHref(screen: SiteScreen, siteId: string): string {
  return screen.path.startsWith("/") ? `${screen.path}?site=${encodeURIComponent(siteId)}` : `/sites/${siteId}/${screen.path}`;
}
