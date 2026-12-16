import { memo, useEffect, useRef, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import type { FieldPath, JsonValue } from "@galley/core/types";
import { useIntl } from "react-intl";
import { EditMark, Icon, Menu, ProofMark, cx, type MenuItem } from "@/ui";
import { FormIcon } from "@/ui/form/FormIcon";
import { ToolButton } from "@/ui/form/ToolButton";
import { SectionHeaderAdditions } from "@/additions/places";
import { useChangeKind, useEditCount, useForm, useFormValue, useIssues } from "../../form/context";
import { nounValues, type ItemNoun } from "./listActions";

/** What a card asks its list to do. Stable across renders (methods read the latest list). */
export interface ItemController {
  noun: ItemNoun;
  toggle: (id: string) => void;
  move: (from: number, to: number, id: string) => void;
  duplicate: (index: number) => void;
  remove: (index: number) => void;
  /** Add a new item at this position (blocks open the palette). */
  addAt: (index: number) => void;
  select: (text: string) => void;
  dragStart: (index: number, event: DragEvent) => void;
  dragOver: (index: number, event: DragEvent<HTMLElement>) => void;
  drop: (event: DragEvent) => void;
  dragEnd: () => void;
}

export interface ItemCardProps {
  id: string;
  index: number;
  total: number;
  listPath: FieldPath;
  open: boolean;
  /** Focus the head after a move or an add. */
  focusToken: number;
  /** Drop indicator: "before" / "after" this card while dragging. */
  dropEdge: "before" | "after" | null;
  dragging: boolean;
  controller: ItemController;
  /** Type label ("Hero") and one-line summary for the head. */
  describe: (item: JsonValue | undefined, index: number) => { label: string; summary: string; key: string };
  renderBody: (itemPath: FieldPath, item: JsonValue | undefined) => ReactNode;
}

function ItemEditMark({ path }: { path: FieldPath }) {
  const intl = useIntl();
  const edits = useEditCount(path);
  const kind = useChangeKind(path);
  if (edits === 0) return null;
  if (kind === "added") return <EditMark kind="new" className="app-card-mark" />;
  // Only moved (nothing inside changed): say so.
  if (kind === "moved" && edits === 1) return <EditMark kind="moved" className="app-card-mark" />;
  return (
    <EditMark className="app-card-mark">
      {/* i18n: Badge on a section or list item's card: how many of its fields were edited since the last publish. Short. */ intl.formatMessage({ id: "nemmb80a", defaultMessage: "{count, plural, =1 {Edited} other {# edits}}" }, { count: edits })}
    </EditMark>
  );
}

/** What the site's checks say about the item as a whole (a section's versions, its _key), shown whether the card is open or not. */
function ItemIssues({ path }: { path: FieldPath }) {
  const issues = useIssues(path);
  if (issues.length === 0) return null;
  return (
    <div className="app-card__issues">
      {issues.map((issue) => (
        <p key={issue.code + issue.message} className={issue.severity === "error" ? "g-error-text" : "g-hint app-field-warning"}>
          <ProofMark kind="bang" />
          <span>{issue.message}</span>
        </p>
      ))}
    </div>
  );
}

/** One section (or list item): a folded head with its label and summary, the fields inside when open. */
export const ItemCard = memo(function ItemCard({ id, index, total, listPath, open, focusToken, dropEdge, dragging, controller, describe, renderBody }: ItemCardProps) {
  const intl = useIntl();
  const { siteId, entryPath } = useForm();
  const itemPath = [...listPath, index];
  const item = useFormValue(itemPath);
  const head = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const { label, summary, key } = describe(item, index);
  const noun = nounValues(controller.noun);

  useEffect(() => {
    if (focusToken > 0) head.current?.focus();
  }, [focusToken]);

  const onHeadKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    const to = index + (event.key === "ArrowUp" ? -1 : 1);
    if (to >= 0 && to < total) controller.move(index, to, id);
  };

  const menu: MenuItem[] = [
    {
      id: "above",
      // i18n: Item in a section or list item's menu. {kind} is section for a section of the page, other for an item of a list, whose name {one} comes from the site's config, in lower case. Short.
      label: intl.formatMessage({ id: "vpoq5nn9", defaultMessage: "{kind, select, section {Add section above} other {Add {one} above}}" }, noun),
      icon: "plus",
      onSelect: () => controller.addAt(index),
    },
    {
      id: "below",
      // i18n: Item in a section or list item's menu. {kind} is section for a section of the page, other for an item of a list, whose name {one} comes from the site's config, in lower case. Short.
      label: intl.formatMessage({ id: "onqvi2rl", defaultMessage: "{kind, select, section {Add section below} other {Add {one} below}}" }, noun),
      icon: "plus",
      onSelect: () => controller.addAt(index + 1),
    },
    { id: "duplicate", label: /* i18n: Item in a section or list item's menu: add a copy right below it. Short. */ intl.formatMessage({ id: "zcci10tx", defaultMessage: "Duplicate" }), icon: "copy", onSelect: () => controller.duplicate(index) },
    { kind: "separator", id: "sep" },
    {
      id: "remove",
      // i18n: Item in a section or list item's menu. {kind} is section for a section of the page, other for an item of a list, whose name {one} comes from the site's config, in lower case. Short.
      label: intl.formatMessage({ id: "sge968zk", defaultMessage: "{kind, select, section {Remove section} other {Remove {one}}}" }, noun),
      icon: "trash",
      tone: "danger",
      onSelect: () => controller.remove(index),
    },
  ];

  return (
    <div
      ref={card}
      data-path={itemPath.join(".")}
      className={cx("g-block app-card", open && "app-card--open", dragging && "app-card--dragging", dropEdge && `app-card--drop-${dropEdge}`)}
      onDragOver={(event) => controller.dragOver(index, event)}
      onDrop={(event) => controller.drop(event)}
    >
      <div className="g-block__head app-card__head">
        <span
          className="app-card__grip"
          draggable
          // i18n: Tooltip of the grip on a section or list item's card. {kind} is section for a section of the page, other for an item of a list, whose name {one} comes from the site's config, in lower case.
          title={intl.formatMessage({ id: "swprb4pl", defaultMessage: "{kind, select, section {Drag to move this section} other {Drag to move this {one}}}" }, noun)}
          aria-hidden="true"
          onDragStart={(event) => {
            if (card.current) event.dataTransfer.setDragImage(card.current, 24, 18);
            controller.dragStart(index, event);
          }}
          onDragEnd={() => controller.dragEnd()}
        >
          <FormIcon name="grip" />
        </span>
        <button
          ref={head}
          type="button"
          className="app-card__toggle"
          aria-expanded={open}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          onClick={() => {
            controller.toggle(id);
            controller.select(summary || label);
          }}
          onKeyDown={onHeadKey}
        >
          <ProofMark kind="chevron" className={cx("app-card__chevron", !open && "app-card__chevron--closed")} />
          <span className="app-card__titles">
            <span className="app-card__label">{label}</span>
            <span className={cx("app-card__summary", !summary && "app-card__summary--empty")}>{summary || /* i18n: On a folded section or list item's card in place of its text, while it has none. Short. */ intl.formatMessage({ id: "kjdadwje", defaultMessage: "Empty" })}</span>
          </span>
          <span className="g-sr">
            {intl.formatMessage(
              /* i18n: Read by screen readers after a card's label and text, so it starts with a comma. {kind} is section for a section of the page,
                 other for an item of a list, whose name {one} comes from the site's config, in lower case. {number} is its place, counted from 1, of {total}. Alt is the key. */
              { id: "eod54ryd", defaultMessage: "{kind, select, section {, section {number} of {total}. Alt and arrow keys move it.} other {, {one} {number} of {total}. Alt and arrow keys move it.}}" },
              { ...noun, number: index + 1, total },
            )}
          </span>
        </button>
        <SectionHeaderAdditions siteId={siteId} entryPath={entryPath} listPath={listPath} index={index} open={open} />
        <ItemEditMark path={itemPath} />
        <span className="g-field__key app-card__key">{key}</span>
        <span className="app-card__actions">
          <ToolButton
            icon="arrow-up"
            // i18n: Button on a section or list item's card (tooltip and screen reader name). {kind} is section for a section of the page, other for an item of a list, whose name {one} comes from the site's config, in lower case. Short.
            label={intl.formatMessage({ id: "f3y0o8o3", defaultMessage: "{kind, select, section {Move section up} other {Move {one} up}}" }, noun)}
            disabled={index === 0}
            onClick={() => controller.move(index, index - 1, id)}
          />
          <ToolButton
            icon="arrow-down"
            // i18n: Button on a section or list item's card (tooltip and screen reader name). {kind} is section for a section of the page, other for an item of a list, whose name {one} comes from the site's config, in lower case. Short.
            label={intl.formatMessage({ id: "ub7b92yc", defaultMessage: "{kind, select, section {Move section down} other {Move {one} down}}" }, noun)}
            disabled={index === total - 1}
            onClick={() => controller.move(index, index + 1, id)}
          />
          <Menu
            // i18n: Screen reader name of a section or list item's menu. {label} is its label, such as “Hero” or “Question 2”. {kind} is section for a section of the page, other for an item of a list.
            label={intl.formatMessage({ id: "y7w00obe", defaultMessage: "{kind, select, section {{label} options} other {{label} options}}" }, { label, kind: noun.kind })}
            placement="bottom-end"
            items={menu}
            trigger={(props) => (
              <button {...props} type="button" className="g-btn g-btn--quiet g-btn--sm g-btn--icon" aria-label={/* i18n: Screen reader name of the button that opens a section or list item's menu. {label} is its label, such as “Hero” or “Question 2”. {kind} is section for a section of the page, other for an item of a list. */ intl.formatMessage({ id: "nhw11ywz", defaultMessage: "{kind, select, section {More for {label}} other {More for {label}}}" }, { label, kind: noun.kind })}>
                <Icon name="more" />
              </button>
            )}
          />
        </span>
      </div>
      <ItemIssues path={itemPath} />
      {open ? <div className="g-block__body app-card__body">{renderBody(itemPath, item)}</div> : null}
    </div>
  );
});
