import { memo, useRef, type KeyboardEvent } from "react";
import { useChangeKind, useEditCount, useFormValue } from "@/features/content/form/context";
import { FormIcon } from "@/ui/form/FormIcon";
import { Badge, IconButton, ProofMark, Tag, Toggle, cx } from "@/ui";
import { notify, useToasts } from "@/lib/stores/toasts";
import { useEdits } from "@/features/forms/file/hooks";
import { useChangeMarks } from "@/features/forms/file/KitFile";
import type { ListDrag } from "@/features/forms/file/useListDrag";
import { readScriptEntry } from "@/features/forms/logic/json";
import { CONSENT_WORDS, LOAD_WORDS, consentOf, integrationOf, loadOf, primarySetting, scriptName } from "./logic/entries";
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
/** The last keyboard move's notice: moving one script again replaces it rather than stacking another. */
let moveNotice: number | null = null;

/** Says where a script moved by keyboard went, through the notices' live region, as the form builder does. */
function announceMove(name: string, to: number, total: number): void {
  if (moveNotice !== null) useToasts.getState().dismiss(moveNotice);
  moveNotice = notify({ tone: "neutral", title: `${name} moved`, body: `Now ${to + 1} of ${total}.` });
}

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
  const onKey = (event: KeyboardEvent) => {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    const to = index + (event.key === "ArrowUp" ? -1 : 1);
    if (to < 0 || to >= total) return;
    onMove(index, to);
    announceMove(name, to, total);
    // Rows are keyed by place, so focus moves to the row at the script’s new place.
    card.current?.parentElement?.children[to]?.querySelector<HTMLElement>(".kit-script__open")?.focus();
  };
  return (
    <section ref={card} className={cx("g-block kit-script", !entry.enabled && "kit-script--off", marks.has(`script:${entry.id}`) && "kit-script--flash", warned && "kit-script--warned")} aria-label={name} {...drag.card(index)}>
      <div className="kit-script__row">
        <span className="kit-dest__grip" aria-hidden="true" title="Drag to change the order" {...drag.grip(index, () => card.current)}>
          <FormIcon name="grip" />
        </span>
        <button type="button" className="kit-script__open" aria-expanded={open} onClick={() => onToggle(index)} onKeyDown={onKey} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown">
          <ProofMark kind="chevron" className={cx("app-card__chevron", !open && "app-card__chevron--closed")} />
          <span className="kit-script__titles">
            <span className="kit-script__head">
              <span className="kit-script__name">{name}</span>
              {entry.enabled ? null : <Tag variant="outline">Off</Tag>}
            </span>
            <span className="kit-script__id g-mono">{id ?? (entry.kind === "custom" ? "Code written into the page" : integrationOf(entry.kind) ? "Not set up yet" : inactiveKindLine(entry.kind))}</span>
          </span>
          <span className="g-sr">
            , script {index + 1} of {total}. Alt and arrow keys move it.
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
