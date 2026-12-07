import { useIntl } from "react-intl";
import { Link, useLocation, useParams } from "react-router-dom";
import { useTopBar } from "@/app/chrome";
import { useHostedInstall } from "@/lib/stores/meta";
import { EmptyState, buttonClass } from "@/ui";

/** Any address the app doesn't know. */
export function NotFoundScreen() {
  const intl = useIntl();
  const location = useLocation();
  const { siteId } = useParams();
  const hosted = useHostedInstall();
  useTopBar({
    crumbs: [
      {
        // i18n: Breadcrumb and window title of the screen shown for an address the app doesn't know.
        label: intl.formatMessage({ id: "haslivnz", defaultMessage: "Not found" }),
      },
    ],
  });
  return (
    <div className="app-screen app-screen--center">
      <EmptyState
        title={/* i18n: Heading of the screen shown for an address (URL) the app doesn't know. */ intl.formatMessage({ id: "x9ky97kx", defaultMessage: "Nothing lives at this address." })}
        body={intl.formatMessage(
          /* i18n: Text under “Nothing lives at this address.”. {path} is the address that was opened,
             such as /sites/blog/old-page, shown in a code font between the <code> tags. */
          { id: "o6t67eme", defaultMessage: "<code>{path}</code> doesn’t match any screen. It may be an old link." },
          { path: location.pathname, code: (chunks) => <span className="g-mono">{chunks}</span> },
        )}
        mark="dele"
        actions={
          <Link className={buttonClass("secondary")} to={siteId ? `/sites/${siteId}` : "/"}>
            {siteId
              ? /* i18n: Button on the not-found screen inside a site: opens Site home, the site's start screen. Site home is a glossary term. Keep it short. */ intl.formatMessage({ id: "jhw95gtx", defaultMessage: "Go to site home" })
              : hosted
                ? /* i18n: Button on the not-found screen of a hosted editor, which looks after one site: opens that site. Keep it short. */ intl.formatMessage({ id: "suu87r2h", defaultMessage: "Go to the site" })
                : /* i18n: Button on the not-found screen: opens Sites, the list of sites this app looks after. Sites is a glossary term. Keep it short. */ intl.formatMessage({ id: "jahpzgv3", defaultMessage: "Go to sites" })}
          </Link>
        }
      />
    </div>
  );
}
