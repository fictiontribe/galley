import { useIntl } from "react-intl";
import type { FileChange } from "@galley/core/types";
import { FilePath } from "@/components/FileChangeRow";
import { fileName } from "@/lib/format";
import { EmptyState, ErrorState, Skeleton } from "@/ui";
import { SourceDiff } from "@/ui/diff";
import { useFileDiff } from "./useFileDiff";

/** "Source": the file's changed lines, for the people who want them. */
export function SourceView({ siteId, change }: { siteId: string; change: FileChange }) {
  const intl = useIntl();
  const diff = useFileDiff(siteId, change, !change.binary);

  if (change.binary) {
    return (
      <EmptyState
        compact
        mark="reg"
        // i18n: Proof's Source tab for an image (a file with no lines of text).
        title={intl.formatMessage({ id: "z5nyvegb", defaultMessage: "An image has no lines to show." })}
        // i18n: Under “An image has no lines to show.” on Proof's Source tab. What changed is the tab beside it.
        body={intl.formatMessage({ id: "g0cwa2b5", defaultMessage: "What changed shows the image before and after." })}
      />
    );
  }
  if (diff.loading) {
    return (
      <div aria-busy="true" className="proof-source">
        <Skeleton lines={8} />
      </div>
    );
  }
  if (!diff.data) {
    return <ErrorState compact title={/* i18n: Error on Proof's Source tab when the file's changed lines can't be loaded. */ intl.formatMessage({ id: "fltpmn5r", defaultMessage: "Couldn’t show the source" })} error={diff.error} onRetry={() => void diff.refetch()} />;
  }
  if (diff.data.hunks.length === 0) {
    return (
      <EmptyState
        compact
        mark="stet"
        // i18n: Proof's Source tab when the file changed but none of its lines did.
        title={intl.formatMessage({ id: "ia0hkb18", defaultMessage: "No lines changed." })}
        // i18n: Under “No lines changed.” on Proof's Source tab.
        body={intl.formatMessage({ id: "pi3el2nx", defaultMessage: "Only the file’s details changed, such as its line endings." })}
      />
    );
  }
  return (
    <div className="proof-source">
      <p className="proof-source__path">
        <FilePath path={change.path} />
      </p>
      <SourceDiff hunks={diff.data.hunks} label={fileName(change.path)} />
    </div>
  );
}
