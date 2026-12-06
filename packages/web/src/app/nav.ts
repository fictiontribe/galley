/**
 * A site's screens beyond its collections, each with its place in the
 * sidebar: the one list the sidebar and the command palette are both made
 * from, so a screen has the same name in both and neither misses one.
 */
import type { ApiRouteKey } from "@galley/core/api";
import type { IconName } from "@/ui";

/**
 * Where a screen sits: beside Proof, among the content, in the site group,
 * inside the Site settings sub-list (set once, opened rarely), or only in
 * the palette.
 */
export type SitePlace = "top" | "content" | "site" | "settings" | "palette";

export interface SiteScreen {
  id: string;
  label: string;
  /** The name where the sidebar's group isn't there to say it ("Advanced" is Site settings' own page). */
  fullName?: string;
  icon: IconName;
  /** Under the site's address (`/sites/:siteId/<path>`), or, starting with "/", an app page told which site (`/plugins?site=…`). */
  path: string;
  place: SitePlace;
  /** Left out for someone whose role may not call it. */
  route?: ApiRouteKey;
  /** Offered too, once the site has a host, to someone who may call this. */
  routeOnceHosted?: ApiRouteKey;
  /** A few words in the palette, beside the name. */
  hint?: string;
}

export const SITE_SCREENS: readonly SiteScreen[] = [
  { id: "history", label: "Version history", icon: "history", path: "history", place: "top" },
  { id: "forms", label: "Forms", icon: "form", path: "forms", place: "content" },
  { id: "visibility", label: "Search & AI", icon: "visibility", path: "visibility", place: "site" },
  { id: "languages", label: "Languages", icon: "languages", path: "languages", place: "site" },
  // Giving the site a host is an owner's; putting it live, or an earlier version back, is an editor's too once there is one.
  { id: "online", label: "Online", icon: "globe", path: "online", place: "settings", route: "PUT /api/sites/:siteId/deploy", routeOnceHosted: "POST /api/sites/:siteId/deploy" },
  { id: "brand", label: "Brand", icon: "brand", path: "brand", place: "settings", hint: "Colors, fonts and voice" },
  { id: "redirects", label: "Redirects", icon: "link", path: "redirects", place: "settings" },
  { id: "scripts", label: "Scripts", icon: "scripts", path: "scripts", place: "settings", hint: "Analytics, tags and consent" },
  { id: "plugins", label: "Plugins", fullName: "Plugins for this site", icon: "plugin", path: "/plugins", place: "settings", route: "POST /api/plugins/enabled", hint: "What’s active here" },
  { id: "settings", label: "Advanced", fullName: "Site settings", icon: "settings", path: "settings", place: "settings", route: "PUT /api/sites/:siteId/config" },
  // The inbox is what visitors sent, opened from each form in Forms: not offered at all to someone who may not read it.
  { id: "inbox", label: "Inbox", icon: "inbox", path: "inbox", place: "palette", route: "GET /api/sites/:siteId/inbox" },
];

/** The screens this person may open on this site (`hosted`: it has a host to be put live on). */
export function siteScreens(may: (route: ApiRouteKey) => boolean, hosted: boolean): SiteScreen[] {
  return SITE_SCREENS.filter((screen) => !screen.route || may(screen.route) || (hosted && screen.routeOnceHosted !== undefined && may(screen.routeOnceHosted)));
}

/** Where a screen is for this site. */
export function screenHref(screen: SiteScreen, siteId: string): string {
  return screen.path.startsWith("/") ? `${screen.path}?site=${encodeURIComponent(siteId)}` : `/sites/${siteId}/${screen.path}`;
}
