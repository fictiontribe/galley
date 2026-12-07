/**
 * Health: redirects whose new address has gone (a page was deleted or
 * renamed since), and old addresses the site's own pages still link to —
 * better fixed at the link than sent through a redirect every time.
 */
import type { ReactNode } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";
import type { RedirectHealth, RedirectsOverview } from "@galley/core/redirects-info";
import { Button, ProofMark, Skeleton } from "@/ui";
import { saveList, useRedirectHealth } from "./data";
import { useNameOf } from "@/lib/names";

const code = (chunks: ReactNode) => <span className="g-mono">{chunks}</span>;

export function HealthCard({ siteId, overview }: { siteId: string; overview: RedirectsOverview }) {
  const intl = useIntl();
  const health = useRedirectHealth(siteId, overview.redirects.length > 0);
  const data: RedirectHealth | undefined = health.data;
  const name = useNameOf();

  if (overview.redirects.length === 0) return null;
  const fix = (index: number, to: string) => {
    const next = overview.redirects.map((redirect, at) => (at === index ? { ...redirect, to } : redirect));

    void saveList(siteId, overview, next, {
      undo: {
        // i18n: Redirects, Health: toast title after a redirect that led nowhere was pointed at the page suggested for it. Short.
        label: intl.formatMessage({ id: "bryahja0", defaultMessage: "Pointed at the page" }),
        previous: overview.redirects,
      },
    });
  };

  return (
    <section className="app-card app-card--pad redir-panel" aria-labelledby="redir-health-title" aria-busy={health.loading}>
      <h2 id="redir-health-title" className="app-section__title">
        {/* i18n: Redirects: heading of the card that lists redirects leading nowhere and old addresses the site still links to. */ intl.formatMessage({ id: "yy9xkrjx", defaultMessage: "Health" })}
      </h2>
      {health.loading || !data ? (
        <Skeleton lines={2} />
      ) : data.brokenTargets.length === 0 && data.linkedOldAddresses.length === 0 ? (
        <p className="redir-health__ok">
          <ProofMark kind="reg" /> {/* i18n: Redirects, Health: when nothing needs fixing. */ intl.formatMessage({ id: "q1c2i9vo", defaultMessage: "Every new address leads somewhere, and no page links to an old one." })}
        </p>
      ) : (
        <>
          {data.brokenTargets.length ? (
            <div className="redir-health__group">
              <p className="redir-health__title">
                {/* i18n: Redirects, Health: heading over the redirects whose new address has nothing at it (a page was deleted or renamed). {count} is how many. */ intl.formatMessage(
                  { id: "b4q2van7", defaultMessage: "{count, plural, one {# leads nowhere} other {# lead nowhere}}" },
                  { count: data.brokenTargets.length },
                )}
              </p>
              <ul>
                {data.brokenTargets.slice(0, 6).map((item) => (
                  <li key={item.from}>
                    <span className="g-mono">{item.from}</span> → <span className="g-mono">{item.to}</span>
                    {item.suggestion ? (
                      <Button size="sm" variant="quiet" onClick={() => fix(item.index, item.suggestion!)}>
                        {/* i18n: Redirects, Health: button that changes a redirect's new address to the page it most likely meant. {address} is that page's address. */ intl.formatMessage(
                          { id: "apj82q3o", defaultMessage: "Point at {address}" },
                          { address: item.suggestion },
                        )}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {data.linkedOldAddresses.length ? (
            <div className="redir-health__group">
              <p className="redir-health__title">
                {/* i18n: Redirects, Health: heading over old addresses (ones a redirect sends on) that the site's own pages still link to. {count} is how many. */ intl.formatMessage(
                  { id: "nz2iaz6q", defaultMessage: "{count, plural, one {# old address is still linked from the site} other {# old addresses are still linked from the site}}" },
                  { count: data.linkedOldAddresses.length },
                )}
              </p>
              <p className="g-hint">{/* i18n: Redirects, Health: under the old addresses the site still links to. */ intl.formatMessage({ id: "tpn3k7yn", defaultMessage: "Change the link to the new address instead, so visitors skip the redirect." })}</p>
              <ul>
                {data.linkedOldAddresses.slice(0, 6).map((item) => (
                  <li key={item.from}>
                    {/* i18n: Redirects, Health: an old address the site still links to, and where. {address} is the old address, in code type; {pages} up to three page names, each a link, separated by commas. */ intl.formatMessage(
                      { id: "dqbm0fbf", defaultMessage: "<code>{address}</code> on {pages}" },
                      {
                        address: item.from,
                        code,
                        pages: (
                          <>
                            {item.pages.slice(0, 3).map((page, index) => (
                              <span key={page.path}>
                                {index ? ", " : ""}
                                <Link to={`/sites/${siteId}/edit?path=${encodeURIComponent(page.path)}`}>{name(page)}</Link>
                              </span>
                            ))}
                          </>
                        ),
                      },
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
