/**
 * "Undo this publish?": takes a published version back by adding one that
 * reverses it, then says how it went in a toast. Asked from the Publish
 * toast's Undo; Version history asks the same question.
 */
import type { HistoryEntry, PublishResult } from "@galley/core/types";
import { api } from "@/lib/api";
import { absoluteTime } from "@/lib/format";
import { invalidate } from "@/lib/query";
import { useHostedInstall } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { keys } from "@/lib/sync";
import { placeWords } from "@/lib/where";
import { ConfirmDialog } from "@/ui";
import { sendNowWithToast } from "./sendNow";

export type UndoableVersion = Pick<HistoryEntry, "commit" | "message" | "date">;

function describeResult(siteId: string, result: PublishResult, version: UndoableVersion, hosted: boolean): void {
  const when = absoluteTime(version.date);
  if (!result.ok) {
    notify({ tone: "danger", title: "Couldn’t undo this publish", body: `${result.error ?? "The undo didn’t go through."} Nothing was changed.`, detail: result.detail });
  } else if (result.pushError) {
    notify({
      tone: "warning",
      title: "Undone here, not live yet",
      body: `The undo is recorded ${placeWords(hosted).recorded} but didn’t reach the shared copy. ${result.pushError}`,
      detail: result.detail,
      action: { label: "Send now", onClick: () => void sendNowWithToast(siteId) },
    });
  } else if (result.pullRequestUrl) {
    notify({ tone: "success", title: "Sent for review", body: "A developer can approve the undo before it goes live.", action: { label: "View request", onClick: () => window.open(result.pullRequestUrl, "_blank", "noopener") } });
  } else {
    notify({ tone: "success", title: "Publish undone", body: `The site is back to how it was before ${when}. That undo is now in Version history too.` });
  }
}

export function UndoPublishDialog({ siteId, version, onClose }: { siteId: string; version: UndoableVersion | null; onClose: () => void }) {
  const hosted = useHostedInstall();
  return (
    <ConfirmDialog
      open={Boolean(version)}
      onClose={onClose}
      title="Undo this publish?"
      body={
        version
          ? `This takes back ${version.message ? `“${version.message}”` : "the publish"} from ${absoluteTime(version.date)}. It adds a new version on top, so Version history keeps everything — and you can undo the undo.`
          : ""
      }
      confirmLabel="Undo this publish"
      busyLabel="Undoing…"
      cancelLabel="Keep it"
      tone="primary"
      errorTitle="Couldn’t undo this publish"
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
