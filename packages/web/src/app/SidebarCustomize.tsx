/**
 * Sidebar Workspace Mode switcher popover + inline drag-and-drop customize mode.
 *
 * Designed to fit seamlessly inside Galley's left sidebar using only brand
 * design tokens (--surface-*, --ink-*, --border-*, --accent-*, --space-*).
 */
import { useRef, useState, type DragEvent, type FormEvent } from "react";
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

  const triggerBtn = (
    <button
      ref={anchor}
      type="button"
      className={cx("app-sidebar-mode__trigger", open && "app-sidebar-mode__trigger--open", customizing && "app-sidebar-mode__trigger--active")}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={`Workspace mode: ${label}`}
      onClick={() => setOpen((v) => !v)}
    >
      <Icon name="rows" />
      <span className="app-nav__text app-sidebar-mode__name">{customizing ? "Customizing" : label}</span>
      <Icon name="chevron-up-down" size={12} className="app-nav__text app-sidebar-mode__chevron" />
    </button>
  );

  return (
    <>
      {collapsed ? (
        <Tooltip side="right" content={`Workspace mode: ${label}`}>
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
        aria-label="Workspace mode and sidebar layout"
        className="g-menu app-sidebar-mode__popover"
      >
        <div className="app-sidebar-mode__panel">
          {account?.customRoleName || policy ? (
            <div className="app-sidebar-mode__role-banner">
              <Badge mark={null}>{`Role: ${account?.customRoleName ?? "Custom"}`}</Badge>
              {!effective.canCustomize ? <span className="app-sidebar-mode__role-note">Layout managed by your role</span> : null}
            </div>
          ) : null}

          {effective.canCustomize ? (
            <>
              {compatiblePresets.length > 0 ? (
                <div className="app-sidebar-mode__section">
                  <div className="g-eyebrow app-sidebar-mode__heading">Workspace mode</div>
                  <div className="app-sidebar-mode__list" role="radiogroup" aria-label="Workspace mode">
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
                <div className="g-eyebrow app-sidebar-mode__heading">Saved modes</div>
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
                            label={`Delete mode ${saved.name}`}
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
                      placeholder="Mode name…"
                      aria-label="Custom mode name"
                      maxLength={48}
                      data-autofocus
                    />
                    <div className="app-sidebar-mode__save-actions">
                      <Button type="submit" size="sm" variant="primary">
                        Save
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
                        Cancel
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
                    <span className="app-menu__label">Save current layout as mode…</span>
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
                  <span className="app-menu__label">{customizing ? "Finish customizing" : "Customize sidebar"}</span>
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
                  <span className="app-menu__label">Reset to default</span>
                </button>
              </div>
            </>
          ) : (
            <p className="app-sidebar-mode__locked">
              Your role fixes which sections appear in this sidebar. Ask an owner to change your role if you need other tools.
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
    <div className="app-sidebar-customize" role="region" aria-label="Customize sidebar">
      <div className="app-sidebar-customize__banner">
        <span className="app-sidebar-customize__hint">Drag to reorder or hide</span>
        <Button size="sm" variant="primary" onClick={onDone}>
          Done
        </Button>
      </div>

      <div className="app-sidebar-customize__list" role="list" aria-label="Visible sidebar items">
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
                    label={`Move ${meta.label} up`}
                    disabled={index === 0}
                    onClick={() => actions.moveItemBy(id, -1)}
                  />
                  <IconButton
                    icon="arrow-down"
                    size="sm"
                    variant="quiet"
                    label={`Move ${meta.label} down`}
                    disabled={index === visibleItems.length - 1}
                    onClick={() => actions.moveItemBy(id, 1)}
                  />
                  <IconButton
                    icon="eye-off"
                    size="sm"
                    variant="quiet"
                    label={isHome ? "Site home stays visible" : `Hide ${meta.label}`}
                    disabled={!canHide}
                    onClick={() => actions.hideItem(id)}
                  />
                </span>
              </div>

              {id === "content" && visibleCollections.length > 0 ? (
                <div className="app-sidebar-customize__collections" role="list" aria-label="Visible collections">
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
                            label={`Move ${collection.label} up`}
                            disabled={cIndex === 0}
                            onClick={() => actions.moveCollectionBy(visibleCollectionIds, allCollectionIds, collection.id, -1)}
                          />
                          <IconButton
                            icon="arrow-down"
                            size="sm"
                            variant="quiet"
                            label={`Move ${collection.label} down`}
                            disabled={cIndex === visibleCollections.length - 1}
                            onClick={() => actions.moveCollectionBy(visibleCollectionIds, allCollectionIds, collection.id, 1)}
                          />
                          <IconButton
                            icon="eye-off"
                            size="sm"
                            variant="quiet"
                            label={`Hide ${collection.label}`}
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
        <div className="app-sidebar-customize__hidden" role="region" aria-label="Hidden sidebar items">
          <span className="g-eyebrow app-sidebar-customize__hidden-label">Hidden</span>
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
                    label={`Show ${meta.label}`}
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
                  label={`Show ${collection.label}`}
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
