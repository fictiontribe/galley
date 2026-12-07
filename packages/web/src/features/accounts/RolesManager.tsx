/**
 * Custom roles manager for hosted installs (owners): create, edit, duplicate
 * from presets, and delete custom roles with drag-and-drop sidebar checklists.
 */
import { useEffect, useState, type DragEvent, type FormEvent } from "react";
import { useIntl } from "react-intl";
import {
  ACCOUNT_ROLES,
  policyForPreset,
  SIDEBAR_ITEM_IDS,
  SIDEBAR_ITEM_META,
  SIDEBAR_PRESETS,
  SIDEBAR_PRESET_LIST,
  type AccountRole,
  type CustomRole,
  type SidebarItemId,
  type SidebarPresetId,
} from "@galley/core/install/accounts";
import { api, errorShape } from "@/lib/api";
import { message, type Descriptor } from "@/lib/intl";
import { roleName } from "@/lib/may";
import { useQuery } from "@/lib/query";
import { notify } from "@/lib/stores/toasts";
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  ErrorState,
  Field,
  Icon,
  IconButton,
  Input,
  Skeleton,
  cx,
  type IconName,
} from "@/ui";
import { Problem } from "@/features/install/parts";
import { Section } from "./parts";

export const rolesKey = () => ["roles"] as const;

const BASE_ROLE_OPTIONS: Array<{ value: AccountRole; label: Descriptor; summary: Descriptor }> = [
  {
    value: "contributor",
    // i18n: Base access level option label when configuring a custom role.
    label: message({ id: "o94rhh2t", defaultMessage: "Contributor — edit drafts & Proof" }),
    // i18n: Base access level summary for Contributor in the custom role dialog.
    summary: message({ id: "bwaxjuqb", defaultMessage: "Can edit content and inspect Proof; cannot publish." }),
  },
  {
    value: "editor",
    // i18n: Base access level option label when configuring a custom role.
    label: message({ id: "rojd5g16", defaultMessage: "Editor — edit & publish" }),
    // i18n: Base access level summary for Editor in the custom role dialog.
    summary: message({ id: "rvv3r62s", defaultMessage: "Can edit, publish, and read the form inbox." }),
  },
  {
    value: "owner",
    // i18n: Base access level option label when configuring a custom role.
    label: message({ id: "q4gxp3qm", defaultMessage: "Owner — full admin" }),
    // i18n: Base access level summary for Owner in the custom role dialog.
    summary: message({ id: "egupfxps", defaultMessage: "Full access including People, keys, backups, and site settings." }),
  },
];

const DUPLICATE_TEMPLATES: Array<{ preset: SidebarPresetId; defaultName: Descriptor; baseRole: AccountRole; description: Descriptor }> = [
  {
    preset: "simple",
    // i18n: Preset template button and suggested name for a simple writer custom role.
    defaultName: message({ id: "s12as7qp", defaultMessage: "Simple Writer" }),
    baseRole: "contributor",
    // i18n: Suggested description when starting a custom role from the Simple Writer preset.
    description: message({ id: "fa55kya5", defaultMessage: "Focused writing workspace with Site home, Proof, Content, and Media." }),
  },
  {
    preset: "content",
    // i18n: Preset template button and suggested name for a content and marketing custom role.
    defaultName: message({ id: "bng2alsq", defaultMessage: "Content & Marketing" }),
    baseRole: "editor",
    // i18n: Suggested description when starting a custom role from the Content & Marketing preset.
    description: message({ id: "syiyz7va", defaultMessage: "Pages, media, forms, inbox, brand, Search & AI, languages, and redirects." }),
  },
  {
    preset: "publisher",
    // i18n: Preset template button and suggested name for a publisher custom role.
    defaultName: message({ id: "agqopfwv", defaultMessage: "Publisher" }),
    baseRole: "editor",
    // i18n: Suggested description when starting a custom role from the Publisher preset.
    description: message({ id: "pvmwgg8l", defaultMessage: "Review in Proof, manage inbox and version history, and publish online." }),
  },
  {
    preset: "advanced",
    // i18n: Preset template button and suggested name for an advanced editor custom role.
    defaultName: message({ id: "iwlo4c8t", defaultMessage: "Advanced Editor" }),
    baseRole: "editor",
    // i18n: Suggested description when starting a custom role from the Advanced Editor preset.
    description: message({ id: "rgus1m7z", defaultMessage: "Every tool visible in the sidebar with publishing access." }),
  },
];

interface RoleDraft {
  name: string;
  description: string;
  baseRole: AccountRole;
  preset: SidebarPresetId | "custom";
  order: SidebarItemId[];
  allowed: Set<SidebarItemId>;
  allowCustomizeSidebar: boolean;
}

function draftFromRole(role: CustomRole): RoleDraft {
  const allowed = new Set<SidebarItemId>(role.sidebar.allowedItems);
  const baseOrder = role.sidebar.defaultOrder ?? role.sidebar.allowedItems;
  const order: SidebarItemId[] = [
    ...baseOrder.filter((id) => SIDEBAR_ITEM_IDS.includes(id)),
    ...SIDEBAR_ITEM_IDS.filter((id) => !baseOrder.includes(id)),
  ];
  return {
    name: role.name,
    description: role.description,
    baseRole: role.baseRole,
    preset: role.sidebar.preset,
    order,
    allowed,
    allowCustomizeSidebar: role.sidebar.allowCustomizeSidebar,
  };
}

function draftFromTemplate(preset: SidebarPresetId, name = "", baseRole: AccountRole = "contributor", description = ""): RoleDraft {
  const presetItems = SIDEBAR_PRESETS[preset].items;
  const order: SidebarItemId[] = [...presetItems, ...SIDEBAR_ITEM_IDS.filter((id) => !presetItems.includes(id))];
  return {
    name,
    description,
    baseRole,
    preset,
    order,
    allowed: new Set<SidebarItemId>(presetItems),
    allowCustomizeSidebar: true,
  };
}

function detectPreset(allowed: Set<SidebarItemId>): SidebarPresetId | "custom" {
  for (const preset of SIDEBAR_PRESET_LIST) {
    if (preset.items.length === allowed.size && preset.items.every((id) => allowed.has(id))) {
      return preset.id;
    }
  }
  return "custom";
}

function moveItem<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex || fromIndex >= list.length || toIndex >= list.length) return list;
  const copy = [...list];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved!);
  return copy;
}

interface RoleEditorDialogProps {
  open: boolean;
  editing: CustomRole | null;
  initial: RoleDraft;
  onClose: () => void;
  onSaved: () => void;
}

function RoleEditorDialog({ open, editing, initial, onClose, onSaved }: RoleEditorDialogProps) {
  const intl = useIntl();
  const [draft, setDraft] = useState<RoleDraft>(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState<SidebarItemId | null>(null);
  const [over, setOver] = useState<SidebarItemId | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(initial);
      setProblem(null);
      setDragging(null);
      setOver(null);
    }
  }, [open, initial]);

  const applyPresetFill = (preset: SidebarPresetId) => {
    const presetItems = SIDEBAR_PRESETS[preset].items;
    const order: SidebarItemId[] = [...presetItems, ...SIDEBAR_ITEM_IDS.filter((id) => !presetItems.includes(id))];
    setDraft((prev) => ({
      ...prev,
      preset,
      order,
      allowed: new Set<SidebarItemId>(presetItems),
    }));
  };

  const toggleAllowed = (id: SidebarItemId, checked: boolean) => {
    setDraft((prev) => {
      const next = new Set(prev.allowed);
      if (checked) next.add(id);
      else if (next.size > 1) next.delete(id);
      return { ...prev, allowed: next, preset: detectPreset(next) };
    });
  };

  const reorder = (fromId: SidebarItemId, toId: SidebarItemId) => {
    if (fromId === toId) return;
    setDraft((prev) => {
      const fromIndex = prev.order.indexOf(fromId);
      const toIndex = prev.order.indexOf(toId);
      if (fromIndex < 0 || toIndex < 0) return prev;
      return { ...prev, order: moveItem(prev.order, fromIndex, toIndex) };
    });
  };

  const moveBy = (id: SidebarItemId, delta: -1 | 1) => {
    setDraft((prev) => {
      const idx = prev.order.indexOf(id);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.order.length) return prev;
      return { ...prev, order: moveItem(prev.order, idx, nextIdx) };
    });
  };

  const save = async (event?: FormEvent) => {
    event?.preventDefault();
    const name = draft.name.trim();
    if (!name) {
      // i18n: Validation error when creating or editing a custom role with an empty name.
      setProblem(intl.formatMessage({ id: "kiizq3ze", defaultMessage: "Give this role a name." }));
      return;
    }
    const allowedItems = draft.order.filter((id) => draft.allowed.has(id));
    if (allowedItems.length === 0) {
      // i18n: Validation error when saving a custom role with zero sidebar items selected.
      setProblem(intl.formatMessage({ id: "g2v7c6ot", defaultMessage: "Choose at least one sidebar item for this role." }));
      return;
    }
    const sidebar = {
      preset: detectPreset(draft.allowed),
      allowedItems,
      defaultOrder: allowedItems,
      allowCustomizeSidebar: draft.allowCustomizeSidebar,
    };
    setBusy(true);
    setProblem(null);
    try {
      if (editing) {
        await api("PATCH /api/roles/:roleId", {
          params: { roleId: editing.id },
          body: { name, description: draft.description.trim(), baseRole: draft.baseRole, sidebar },
        });
        notify({
          tone: "success",
          // i18n: Toast after saving changes to an existing custom role. {name} is the role's name.
          title: intl.formatMessage({ id: "opjmqgc1", defaultMessage: "Saved role “{name}”" }, { name }),
        });
      } else {
        await api("POST /api/roles", {
          body: { name, description: draft.description.trim(), baseRole: draft.baseRole, sidebar },
        });
        notify({
          tone: "success",
          // i18n: Toast after creating a new custom role. {name} is the role's name.
          title: intl.formatMessage({ id: "rs07t7jq", defaultMessage: "Created role “{name}”" }, { name }),
        });
      }
      onSaved();
      onClose();
    } catch (caught) {
      setProblem(errorShape(caught).message);
    } finally {
      setBusy(false);
    }
  };

  const onDragStart = (id: SidebarItemId, event: DragEvent<HTMLDivElement>) => {
    setDragging(id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", id);
  };

  const onDragOver = (id: SidebarItemId, event: DragEvent<HTMLDivElement>) => {
    if (!dragging) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (over !== id) setOver(id);
  };

  const onDrop = (targetId: SidebarItemId, event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const sourceId = (dragging ?? event.dataTransfer.getData("text/plain")) as SidebarItemId;
    if (sourceId && sourceId !== targetId) reorder(sourceId, targetId);
    setDragging(null);
    setOver(null);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={
        editing
          ? /* i18n: Dialog title when editing an existing custom role. {name} is the role's name. */ intl.formatMessage({ id: "a78347lm", defaultMessage: "Edit role: {name}" }, { name: editing.name })
          : /* i18n: Dialog title when creating a new custom role. */ intl.formatMessage({ id: "r73tz681", defaultMessage: "Create custom role" })
      }
      // i18n: Short explanation under the custom role editor dialog title.
      description={intl.formatMessage({ id: "l2i2fjsq", defaultMessage: "Combine a base access level with the exact sidebar tools and default order this role should see." })}
      dismissible={!busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {intl.formatMessage(
              // i18n: Cancel button in the custom role dialog.
              { id: "fr85um5d", defaultMessage: "Cancel" },
            )}
          </Button>
          <Button
            type="submit"
            form="role-editor-form"
            variant="primary"
            busy={busy}
            // i18n: Busy label while saving or creating a custom role.
            busyLabel={intl.formatMessage({ id: "hwjtazkw", defaultMessage: "Saving…" })}
          >
            {editing
              ? /* i18n: Submit button saving edits to an existing custom role. */ intl.formatMessage({ id: "x62829rl", defaultMessage: "Save role" })
              : /* i18n: Submit button creating a new custom role. */ intl.formatMessage({ id: "pgztry9b", defaultMessage: "Create role" })}
          </Button>
        </>
      }
    >
      <form id="role-editor-form" className="app-form-stack" onSubmit={(event) => void save(event)} noValidate>
        <div className="app-form-row">
          <Field
            // i18n: Input field label for a custom role's name.
            label={intl.formatMessage({ id: "ahgmms8o", defaultMessage: "Role name" })}
          >
            <Input
              value={draft.name}
              onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))}
              // i18n: Placeholder example for a custom role name.
              placeholder={intl.formatMessage({ id: "t841m55s", defaultMessage: "e.g. Simple Writer" })}
              maxLength={60}
              data-autofocus
            />
          </Field>
          <Field
            // i18n: Input field label for a custom role's optional description.
            label={intl.formatMessage({ id: "ofi2lw2n", defaultMessage: "Description" })}
            // i18n: Helper text explaining where a custom role's description is displayed.
            hint={intl.formatMessage({ id: "pbhwm7uw", defaultMessage: "Shown when choosing a role for a person." })}
          >
            <Input
              value={draft.description}
              onChange={(event) => setDraft((prev) => ({ ...prev, description: event.target.value }))}
              // i18n: Placeholder for a custom role's optional short description.
              placeholder={intl.formatMessage({ id: "z2ts66vr", defaultMessage: "Optional short note" })}
              maxLength={240}
            />
          </Field>
        </div>

        <fieldset className="app-fieldset">
          <legend className="g-label">
            {intl.formatMessage(
              // i18n: Fieldset legend for choosing a custom role's underlying permission level.
              { id: "cjt6faop", defaultMessage: "Base access level" },
            )}
          </legend>
          <div className="accounts-roles">
            {BASE_ROLE_OPTIONS.map((option) => (
              <label key={option.value} className={cx("app-model", draft.baseRole === option.value && "app-model--checked")}>
                <input
                  type="radio"
                  name="custom-role-base"
                  value={option.value}
                  className="app-model__radio"
                  checked={draft.baseRole === option.value}
                  onChange={() => setDraft((prev) => ({ ...prev, baseRole: option.value }))}
                />
                <span className="app-model__text">
                  <span className="app-model__name">{intl.formatMessage(option.label)}</span>
                  <span className="app-model__blurb">{intl.formatMessage(option.summary)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="roles-editor__presets">
          <span className="g-label">
            {intl.formatMessage(
              // i18n: Label above quick-fill preset buttons in the custom role dialog.
              { id: "o8hrgh0p", defaultMessage: "Quick-fill from preset" },
            )}
          </span>
          <div
            className="roles-editor__pills"
            role="group"
            // i18n: Accessible group label for the sidebar preset quick-fill buttons.
            aria-label={intl.formatMessage({ id: "syq895kk", defaultMessage: "Sidebar presets" })}
          >
            {SIDEBAR_PRESET_LIST.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={cx("roles-preset-pill", draft.preset === preset.id && "roles-preset-pill--active")}
                onClick={() => applyPresetFill(preset.id)}
              >
                {preset.name}
              </button>
            ))}
          </div>
        </div>

        <fieldset className="app-fieldset">
          <legend className="g-label">
            {intl.formatMessage(
              // i18n: Fieldset legend for picking allowed sidebar tools and their default order.
              { id: "ebg8h3mf", defaultMessage: "Allowed sidebar tools & default order" },
            )}
          </legend>
          <p className="g-hint roles-editor__hint">
            {intl.formatMessage(
              // i18n: Instructions for checking and reordering sidebar tools in the custom role dialog.
              {
                id: "cc3bb3c4",
                defaultMessage: "Check which tools this role can access, and drag rows (or use arrows) to set their default sidebar order. Unchecked tools stay completely hidden from this role.",
              },
            )}
          </p>
          <div
            className="roles-checklist"
            role="list"
            // i18n: Accessible list label for the checklist of sidebar tools in the custom role dialog.
            aria-label={intl.formatMessage({ id: "objmxzlt", defaultMessage: "Role sidebar tools" })}
          >
            {draft.order.map((id, index) => {
              const meta = SIDEBAR_ITEM_META[id];
              const checked = draft.allowed.has(id);
              const isDragging = dragging === id;
              const isOver = over === id && dragging !== null && dragging !== id;
              const onlyRemaining = checked && draft.allowed.size <= 1;

              return (
                <div
                  key={id}
                  role="listitem"
                  draggable
                  onDragStart={(event) => onDragStart(id, event)}
                  onDragOver={(event) => onDragOver(id, event)}
                  onDrop={(event) => onDrop(id, event)}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                  className={cx(
                    "roles-checklist__row",
                    !checked && "roles-checklist__row--off",
                    isDragging && "roles-checklist__row--dragging",
                    isOver && "roles-checklist__row--over",
                  )}
                >
                  <span className="roles-checklist__grip" aria-hidden="true">
                    <Icon name="grip" size={14} />
                  </span>
                  <input
                    type="checkbox"
                    className="app-check__box"
                    checked={checked}
                    disabled={onlyRemaining}
                    // i18n: Checkbox label allowing or disallowing a sidebar tool for a custom role. {label} is the tool's name.
                    aria-label={intl.formatMessage({ id: "h5xam4or", defaultMessage: "Allow {label}" }, { label: meta.label })}
                    onChange={(event) => toggleAllowed(id, event.target.checked)}
                  />
                  <Icon name={meta.icon as IconName} size={14} />
                  <span className="roles-checklist__text">
                    <span className="roles-checklist__name">{meta.label}</span>
                    <span className="roles-checklist__desc">{meta.description}</span>
                  </span>
                  <span className="roles-checklist__move">
                    <IconButton
                      icon="arrow-up"
                      size="sm"
                      variant="quiet"
                      // i18n: Button label moving a sidebar tool up in a custom role's default order. {label} is the tool's name.
                      label={intl.formatMessage({ id: "sgxkyjii", defaultMessage: "Move {label} up" }, { label: meta.label })}
                      disabled={index === 0}
                      onClick={() => moveBy(id, -1)}
                    />
                    <IconButton
                      icon="arrow-down"
                      size="sm"
                      variant="quiet"
                      // i18n: Button label moving a sidebar tool down in a custom role's default order. {label} is the tool's name.
                      label={intl.formatMessage({ id: "wjr9qnfz", defaultMessage: "Move {label} down" }, { label: meta.label })}
                      disabled={index === draft.order.length - 1}
                      onClick={() => moveBy(id, 1)}
                    />
                  </span>
                </div>
              );
            })}
          </div>
        </fieldset>

        <Checkbox
          // i18n: Checkbox label allowing people with this custom role to rearrange and hide their own sidebar items.
          label={intl.formatMessage({ id: "bji79mkn", defaultMessage: "Let people with this role rearrange and hide their own sidebar items" })}
          // i18n: Helper text under the sidebar customization permission checkbox in the custom role dialog.
          description={intl.formatMessage({ id: "q3w3hkc4", defaultMessage: "People can only customize among the tools checked above; unchecked tools remain inaccessible." })}
          checked={draft.allowCustomizeSidebar}
          onChange={(checked) => setDraft((prev) => ({ ...prev, allowCustomizeSidebar: checked }))}
        />

        {problem ? <Problem>{problem}</Problem> : null}
      </form>
    </Dialog>
  );
}

export interface RolesSectionProps {
  /** Called whenever a role is created, updated, or deleted so People stays in sync. */
  onRolesChanged?: () => void;
}

export function RolesSection({ onRolesChanged }: RolesSectionProps) {
  const intl = useIntl();
  const rolesQuery = useQuery(rolesKey(), () => api("GET /api/roles"));
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<CustomRole | null>(null);
  const [initialDraft, setInitialDraft] = useState<RoleDraft>(() => draftFromTemplate("simple", "", "contributor", ""));
  const [deleting, setDeleting] = useState<CustomRole | null>(null);

  const roles = rolesQuery.data?.roles ?? [];

  const refresh = () => {
    void rolesQuery.refetch();
    onRolesChanged?.();
  };

  const openCreate = () => {
    setEditing(null);
    setInitialDraft(draftFromTemplate("simple", "", "contributor", ""));
    setEditorOpen(true);
  };

  const openFromPreset = (template: (typeof DUPLICATE_TEMPLATES)[number]) => {
    const baseName = intl.formatMessage(template.defaultName);
    const baseDescription = intl.formatMessage(template.description);
    const existingNames = new Set(roles.map((r) => r.name.toLowerCase()));
    let candidate = baseName;
    let suffix = 2;
    while (existingNames.has(candidate.toLowerCase())) {
      candidate = `${baseName} ${suffix}`;
      suffix += 1;
    }
    setEditing(null);
    setInitialDraft(draftFromTemplate(template.preset, candidate, template.baseRole, baseDescription));
    setEditorOpen(true);
  };

  const openEdit = (role: CustomRole) => {
    setEditing(role);
    setInitialDraft(draftFromRole(role));
    setEditorOpen(true);
  };

  return (
    <Section
      id="custom-roles"
      // i18n: Section heading on the People and server page for managing custom roles.
      title={intl.formatMessage({ id: "we4ie4k5", defaultMessage: "Custom roles" })}
      // i18n: Section description under Custom roles on the People and server page.
      description={intl.formatMessage({
        id: "xf0mjg5l",
        defaultMessage: "Tailor which sidebar tools each team role sees. Every custom role builds on Owner, Editor, or Contributor access.",
      })}
    >
      {rolesQuery.loading ? (
        <Skeleton lines={3} height={14} />
      ) : rolesQuery.status === "error" && !rolesQuery.data ? (
        <ErrorState
          compact
          // i18n: Error state heading when custom roles fail to load.
          title={intl.formatMessage({ id: "x1djmd1k", defaultMessage: "Couldn’t load custom roles" })}
          error={rolesQuery.error}
          onRetry={() => void rolesQuery.refetch()}
        />
      ) : (
        <>
          <div className="roles-header-actions">
            <Button size="sm" variant="secondary" icon="plus" onClick={openCreate}>
              {intl.formatMessage(
                // i18n: Button opening the dialog to create a new custom role.
                { id: "ge4ib8hr", defaultMessage: "New custom role" },
              )}
            </Button>
            <div
              className="roles-templates"
              role="group"
              // i18n: Accessible group label for preset template buttons that start a new custom role.
              aria-label={intl.formatMessage({ id: "ri2nwf7j", defaultMessage: "Duplicate from preset" })}
            >
              <span className="roles-templates__label">
                {intl.formatMessage(
                  // i18n: Prefix label before the preset buttons that start a custom role.
                  { id: "ipufwafr", defaultMessage: "Start from preset:" },
                )}
              </span>
              {DUPLICATE_TEMPLATES.map((template) => (
                <Button key={template.preset} size="sm" variant="secondary" onClick={() => openFromPreset(template)}>
                  {intl.formatMessage(template.defaultName)}
                </Button>
              ))}
            </div>
          </div>

          {roles.length === 0 ? (
            <p className="install-note">
              {intl.formatMessage(
                // i18n: Empty state note when no custom roles have been created yet. {builtIn} is the comma-separated list of built-in roles.
                {
                  id: "rnsgxifz",
                  defaultMessage:
                    "No custom roles yet. Built-in roles ({builtIn}) are always available — create a custom role to simplify the sidebar for writers, marketers, or reviewers.",
                },
                { builtIn: ACCOUNT_ROLES.map((r) => roleName(r)).join(", ") },
              )}
            </p>
          ) : (
            <ul className="roles-list">
              {roles.map((role) => (
                <li key={role.id} className="roles-card">
                  <div className="roles-card__main">
                    <div className="roles-card__title-row">
                      <strong className="roles-card__name">{role.name}</strong>
                      <Badge mark={null}>{roleName(role.baseRole)}</Badge>
                      <span className="roles-card__count">
                        {intl.formatMessage(
                          // i18n: Count of allowed sidebar tools on a custom role card. {allowed} and {total} are numbers.
                          { id: "ego4v2z9", defaultMessage: "{allowed} of {total} tools" },
                          { allowed: role.sidebar.allowedItems.length, total: SIDEBAR_ITEM_IDS.length },
                        )}
                      </span>
                      {!role.sidebar.allowCustomizeSidebar ? (
                        <Badge tone="warning" mark={null}>
                          {intl.formatMessage(
                            // i18n: Badge on a custom role card indicating users cannot rearrange their sidebar.
                            { id: "xezgch3a", defaultMessage: "Fixed sidebar" },
                          )}
                        </Badge>
                      ) : null}
                    </div>
                    {role.description ? <p className="roles-card__desc">{role.description}</p> : null}
                    <div
                      className="roles-card__tools"
                      // i18n: Accessible label for the list of allowed sidebar tool chips on a custom role card.
                      aria-label={intl.formatMessage({ id: "cwpb1k8j", defaultMessage: "Allowed tools" })}
                    >
                      {role.sidebar.allowedItems.map((id) => (
                        <span key={id} className="roles-card__tool-chip">
                          {SIDEBAR_ITEM_META[id].label}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="roles-card__actions">
                    <Button size="sm" variant="secondary" onClick={() => openEdit(role)}>
                      {intl.formatMessage(
                        // i18n: Button opening the editor dialog for a custom role.
                        { id: "ubigs8qc", defaultMessage: "Edit" },
                      )}
                    </Button>
                    <IconButton
                      icon="trash"
                      size="sm"
                      variant="quiet"
                      // i18n: Accessible button label to delete a custom role. {name} is the role's name.
                      label={intl.formatMessage({ id: "nyf0xpb0", defaultMessage: "Delete role {name}" }, { name: role.name })}
                      onClick={() => setDeleting(role)}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <RoleEditorDialog
        open={editorOpen}
        editing={editing}
        initial={initialDraft}
        onClose={() => setEditorOpen(false)}
        onSaved={refresh}
      />

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        // i18n: Confirmation dialog title when deleting a custom role. {name} is the role's name.
        title={intl.formatMessage({ id: "zgjnon56", defaultMessage: "Delete role “{name}”?" }, { name: deleting?.name ?? "" })}
        // i18n: Confirmation dialog body explaining what happens to people assigned to a deleted custom role.
        body={intl.formatMessage({
          id: "z1xb4nea",
          defaultMessage: "Anyone assigned to this role keeps their base access level (Owner, Editor, or Contributor), and their sidebar returns to the default built-in tools.",
        })}
        // i18n: Confirm button label for deleting a custom role.
        confirmLabel={intl.formatMessage({ id: "g93bg8dv", defaultMessage: "Delete role" })}
        // i18n: Cancel button label keeping the custom role.
        cancelLabel={intl.formatMessage({ id: "g7inydg7", defaultMessage: "Keep role" })}
        // i18n: Busy label while deleting a custom role.
        busyLabel={intl.formatMessage({ id: "f6t8f5o6", defaultMessage: "Deleting…" })}
        // i18n: Error title when deleting a custom role fails.
        errorTitle={intl.formatMessage({ id: "y6o4eh1x", defaultMessage: "Couldn’t delete role" })}
        onConfirm={async () => {
          if (!deleting) return;
          await api("DELETE /api/roles/:roleId", { params: { roleId: deleting.id } });
          notify({
            tone: "neutral",
            // i18n: Toast after deleting a custom role. {name} is the deleted role's name.
            title: intl.formatMessage({ id: "o59weobt", defaultMessage: "Deleted role “{name}”" }, { name: deleting.name }),
          });
          refresh();
        }}
      />
    </Section>
  );
}

/** Helper to format a person's role label cleanly (built-in or custom). */
export function formatAccountRole(role: AccountRole, customRoleName?: string | null): string {
  return customRoleName ? `${customRoleName} (${roleName(role)})` : roleName(role);
}

/** Build Select options combining built-in roles and custom roles. */
export function roleSelectOptions(customRoles: CustomRole[]): Array<{ value: string; label: string }> {
  return [
    ...ACCOUNT_ROLES.map((role) => ({ value: role, label: roleName(role) })),
    ...customRoles.map((custom) => ({
      value: `custom:${custom.id}`,
      label: `${custom.name} (${roleName(custom.baseRole)})`,
    })),
  ];
}

export { policyForPreset };
