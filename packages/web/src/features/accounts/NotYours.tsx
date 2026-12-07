/**
 * What a person sees at the address of a screen their account doesn't
 * include — an old bookmark, a link from someone else, or a role changed
 * while the page was open. A plain page, not an error.
 */
import type { ReactNode } from "react";
import { useIntl } from "react-intl";
import { Link, useParams } from "react-router-dom";
import type { ApiRouteKey } from "@galley/core/api";
import type { SidebarItemId } from "@galley/core/install/accounts";
import { useTopBar } from "@/app/chrome";
import { useMay } from "@/lib/may";
import { useEffectiveSidebar } from "@/lib/stores/sidebar";
import { EmptyState, buttonClass } from "@/ui";

export const NOT_YOURS_TITLE = "This isn’t part of your account.";
export const NOT_IN_ROLE_TITLE = "This section isn’t part of your role";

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

/** Shown when a hosted user directly visits a URL whose sidebar item is disallowed by their custom role. */
export function NotInRole() {
  const intl = useIntl();
  const { siteId } = useParams<{ siteId?: string }>();
  useTopBar({
    crumbs: [
      {
        // i18n: Breadcrumb label on the page shown when a section is outside the signed-in user's custom role.
        label: intl.formatMessage({ id: "hi03kefq", defaultMessage: "Not part of your role" }),
      },
    ],
  });
  return (
    <div className="app-screen app-screen--center">
      <EmptyState
        title={NOT_IN_ROLE_TITLE}
        // i18n: Explanation on the page shown when a signed-in user opens a section not included in their custom role.
        body={intl.formatMessage({ id: "d7y8xn5l", defaultMessage: "Your role on this editor doesn’t include this section. If you need it, ask an owner of this editor." })}
        mark="stet"
        actions={
          <Link className={buttonClass("primary")} to={siteId ? `/sites/${siteId}` : "/"}>
            {intl.formatMessage(
              // i18n: Button returning the user to Site home when a section is outside their custom role.
              { id: "qkl727io", defaultMessage: "Back to Site home" },
            )}
          </Link>
        }
      />
    </div>
  );
}

/** Shows `children` when the signed-in person may call `route` (the page's own reason to exist); otherwise NotYours. */
export function Allowed({ route, children }: { route: ApiRouteKey; children: ReactNode }) {
  const may = useMay();
  return may(route) ? <>{children}</> : <NotYours />;
}

/** Shows `children` when `item` is permitted by the user's role sidebar policy (and optional collection id); otherwise NotInRole. */
export function SidebarAllowed({ item, collectionParam, children }: { item: SidebarItemId; collectionParam?: boolean; children: ReactNode }) {
  const effective = useEffectiveSidebar();
  const { collectionId } = useParams<{ collectionId?: string }>();
  if (effective.disallowed.includes(item)) return <NotInRole />;
  if (collectionParam && collectionId && effective.allowedCollections !== null && !effective.allowedCollections.includes(collectionId)) {
    return <NotInRole />;
  }
  return <>{children}</>;
}
