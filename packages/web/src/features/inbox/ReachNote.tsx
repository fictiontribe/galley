/**
 * “Can visitors reach the inbox?” — the honest note shown wherever the inbox
 * is offered as a destination. The form builder can mount
 * `<CaptureReachNote siteId={…} />` beside the "Galley inbox" destination.
 */
import { useIntl } from "react-intl";
import type { CaptureSettings } from "@galley/core/api";
import { useHostedInstall } from "@/lib/stores/meta";
import { Icon, Skeleton, cx } from "@/ui";
import { useCaptureSettings } from "./data";
import { editorAddress, inboxReach } from "./reach";
import "./inbox.css";
import { useMay } from "@/lib/may";

export function ReachText({ settings, compact }: { settings: CaptureSettings; compact?: boolean }) {
  const intl = useIntl();
  const reach = inboxReach(settings.captureReachable, useHostedInstall(), settings.captureReach);
  if (reach === "private-address") {
    return (
      <div className={cx("app-reach", "app-reach--warning", compact && "app-reach--compact")} role="note">
        <Icon name="warning" />
        <div>
          <p className="app-reach__lead">
            {intl.formatMessage(
              /* i18n: Inbox and Forms: a warning on a hosted editor whose address isn't public. {address} is the editor's
                 address, such as https://cms.localhost, shown in code type. */
              { id: "yed77d1w", defaultMessage: "This editor’s address, <code>{address}</code>, isn’t one visitors’ browsers can reach, so the live site’s forms can’t send to this inbox." },
              { address: editorAddress(settings.captureAddress), code: (chunks) => <span className="g-mono">{chunks}</span> },
            )}
          </p>
          <p>
            {/* i18n: Inbox and Forms: what to do when visitors' browsers can't reach this editor. A webhook and a CRM are other places a form can send to. */ intl.formatMessage({
              id: "ifj3gkwo",
              defaultMessage: "Give the editor a public address, or send the form to a webhook or your CRM instead.",
            })}
          </p>
          {compact ? null : <p className="app-reach__address g-mono">{settings.captureAddress}</p>}
        </div>
      </div>
    );
  }
  if (reach === "reachable") {
    return (
      <div className={cx("app-reach", "app-reach--ok", compact && "app-reach--compact")} role="note">
        <Icon name="globe" />
        <div>
          <p>
            {/* i18n: Inbox and Forms: when the live site's forms can send to this inbox (a hosted editor with a public address). */ intl.formatMessage({
              id: "kasf295g",
              defaultMessage: "Visitors' browsers send submissions to this server's public address.",
            })}
          </p>
          <p className="app-reach__address g-mono">{settings.captureAddress}</p>
        </div>
      </div>
    );
  }
  return (
    <div className={cx("app-reach", "app-reach--warning", compact && "app-reach--compact")} role="note">
      <Icon name="warning" />
      <div>
        <p className="app-reach__lead">
          {/* i18n: Inbox and Forms: a warning when the app runs on a computer of one's own, where only test submissions arrive. */ intl.formatMessage({
            id: "utjsv62p",
            defaultMessage: "Submissions can only arrive when this app runs on a server visitors can reach. On this computer it works for testing.",
          })}
        </p>
        {compact ? null : (
          <>
            <p>
              {intl.formatMessage(
                /* i18n: Inbox: a warning when the app runs on a computer of one's own. {host} is this app's host, such as
                   localhost:4321, shown in code type. Hosted mode is the app running on a server. */
                {
                  id: "i7oqu4f3",
                  defaultMessage:
                    "Visitors’ browsers can’t reach <code>{host}</code>. To collect real submissions, run this app on a server with a public address (hosted mode), or send the form to a webhook or your CRM instead.",
                },
                { host: new URL(settings.captureAddress).host, code: (chunks) => <span className="g-mono">{chunks}</span> },
              )}
            </p>
            <p className="app-reach__address g-mono">{settings.captureAddress}</p>
          </>
        )}
      </div>
    </div>
  );
}

/** Loads the site's capture settings and says whether visitors can reach the inbox. */
export function CaptureReachNote({ siteId, compact }: { siteId: string; compact?: boolean }) {
  // The capture settings are read by people who may read the inbox; for anyone else there is no note to show.
  const mayRead = useMay()("GET /api/sites/:siteId/capture");
  const settings = useCaptureSettings(mayRead ? siteId : "");
  if (!mayRead) return null;
  if (settings.loading) return <Skeleton height={44} />;
  if (!settings.data) return null;
  return <ReachText settings={settings.data} compact={compact} />;
}
