import type { ReactNode } from "react";
import { useIntl } from "react-intl";
import type { FileChange } from "@galley/core/types";
import { dirName, fileName, mediaFacts } from "@/lib/format";
import { message, type Descriptor } from "@/lib/intl";
import { showsLineTally } from "@/features/proof/changes";
import { useChangeName } from "@/features/proof/useNames";
import { Badge, ChangeCount, type BadgeTone } from "@/ui";

const STATUS: Record<FileChange["status"], { label: Descriptor; tone: BadgeTone }> = {
  added: {
    // i18n: Badge on a file waiting to be published that is new (on Site home's list of waiting changes). Keep it short.
    label: message({ id: "hfsldppz", defaultMessage: "New" }),
    tone: "insert",
  },
  modified: {
    // i18n: Badge on a file waiting to be published that was changed (on Site home's list of waiting changes). Keep it short.
    label: message({ id: "um493bde", defaultMessage: "Edited" }),
    tone: "change",
  },
  deleted: {
    // i18n: Badge on a file waiting to be published that was deleted (on Site home's list of waiting changes). Keep it short.
    label: message({ id: "xrrym0da", defaultMessage: "Deleted" }),
    tone: "delete",
  },
};

export interface FileChangeRowProps {
  change: FileChange;
  /** Actions on the right (Discard, Open). */
  actions?: ReactNode;
  /** Highlight as the selected row. */
  current?: boolean;
}

/**
 * A file's path in mono, under its name. A narrow row loses the start of the
 * folder first ("…/pages/index.md") and never the file name; the whole path
 * is the tooltip. `children` (an image's size, a summary) shrink last.
 */
export function FilePath({ path, children }: { path: string; children?: ReactNode }) {
  return (
    <span className="g-file__path" title={path}>
      <span className="g-file__dir">
        <bdi>{dirName(path)}</bdi>
      </span>
      <b>{fileName(path)}</b>
      {children ? <span className="g-file__more">{children}</span> : null}
    </span>
  );
}

/** One pending file, per the specimen: status badge, title over path, a line tally for code, actions. */
export function FileChangeRow({ change, actions, current }: FileChangeRowProps) {
  const intl = useIntl();
  const status = STATUS[change.status];
  const title = useChangeName()(change);
  return (
    <div className="g-file app-file" role="listitem" aria-current={current || undefined}>
      <Badge tone={status.tone}>{intl.formatMessage(status.label)}</Badge>
      <div className="g-file__main">
        <span className="g-file__title">{title}</span>
        <FilePath path={change.path}>
          {change.media ? ` · ${mediaFacts(change.media)}` : null}
          {change.summary ? <span className="app-file__summary"> · {change.summary}</span> : null}
        </FilePath>
      </div>
      {showsLineTally(change) ? <ChangeCount additions={change.additions} deletions={change.deletions} /> : <span />}
      {actions ? <div className="app-file__actions">{actions}</div> : <span />}
    </div>
  );
}
