import { memo, useRef, type KeyboardEvent } from "react";
import { useChangeKind, useEditCount, useFormValue } from "@/features/content/form/context";
import { FormIcon } from "@/ui/form/FormIcon";
import { Badge, IconButton, ProofMark, Tag, Toggle, cx } from "@/ui";
import { useEdits } from "@/features/forms/file/hooks";
import { useChangeMarks } from "@/features/forms/file/KitFile";
import { Mark } from "@/features/forms/file/Mark";
import type { ListDrag } from "@/features/forms/file/useListDrag";
import { readScriptEntry } from "@/features/forms/logic/json";
import { CONSENT_WORDS, LOAD_WORDS, consentOf, integrationOf, loadOf, markOf, primarySetting, scriptName } from "./logic/entries";
import { inactiveKindLine } from "@/features/plugins/catalog";
import { describePages } from "./logic/match";
import { useAllowBuild } from "@/features/forms/file/assistant";
import { ScriptDetail } from "./ScriptDetail";

export interface ScriptRowProps {
  index: number;
  total: number;
  open: boolean;
  warned: boolean;
  drag: ListDrag;
  onToggle: (index: number) => void;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
}

function EditMark({ index }: { index: number }) {
  const path = ["scripts", index];
  const edits = useEditCount(path);
  const kind = useChangeKind(path);
  if (edits === 0) return null;
  return (
    <span className="g-field__state">
      <ProofMark kind="caret" />
      {kind === "added" ? "New" : "Edited"}
    </span>
  );
}

/** One installed script: name and id, on/off, where and when it loads, its consent — and its details when open. */
export const ScriptRow = memo(function ScriptRow({ index, total, open, warned, drag, onToggle, onMove, onRemove }: ScriptRowProps) {
  const raw = useFormValue(["scripts", index]);
  const edits = useEdits();
  // Turning a script on takes the build-mode level and a site that allows build mode; turning one off doesn't.
  const mayTurnOn = useAllowBuild();
  const marks = useChangeMarks();
  const card = useRef<HTMLElement>(null);
  const entry = readScriptEntry(raw);
  if (!entry) return null;
  const name = scriptName(entry);
  const id = primarySetting(entry);
  const consent = consentOf(entry);
  const onGripKey = (event: KeyboardEvent) => {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    const to = index + (event.key === "ArrowUp" ? -1 : 1);
    if (to < 0 || to >= total) return;
    onMove(index, to);
    // Rows are keyed by place, so focus moves to the grip at the script’s new place.
    card.current?.parentElement?.children[to]?.querySelector<HTMLElement>(".kit-dest__grip")?.focus();
  };
  return (
    <section ref={card} className={cx("g-block kit-script", !entry.enabled && "kit-script--off", marks.has(`script:${entry.id}`) && "kit-script--flash", warned && "kit-script--warned")} aria-label={name} {...drag.card(index)}>
      <div className="kit-script__row">
        <span
          className="kit-dest__grip"
          role="button"
          tabIndex={0}
          aria-label={`Move ${name}, script ${index + 1} of ${total}`}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          title="Drag, or use Alt and the arrow keys, to change the order"
          onKeyDown={onGripKey}
          {...drag.grip(index, () => card.current)}
        >
          <FormIcon name="grip" />
        </span>
        <Mark text={markOf(entry.kind)} />
        <button type="button" className="kit-script__open" aria-expanded={open} onClick={() => onToggle(index)}>
          <ProofMark kind="chevron" className={cx("app-card__chevron", !open && "app-card__chevron--closed")} />
          <span className="kit-script__titles">
            <span className="kit-script__head">
              <span className="kit-script__name">{name}</span>
              {entry.enabled ? null : <Tag variant="outline">Off</Tag>}
            </span>
            <span className="kit-script__id g-mono">{id ?? (entry.kind === "custom" ? "Code written into the page" : integrationOf(entry.kind) ? "Not set up yet" : inactiveKindLine(entry.kind))}</span>
          </span>
        </button>
        <span className="kit-script__facts">
          <span>{describePages(entry)}</span>
          <span>{LOAD_WORDS[loadOf(entry)].label}</span>
          <Badge tone={consent === "necessary" ? "neutral" : "info"} mark={null}>
            {CONSENT_WORDS[consent].label}
          </Badge>
        </span>
        <EditMark index={index} />
        <span className="kit-script__switch">
          <Toggle checked={entry.enabled} disabled={!entry.enabled && !mayTurnOn} aria-label={entry.enabled ? `${name} is on` : `${name} is off`} onChange={(next) => edits.choose(["scripts", index, "enabled"], next)} />
        </span>
        <span className="kit-dest__tools">
          <IconButton icon="trash" label={`Remove ${name}`} onClick={() => onRemove(index)} />
        </span>
      </div>
      {entry.note && !open ? <p className="kit-script__note">{entry.note}</p> : null}
      {open ? (
        <div className="g-block__body">
          <ScriptDetail index={index} entry={entry} />
        </div>
      ) : null}
    </section>
  );
});
