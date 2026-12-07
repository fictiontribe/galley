import { useIntl } from "react-intl";
import { Link, useParams } from "react-router-dom";
import { useSites } from "@/lib/stores/sites";
import { ProofMark } from "@/ui";
import { othersNeedingAttention } from "./logic";

/**
 * The status bar's quiet "3 sites need attention", on every screen, leading
 * to the Sites screen showing just those. Nothing at all when nothing waits.
 */
export function AttentionIndicator() {
  const intl = useIntl();
  const { siteId = null } = useParams();
  const count = useSites((s) => othersNeedingAttention(s.sites ?? [], siteId));
  if (count === 0) return null;
  return (
    <Link to="/?attention=1" className="g-statusbar__item sites-indicator" title="Open the Sites screen showing only the sites with something waiting">
      <ProofMark kind="bang" />
      {intl.formatMessage({ id: "u954twao", defaultMessage: "{count, plural, one {# site needs attention} other {# sites need attention}}", description: "Link to the Sites screen showing only the sites with something waiting (versions not sent, unread form submissions, a missing folder)." }, { count })}
    </Link>
  );
}
