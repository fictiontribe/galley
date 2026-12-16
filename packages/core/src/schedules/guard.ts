/**
 * Whether the account that scheduled a release may still publish it when its
 * time comes: the server's scheduler and `galley schedule --run-due` ask the
 * same. A release scheduled with no account (one person's own computer)
 * always may.
 */
import { roleMay } from "../install/accounts";
import { isSiteSettingsPath } from "../install/caller";
import type { PeopleService } from "../install/people";
import { speak } from "../messages/language";
import { say } from "../messages/said";
import type { SchedulePublishGuard } from "./runner";

export function creatorMayPublish(people: Pick<PeopleService, "get">): SchedulePublishGuard {
  return (schedule) => {
    if (!schedule.createdByAccountId) return true;
    const account = people.get(schedule.createdByAccountId);

    if (!account || account.disabled) {
      // i18n: Why a scheduled release failed: the account that scheduled it was switched off or removed since.
      return speak(say({ id: "um2uxr7d", defaultMessage: "The account that scheduled this release is no longer active." }));
    }
    if (!roleMay(account.role, "publish")) {
      // i18n: Why a scheduled release failed: the role of the account that scheduled it no longer allows publishing.
      return speak(say({ id: "pwtsoicf", defaultMessage: "The account that scheduled this release no longer has permission to publish." }));
    }
    const touchesSettings = schedule.touchesSiteSettings || schedule.files.some((file) => isSiteSettingsPath(file.path));

    if (touchesSettings && !roleMay(account.role, "manage")) {
      // i18n: Why a scheduled release failed: it changes the site's settings, which the role of the account that scheduled it no longer allows.
      return speak(say({ id: "liugw8hv", defaultMessage: "The account that scheduled this release no longer has permission to publish site settings." }));
    }
    return true;
  };
}
