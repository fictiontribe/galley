/**
 * What a person sees at the address of a screen their account doesn't
 * include — an old bookmark, a link from someone else, or a role changed
 * while the page was open. A plain page, not an error.
 */
import type { ReactNode } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { ApiRouteKey } from "@galley/core/api";
import { useTopBar } from "@/app/chrome";
import { SITE_SCREENS, roleShows, type SiteScreenId } from "@/app/nav";
import { message } from "@/lib/intl";
import { useMay, useShows } from "@/lib/may";
import { EmptyState, buttonClass } from "@/ui";

/* i18n: Heading of the page someone sees at the address of a screen their role doesn't include, and of first run for someone
   who isn't an owner. Calm, not an error. */
export const NOT_YOURS_TITLE = message({ id: "muji4mzj", defaultMessage: "This isn’t part of your account." });

export function NotYours() {
  const intl = useIntl();
  useTopBar({ crumbs: [{ label: /* i18n: Breadcrumb and window title of the page someone sees at the address of a screen their role doesn't include. */ intl.formatMessage({ id: "whb1o1bl", defaultMessage: "Not part of your account" }) }] });
  return (
    <div className="app-screen app-screen--center">
      <EmptyState
        title={intl.formatMessage(NOT_YOURS_TITLE)}
        body={
          /* i18n: Under "This isn’t part of your account." "This editor" is the hosted app, not the Editor role; an owner is a person with the Owner role. */
          intl.formatMessage({ id: "fe8tlclr", defaultMessage: "Your role on this editor doesn’t include this page. If you need it, ask an owner of this editor." })
        }
        mark="stet"
        actions={
          <Link className={buttonClass("primary")} to="/">
            {/* i18n: Button on the page someone sees at a screen their role doesn't include: goes to the site's start screen. Keep it short. */ intl.formatMessage({ id: "b0eje0q8", defaultMessage: "Go to the site" })}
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
