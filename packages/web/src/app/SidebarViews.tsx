/**
 * The site sidebar's views and customizing, as the sidebar shows them: the
 * "Sidebar view" menu in its foot, and the controls its rows get while the
 * person arranges them. The decisions are views.ts's.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { useIntl } from "react-intl";
import { SIDEBAR_LIMITS, UNSAFE_NAME, sidebarViewName, type SidebarPreference, type SidebarShowing } from "@galley/core/install/accounts";
import { collectionIcon } from "@/lib/collections";
import { message } from "@/lib/intl";
import { Button, Dialog, Field, Icon, IconButton, Input, Menu, Tooltip, buttonClass, cx, type IconName, type MenuItem } from "@/ui";
import { BUILT_IN_VIEWS, arrange, chooseView, deleteView, dropRow, hasCustom, hideRow, layoutOf, moveRow, saveView, showRow, showingNow, type SidebarRow } from "./views";

// i18n: Name of the menu in the sidebar's foot that chooses how the site's sidebar is arranged (its button's label and the menu's heading). Not the site's layouts.
const SIDEBAR_VIEW = message({ id: "nwuqn9sx", defaultMessage: "Sidebar view" });

export function rowName(row: SidebarRow): string {
  return row.screen ? row.screen.label : row.collection.label;
}

function rowIcon(row: SidebarRow): IconName {
  return row.screen ? row.screen.icon : collectionIcon(row.collection);
}

type Save = (next: SidebarPreference) => void;

/** The foot's menu: the views to choose from (the one showing checked), and customizing, saving and deleting them. */
export function ViewMenu({ preference, save, onCustomize }: { preference: SidebarPreference; save: Save; onCustomize: (() => void) | null }) {
  const intl = useIntl();
  const [saving, setSaving] = useState(false);
  const showing = showingNow(preference);
  const label = intl.formatMessage(SIDEBAR_VIEW);
  const choose = (next: SidebarShowing) => () => save(chooseView(preference, next));
  const items: MenuItem[] = [
    { kind: "heading", id: "heading", label },
    ...BUILT_IN_VIEWS.map((view) => ({ id: `view-${view.id}`, label: intl.formatMessage(view.name), checked: showing.kind === "built-in" && showing.id === view.id, onSelect: choose({ kind: "built-in", id: view.id }) })),
    ...preference.saved.map((view) => ({ id: `saved-${view.name}`, label: view.name, checked: showing.kind === "saved" && showing.name === view.name, onSelect: choose({ kind: "saved", name: view.name }) })),
    ...(hasCustom(preference)
      ? [
          {
            id: "custom",
            // i18n: Sidebar view menu: the person's own arrangement of the sidebar, made with Customize sidebar.
            label: intl.formatMessage({ id: "b10s2gre", defaultMessage: "Custom" }),
            checked: showing.kind === "custom",
            onSelect: choose({ kind: "custom" }),
          },
        ]
      : []),
    { kind: "separator", id: "separator" },
    ...(onCustomize
      ? [
          {
            id: "customize",
            // i18n: Sidebar view menu: starts moving and hiding the sidebar's rows, in the sidebar itself.
            label: intl.formatMessage({ id: "nqbok3rz", defaultMessage: "Customize sidebar" }),
            onSelect: onCustomize,
          },
        ]
      : []),
    {
      id: "save",
      // i18n: Sidebar view menu: opens a dialog that keeps the sidebar as it is now under a name. The ellipsis says a dialog follows.
      label: intl.formatMessage({ id: "lfqweafd", defaultMessage: "Save this view…" }),
      onSelect: () => setSaving(true),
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
              className={buttonClass("quiet", "sm", "g-btn--icon")}
              aria-label={label}
              aria-haspopup={props["aria-haspopup"]}
              aria-expanded={props["aria-expanded"]}
              aria-controls={props["aria-controls"]}
              onClick={props.onClick}
              onKeyDown={props.onKeyDown}
              data-action="views"
            >
              <Icon name="rows" />
            </button>
          </Tooltip>
        )}
      />
      <SaveViewDialog open={saving} onClose={() => setSaving(false)} preference={preference} save={save} />
    </>
  );
}

function SaveViewDialog({ open, onClose, preference, save }: { open: boolean; onClose: () => void; preference: SidebarPreference; save: Save }) {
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

/**
 * Customizing the site sidebar in place: the edits, what a screen reader is
 * told after each, and where focus goes (a moved row keeps it on the button
 * pressed; a hidden or shown one hands it to its neighbour). `available` is
 * false while the sidebar shows only icons, which ends it.
 */
export function useCustomize(rows: readonly SidebarRow[], preference: SidebarPreference, save: Save, available: boolean) {
  const intl = useIntl();
  const root = useRef<HTMLElement>(null);
  const [on, setOn] = useState(false);
  const [said, setSaid] = useState("");
  const [dragging, setDragging] = useState<SidebarRow | null>(null);
  const [dropAt, setDropAt] = useState<{ key: string; after: boolean } | null>(null);
  const focusNext = useRef<{ key: string | null; action: Action } | null>(null);
  const arranged = arrange(rows, layoutOf(preference));

  useEffect(() => {
    if (!available) setOn(false);
  }, [available]);

  useLayoutEffect(() => {
    const want = focusNext.current;
    if (!want) return;
    focusNext.current = null;
    const controls = [...(root.current?.querySelectorAll<HTMLElement>("[data-action]") ?? [])];
    controls.find((control) => control.dataset.action === want.action && (want.key === null || control.closest<HTMLElement>("[data-row]")?.dataset.row === want.key))?.focus();
  });

  const placeOf = (next: SidebarPreference, row: SidebarRow) => {
    const group = arrange(rows, layoutOf(next)).shown[row.group];
    return { name: rowName(row), position: group.findIndex((candidate) => candidate.key === row.key) + 1, count: group.length };
  };
  const neighbour = (list: readonly SidebarRow[], row: SidebarRow) => {
    const at = list.findIndex((candidate) => candidate.key === row.key);
    return list[at + 1] ?? list[at - 1] ?? null;
  };
  const endDrag = () => {
    setDragging(null);
    setDropAt(null);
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
      focusNext.current = { key: row.key, action: by < 0 ? "up" : "down" };
      setSaid(intl.formatMessage(by < 0 ? MESSAGES.up : MESSAGES.down, placeOf(next, row)));
    },
    hide: (row: SidebarRow) => {
      const next = neighbour(arranged.shown[row.group], row);
      save(hideRow(preference, row.key));
      focusNext.current = next ? { key: next.key, action: "hide" } : { key: null, action: "done" };
      setSaid(intl.formatMessage(MESSAGES.hidden, { name: rowName(row) }));
    },
    show: (row: SidebarRow) => {
      const next = neighbour(arranged.hidden, row);
      save(showRow(preference, row.key));
      focusNext.current = next ? { key: next.key, action: "show" } : { key: null, action: "done" };
      setSaid(intl.formatMessage(MESSAGES.shown, { name: rowName(row) }));
    },
    dragStart: (event: DragEvent, row: SidebarRow) => {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("application/x-galley-sidebar-row", row.key);
      setDragging(row);
    },
    /** Only a row of the dragged row's own group takes the drop. */
    dragOver: (event: DragEvent, row: SidebarRow) => {
      if (!dragging || dragging.group !== row.group || dragging.key === row.key) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      const box = event.currentTarget.getBoundingClientRect();
      const after = event.clientY > box.top + box.height / 2;
      if (dropAt?.key !== row.key || dropAt.after !== after) setDropAt({ key: row.key, after });
    },
    drop: (event: DragEvent, row: SidebarRow) => {
      event.preventDefault();
      const moving = dragging;
      const after = dropAt?.key === row.key && dropAt.after;
      endDrag();
      if (!moving || moving.group !== row.group) return;
      const others = arranged.shown[row.group].filter((candidate) => candidate.key !== moving.key);
      const at = others.findIndex((candidate) => candidate.key === row.key);
      const next = dropRow(preference, rows, moving.key, after ? (others[at + 1]?.key ?? null) : row.key);
      if (next === preference) return;
      save(next);
      setSaid(intl.formatMessage(MESSAGES.dropped, placeOf(next, moving)));
    },
    dragEnd: endDrag,
  };
}

export type Customize = ReturnType<typeof useCustomize>;

/** A row while the sidebar is customized: it drags within its group, and its buttons move and hide it. It goes nowhere. */
export function CustomizeRow({ row, first, last, customize }: { row: SidebarRow; first: boolean; last: boolean; customize: Customize }) {
  const intl = useIntl();
  const name = rowName(row);
  const drop = customize.dropAt?.key === row.key ? (customize.dropAt.after ? "after" : "before") : undefined;
  return (
    <div
      className={cx("g-nav__item app-nav__item app-nav__row", customize.dragging?.key === row.key && "app-nav__row--dragging")}
      data-row={row.key}
      data-drop={drop}
      draggable
      onDragStart={(event) => customize.dragStart(event, row)}
      onDragOver={(event) => customize.dragOver(event, row)}
      onDrop={(event) => customize.drop(event, row)}
      onDragEnd={customize.dragEnd}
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
          // i18n: Button on a sidebar row while customizing the sidebar: hides it from the sidebar (it goes to the Hidden list). {name} is the row's name.
          label={intl.formatMessage({ id: "t0rb3jz1", defaultMessage: "Hide {name}" }, { name })}
          tooltipSide="right"
          data-action="hide"
          onClick={() => customize.hide(row)}
        />
      </span>
    </div>
  );
}

/** The rows the person hid, while the sidebar is customized: each can be shown again. */
export function HiddenTray({ rows, customize }: { rows: readonly SidebarRow[]; customize: Customize }) {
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
          <div key={row.key} className="g-nav__item app-nav__item app-nav__row" data-row={row.key}>
            <Icon name={rowIcon(row)} />
            <span className="app-nav__text">{name}</span>
            <span className="app-nav__row-tools">
              <IconButton
                className="app-nav__tool"
                icon="plus"
                // i18n: Button on a hidden row while customizing the sidebar: puts it back in the sidebar. {name} is the row's name.
                label={intl.formatMessage({ id: "j76uabn0", defaultMessage: "Show {name}" }, { name })}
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
