import { memo, useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent } from "react";
import { useIntl, type IntlShape } from "react-intl";
import type { FormField } from "@galley/core/kit";
import { useChangeKind, useEditCount, useFormValue } from "@/features/content/form/context";
import { FormIcon } from "@/ui/form/FormIcon";
import { EditMark, Icon, Menu, cx, type MenuItem } from "@/ui";
import { fieldPath } from "../logic/fieldOps";
import { isLayout, typeLabel, type PaletteKind } from "../logic/fieldTypes";
import { isObject } from "../logic/json";
import { fieldMark } from "../logic/marks";
import { describeAutofill } from "../logic/tracking";
import { useChangeMarks } from "../file/KitFile";
import { FieldPreview, type Labels } from "./FieldPreview";
import { InsertMenu } from "./InsertMenu";

export interface CanvasFieldControls {
  select: (key: string) => void;
  /** Move focus to the previous / next field. */
  step: (index: number, delta: -1 | 1) => void;
  move: (from: number, to: number) => void;
  remove: (index: number) => void;
  duplicate: (index: number) => void;
  width: (index: number, width: "full" | "half") => void;
  toStep: (index: number, step: number) => void;
  /** Add a field of this kind at this position in the file. */
  insert: (kind: PaletteKind, index: number) => void;
  dragStart: (index: number, event: DragEvent) => void;
  dragOver: (index: number, half: boolean, event: DragEvent<HTMLElement>) => void;
  drop: (event: DragEvent) => void;
  dragEnd: () => void;
}

export interface CanvasFieldProps {
  index: number;
  fieldKey: string;
  /** Position among the fields on this step, and how many there are. */
  position: number;
  total: number;
  /** Global index of the field before / after on this step (for moves), or null at the ends. */
  prevIndex: number | null;
  nextIndex: number | null;
  half: boolean;
  selected: boolean;
  focusToken: number;
  dropEdge: "before" | "after" | null;
  dragging: boolean;
  labels: Labels;
  stepTitles: readonly string[];
  /** Every field of the form, for "shows when…" (read, not subscribed). */
  describeCondition: (field: FormField) => string | null;
  controls: CanvasFieldControls;
}

function CanvasEditMark({ index }: { index: number }) {
  const path = fieldPath(index);
  const edits = useEditCount(path);
  const kind = useChangeKind(path);
  if (edits === 0) return null;
  return (
    <EditMark kind={kind === "added" ? "new" : "edited"} className="kit-cfield__mark" />
  );
}

/** What a screen reader hears for a field on the canvas: its name and type, what's special about it, and where it is. */
function spokenField(intl: IntlShape, field: FormField, position: number, total: number): string {
  const name = field.label?.trim() || field.text?.trim().slice(0, 60);
  return intl.formatMessage(
    /* i18n: Form builder: what a screen reader says for a field on the canvas. {named} is no when the field has neither a label nor text, so it is
       called Untitled; {name} is its label or the start of its text. {type} is its type in lower case, such as “email” or “choice · dropdown”.
       {required} and {half} are yes for a field that must be answered and one drawn half the form's width. {position} of {total} counts the
       fields on this step. Alt is the key's name. */
    {
      id: "idvh6r2k",
      defaultMessage:
        "{named, select, yes {{name}} other {Untitled}}, {type}{required, select, yes {, required} other {}}{half, select, yes {, half width} other {}}. Field {position, number} of {total, number}. Alt and arrow keys move it.",
    },
    {
      named: name ? "yes" : "no",
      name: name ?? "",
      type: typeLabel(field).toLowerCase(),
      required: field.required ? "yes" : "no",
      half: field.width === "half" ? "yes" : "no",
      position,
      total,
    },
  );
}

/** One field on the canvas: its picture, a select target, a grip to drag, an edge to resize, and its menu. */
export const CanvasField = memo(function CanvasField(props: CanvasFieldProps) {
  const { index, fieldKey, position, total, prevIndex, nextIndex, half, selected, focusToken, dropEdge, dragging, labels, stepTitles, describeCondition, controls } = props;
  const intl = useIntl();
  const raw = useFormValue(fieldPath(index));
  const field = (isObject(raw) ? raw : { id: fieldKey, type: "text" }) as unknown as FormField;
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const marks = useChangeMarks();
  const flashed = marks.has(fieldMark(field.id));
  const [resizing, setResizing] = useState<"full" | "half" | null>(null);

  // Focus follows a keyboard move or a step to this field — not a mount (the field may be re-keyed while its label is typed elsewhere).
  const seenToken = useRef(focusToken);
  useEffect(() => {
    if (focusToken === seenToken.current) return;
    seenToken.current = focusToken;
    if (selected) button.current?.focus();
  }, [selected, focusToken]);

  const onKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      const to = event.key === "ArrowUp" ? prevIndex : nextIndex;
      if (to !== null) controls.move(index, to);
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      controls.step(position, event.key === "ArrowUp" ? -1 : 1);
      return;
    }
    if (event.key === "Delete" || (event.key === "Backspace" && (event.metaKey || event.ctrlKey))) {
      event.preventDefault();
      controls.remove(index);
    }
  };

  // Dragging the right edge: past three quarters of the canvas it's full width, otherwise half.
  const onEdgeDown = (event: PointerEvent<HTMLSpanElement>) => {
    const canvas = box.current?.parentElement;
    if (!canvas || !box.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const left = box.current.getBoundingClientRect().left;
    const width = canvas.getBoundingClientRect().width;
    const decide = (x: number): "full" | "half" => ((x - left) / width > 0.75 ? "full" : "half");
    setResizing(decide(event.clientX));
    const target = event.currentTarget;
    const move = (next: globalThis.PointerEvent) => setResizing(decide(next.clientX));
    const up = (next: globalThis.PointerEvent) => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      setResizing(null);
      controls.width(index, decide(next.clientX));
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };

  const layout = isLayout(field);
  const hidden = field.type === "hidden";
  const condition = describeCondition(field);
  const autofill = hidden ? describeAutofill(field) : null;
  const shownHalf = resizing ? resizing === "half" : half;
  const menu: MenuItem[] = [
    {
      id: "up",
      label: /* i18n: Form builder, a field's menu: moves the field up. */ intl.formatMessage({ id: "vvftdgv3", defaultMessage: "Move up" }),
      icon: "arrow-up",
      disabled: prevIndex === null,
      hint: /* i18n: Form builder, a field's menu: the keys for Move up, Alt and the up arrow. Key names as printed on keyboards. */ intl.formatMessage({ id: "kjecbigd", defaultMessage: "Alt ↑" }),
      onSelect: () => prevIndex !== null && controls.move(index, prevIndex),
    },
    {
      id: "down",
      label: /* i18n: Form builder, a field's menu: moves the field down. */ intl.formatMessage({ id: "t03zwwy4", defaultMessage: "Move down" }),
      icon: "chevron-down",
      disabled: nextIndex === null,
      hint: /* i18n: Form builder, a field's menu: the keys for Move down, Alt and the down arrow. Key names as printed on keyboards. */ intl.formatMessage({ id: "t1haj9u0", defaultMessage: "Alt ↓" }),
      onSelect: () => nextIndex !== null && controls.move(index, nextIndex),
    },
    ...(stepTitles.length > 1
      ? [
          { kind: "heading" as const, id: "steps", label: /* i18n: Form builder, a field's menu: heading over the form's steps, one of which the field can be moved to. */ intl.formatMessage({ id: "ssmn8mqh", defaultMessage: "Move to step" }) },
          ...stepTitles.map<MenuItem>((title, step) => ({ id: `step-${step}`, label: title, current: (field.step ?? 0) === step, onSelect: () => controls.toStep(index, step) })),
          { kind: "separator" as const, id: "sep-steps" },
        ]
      : []),
    { id: "duplicate", label: /* i18n: Form builder, a field's menu: adds a copy of the field. */ intl.formatMessage({ id: "cxim0jcj", defaultMessage: "Duplicate" }), icon: "copy", onSelect: () => controls.duplicate(index) },
    { kind: "separator", id: "sep" },
    {
      id: "remove",
      label: /* i18n: Form builder, a field's menu: removes the field from the form. */ intl.formatMessage({ id: "xm8aan2f", defaultMessage: "Remove field" }),
      icon: "trash",
      tone: "danger",
      hint: /* i18n: Form builder, a field's menu: the key for Remove field, the Delete key. Key name as printed on keyboards. */ intl.formatMessage({ id: "dn126d8l", defaultMessage: "Delete" }),
      onSelect: () => controls.remove(index),
    },
  ];

  return (
    <div
      ref={box}
      className={cx(
        "kit-cfield",
        shownHalf && !hidden ? "kit-cfield--half" : "kit-cfield--full",
        selected && "kit-cfield--selected",
        dragging && "kit-cfield--dragging",
        dropEdge && `kit-cfield--drop-${dropEdge}`,
        hidden && "kit-cfield--hidden",
        flashed && "kit-cfield--flash",
        resizing && "kit-cfield--resizing",
      )}
      data-field={field.id}
      onDragOver={(event) => controls.dragOver(index, shownHalf && !hidden, event)}
      onDrop={controls.drop}
    >
      <button
        ref={button}
        type="button"
        className="kit-cfield__select"
        aria-pressed={selected}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Delete"
        onClick={() => controls.select(fieldKey)}
        onKeyDown={onKey}
      >
        <span className="g-sr">{spokenField(intl, field, position + 1, total)}</span>
      </button>
      <div className="kit-cfield__body" aria-hidden="true">
        {hidden ? (
          <span className="kit-cfield__hidden">
            <span className="kit-cfield__hidden-label">{field.label || field.id}</span>
            <span className="kit-cfield__hidden-note">
              {autofill === null
                ? /* i18n: Form builder: on the canvas, under a hidden field's label (one visitors don't see) that the page doesn't fill in. */ intl.formatMessage({ id: "yyd6sql5", defaultMessage: "Hidden · sent with the answers" })
                : /* i18n: Form builder: on the canvas, under a hidden field's label (one visitors don't see). {autofill} says where the page fills it from, such as “Filled from the campaign link (utm_source, first visit)”. */ intl.formatMessage(
                    { id: "rfzwk9y8", defaultMessage: "Hidden · {autofill}" },
                    { autofill },
                  )}
            </span>
          </span>
        ) : (
          <FieldPreview field={field} labels={labels} mode="design" />
        )}
      </div>
      <div className="kit-cfield__tags" aria-hidden="true">
        {condition ? <span className="kit-cfield__tag">{condition}</span> : null}
        {!layout && !hidden && field.validation ? (
          <span className="kit-cfield__tag kit-cfield__tag--quiet">{/* i18n: Form builder: a tag on a field whose answer is checked (a format, a length, a pattern). Short. */ intl.formatMessage({ id: "pzf6rik8", defaultMessage: "Checked" })}</span>
        ) : null}
        {flashed ? <span className="kit-cfield__tag kit-cfield__tag--flash">{/* i18n: Form builder: a tag on a field the assistant or an undo just changed. Short. */ intl.formatMessage({ id: "n15yipmz", defaultMessage: "Just changed" })}</span> : null}
        <CanvasEditMark index={index} />
      </div>
      <div className="kit-cfield__tools">
        <span
          className="kit-cfield__grip"
          draggable
          // i18n: Form builder: tooltip of a field's grip on the canvas.
          title={intl.formatMessage({ id: "l2vd9vh2", defaultMessage: "Drag to move this field" })}
          aria-hidden="true"
          onDragStart={(event) => {
            if (box.current) event.dataTransfer.setDragImage(box.current, 24, 18);
            controls.dragStart(index, event);
          }}
          onDragEnd={controls.dragEnd}
        >
          <FormIcon name="grip" />
        </span>
        {!hidden && !layout ? (
          <button
            type="button"
            className="g-btn g-btn--quiet g-btn--sm kit-cfield__width"
            aria-pressed={half}
            title={
              half
                ? /* i18n: Form builder: tooltip of the ½ button on a field drawn half the form's width. */ intl.formatMessage({ id: "xwtyl4fe", defaultMessage: "Half width — click for full width" })
                : /* i18n: Form builder: tooltip of the ½ button on a field drawn the form's full width. */ intl.formatMessage({ id: "a9053fux", defaultMessage: "Full width — click for half width" })
            }
            onClick={() => controls.width(index, half ? "full" : "half")}
            aria-label={
              field.label
                ? /* i18n: Form builder: screen reader label of a field's ½ switch (pressed when it is half width). {label} is the field's label. */ intl.formatMessage({ id: "w1dorogx", defaultMessage: "Half width for {label}" }, { label: field.label })
                : /* i18n: Form builder: screen reader label of a field's ½ switch (pressed when it is half width), for a field with no label. */ intl.formatMessage({ id: "jvede3fh", defaultMessage: "Half width for this field" })
            }
          >
            ½
          </button>
        ) : null}
        <Menu
          label={
            field.label
              ? /* i18n: Form builder: screen reader label of a field's menu. {label} is the field's label. */ intl.formatMessage({ id: "rekyeaey", defaultMessage: "{label} options" }, { label: field.label })
              : /* i18n: Form builder: screen reader label of the menu of a field with no label. */ intl.formatMessage({ id: "iq4m9ngy", defaultMessage: "Field options" })
          }
          placement="bottom-end"
          items={menu}
          trigger={(triggerProps) => (
            <button
              {...triggerProps}
              type="button"
              className="g-btn g-btn--quiet g-btn--sm g-btn--icon"
              aria-label={
                field.label
                  ? /* i18n: Form builder: screen reader label of the button that opens a field's menu. {label} is the field's label. */ intl.formatMessage({ id: "tbltvjmy", defaultMessage: "More for {label}" }, { label: field.label })
                  : /* i18n: Form builder: screen reader label of the button that opens the menu of a field with no label. */ intl.formatMessage({ id: "q8t19gbw", defaultMessage: "More for this field" })
              }
            >
              <Icon name="more" />
            </button>
          )}
        />
      </div>
      {!hidden && !layout ? (
        <span
          className="kit-cfield__edge"
          // i18n: Form builder: tooltip of a field's right edge on the canvas, dragged to change its width.
          title={intl.formatMessage({ id: "bm7yt0tl", defaultMessage: "Drag to make it half or full width" })}
          aria-hidden="true"
          onPointerDown={onEdgeDown}
        />
      ) : null}
      <InsertMenu
        // i18n: Form builder: screen reader label of the menu of field types, opened by the ＋ after a field.
        label={intl.formatMessage({ id: "boud8sfr", defaultMessage: "Add a field here" })}
        onPick={(kind) => controls.insert(kind, index + 1)}
        trigger={(triggerProps) => (
          <button
            {...triggerProps}
            type="button"
            className="kit-cfield__add"
            aria-label={
              field.label
                ? /* i18n: Form builder: screen reader label of the ＋ after a field on the canvas. {label} is the field's label. */ intl.formatMessage({ id: "s6ma9yi2", defaultMessage: "Add a field after {label}" }, { label: field.label })
                : /* i18n: Form builder: screen reader label of the ＋ after a field with no label. */ intl.formatMessage({ id: "jtw5b5wc", defaultMessage: "Add a field after this one" })
            }
          >
            <Icon name="plus" />
          </button>
        )}
      />
    </div>
  );
});
