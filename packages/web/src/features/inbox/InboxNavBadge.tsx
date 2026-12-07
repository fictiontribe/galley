/**
 * The sidebar's unread count for the inbox. Mounted for as long as a site is
 * open, so it also keeps the inbox fresh when submissions arrive.
 */
import { useIntl } from "react-intl";
import { Count } from "@/ui";
import { useInboxForms, useInboxLive } from "./data";

export function InboxNavBadge({ siteId }: { siteId: string }) {
  const intl = useIntl();
  useInboxLive(siteId);
  const forms = useInboxForms(siteId);
  const unread = forms.data?.unread ?? 0;
  if (unread === 0) return null;
  return (
    <span className="app-nav__count">
      <Count
        value={unread}
        // i18n: Screen reader label of the count beside Inbox in the sidebar. {count} is a number.
        label={intl.formatMessage({ id: "iktwx48d", defaultMessage: "{count, plural, one {# unread submission} other {# unread submissions}}" }, { count: unread })}
      />
    </span>
  );
}
