/**
 * What a person sees at the address of a screen their account doesn't
 * include — an old bookmark, a link from someone else, or a role changed
 * while the page was open. A plain page, not an error.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { ApiRouteKey } from "@galley/core/api";
import { useTopBar } from "@/app/chrome";
import { SITE_SCREENS, roleShows, type SiteScreenId } from "@/app/nav";
import { useMay, useShows } from "@/lib/may";
import { EmptyState, buttonClass } from "@/ui";

export const NOT_YOURS_TITLE = "This isn’t part of your account.";

export function NotYours() {
  useTopBar({ crumbs: [{ label: "Not part of your account" }] });
  return (
    <div className="app-screen app-screen--center">
      <EmptyState
        title={NOT_YOURS_TITLE}
        body="Your role on this editor doesn’t include this page. If you need it, ask an owner of this editor."
        mark="stet"
        actions={
          <Link className={buttonClass("primary")} to="/">
            Go to the site
          </Link>
        }
      />
    </div>
  );
}

/**
 * Shows `children` when the signed-in person may call `route` (the page's
 * own reason to exist) and their custom role shows `screen`; otherwise
 * NotYours. A screen they hid from their own sidebar still opens.
 */
export function Allowed({ route, screen, children }: { route?: ApiRouteKey; screen?: SiteScreenId; children: ReactNode }) {
  const may = useMay();
  const shows = useShows();
  const entry = screen ? SITE_SCREENS.find((candidate) => candidate.id === screen) : undefined;
  const allowed = (!route || may(route)) && (!entry || roleShows(entry, shows));
  return allowed ? <>{children}</> : <NotYours />;
}
