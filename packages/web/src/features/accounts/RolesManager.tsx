/**
 * Custom roles manager for hosted installs (owners): create, edit, duplicate
 * from presets, and delete custom roles with drag-and-drop sidebar checklists.
 */
import { useEffect, useState, type DragEvent, type FormEvent } from "react";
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

const BASE_ROLE_OPTIONS: Array<{ value: AccountRole; label: string; summary: string }> = [
  { value: "contributor", label: "Contributor — edit drafts & Proof", summary: "Can edit content and inspect Proof; cannot publish." },
  { value: "editor", label: "Editor — edit & publish", summary: "Can edit, publish, and read the form inbox." },
  { value: "owner", label: "Owner — full admin", summary: "Full access including People, keys, backups, and site settings." },
];

const DUPLICATE_TEMPLATES: Array<{ preset: SidebarPresetId; defaultName: string; baseRole: AccountRole; description: string }> = [
  { preset: "simple", defaultName: "Simple Writer", baseRole: "contributor", description: "Focused writing workspace with Site home, Proof, Content, and Media." },
  { preset: "content", defaultName: "Content & Marketing", baseRole: "editor", description: "Pages, media, forms, inbox, brand, Search & AI, languages, and redirects." },
  { preset: "publisher", defaultName: "Publisher", baseRole: "editor", description: "Review in Proof, manage inbox and version history, and publish online." },
  { preset: "advanced", defaultName: "Advanced Editor", baseRole: "editor", description: "Every tool visible in the sidebar with publishing access." },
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
      setProblem("Give this role a name.");
      return;
    }
    const allowedItems = draft.order.filter((id) => draft.allowed.has(id));
    if (allowedItems.length === 0) {
      setProblem("Choose at least one sidebar item for this role.");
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
        notify({ tone: "success", title: `Saved role “${name}”` });
      } else {
        await api("POST /api/roles", {
          body: { name, description: draft.description.trim(), baseRole: draft.baseRole, sidebar },
        });
        notify({ tone: "success", title: `Created role “${name}”` });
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
      title={editing ? `Edit role: ${editing.name}` : "Create custom role"}
      description="Combine a base access level with the exact sidebar tools and default order this role should see."
      dismissible={!busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="role-editor-form" variant="primary" busy={busy} busyLabel="Saving…">
            {editing ? "Save role" : "Create role"}
          </Button>
        </>
      }
    >
      <form id="role-editor-form" className="app-form-stack" onSubmit={(event) => void save(event)} noValidate>
        <div className="app-form-row">
          <Field label="Role name">
            <Input
              value={draft.name}
              onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))}
              placeholder="e.g. Simple Writer"
              maxLength={60}
              data-autofocus
            />
          </Field>
          <Field label="Description" hint="Shown when choosing a role for a person.">
            <Input
              value={draft.description}
              onChange={(event) => setDraft((prev) => ({ ...prev, description: event.target.value }))}
              placeholder="Optional short note"
              maxLength={240}
            />
          </Field>
        </div>

        <fieldset className="app-fieldset">
          <legend className="g-label">Base access level</legend>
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
                  <span className="app-model__name">{option.label}</span>
                  <span className="app-model__blurb">{option.summary}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="roles-editor__presets">
          <span className="g-label">Quick-fill from preset</span>
          <div className="roles-editor__pills" role="group" aria-label="Sidebar presets">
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
          <legend className="g-label">Allowed sidebar tools & default order</legend>
          <p className="g-hint roles-editor__hint">
            Check which tools this role can access, and drag rows (or use arrows) to set their default sidebar order. Unchecked tools stay completely hidden from this role.
          </p>
          <div className="roles-checklist" role="list" aria-label="Role sidebar tools">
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
                    aria-label={`Allow ${meta.label}`}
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
                      label={`Move ${meta.label} up`}
                      disabled={index === 0}
                      onClick={() => moveBy(id, -1)}
                    />
                    <IconButton
                      icon="arrow-down"
                      size="sm"
                      variant="quiet"
                      label={`Move ${meta.label} down`}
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
          label="Let people with this role rearrange and hide their own sidebar items"
          description="People can only customize among the tools checked above; unchecked tools remain inaccessible."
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
    const existingNames = new Set(roles.map((r) => r.name.toLowerCase()));
    let candidate = template.defaultName;
    let suffix = 2;
    while (existingNames.has(candidate.toLowerCase())) {
      candidate = `${template.defaultName} ${suffix}`;
      suffix += 1;
    }
    setEditing(null);
    setInitialDraft(draftFromTemplate(template.preset, candidate, template.baseRole, template.description));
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
      title="Custom roles"
      description="Tailor which sidebar tools each team role sees. Every custom role builds on Owner, Editor, or Contributor access."
    >
      {rolesQuery.loading ? (
        <Skeleton lines={3} height={14} />
      ) : rolesQuery.status === "error" && !rolesQuery.data ? (
        <ErrorState compact title="Couldn’t load custom roles" error={rolesQuery.error} onRetry={() => void rolesQuery.refetch()} />
      ) : (
        <>
          <div className="roles-header-actions">
            <Button size="sm" variant="primary" icon="plus" onClick={openCreate}>
              New custom role
            </Button>
            <div className="roles-templates" role="group" aria-label="Duplicate from preset">
              <span className="roles-templates__label">Start from preset:</span>
              {DUPLICATE_TEMPLATES.map((template) => (
                <Button key={template.preset} size="sm" variant="secondary" onClick={() => openFromPreset(template)}>
                  {template.defaultName}
                </Button>
              ))}
            </div>
          </div>

          {roles.length === 0 ? (
            <p className="install-note">
              No custom roles yet. Built-in roles ({ACCOUNT_ROLES.map((r) => roleName(r)).join(", ")}) are always available — create a custom role to simplify the sidebar for writers, marketers, or reviewers.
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
                        {`${role.sidebar.allowedItems.length} of ${SIDEBAR_ITEM_IDS.length} tools`}
                      </span>
                      {!role.sidebar.allowCustomizeSidebar ? <Badge tone="warning" mark={null}>Fixed sidebar</Badge> : null}
                    </div>
                    {role.description ? <p className="roles-card__desc">{role.description}</p> : null}
                    <div className="roles-card__tools" aria-label="Allowed tools">
                      {role.sidebar.allowedItems.map((id) => (
                        <span key={id} className="roles-card__tool-chip">
                          {SIDEBAR_ITEM_META[id].label}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="roles-card__actions">
                    <Button size="sm" variant="secondary" onClick={() => openEdit(role)}>
                      Edit
                    </Button>
                    <IconButton
                      icon="trash"
                      size="sm"
                      variant="quiet"
                      label={`Delete role ${role.name}`}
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
        title={`Delete role “${deleting?.name ?? ""}”?`}
        body="Anyone assigned to this role keeps their base access level (Owner, Editor, or Contributor), and their sidebar returns to the default built-in tools."
        confirmLabel="Delete role"
        cancelLabel="Keep role"
        busyLabel="Deleting…"
        errorTitle="Couldn’t delete role"
        onConfirm={async () => {
          if (!deleting) return;
          await api("DELETE /api/roles/:roleId", { params: { roleId: deleting.id } });
          notify({ tone: "neutral", title: `Deleted role “${deleting.name}”` });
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
