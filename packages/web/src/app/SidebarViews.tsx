/**
 * The site sidebar's views and customizing, as the sidebar shows them: the
 * "Sidebar view" menu in its foot, and the controls its rows get while the
 * person arranges them. The decisions are views.ts's.
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { useIntl, type IntlShape } from "react-intl";
import { SIDEBAR_LIMITS, UNSAFE_NAME, sidebarViewName, type SidebarPreference, type SidebarShowing } from "@galley/core/install/accounts";
import { collectionIcon } from "@/lib/collections";
import { message } from "@/lib/intl";
import { Button, Dialog, Field, Icon, IconButton, Input, Menu, Tooltip, buttonClass, cx, type IconName, type MenuItem } from "@/ui";
import { BUILT_IN_VIEWS, arrange, chooseView, deleteView, dropRow, hasCustom, hideRow, layoutOf, moveRow, saveView, showRow, showingNow, type SidebarRow } from "./views";

// i18n: Name of the menu in the sidebar's foot that chooses how the site's sidebar is arranged (its button's label and the menu's heading). Not the site's layouts.
const SIDEBAR_VIEW = message({ id: "nwuqn9sx", defaultMessage: "Sidebar view" });
// i18n: Sidebar view menu: the person's own arrangement of the sidebar, made with Customize sidebar.
const CUSTOM_VIEW = message({ id: "b10s2gre", defaultMessage: "Custom" });
// i18n: Sidebar view menu: starts moving and hiding the sidebar's rows, in the sidebar itself.
const CUSTOMIZE_SIDEBAR = message({ id: "nqbok3rz", defaultMessage: "Customize sidebar" });
// i18n: Sidebar context menu: exits sidebar customization mode.
const DONE_CUSTOMIZING = message({ id: "r4dx0irh", defaultMessage: "Done customizing" });
// i18n: Sidebar view menu: opens a dialog that keeps the sidebar as it is now under a name. The ellipsis says a dialog follows.
const SAVE_THIS_VIEW = message({ id: "lfqweafd", defaultMessage: "Save this view…" });
// i18n: Sidebar row context menu: moves the right-clicked row up one place in its group.
const MOVE_UP = message({ id: "c1ipk8nm", defaultMessage: "Move up" });
// i18n: Sidebar row context menu: moves the right-clicked row down one place in its group.
const MOVE_DOWN = message({ id: "mvj1pt34", defaultMessage: "Move down" });
// i18n: Button on a sidebar row while customizing the sidebar: hides it from the sidebar (it goes to the Hidden list). {name} is the row's name.
const HIDE_ROW = message({ id: "t0rb3jz1", defaultMessage: "Hide {name}" });
// i18n: Button on a hidden row while customizing the sidebar: puts it back in the sidebar. {name} is the row's name.
const SHOW_ROW = message({ id: "j76uabn0", defaultMessage: "Show {name}" });

const DRAG_THRESHOLD_PX = 5;
const MENU_MARGIN_PX = 8;

export function rowName(row: SidebarRow): string {
  return row.screen ? row.screen.label : row.collection.label;
}

function rowIcon(row: SidebarRow): IconName {
  return row.screen ? row.screen.icon : collectionIcon(row.collection);
}

/** The display name of whichever sidebar view is active right now (built-in, saved, or Custom). */
export function activeViewLabel(preference: SidebarPreference, intl: IntlShape): string {
  const showing = showingNow(preference);
  if (showing.kind === "saved") return showing.name;
  if (showing.kind === "custom") return intl.formatMessage(CUSTOM_VIEW);
  const builtIn = BUILT_IN_VIEWS.find((view) => view.id === showing.id) ?? BUILT_IN_VIEWS[0];
  return intl.formatMessage(builtIn.name);
}

type Save = (next: SidebarPreference) => void;

function viewChoiceItems(preference: SidebarPreference, save: Save, intl: IntlShape): MenuItem[] {
  const showing = showingNow(preference);
  const choose = (next: SidebarShowing) => () => save(chooseView(preference, next));
  return [
    ...BUILT_IN_VIEWS.map((view) => ({
      id: `view-${view.id}`,
      label: intl.formatMessage(view.name),
      checked: showing.kind === "built-in" && showing.id === view.id,
      onSelect: choose({ kind: "built-in", id: view.id }),
    })),
    ...preference.saved.map((view) => ({
      id: `saved-${view.name}`,
      label: view.name,
      checked: showing.kind === "saved" && showing.name === view.name,
      onSelect: choose({ kind: "saved", name: view.name }),
    })),
    ...(hasCustom(preference)
      ? [
          {
            id: "custom",
            label: intl.formatMessage(CUSTOM_VIEW),
            checked: showing.kind === "custom",
            onSelect: choose({ kind: "custom" }),
          },
        ]
      : []),
  ];
}

/** The foot's menu: the views to choose from (the one showing checked), and customizing, saving and deleting them. */
export function ViewMenu({ preference, save, onCustomize, onSaveView }: { preference: SidebarPreference; save: Save; onCustomize: (() => void) | null; onSaveView?: () => void }) {
  const intl = useIntl();
  const [savingLocal, setSavingLocal] = useState(false);
  const showing = showingNow(preference);
  const label = intl.formatMessage(SIDEBAR_VIEW);
  const viewName = activeViewLabel(preference, intl);
  const openSave = onSaveView ?? (() => setSavingLocal(true));
  const items: MenuItem[] = [
    { kind: "heading", id: "heading", label },
    ...viewChoiceItems(preference, save, intl),
    { kind: "separator", id: "separator" },
    ...(onCustomize
      ? [
          {
            id: "customize",
            label: intl.formatMessage(CUSTOMIZE_SIDEBAR),
            onSelect: onCustomize,
          },
        ]
      : []),
    {
      id: "save",
      label: intl.formatMessage(SAVE_THIS_VIEW),
      onSelect: openSave,
    },
    ...(showing.kind === "saved"
      ? [
          {
            id: "delete",
            // i18n: Sidebar view menu: deletes the saved view showing; the sidebar stays as it is. {name} is the name the person gave it.
            label: intl.formatMessage({ id: "xr5qiijb", defaultMessage: "Delete view “{name}”" }, { name: showing.name }),
            tone: "danger" as const,
            onSelect: () => save(deleteView(preference, showing.name)),
          },
        ]
      : []),
  ];
  return (
    <>
      <Menu
        label={label}
        placement="top-start"
        items={items}
        trigger={(props) => (
          <Tooltip side="top" decorative content={label}>
            <button
              ref={props.ref}
              type="button"
              className={buttonClass("quiet", "sm", "app-views__trigger")}
              aria-label={label}
              aria-haspopup={props["aria-haspopup"]}
              aria-expanded={props["aria-expanded"]}
              aria-controls={props["aria-controls"]}
              onClick={props.onClick}
              onKeyDown={props.onKeyDown}
              data-action="views"
            >
              <Icon name="rows" />
              <span className="app-nav__text app-views__name">{viewName}</span>
              <Icon name="chevron-down" className="app-nav__text app-views__caret" />
            </button>
          </Tooltip>
        )}
      />
      {onSaveView ? null : <SaveViewDialog open={savingLocal} onClose={() => setSavingLocal(false)} preference={preference} save={save} />}
    </>
  );
}

export function SaveViewDialog({ open, onClose, preference, save }: { open: boolean; onClose: () => void; preference: SidebarPreference; save: Save }) {
  const intl = useIntl();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const showing = showingNow(preference);

  useEffect(() => {
    if (!open) return;
    setName(showing.kind === "saved" ? showing.name : "");
    setError(null);
    // The name showing is read once, as the dialog opens.
  }, [open]);

  const submit = () => {
    const tidy = sidebarViewName(name);
    if (!tidy) {
      setError(
        UNSAFE_NAME.test(name)
          ? /* i18n: Error under the name in Save this view when it holds invisible control characters, or ones that reverse the text's direction. */ intl.formatMessage({ id: "cuvao75x", defaultMessage: "A name can’t hold control characters, or ones that change the direction of the text." })
          : name.trim()
            ? /* i18n: Error under the name in Save this view when it is too long. {max} is a number. */ intl.formatMessage({ id: "xxf9np18", defaultMessage: "Keep it to {max, plural, other {# characters}}." }, { max: SIDEBAR_LIMITS.viewName })
            : /* i18n: Error under the name in Save this view when it is empty. */ intl.formatMessage({ id: "fla8qapy", defaultMessage: "Give the view a name." }),
      );
      return;
    }
    const next = saveView(preference, tidy);
    if (next === preference) {
      // i18n: Error in Save this view when the person's saved views leave no room for another (too many, or too long). Delete is in the Sidebar view menu.
      setError(intl.formatMessage({ id: "r2ow29jq", defaultMessage: "There’s no room for another view. Delete one to save this one." }));
      return;
    }
    save(next);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={/* i18n: Title of the dialog that keeps the sidebar as it is now under a name, as a sidebar view. */ intl.formatMessage({ id: "evoz97iv", defaultMessage: "Save this view" })}
      description={/* i18n: Under the title “Save this view”. Sidebar view is the menu in the sidebar's foot. */ intl.formatMessage({ id: "mm25k5t6", defaultMessage: "It joins the Sidebar view menu. Saving under a name you already use replaces that view." })}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {/* i18n: Button in Save this view: closes it without saving. Keep it short. */ intl.formatMessage({ id: "r1mtsz7s", defaultMessage: "Cancel" })}
          </Button>
          <Button variant="primary" onClick={submit}>
            {/* i18n: Button in Save this view: saves the sidebar as it is under the name given. Keep it short. */ intl.formatMessage({ id: "gwgzw4pt", defaultMessage: "Save view" })}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field label={/* i18n: Field label in Save this view: the view's name. Keep it short. */ intl.formatMessage({ id: "piw04trb", defaultMessage: "Name" })} error={error ?? undefined}>
          <Input value={name} onChange={(event) => setName(event.target.value)} data-autofocus />
        </Field>
      </form>
    </Dialog>
  );
}

type Action = "up" | "down" | "hide" | "show" | "done" | "views";

const MESSAGES = {
  // i18n: Said by screen readers after Move up while customizing the sidebar. {name} is the row's name; {position} of {count} is where it is now in its group.
  up: message({ id: "havemucg", defaultMessage: "{name} moved up, {position, number} of {count, number}" }),
  // i18n: Said by screen readers after Move down while customizing the sidebar. {name} is the row's name; {position} of {count} is where it is now in its group.
  down: message({ id: "m0lxcye2", defaultMessage: "{name} moved down, {position, number} of {count, number}" }),
  // i18n: Said by screen readers after a row is dragged to another place while customizing the sidebar. {name} is the row's name; {position} of {count} is where it is now in its group.
  dropped: message({ id: "ztw5odme", defaultMessage: "{name} moved, {position, number} of {count, number}" }),
  // i18n: Said by screen readers after Hide while customizing the sidebar: the row went to the Hidden list. {name} is the row's name.
  hidden: message({ id: "om6oc8oj", defaultMessage: "{name} hidden" }),
  // i18n: Said by screen readers after Show while customizing the sidebar: the row is back in the sidebar. {name} is the row's name.
  shown: message({ id: "ncwtb9oa", defaultMessage: "{name} shown" }),
};

type DropTarget = { key: string; after: boolean };

/** Hit-test all visible rows of the same group inside the sidebar by vertical coordinate. */
function hitTestDrop(root: HTMLElement | null, moving: SidebarRow, clientY: number): DropTarget | null {
  if (!root) return null;
  const rows = [...root.querySelectorAll<HTMLElement>(`[data-row][data-group="${moving.group}"]`)]
    .map((el) => ({ key: el.dataset.row ?? "", rect: el.getBoundingClientRect() }))
    .filter((item) => item.key !== "" && item.rect.height > 0);
  const others = rows.filter((item) => item.key !== moving.key);
  if (others.length === 0) return null;
  const self = rows.find((item) => item.key === moving.key);
  if (self && clientY >= self.rect.top && clientY <= self.rect.bottom) return null;
  for (const item of others) {
    const mid = item.rect.top + item.rect.height / 2;
    if (clientY < mid) return { key: item.key, after: false };
    if (clientY <= item.rect.bottom) return { key: item.key, after: true };
  }
  const last = others.at(-1);
  return last ? { key: last.key, after: true } : null;
}

/**
 * Customizing the site sidebar in place: the edits, pointer and HTML5 drag
 * reordering (works both directly on normal sidebar links and in Customize
 * mode), what a screen reader is told after each, and where focus goes (a
 * moved row keeps it on the button pressed; a hidden or shown one hands it to
 * its neighbour). `available` is false while the sidebar shows only icons,
 * which ends Customize mode and disables drag reordering.
 */
export function useCustomize(rows: readonly SidebarRow[], preference: SidebarPreference, save: Save, available: boolean) {
  const intl = useIntl();
  const root = useRef<HTMLElement>(null);
  const [on, setOn] = useState(false);
  const [said, setSaid] = useState("");
  const [dragging, setDragging] = useState<SidebarRow | null>(null);
  const [dropAt, setDropAt] = useState<DropTarget | null>(null);
  const focusNext = useRef<{ key: string | null; action: Action } | null>(null);
  const draggingRef = useRef<SidebarRow | null>(null);
  const dropAtRef = useRef<DropTarget | null>(null);
  const dragFrameRef = useRef<number | null>(null);
  const justDraggedRef = useRef(false);
  const justDraggedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerCleanupRef = useRef<(() => void) | null>(null);
  const arranged = arrange(rows, layoutOf(preference));
  const latest = useRef({ rows, preference, arranged, save, intl, on: on && available });
  latest.current = { rows, preference, arranged, save, intl, on: on && available };

  const setDropTarget = (next: DropTarget | null) => {
    const prev = dropAtRef.current;
    if (prev?.key === next?.key && prev?.after === next?.after) return;
    dropAtRef.current = next;
    setDropAt(next);
  };

  const endDrag = () => {
    if (dragFrameRef.current !== null) {
      cancelAnimationFrame(dragFrameRef.current);
      dragFrameRef.current = null;
    }
    draggingRef.current = null;
    dropAtRef.current = null;
    setDragging(null);
    setDropAt(null);
    document.body.classList.remove("app-dragging");
  };

  const markJustDragged = () => {
    justDraggedRef.current = true;
    if (justDraggedTimerRef.current !== null) clearTimeout(justDraggedTimerRef.current);
    justDraggedTimerRef.current = setTimeout(() => {
      justDraggedRef.current = false;
      justDraggedTimerRef.current = null;
    }, 0);
  };

  useEffect(() => {
    if (!available) {
      setOn(false);
      pointerCleanupRef.current?.();
      endDrag();
    }
  }, [available]);

  useEffect(
    () => () => {
      pointerCleanupRef.current?.();
      if (justDraggedTimerRef.current !== null) clearTimeout(justDraggedTimerRef.current);
      if (dragFrameRef.current !== null) cancelAnimationFrame(dragFrameRef.current);
      document.body.classList.remove("app-dragging");
    },
    [],
  );

  useLayoutEffect(() => {
    const want = focusNext.current;
    if (!want) return;
    focusNext.current = null;
    const controls = [...(root.current?.querySelectorAll<HTMLElement>("[data-action]") ?? [])];
    controls.find((control) => control.dataset.action === want.action && (want.key === null || control.closest<HTMLElement>("[data-row]")?.dataset.row === want.key))?.focus();
  });

  const placeOf = (next: SidebarPreference, row: SidebarRow, currentRows: readonly SidebarRow[] = rows) => {
    const group = arrange(currentRows, layoutOf(next)).shown[row.group];
    return { name: rowName(row), position: group.findIndex((candidate) => candidate.key === row.key) + 1, count: group.length };
  };
  const neighbour = (list: readonly SidebarRow[], row: SidebarRow) => {
    const at = list.findIndex((candidate) => candidate.key === row.key);
    return list[at + 1] ?? list[at - 1] ?? null;
  };
  const commitDrop = (moving: SidebarRow, target: DropTarget) => {
    const current = latest.current;
    const others = current.arranged.shown[moving.group].filter((candidate) => candidate.key !== moving.key);
    const at = others.findIndex((candidate) => candidate.key === target.key);
    if (at < 0) return;
    const before = target.after ? (others[at + 1]?.key ?? null) : target.key;
    const next = dropRow(current.preference, current.rows, moving.key, before);
    if (next === current.preference) return;
    current.save(next);
    setSaid(current.intl.formatMessage(MESSAGES.dropped, placeOf(next, moving, current.rows)));
  };
  const finish = () => {
    setOn(false);
    setSaid("");
    focusNext.current = { key: null, action: "views" };
  };

  return {
    root,
    on: on && available,
    said,
    dragging,
    dropAt,
    start: () => setOn(true),
    finish,
    onKeyDown: (event: KeyboardEvent) => {
      if (!on || event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      finish();
    },
    move: (row: SidebarRow, by: -1 | 1) => {
      const next = moveRow(preference, rows, row.key, by);
      if (next === preference) return;
      save(next);
      if (on && available) focusNext.current = { key: row.key, action: by < 0 ? "up" : "down" };
      setSaid(intl.formatMessage(by < 0 ? MESSAGES.up : MESSAGES.down, placeOf(next, row)));
    },
    hide: (row: SidebarRow) => {
      const next = neighbour(arranged.shown[row.group], row);
      save(hideRow(preference, row.key));
      if (on && available) focusNext.current = next ? { key: next.key, action: "hide" } : { key: null, action: "done" };
      setSaid(intl.formatMessage(MESSAGES.hidden, { name: rowName(row) }));
    },
    show: (row: SidebarRow) => {
      const next = neighbour(arranged.hidden, row);
      save(showRow(preference, row.key));
      if (on && available) focusNext.current = next ? { key: next.key, action: "show" } : { key: null, action: "done" };
      setSaid(intl.formatMessage(MESSAGES.shown, { name: rowName(row) }));
    },
    mouseDown: (event: ReactMouseEvent) => {
      if (!available || event.button !== 0) return;
      if (event.target instanceof Element && event.target.closest("button, a, input, .app-nav__tool")) return;
      // Keep native HTML5 drag from hijacking pointer-based dragging on draggable CustomizeRow divs.
      event.preventDefault();
    },
    pointerDown: (event: ReactPointerEvent, row: SidebarRow) => {
      if (!available || event.button !== 0) return;
      if (event.target instanceof Element && event.target.closest("button, .app-nav__tool")) return;
      if (arranged.shown[row.group].length <= 1) return;
      pointerCleanupRef.current?.();
      if (justDraggedTimerRef.current !== null) {
        clearTimeout(justDraggedTimerRef.current);
        justDraggedTimerRef.current = null;
      }
      justDraggedRef.current = false;

      const startX = event.clientX;
      const startY = event.clientY;
      const pointerId = event.pointerId;
      let active = false;

      const cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKey, true);
        if (pointerCleanupRef.current === cleanup) pointerCleanupRef.current = null;
      };

      const onMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        if (!active) {
          const distance = Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY);
          if (distance < DRAG_THRESHOLD_PX) return;
          active = true;
          draggingRef.current = row;
          setDragging(row);
          document.body.classList.add("app-dragging");
          window.getSelection()?.removeAllRanges();
        }
        setDropTarget(hitTestDrop(root.current, row, moveEvent.clientY));
      };

      const onUp = (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== pointerId) return;
        cleanup();
        if (!active) return;
        const target = dropAtRef.current;
        markJustDragged();
        endDrag();
        if (target) commitDrop(row, target);
      };

      const onCancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId !== pointerId) return;
        cleanup();
        if (!active) return;
        markJustDragged();
        endDrag();
      };

      const onKey = (keyEvent: globalThis.KeyboardEvent) => {
        if (!active || keyEvent.key !== "Escape") return;
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        cleanup();
        markJustDragged();
        endDrag();
      };

      pointerCleanupRef.current = cleanup;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onKey, true);
    },
    suppressClick: (event: ReactMouseEvent) => {
      if (!justDraggedRef.current) return;
      justDraggedRef.current = false;
      if (justDraggedTimerRef.current !== null) {
        clearTimeout(justDraggedTimerRef.current);
        justDraggedTimerRef.current = null;
      }
      event.preventDefault();
      event.stopPropagation();
    },
    dragStart: (event: DragEvent, row: SidebarRow) => {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("application/x-galley-sidebar-row", row.key);
      event.dataTransfer.setData("text/plain", row.key);
      draggingRef.current = row;
      if (dragFrameRef.current !== null) cancelAnimationFrame(dragFrameRef.current);
      // Defer DOM class mutation past dragstart so Chromium/WebKit don't abort the drag immediately.
      dragFrameRef.current = requestAnimationFrame(() => {
        dragFrameRef.current = null;
        if (draggingRef.current?.key === row.key) setDragging(row);
      });
    },
    /** Only a row of the dragged row's own group takes the drop. */
    dragOver: (event: DragEvent, row: SidebarRow) => {
      const moving = draggingRef.current;
      if (!moving || moving.group !== row.group || moving.key === row.key) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      const box = event.currentTarget.getBoundingClientRect();
      const after = event.clientY > box.top + box.height / 2;
      setDropTarget({ key: row.key, after });
    },
    drop: (event: DragEvent, row: SidebarRow) => {
      event.preventDefault();
      const moving = draggingRef.current;
      const box = event.currentTarget.getBoundingClientRect();
      const after = dropAtRef.current?.key === row.key ? dropAtRef.current.after : box.height > 0 && event.clientY > box.top + box.height / 2;
      endDrag();
      if (!moving || moving.group !== row.group || moving.key === row.key) return;
      commitDrop(moving, { key: row.key, after });
    },
    dragEnd: endDrag,
  };
}

export type Customize = ReturnType<typeof useCustomize>;

/** A row while the sidebar is customized: it drags within its group, and its buttons move and hide it. It goes nowhere. */
export function CustomizeRow({
  row,
  first,
  last,
  customize,
  onContextMenu,
}: {
  row: SidebarRow;
  first: boolean;
  last: boolean;
  customize: Customize;
  onContextMenu?: (event: ReactMouseEvent<HTMLElement>) => void;
}) {
  const intl = useIntl();
  const name = rowName(row);
  const drop = customize.dropAt?.key === row.key ? (customize.dropAt.after ? "after" : "before") : undefined;
  return (
    <div
      className={cx("g-nav__item app-nav__item app-nav__row", customize.dragging?.key === row.key && "app-nav__row--dragging")}
      data-row={row.key}
      data-group={row.group}
      data-drop={drop}
      draggable
      onMouseDown={customize.mouseDown}
      onPointerDown={(event) => customize.pointerDown(event, row)}
      onDragStart={(event) => customize.dragStart(event, row)}
      onDragOver={(event) => customize.dragOver(event, row)}
      onDrop={(event) => customize.drop(event, row)}
      onDragEnd={customize.dragEnd}
      onContextMenu={onContextMenu}
    >
      <Icon name="grip" className="app-nav__grip" />
      <Icon name={rowIcon(row)} />
      <span className="app-nav__text">{name}</span>
      <span className="app-nav__row-tools">
        <IconButton
          className="app-nav__tool"
          icon="arrow-up"
          // i18n: Button on a sidebar row while customizing the sidebar: moves it up in its group. {name} is the row's name.
          label={intl.formatMessage({ id: "mlxaothv", defaultMessage: "Move {name} up" }, { name })}
          tooltipSide="right"
          aria-disabled={first || undefined}
          data-action="up"
          onClick={() => customize.move(row, -1)}
        />
        <IconButton
          className="app-nav__tool"
          icon="arrow-down"
          // i18n: Button on a sidebar row while customizing the sidebar: moves it down in its group. {name} is the row's name.
          label={intl.formatMessage({ id: "qgdjx6ah", defaultMessage: "Move {name} down" }, { name })}
          tooltipSide="right"
          aria-disabled={last || undefined}
          data-action="down"
          onClick={() => customize.move(row, 1)}
        />
        <IconButton
          className="app-nav__tool"
          icon="close"
          label={intl.formatMessage(HIDE_ROW, { name })}
          tooltipSide="right"
          data-action="hide"
          onClick={() => customize.hide(row)}
        />
      </span>
    </div>
  );
}

/** The rows the person hid, while the sidebar is customized: each can be shown again. */
export function HiddenTray({
  rows,
  customize,
  onContextMenu,
}: {
  rows: readonly SidebarRow[];
  customize: Customize;
  onContextMenu?: (event: ReactMouseEvent<HTMLElement>, row: SidebarRow) => void;
}) {
  const intl = useIntl();
  const heading = useId();
  if (rows.length === 0) return null;
  return (
    <div className="app-nav__hidden" role="group" aria-labelledby={heading}>
      <span id={heading} className="g-eyebrow g-nav__label app-nav__label">
        {/* i18n: Heading over the rows hidden from the sidebar, while customizing it. */ intl.formatMessage({ id: "kj971o5x", defaultMessage: "Hidden" })}
      </span>
      <p className="app-nav__note">
        {/* i18n: Under the Hidden heading while customizing the sidebar: hiding a row only takes it out of the sidebar. Search is the sidebar's search button (⌘K). */ intl.formatMessage({ id: "bpeg3zlu", defaultMessage: "Hidden rows are still in Search." })}
      </p>
      {rows.map((row) => {
        const name = rowName(row);
        return (
          <div
            key={row.key}
            className="g-nav__item app-nav__item app-nav__row"
            data-row={row.key}
            onContextMenu={onContextMenu ? (event) => onContextMenu(event, row) : undefined}
          >
            <Icon name={rowIcon(row)} />
            <span className="app-nav__text">{name}</span>
            <span className="app-nav__row-tools">
              <IconButton
                className="app-nav__tool"
                icon="plus"
                label={intl.formatMessage(SHOW_ROW, { name })}
                tooltipSide="right"
                data-action="show"
                onClick={() => customize.show(row)}
              />
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Ends customizing, in the foot where the Sidebar view menu was. */
export function DoneButton({ customize }: { customize: Customize }) {
  const intl = useIntl();
  return (
    <Button variant="primary" size="sm" className="app-sidebar__done" data-action="done" onClick={customize.finish}>
      {/* i18n: Button in the sidebar's foot while customizing the sidebar: ends it. Keep it short. */ intl.formatMessage({ id: "qn12dpuw", defaultMessage: "Done" })}
    </Button>
  );
}

export type SidebarContextTarget =
  | { kind: "row"; row: SidebarRow; first: boolean; last: boolean }
  | { kind: "hidden"; row: SidebarRow }
  | { kind: "sidebar" };

export interface SidebarContextState {
  x: number;
  y: number;
  target: SidebarContextTarget;
  returnFocus: HTMLElement | null;
}

/** Right-click context menu for sidebar rows, hidden rows, and the sidebar background. */
export function SidebarContextMenu({
  state,
  onClose,
  preference,
  save,
  customize,
  canCustomize,
  onSaveView,
}: {
  state: SidebarContextState | null;
  onClose: () => void;
  preference: SidebarPreference;
  save: Save;
  customize: Customize;
  canCustomize: boolean;
  onSaveView: () => void;
}) {
  const intl = useIntl();
  const surface = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    if (!state) {
      setPos(null);
      return;
    }
    const box = surface.current?.getBoundingClientRect();
    const width = box?.width ?? 0;
    const height = box?.height ?? 0;
    const left = Math.min(Math.max(MENU_MARGIN_PX, state.x), Math.max(MENU_MARGIN_PX, window.innerWidth - width - MENU_MARGIN_PX));
    const top = Math.min(Math.max(MENU_MARGIN_PX, state.y), Math.max(MENU_MARGIN_PX, window.innerHeight - height - MENU_MARGIN_PX));
    setPos({ top, left });
  }, [state]);

  const placed = pos !== null;
  useEffect(() => {
    if (!state || !placed) return;
    const first = list.current?.querySelector<HTMLButtonElement>("[role=menuitem]:not([disabled]), [role=menuitemradio]:not([disabled])");
    (first ?? surface.current)?.focus();
  }, [state, placed]);

  useEffect(() => {
    if (!state) return;
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && surface.current?.contains(event.target)) return;
      onCloseRef.current();
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
      if (state.returnFocus?.isConnected) state.returnFocus.focus();
    };
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && surface.current?.contains(event.target)) return;
      onCloseRef.current();
    };
    const onDismiss = () => onCloseRef.current();
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", onDismiss);
    window.addEventListener("resize", onDismiss);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", onDismiss);
      window.removeEventListener("resize", onDismiss);
    };
  }, [state]);

  if (!state) return null;

  const viewLabel = intl.formatMessage(SIDEBAR_VIEW);
  const customizeItem: MenuItem[] = canCustomize
    ? [
        customize.on
          ? { id: "done", label: intl.formatMessage(DONE_CUSTOMIZING), onSelect: customize.finish }
          : { id: "customize", label: intl.formatMessage(CUSTOMIZE_SIDEBAR), onSelect: customize.start },
      ]
    : [];
  const viewSection: MenuItem[] = [
    { kind: "heading", id: "views-heading", label: viewLabel },
    ...viewChoiceItems(preference, save, intl),
    { id: "save-view", label: intl.formatMessage(SAVE_THIS_VIEW), onSelect: onSaveView },
  ];

  let items: MenuItem[];
  let menuLabel: string;
  switch (state.target.kind) {
    case "row": {
      const { row, first, last } = state.target;
      const name = rowName(row);
      menuLabel = name;
      items = [
        { id: "move-up", label: intl.formatMessage(MOVE_UP), icon: "arrow-up", disabled: first, onSelect: () => customize.move(row, -1) },
        { id: "move-down", label: intl.formatMessage(MOVE_DOWN), icon: "arrow-down", disabled: last, onSelect: () => customize.move(row, 1) },
        { id: "hide", label: intl.formatMessage(HIDE_ROW, { name }), icon: "close", onSelect: () => customize.hide(row) },
        ...(customizeItem.length > 0 ? [{ kind: "separator" as const, id: "sep-row" }, ...customizeItem] : []),
        { kind: "separator", id: "sep-views" },
        ...viewSection,
      ];
      break;
    }
    case "hidden": {
      const { row } = state.target;
      const name = rowName(row);
      menuLabel = name;
      items = [
        { id: "show", label: intl.formatMessage(SHOW_ROW, { name }), icon: "plus", onSelect: () => customize.show(row) },
        { kind: "separator", id: "sep-hidden" },
        { id: "done", label: intl.formatMessage(DONE_CUSTOMIZING), onSelect: customize.finish },
      ];
      break;
    }
    case "sidebar": {
      menuLabel = viewLabel;
      items = [
        ...customizeItem,
        ...(customizeItem.length > 0 ? [{ kind: "separator" as const, id: "sep-views" }] : []),
        ...viewSection,
      ];
      break;
    }
    default: {
      const _exhaustive: never = state.target;
      return _exhaustive;
    }
  }

  const focusables = () => [...(list.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not([disabled]), [role=menuitemradio]:not([disabled])") ?? [])];
  const moveFocus = (delta: number | "first" | "last") => {
    const all = focusables();
    if (all.length === 0) return;
    const index = all.findIndex((el) => el === document.activeElement);
    const next = delta === "first" ? 0 : delta === "last" ? all.length - 1 : (index + delta + all.length) % all.length;
    all[next]?.focus();
  };
  const onListKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown") moveFocus(1);
    else if (event.key === "ArrowUp") moveFocus(-1);
    else if (event.key === "Home") moveFocus("first");
    else if (event.key === "End") moveFocus("last");
    else if (event.key === "Tab") onClose();
    else if (event.key.length === 1 && /\S/.test(event.key)) {
      const match = focusables().find((el) => el.textContent?.trim().toLowerCase().startsWith(event.key.toLowerCase()));
      match?.focus();
    } else return;
    if (event.key !== "Tab") event.preventDefault();
  };
  const select = (item: Extract<MenuItem, { onSelect: () => void }>) => {
    onClose();
    item.onSelect();
  };

  return createPortal(
    <div
      ref={surface}
      tabIndex={-1}
      className="app-popover g-menu app-menu"
      style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: "hidden" }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div ref={list} role="menu" aria-label={menuLabel} onKeyDown={onListKey}>
        {items.map((item) => {
          if (item.kind === "separator") return <div key={item.id} role="separator" className="app-menu__separator" />;
          if (item.kind === "heading")
            return (
              <div key={item.id} className="g-eyebrow app-menu__heading" role="presentation">
                {item.label}
              </div>
            );
          return (
            <button
              key={item.id}
              type="button"
              role={item.checked === undefined ? "menuitem" : "menuitemradio"}
              aria-checked={item.checked}
              tabIndex={-1}
              disabled={item.disabled}
              aria-current={item.current || undefined}
              className={cx("g-menu__item", item.tone === "danger" && "app-menu__item--danger", (item.current || item.checked) && "app-menu__item--current")}
              onClick={() => select(item)}
            >
              {item.icon ? <Icon name={item.icon} /> : null}
              <span className="app-menu__label">{item.label}</span>
              {item.current || item.checked ? <Icon name="check" className="app-menu__check" /> : null}
            </button>
          );
        })}
      </div>
    </div>,
    document.body,
  );
}
