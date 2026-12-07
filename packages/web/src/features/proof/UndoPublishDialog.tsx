/**
 * "Undo this publish?": takes a published version back by adding one that
 * reverses it, then says how it went in a toast. Asked from the Publish
 * toast's Undo; Version history asks the same question.
 */
import { useIntl } from "react-intl";
import type { HistoryEntry, PublishResult } from "@galley/core/types";
import { api } from "@/lib/api";
import { absoluteTime } from "@/lib/format";
import { currentIntl } from "@/lib/intl";
import { invalidate } from "@/lib/query";
import { useHostedInstall } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { ConfirmDialog } from "@/ui";
import { sendNowWithToast } from "./sendNow";

export type UndoableVersion = Pick<HistoryEntry, "commit" | "message" | "date">;

function describeResult(siteId: string, result: PublishResult, version: UndoableVersion, hosted: boolean): void {
  const intl = currentIntl();
  if (!result.ok) {
    notify({
      tone: "danger",
      // i18n: Toast title when undoing a publish failed.
      title: intl.formatMessage({ id: "qfoh8jmq", defaultMessage: "Couldn’t undo this publish" }),
      body:
        result.error === undefined
          ? /* i18n: Toast body under “Couldn’t undo this publish”, when there is no reason to give. */ intl.formatMessage({ id: "u5rpqiku", defaultMessage: "The undo didn’t go through. Nothing was changed." })
          : /* i18n: Toast body under “Couldn’t undo this publish”. {reason} is why, in the server's own words. */ intl.formatMessage({ id: "dq4dcnp6", defaultMessage: "{reason} Nothing was changed." }, { reason: result.error }),
      detail: result.detail,
    });
  } else if (result.pushError) {
    notify({
      tone: "warning",
      // i18n: Toast title when a publish was undone here but the undo didn't reach the site's host.
      title: intl.formatMessage({ id: "x5rgc1wa", defaultMessage: "Undone here, not live yet" }),
      body: intl.formatMessage(
        /* i18n: Toast body under “Undone here, not live yet”. {place} is hosted when this editor runs on a server, other on a person's
           own computer. The shared copy is the site's code host. {reason} is why it didn't get there, in the server's own words. */
        { id: "mapeibpw", defaultMessage: "The undo is recorded {place, select, hosted {in this editor} other {on this computer}} but didn’t reach the shared copy. {reason}" },
        { place: hosted ? "hosted" : "other", reason: result.pushError },
      ),
      detail: result.detail,
      action: { label: /* i18n: Toast button that sends versions not yet at the site's host. Short. */ intl.formatMessage({ id: "tfujmely", defaultMessage: "Send now" }), onClick: () => void sendNowWithToast(siteId) },
    });
  } else if (result.pullRequestUrl) {
    notify({
      tone: "success",
      // i18n: Toast title when an undo was sent to a developer for review instead of going live.
      title: intl.formatMessage({ id: "bstaqcso", defaultMessage: "Sent for review" }),
      // i18n: Toast body under “Sent for review” after undoing a publish.
      body: intl.formatMessage({ id: "sko0l4zx", defaultMessage: "A developer can approve the undo before it goes live." }),
      action: { label: /* i18n: Toast button that opens the review request (on the code host) in a new tab. Short. */ intl.formatMessage({ id: "eky6dx3y", defaultMessage: "View request" }), onClick: () => window.open(result.pullRequestUrl, "_blank", "noopener") },
    });
  } else {
    notify({
      tone: "success",
      // i18n: Toast title after a publish was undone.
      title: intl.formatMessage({ id: "em0x8bcx", defaultMessage: "Publish undone" }),
      body: intl.formatMessage(
        // i18n: Toast body under “Publish undone”. {when} is the date and time of the version that was undone (“12 Mar, 14:05”), always a date.
        { id: "pbxe9sj1", defaultMessage: "The site is back to how it was before {when}. That undo is now in Version history too." },
        { when: absoluteTime(version.date) },
      ),
    });
  }
}

export function UndoPublishDialog({ siteId, version, onClose }: { siteId: string; version: UndoableVersion | null; onClose: () => void }) {
  const intl = useIntl();
  const hosted = useHostedInstall();
  return (
    <ConfirmDialog
      open={Boolean(version)}
      onClose={onClose}
      // i18n: Title of the dialog that asks before undoing a publish (from the Publish toast's Undo).
      title={intl.formatMessage({ id: "gip0xkkr", defaultMessage: "Undo this publish?" })}
      body={
        !version
          ? ""
          : version.message
            ? intl.formatMessage(
                /* i18n: Body of the Undo this publish dialog. {note} is the version's note, as written; {when} is its date and time
                   (“12 Mar, 14:05”), always a date. */
                { id: "bgajctto", defaultMessage: "This takes back “{note}” from {when}. It adds a new version on top, so Version history keeps everything — and you can undo the undo." },
                { note: version.message, when: absoluteTime(version.date) },
              )
            : intl.formatMessage(
                // i18n: Body of the Undo this publish dialog, for a version with no note. {when} is its date and time (“12 Mar, 14:05”), always a date.
                { id: "iidky2ow", defaultMessage: "This takes back the publish from {when}. It adds a new version on top, so Version history keeps everything — and you can undo the undo." },
                { when: absoluteTime(version.date) },
              )
      }
      // i18n: Confirm button of the Undo this publish dialog. Short.
      confirmLabel={intl.formatMessage({ id: "qn9prmdu", defaultMessage: "Undo this publish" })}
      // i18n: The same button while the undo runs. Short.
      busyLabel={intl.formatMessage({ id: "nflxxd98", defaultMessage: "Undoing…" })}
      // i18n: Cancel button of the Undo this publish dialog: keeps the publish. Short.
      cancelLabel={intl.formatMessage({ id: "zo1t5al6", defaultMessage: "Keep it" })}
      tone="primary"
      // i18n: Error heading in the Undo this publish dialog when the undo failed.
      errorTitle={intl.formatMessage({ id: "tipmomsg", defaultMessage: "Couldn’t undo this publish" })}
      onConfirm={async () => {
        if (!version) return;
        const result = await api("POST /api/sites/:siteId/revert", { params: { siteId }, body: { commit: version.commit } });
        describeResult(siteId, result, version, hosted);
        invalidate(["site", siteId, "history"]);
        invalidate(keys.git(siteId));
      }}
    />
  );
}
