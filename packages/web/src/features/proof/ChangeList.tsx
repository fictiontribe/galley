import { useRef, useState, type KeyboardEvent } from "react";
import { useIntl } from "react-intl";
import type { FileChange } from "@galley/core/types";
import { ProofRowAdditions } from "@/additions/places";
import { useSiteId } from "@/additions/hooks";
import { FilePath } from "@/components/FileChangeRow";
import { mediaFacts } from "@/lib/format";
import { message, type Descriptor } from "@/lib/intl";
import { useChanges } from "@/lib/stores/changes";
import { notify } from "@/lib/stores/toasts";
import { Badge, Button, ChangeCount, ConfirmDialog, type BadgeTone } from "@/ui";
import { GROUP_LABELS, discardCopy, orderedPaths, showsLineTally, type ChangeGroup } from "./changes";
import { useChangeName, useCollections } from "./useNames";

const STATUS: Record<FileChange["status"], { label: Descriptor; tone: BadgeTone }> = {
  added: { label: /* i18n: Chip on a row of Proof's list of changes: the page or file is new since the last publish. Short. */ message({ id: "q7c89thp", defaultMessage: "New" }), tone: "insert" },
  modified: { label: /* i18n: Chip on a row of Proof's list of changes: the page or file was edited since the last publish. Short. */ message({ id: "ap44urmh", defaultMessage: "Edited" }), tone: "change" },
  deleted: { label: /* i18n: Chip on a row of Proof's list of changes: the page or file was deleted since the last publish. Short. */ message({ id: "fwauzd45", defaultMessage: "Deleted" }), tone: "delete" },
};

function Row({ siteId, change, current, onSelect, onDiscard }: { siteId: string | null; change: FileChange; current: boolean; onSelect: () => void; onDiscard: () => void }) {
  const intl = useIntl();
  const status = STATUS[change.status];
  const title = useChangeName()(change);
  return (
    <li className="g-file proof-row" aria-current={current || undefined}>
      <button type="button" className="proof-row__select" data-path={change.path} aria-current={current || undefined} tabIndex={current ? 0 : -1} onClick={onSelect}>
        <Badge tone={status.tone}>{intl.formatMessage(status.label)}</Badge>
        <span className="g-file__main">
          <span className="g-file__title">
            {title}
          </span>
          <FilePath path={change.path}>{change.media ? ` · ${mediaFacts(change.media)}` : null}</FilePath>
        </span>
        {showsLineTally(change) ? <ChangeCount additions={change.additions} deletions={change.deletions} /> : null}
      </button>
      {/* Beside the row's button, not inside it: an addition may hold controls of its own, which a button can't. */}
      {siteId ? <ProofRowAdditions siteId={siteId} path={change.path} status={change.status} /> : null}
      <Button
        variant="quiet"
        size="sm"
        onClick={onDiscard}
        aria-label={
          change.status === "deleted"
            ? /* i18n: Screen reader name of the Put back button on a deleted file's row in Proof. {name} is the page or file's name. */ intl.formatMessage({ id: "pbggcld9", defaultMessage: "Put back {name}" }, { name: title })
            : /* i18n: Screen reader name of the Discard button on a row in Proof. {name} is the page or file's name. */ intl.formatMessage({ id: "nicq5lvc", defaultMessage: "Discard {name}" }, { name: title })
        }
      >
        {change.status === "deleted"
          ? /* i18n: Button on a deleted file's row in Proof that brings it back (after a confirmation). Short. */ intl.formatMessage({ id: "c7wc7ja6", defaultMessage: "Put back" })
          : /* i18n: Button on a row in Proof that throws away that file's unpublished changes (after a confirmation). Short. */ intl.formatMessage({ id: "lcrk66g8", defaultMessage: "Discard" })}
      </Button>
    </li>
  );
}

export interface ChangeListProps {
  groups: ChangeGroup[];
  selected: string | null;
  onSelect: (path: string) => void;
}

/** The pending changes, grouped; ↑/↓ move through them, Home/End jump. */
export function ChangeList({ groups, selected, onSelect }: ChangeListProps) {
  const intl = useIntl();
  const siteId = useSiteId();
  const discard = useChanges((s) => s.discard);
  const [confirming, setConfirming] = useState<FileChange | null>(null);
  const collections = useCollections();
  const nameOf = useChangeName();
  const root = useRef<HTMLDivElement>(null);
  const paths = orderedPaths(groups);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (!target.classList.contains("proof-row__select")) return;
    const at = paths.indexOf(target.dataset.path ?? "");
    const next =
      event.key === "ArrowDown" ? paths[Math.min(paths.length - 1, at + 1)] : event.key === "ArrowUp" ? paths[Math.max(0, at - 1)] : event.key === "Home" ? paths[0] : event.key === "End" ? paths[paths.length - 1] : undefined;
    if (next === undefined) return;
    event.preventDefault();
    onSelect(next);
    root.current?.querySelector<HTMLElement>(`.proof-row__select[data-path="${CSS.escape(next)}"]`)?.focus();
  };

  const copy = confirming ? discardCopy(confirming, collections) : null;

  return (
    <div ref={root} className="proof-list" onKeyDown={onKeyDown}>
      {groups.map((group) => {
        const label = intl.formatMessage(GROUP_LABELS[group.id]);
        return (
          <section key={group.id} className="proof-group" aria-labelledby={`proof-group-${group.id}`}>
            <h2 id={`proof-group-${group.id}`} className="g-eyebrow proof-group__title">
              {label} <span className="proof-group__count">{group.files.length}</span>
            </h2>
            <ul className="proof-group__rows" aria-label={label}>
              {group.files.map((file) => (
                <Row key={file.path} siteId={siteId} change={file} current={file.path === selected} onSelect={() => onSelect(file.path)} onDiscard={() => setConfirming(file)} />
              ))}
            </ul>
          </section>
        );
      })}
      {copy && confirming ? (
        <ConfirmDialog
          open
          onClose={() => setConfirming(null)}
          title={copy.title}
          body={copy.body}
          confirmLabel={copy.confirmLabel}
          busyLabel={copy.busyLabel}
          // i18n: Error heading in the discard dialog on Proof when discarding or putting back a file failed.
          errorTitle={intl.formatMessage({ id: "whgq6w0n", defaultMessage: "Couldn’t discard" })}
          onConfirm={async () => {
            await discard([confirming.path]);
            notify({
              tone: "neutral",
              title:
                confirming.status === "deleted"
                  ? /* i18n: Toast after putting back a deleted file on Proof. {name} is the page or file's name. */ intl.formatMessage({ id: "rk72ywy5", defaultMessage: "{name} is back" }, { name: nameOf(confirming) })
                  : /* i18n: Toast after discarding one file's changes on Proof. {name} is the page or file's name. */ intl.formatMessage({ id: "btbe0zzs", defaultMessage: "Discarded changes to {name}" }, { name: nameOf(confirming) }),
            });
          }}
        />
      ) : null}
    </div>
  );
}
