import { useRef, useState } from "react";
import { useIntl } from "react-intl";
import { useParams } from "react-router-dom";
import { useSite } from "@/lib/stores/site";
import { useSites } from "@/lib/stores/sites";
import { Icon, Logo, Skeleton } from "@/ui";
import { othersNeedingAttention } from "./logic";
import { QuickSwitcher } from "./QuickSwitcher";
import { useSiteSession } from "./session";

/**
 * The top of the sidebar inside a site: the site's name, opening the quick
 * switcher. It also carries the site's session (place memory, presence, waking
 * a paused preview) because it is on every screen of every site.
 */
export function SiteSwitcherButton() {
  const intl = useIntl();
  const detail = useSite((s) => s.detail);
  // The route's site, not the store's: the store catches up a moment later.
  const { siteId = "" } = useParams();
  const waiting = useSites((s) => othersNeedingAttention(s.sites ?? [], siteId));
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useSiteSession(siteId);
  const waitingLine = intl.formatMessage(
    // i18n: Tooltip and screen reader text of a dot beside the site's name at the top of the sidebar: other sites (not the one open) have something waiting, such as versions not sent or unread form submissions.
    { id: "h7hqj6n4", defaultMessage: "{count, plural, one {# other site needs attention} other {# other sites need attention}}" },
    { count: waiting },
  );

  return (
    <>
      <button
        ref={button}
        type="button"
        className="g-brand app-brand app-brand--switcher"
        aria-haspopup="dialog"
        aria-expanded={open}
        // The visible name first (so speech control finds it), then what the button does.
        aria-label={
          detail
            ? intl.formatMessage(
                // i18n: Screen reader label of the site's name at the top of the sidebar, which opens the site switcher. {name} is the site's name, said first so speech control finds it.
                { id: "b6hku3ze", defaultMessage: "{name}, switch site" },
                { name: detail.name },
              )
            : /* i18n: Screen reader label of the button at the top of the sidebar that opens the site switcher, while the site's name is loading. */ intl.formatMessage({ id: "un3ijcgs", defaultMessage: "This site, switch site" })
        }
        title={/* i18n: Tooltip of the site's name at the top of the sidebar: it opens the site switcher. Keep it short. */ intl.formatMessage({ id: "wnpb1ueo", defaultMessage: "Switch site" })}
        onClick={() => setOpen(!open)}
      >
        <Logo />
        <span className="g-brand__name app-nav__text">{detail?.name ?? <Skeleton width={110} height={14} />}</span>
        {waiting > 0 ? (
          <span className="sites-brand-dot app-nav__text" title={waitingLine}>
            <span className="g-sr">{waitingLine}</span>
          </span>
        ) : null}
        <Icon name="chevron-up-down" className="app-brand__chevron app-nav__text" />
      </button>
      <QuickSwitcher open={open} onClose={() => setOpen(false)} anchor={button} currentId={siteId} />
    </>
  );
}
