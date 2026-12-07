/**
 * Sidebar Workspace Mode switcher popover + inline drag-and-drop customize mode.
 *
 * Designed to fit seamlessly inside Galley's left sidebar using only brand
 * design tokens (--surface-*, --ink-*, --border-*, --accent-*, --space-*).
 */
import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { useIntl } from "react-intl";
import {
  isPresetCompatibleWithPolicy,
  SIDEBAR_ITEM_META,
  SIDEBAR_PRESET_LIST,
  type SidebarItemId,
} from "@galley/core/install/accounts";
import type { Collection } from "@galley/core/types";
import { collectionIcon } from "@/lib/collections";
import { useAccount } from "@/lib/may";
import {
  activeModeLabel,
  useEffectiveSidebar,
  useSidebarActions,
  useSidebarPolicy,
  useSidebarPreference,
  useSidebarStore,
} from "@/lib/stores/sidebar";
import { useUi } from "@/lib/stores/ui";
import { Badge, Button, Icon, IconButton, Input, Popover, Tooltip, cx, type IconName } from "@/ui";

const ITEM_DRAG_MIME = "application/x-galley-sidebar-item";
const COLLECTION_DRAG_MIME = "application/x-galley-sidebar-collection";

export interface SidebarModeControlProps {
  /** Whether the sidebar is collapsed (shows icon-only trigger with tooltip). */
  collapsed?: boolean;
}

/**
 * Compact mode indicator + switcher popover at the foot of the site sidebar.
 * Lets users switch prebuilt workspace modes, save/delete custom modes, enter
 * inline drag-and-drop customize mode, or reset to default.
 */
export function SidebarModeControl({ collapsed }: SidebarModeControlProps) {
  const intl = useIntl();
  const [open, setOpen] = useState(false);
  const [savingMode, setSavingMode] = useState(false);
  const [modeName, setModeName] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);

  const account = useAccount();
  const policy = useSidebarPolicy();
  const preference = useSidebarPreference();
  const effective = useEffectiveSidebar();
  const customizing = useSidebarStore((s) => s.customizing);
  const setCustomizing = useSidebarStore((s) => s.setCustomizing);
  const actions = useSidebarActions();

  const label = activeModeLabel(effective, preference, account?.customRoleName);
  const compatiblePresets = SIDEBAR_PRESET_LIST.filter((preset) => isPresetCompatibleWithPolicy(preset.id, policy));
  const savedModes = preference?.savedModes ?? [];

  const close = () => {
    setOpen(false);
    setSavingMode(false);
    setModeName("");
    setSaveError(null);
  };

  const handleSaveMode = (event: FormEvent) => {
    event.preventDefault();
    const res = actions.saveCustomMode(modeName);
    if (!res.ok) {
      setSaveError(res.error);
      return;
    }
    setSavingMode(false);
    setModeName("");
    setSaveError(null);
  };

  // i18n: Trigger button and tooltip label for the sidebar workspace mode switcher. {label} is the active mode's name.
  const modeAriaLabel = intl.formatMessage({ id: "stjh6k9a", defaultMessage: "Workspace mode: {label}" }, { label });
  // i18n: Fallback role badge label when a sidebar policy has no named custom role.
  const customRoleFallback = intl.formatMessage({ id: "m1ubrw4l", defaultMessage: "Custom" });
  // i18n: Section heading and radio group label for built-in sidebar workspace modes.
  const workspaceModeHeading = intl.formatMessage({ id: "hhvymud8", defaultMessage: "Workspace mode" });

  const triggerBtn = (
    <button
      ref={anchor}
      type="button"
      className={cx("app-sidebar-mode__trigger", open && "app-sidebar-mode__trigger--open", customizing && "app-sidebar-mode__trigger--active")}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={modeAriaLabel}
      onClick={() => setOpen((v) => !v)}
    >
      <Icon name="rows" />
      <span className="app-nav__text app-sidebar-mode__name">
        {customizing
          ? /* i18n: Short sidebar button label while the user is actively customizing sidebar items. */ intl.formatMessage({ id: "qzgns365", defaultMessage: "Customizing" })
          : label}
      </span>
      <Icon name="chevron-up-down" size={12} className="app-nav__text app-sidebar-mode__chevron" />
    </button>
  );

  return (
    <>
      {collapsed ? (
        <Tooltip side="right" content={modeAriaLabel}>
          {triggerBtn}
        </Tooltip>
      ) : (
        triggerBtn
      )}
      <Popover
        open={open}
        onClose={close}
        anchor={anchor}
        placement="top-start"
        role="dialog"
        // i18n: Accessible dialog name for the sidebar workspace mode and layout popover.
        aria-label={intl.formatMessage({ id: "c5phuce9", defaultMessage: "Workspace mode and sidebar layout" })}
        className="g-menu app-sidebar-mode__popover"
      >
        <div className="app-sidebar-mode__panel">
          {account?.customRoleName || policy ? (
            <div className="app-sidebar-mode__role-banner">
              <Badge mark={null}>
                {intl.formatMessage(
                  // i18n: Badge showing the signed-in user's assigned custom role inside the sidebar mode popover. {role} is the role's name.
                  { id: "k4rzrn85", defaultMessage: "Role: {role}" },
                  { role: account?.customRoleName ?? customRoleFallback },
                )}
              </Badge>
              {!effective.canCustomize ? (
                <span className="app-sidebar-mode__role-note">
                  {intl.formatMessage(
                    // i18n: Short note in the sidebar popover when the user's role locks sidebar customization.
                    { id: "wpdp2ghs", defaultMessage: "Layout managed by your role" },
                  )}
                </span>
              ) : null}
            </div>
          ) : null}

          {effective.canCustomize ? (
            <>
              {compatiblePresets.length > 0 ? (
                <div className="app-sidebar-mode__section">
                  <div className="g-eyebrow app-sidebar-mode__heading">{workspaceModeHeading}</div>
                  <div className="app-sidebar-mode__list" role="radiogroup" aria-label={workspaceModeHeading}>
                    {compatiblePresets.map((preset) => {
                      const active = effective.mode === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={cx("g-menu__item app-sidebar-mode__option", active && "app-sidebar-mode__option--current")}
                          onClick={() => {
                            actions.applyPreset(preset.id);
                            close();
                          }}
                        >
                          <span className="app-sidebar-mode__option-text">
                            <span className="app-sidebar-mode__option-title">{preset.name}</span>
                            <span className="app-sidebar-mode__option-desc">{preset.description}</span>
                          </span>
                          {active ? <Icon name="check" className="app-menu__check" /> : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="app-menu__separator" role="separator" />

              <div className="app-sidebar-mode__section">
                <div className="g-eyebrow app-sidebar-mode__heading">
                  {intl.formatMessage(
                    // i18n: Section heading for the user's saved custom sidebar modes.
                    { id: "l7yrel6s", defaultMessage: "Saved modes" },
                  )}
                </div>
                {savedModes.length > 0 ? (
                  <div className="app-sidebar-mode__saved-list">
                    {savedModes.map((saved) => {
                      const active = effective.mode === saved.id;
                      return (
                        <div key={saved.id} className="app-sidebar-mode__saved-row">
                          <button
                            type="button"
                            className={cx("g-menu__item app-sidebar-mode__saved-btn", active && "app-sidebar-mode__option--current")}
                            aria-current={active || undefined}
                            onClick={() => {
                              actions.applySavedMode(saved.id);
                              close();
                            }}
                          >
                            <span className="app-menu__label">{saved.name}</span>
                            {active ? <Icon name="check" className="app-menu__check" /> : null}
                          </button>
                          <IconButton
                            icon="trash"
                            size="sm"
                            variant="quiet"
                            // i18n: Accessible button label to delete a saved sidebar mode. {name} is the mode's name.
                            label={intl.formatMessage({ id: "xyj73aap", defaultMessage: "Delete mode {name}" }, { name: saved.name })}
                            onClick={() => actions.deleteCustomMode(saved.id)}
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {savingMode ? (
                  <form className="app-sidebar-mode__save-form" onSubmit={handleSaveMode} noValidate>
                    <Input
                      size="sm"
                      value={modeName}
                      onChange={(event) => {
                        setModeName(event.target.value);
                        setSaveError(null);
                      }}
                      // i18n: Placeholder inside the input for naming a new saved sidebar mode.
                      placeholder={intl.formatMessage({ id: "ched0c0k", defaultMessage: "Mode name…" })}
                      // i18n: Accessible label for the input for naming a new saved sidebar mode.
                      aria-label={intl.formatMessage({ id: "v37hozp3", defaultMessage: "Custom mode name" })}
                      maxLength={48}
                      data-autofocus
                    />
                    <div className="app-sidebar-mode__save-actions">
                      <Button type="submit" size="sm" variant="primary">
                        {intl.formatMessage(
                          // i18n: Button to save the newly named custom sidebar mode.
                          { id: "wizp88sl", defaultMessage: "Save" },
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="quiet"
                        onClick={() => {
                          setSavingMode(false);
                          setModeName("");
                          setSaveError(null);
                        }}
                      >
                        {intl.formatMessage(
                          // i18n: Button to cancel creating a saved sidebar mode.
                          { id: "vrsygd37", defaultMessage: "Cancel" },
                        )}
                      </Button>
                    </div>
                    {saveError ? <p className="app-sidebar-mode__error">{saveError}</p> : null}
                  </form>
                ) : (
                  <button
                    type="button"
                    className="g-menu__item app-sidebar-mode__action"
                    onClick={() => {
                      setSavingMode(true);
                      setSaveError(null);
                    }}
                  >
                    <Icon name="plus" />
                    <span className="app-menu__label">
                      {intl.formatMessage(
                        // i18n: Menu button to save the current sidebar arrangement as a named reusable mode.
                        { id: "bzrfbatt", defaultMessage: "Save current layout as mode…" },
                      )}
                    </span>
                  </button>
                )}
              </div>

              <div className="app-menu__separator" role="separator" />

              <div className="app-sidebar-mode__footer">
                <button
                  type="button"
                  className="g-menu__item app-sidebar-mode__action"
                  onClick={() => {
                    const next = !customizing;
                    if (next && useUi.getState().sidebarCollapsed) useUi.getState().toggleSidebar();
                    setCustomizing(next);
                    close();
                  }}
                >
                  <Icon name="grip" />
                  <span className="app-menu__label">
                    {customizing
                      ? /* i18n: Menu button to exit inline sidebar customization mode. */ intl.formatMessage({ id: "qvimqvin", defaultMessage: "Finish customizing" })
                      : /* i18n: Menu button to enter inline sidebar drag-and-drop customization mode. */ intl.formatMessage({ id: "mh21rz4q", defaultMessage: "Customize sidebar" })}
                  </span>
                </button>
                <button
                  type="button"
                  className="g-menu__item app-sidebar-mode__action"
                  onClick={() => {
                    actions.resetToDefault();
                    close();
                  }}
                >
                  <Icon name="undo" />
                  <span className="app-menu__label">
                    {intl.formatMessage(
                      // i18n: Menu button resetting the sidebar order and visibility back to its default.
                      { id: "i0x8h9li", defaultMessage: "Reset to default" },
                    )}
                  </span>
                </button>
              </div>
            </>
          ) : (
            <p className="app-sidebar-mode__locked">
              {intl.formatMessage(
                // i18n: Message inside the sidebar popover when the user's custom role forbids rearranging or hiding sidebar sections.
                {
                  id: "ayo83gx4",
                  defaultMessage: "Your role fixes which sections appear in this sidebar. Ask an owner to change your role if you need other tools.",
                },
              )}
            </p>
          )}
        </div>
      </Popover>
    </>
  );
}

export interface SidebarCustomizeListProps {
  /** Visible sidebar item IDs (already filtered by policy & route permissions). */
  visibleItems: SidebarItemId[];
  /** Hidden-but-permitted sidebar item IDs (already filtered by policy & route permissions). */
  hiddenItems: SidebarItemId[];
  /** Visible site collections (ordered, excluding hidden & disallowed). */
  visibleCollections: Collection[];
  /** Hidden-but-permitted site collections. */
  hiddenCollections: Collection[];
  /** All permitted collection IDs in site default order. */
  allCollectionIds: string[];
  /** Exit inline customize mode. */
  onDone: () => void;
}

/**
 * Inline drag-and-drop customization view rendered directly inside the left
 * sidebar nav. Supports both HTML5 drag-and-drop and keyboard Move up/down
 * + Hide/Show controls for top-level sidebar items AND collections.
 */
export function SidebarCustomizeList({
  visibleItems,
  hiddenItems,
  visibleCollections,
  hiddenCollections,
  allCollectionIds,
  onDone,
}: SidebarCustomizeListProps) {
  const intl = useIntl();
  const actions = useSidebarActions();
  const [draggingItem, setDraggingItem] = useState<SidebarItemId | null>(null);
  const [overItem, setOverItem] = useState<SidebarItemId | null>(null);
  const [draggingCollection, setDraggingCollection] = useState<string | null>(null);
  const [overCollection, setOverCollection] = useState<string | null>(null);

  const visibleCollectionIds = visibleCollections.map((c) => c.id);

  const onItemDragStart = (id: SidebarItemId, event: DragEvent<HTMLDivElement>) => {
    setDraggingItem(id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(ITEM_DRAG_MIME, id);
    event.dataTransfer.setData("text/plain", id);
  };

  const onItemDragOver = (id: SidebarItemId, event: DragEvent<HTMLDivElement>) => {
    if (!draggingItem) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (overItem !== id) setOverItem(id);
  };

  const onItemDrop = (targetId: SidebarItemId, event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const sourceId = (draggingItem ?? event.dataTransfer.getData(ITEM_DRAG_MIME)) as SidebarItemId;
    if (sourceId && sourceId !== targetId) actions.reorderItems(sourceId, targetId);
    setDraggingItem(null);
    setOverItem(null);
  };

  const onCollectionDragStart = (id: string, event: DragEvent<HTMLDivElement>) => {
    event.stopPropagation();
    setDraggingCollection(id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(COLLECTION_DRAG_MIME, id);
    event.dataTransfer.setData("text/plain", id);
  };

  const onCollectionDragOver = (id: string, event: DragEvent<HTMLDivElement>) => {
    if (!draggingCollection) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    if (overCollection !== id) setOverCollection(id);
  };

  const onCollectionDrop = (targetId: string, event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const sourceId = draggingCollection ?? event.dataTransfer.getData(COLLECTION_DRAG_MIME);
    if (sourceId && sourceId !== targetId) actions.reorderCollections(allCollectionIds, sourceId, targetId);
    setDraggingCollection(null);
    setOverCollection(null);
  };

  return (
    <div
      className="app-sidebar-customize"
      role="region"
      // i18n: Accessible region label for the inline sidebar customization editor.
      aria-label={intl.formatMessage({ id: "ti4npadj", defaultMessage: "Customize sidebar" })}
    >
      <div className="app-sidebar-customize__banner">
        <span className="app-sidebar-customize__hint">
          {intl.formatMessage(
            // i18n: Short instruction banner inside the inline sidebar customization editor.
            { id: "sd8acpsj", defaultMessage: "Drag to reorder or hide" },
          )}
        </span>
        <Button size="sm" variant="primary" onClick={onDone}>
          {intl.formatMessage(
            // i18n: Button finishing inline sidebar customization.
            { id: "p6zqt9ez", defaultMessage: "Done" },
          )}
        </Button>
      </div>

      <div
        className="app-sidebar-customize__list"
        role="list"
        // i18n: Accessible list label for visible sidebar items during customization.
        aria-label={intl.formatMessage({ id: "odgnx37i", defaultMessage: "Visible sidebar items" })}
      >
        {visibleItems.map((id, index) => {
          const meta = SIDEBAR_ITEM_META[id];
          const isHome = id === "home";
          const canHide = !isHome && visibleItems.length > 1;
          const isDragging = draggingItem === id;
          const isOver = overItem === id && draggingItem !== null && draggingItem !== id;

          return (
            <div key={id} role="listitem" className="app-sidebar-customize__group">
              <div
                draggable
                onDragStart={(event) => onItemDragStart(id, event)}
                onDragOver={(event) => onItemDragOver(id, event)}
                onDrop={(event) => onItemDrop(id, event)}
                onDragEnd={() => {
                  setDraggingItem(null);
                  setOverItem(null);
                }}
                className={cx(
                  "app-sidebar-customize__row",
                  isDragging && "app-sidebar-customize__row--dragging",
                  isOver && "app-sidebar-customize__row--over",
                )}
              >
                <span className="app-sidebar-customize__grip" aria-hidden="true">
                  <Icon name="grip" size={14} />
                </span>
                <Icon name={meta.icon as IconName} size={14} />
                <span className="app-sidebar-customize__label">{meta.label}</span>
                <span className="app-sidebar-customize__controls">
                  <IconButton
                    icon="arrow-up"
                    size="sm"
                    variant="quiet"
                    // i18n: Accessible button label to move a sidebar item up one position. {label} is the item's name.
                    label={intl.formatMessage({ id: "bsve723l", defaultMessage: "Move {label} up" }, { label: meta.label })}
                    disabled={index === 0}
                    onClick={() => actions.moveItemBy(id, -1)}
                  />
                  <IconButton
                    icon="arrow-down"
                    size="sm"
                    variant="quiet"
                    // i18n: Accessible button label to move a sidebar item down one position. {label} is the item's name.
                    label={intl.formatMessage({ id: "vmsqpzco", defaultMessage: "Move {label} down" }, { label: meta.label })}
                    disabled={index === visibleItems.length - 1}
                    onClick={() => actions.moveItemBy(id, 1)}
                  />
                  <IconButton
                    icon="eye-off"
                    size="sm"
                    variant="quiet"
                    label={
                      isHome
                        ? /* i18n: Tooltip on the disabled hide button for Site home in sidebar customization. */ intl.formatMessage({ id: "lfv3hzod", defaultMessage: "Site home stays visible" })
                        : /* i18n: Accessible button label to hide a sidebar item. {label} is the item's name. */ intl.formatMessage({ id: "i7z1orlj", defaultMessage: "Hide {label}" }, { label: meta.label })
                    }
                    disabled={!canHide}
                    onClick={() => actions.hideItem(id)}
                  />
                </span>
              </div>

              {id === "content" && visibleCollections.length > 0 ? (
                <div
                  className="app-sidebar-customize__collections"
                  role="list"
                  // i18n: Accessible list label for visible site collections inside sidebar customization.
                  aria-label={intl.formatMessage({ id: "qvpu1jrm", defaultMessage: "Visible collections" })}
                >
                  {visibleCollections.map((collection, cIndex) => {
                    const cDragging = draggingCollection === collection.id;
                    const cOver = overCollection === collection.id && draggingCollection !== null && draggingCollection !== collection.id;
                    return (
                      <div
                        key={collection.id}
                        role="listitem"
                        draggable
                        onDragStart={(event) => onCollectionDragStart(collection.id, event)}
                        onDragOver={(event) => onCollectionDragOver(collection.id, event)}
                        onDrop={(event) => onCollectionDrop(collection.id, event)}
                        onDragEnd={() => {
                          setDraggingCollection(null);
                          setOverCollection(null);
                        }}
                        className={cx(
                          "app-sidebar-customize__row app-sidebar-customize__row--collection",
                          cDragging && "app-sidebar-customize__row--dragging",
                          cOver && "app-sidebar-customize__row--over",
                        )}
                      >
                        <span className="app-sidebar-customize__grip" aria-hidden="true">
                          <Icon name="grip" size={12} />
                        </span>
                        <Icon name={collectionIcon(collection)} size={14} />
                        <span className="app-sidebar-customize__label">{collection.label}</span>
                        <span className="app-sidebar-customize__controls">
                          <IconButton
                            icon="arrow-up"
                            size="sm"
                            variant="quiet"
                            // i18n: Accessible button label to move a collection up one position in the sidebar. {label} is the collection's name.
                            label={intl.formatMessage({ id: "y1od1htn", defaultMessage: "Move {label} up" }, { label: collection.label })}
                            disabled={cIndex === 0}
                            onClick={() => actions.moveCollectionBy(visibleCollectionIds, allCollectionIds, collection.id, -1)}
                          />
                          <IconButton
                            icon="arrow-down"
                            size="sm"
                            variant="quiet"
                            // i18n: Accessible button label to move a collection down one position in the sidebar. {label} is the collection's name.
                            label={intl.formatMessage({ id: "nipvue13", defaultMessage: "Move {label} down" }, { label: collection.label })}
                            disabled={cIndex === visibleCollections.length - 1}
                            onClick={() => actions.moveCollectionBy(visibleCollectionIds, allCollectionIds, collection.id, 1)}
                          />
                          <IconButton
                            icon="eye-off"
                            size="sm"
                            variant="quiet"
                            // i18n: Accessible button label to hide a collection from the sidebar. {label} is the collection's name.
                            label={intl.formatMessage({ id: "qzdlu1tp", defaultMessage: "Hide {label}" }, { label: collection.label })}
                            onClick={() => actions.hideCollection(collection.id)}
                          />
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {hiddenItems.length > 0 || hiddenCollections.length > 0 ? (
        <div
          className="app-sidebar-customize__hidden"
          role="region"
          // i18n: Accessible region label for hidden sidebar items that can be shown again.
          aria-label={intl.formatMessage({ id: "p5f2t7mv", defaultMessage: "Hidden sidebar items" })}
        >
          <span className="g-eyebrow app-sidebar-customize__hidden-label">
            {intl.formatMessage(
              // i18n: Eyebrow heading above hidden sidebar items in customization mode.
              { id: "bs7615u4", defaultMessage: "Hidden" },
            )}
          </span>
          <div className="app-sidebar-customize__hidden-list">
            {hiddenItems.map((id) => {
              const meta = SIDEBAR_ITEM_META[id];
              return (
                <div key={id} className="app-sidebar-customize__hidden-row">
                  <Icon name={meta.icon as IconName} size={14} />
                  <span className="app-sidebar-customize__label">{meta.label}</span>
                  <IconButton
                    icon="eye"
                    size="sm"
                    variant="quiet"
                    // i18n: Accessible button label to show a hidden sidebar item again. {label} is the item's name.
                    label={intl.formatMessage({ id: "m0eiwul5", defaultMessage: "Show {label}" }, { label: meta.label })}
                    onClick={() => actions.showItem(id)}
                  />
                </div>
              );
            })}
            {hiddenCollections.map((collection) => (
              <div key={`c:${collection.id}`} className="app-sidebar-customize__hidden-row">
                <Icon name={collectionIcon(collection)} size={14} />
                <span className="app-sidebar-customize__label">{collection.label}</span>
                <IconButton
                  icon="eye"
                  size="sm"
                  variant="quiet"
                  // i18n: Accessible button label to show a hidden collection in the sidebar again. {label} is the collection's name.
                  label={intl.formatMessage({ id: "iv6lpx2x", defaultMessage: "Show {label}" }, { label: collection.label })}
                  onClick={() => actions.showCollection(collection.id)}
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
