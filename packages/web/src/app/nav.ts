/**
 * A site's screens beyond its content, in the sidebar's order: the one list
 * the sidebar and the command palette are both made from, so a screen has
 * the same name in both and neither misses one.
 */
import type { ApiRouteKey } from "@galley/core/api";
import type { IconName } from "@/ui";

export interface SiteScreen {
  id: string;
  label: string;
  icon: IconName;
  /** Under the site's address: `/sites/:siteId/<path>`. */
  path: string;
  /** Left out for someone whose role may not call it. */
  route?: ApiRouteKey;
  /** Offered too, once the site has a host, to someone who may call this. */
  routeOnceHosted?: ApiRouteKey;
  /** A few words in the palette, beside the name. */
  hint?: string;
}

export const SITE_SCREENS: readonly SiteScreen[] = [
  { id: "forms", label: "Forms", icon: "form", path: "forms" },
  // The inbox is what visitors sent: not offered at all to someone who may not read it.
  { id: "inbox", label: "Inbox", icon: "inbox", path: "inbox", route: "GET /api/sites/:siteId/inbox" },
  { id: "scripts", label: "Scripts", icon: "scripts", path: "scripts", hint: "Analytics, tags and consent" },
  { id: "brand", label: "Brand", icon: "brand", path: "brand", hint: "Colors, fonts and voice" },
  { id: "visibility", label: "Search & AI", icon: "visibility", path: "visibility" },
  { id: "languages", label: "Languages", icon: "languages", path: "languages" },
  { id: "history", label: "Version history", icon: "history", path: "history" },
  // Giving the site a host is an owner's; putting it live, or an earlier version back, is an editor's too once there is one.
  { id: "online", label: "Online", icon: "globe", path: "online", route: "PUT /api/sites/:siteId/deploy", routeOnceHosted: "POST /api/sites/:siteId/deploy" },
  { id: "redirects", label: "Redirects", icon: "link", path: "redirects" },
  { id: "settings", label: "Site settings", icon: "settings", path: "settings", route: "PUT /api/sites/:siteId/config" },
];

/** The screens this person may open on this site (`hosted`: it has a host to be put live on). */
export function siteScreens(may: (route: ApiRouteKey) => boolean, hosted: boolean): SiteScreen[] {
  return SITE_SCREENS.filter((screen) => !screen.route || may(screen.route) || (hosted && screen.routeOnceHosted !== undefined && may(screen.routeOnceHosted)));
}
