/**
 * Sidebar mode, ordering, visibility, and saved custom layouts.
 *
 * Works seamlessly in both modes:
 * - Local / Desktop: persisted in localStorage (`galley.sidebar`) with all 4
 *   prebuilt modes, unlimited reordering/hiding, and custom saved modes.
 * - Hosted / Galley Cloud: hydrates from `meta.account.sidebarPolicy` and
 *   `meta.account.sidebarPreference`, enforces `sidebarPolicy.allowedItems` and
 *   `allowedCollections`, and persists updates via `PATCH /api/account/sidebar`
 *   with optimistic state + localStorage fallback cache.
 */
import { useCallback, useMemo } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  isSidebarPresetId,
  MAX_SAVED_SIDEBAR_MODES,
  normalizeUserSidebarPreference,
  preferenceForPreset,
  resolveEffectiveSidebar,
  SIDEBAR_ITEM_IDS,
  SIDEBAR_PRESETS,
  type CustomSidebarMode,
  type EffectiveSidebar,
  type RoleSidebarPolicy,
  type SidebarItemId,
  type SidebarPresetId,
  type UserSidebarPreference,
} from "@galley/core/install/accounts";
import { api, errorShape } from "../api";
import { currentIntl } from "../intl";
import { accountOf, useAccount } from "../may";
import { useMeta } from "./meta";
import { notify } from "./toasts";

export const SIDEBAR_STORAGE_KEY = "galley.sidebar";

const DEFAULT_PREFERENCE: UserSidebarPreference = {
  mode: "advanced",
  order: [...SIDEBAR_ITEM_IDS],
  hidden: [],
};

interface SidebarStore {
  /** Local/desktop saved layout (also acts as fallback cache in hosted mode). */
  preference: UserSidebarPreference;
  /** Inline drag-and-drop customize mode in the left sidebar (session-only). */
  customizing: boolean;
  setLocalPreference: (preference: UserSidebarPreference) => void;
  setCustomizing: (open: boolean) => void;
  toggleCustomizing: () => void;
}

export const useSidebarStore = create<SidebarStore>()(
  persist(
    (set, get) => ({
      preference: DEFAULT_PREFERENCE,
      customizing: false,
      setLocalPreference: (preference) => set({ preference: normalizeUserSidebarPreference(preference) }),
      setCustomizing: (customizing) => set({ customizing }),
      toggleCustomizing: () => set({ customizing: !get().customizing }),
    }),
    {
      name: SIDEBAR_STORAGE_KEY,
      version: 1,
      partialize: (state) => ({ preference: state.preference }),
      merge: (persisted, current) => {
        const stored = (typeof persisted === "object" && persisted !== null ? persisted : {}) as Partial<SidebarStore>;
        return {
          ...current,
          preference: stored.preference ? normalizeUserSidebarPreference(stored.preference) : DEFAULT_PREFERENCE,
        };
      },
    },
  ),
);

/** The hosted account's active sidebar policy, or null in local mode / built-in roles. */
export function useSidebarPolicy(): RoleSidebarPolicy | null {
  const account = useAccount();
  return account?.sidebarPolicy ?? null;
}

/** The active UserSidebarPreference (from the hosted account or localStorage). */
export function useSidebarPreference(): UserSidebarPreference | null {
  const account = useAccount();
  const local = useSidebarStore((s) => s.preference);
  if (account) return account.sidebarPreference ?? null;
  return local;
}

/** Effective resolved sidebar state for the current user / local workspace. */
export function useEffectiveSidebar(): EffectiveSidebar {
  const policy = useSidebarPolicy();
  const preference = useSidebarPreference();
  return useMemo(() => resolveEffectiveSidebar(policy, preference), [policy, preference]);
}

/** Whether a canonical sidebar section is permitted by the current user's role policy. */
export function useIsSidebarItemAllowed(itemId: SidebarItemId): boolean {
  const effective = useEffectiveSidebar();
  return !effective.disallowed.includes(itemId);
}

/** Human-readable name of the active workspace mode or role layout. */
export function activeModeLabel(
  effective: EffectiveSidebar,
  preference: UserSidebarPreference | null,
  customRoleName?: string | null,
): string {
  const saved = preference?.savedModes?.find((candidate) => candidate.id === effective.mode);
  if (saved) return saved.name;
  if (isSidebarPresetId(effective.mode)) return SIDEBAR_PRESETS[effective.mode].name;
  if (effective.mode === "custom") return "Custom";
  return customRoleName || "Custom";
}

function moveInList<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex || fromIndex >= list.length || toIndex >= list.length) {
    return list;
  }
  const copy = [...list];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved!);
  return copy;
}

/** Persists a normalized UserSidebarPreference to localStorage and (in hosted mode) the server. */
function commitPreference(next: UserSidebarPreference): void {
  const normalized = normalizeUserSidebarPreference(next);
  const account = accountOf(useMeta.getState().meta);
  useSidebarStore.getState().setLocalPreference(normalized);
  if (account) {
    const previous = account.sidebarPreference ?? null;
    useMeta.getState().setSidebarPreference(normalized);
    void api("PATCH /api/account/sidebar", { body: normalized })
      .then((saved) => {
        useMeta.getState().setSidebarPreference(saved);
        useSidebarStore.getState().setLocalPreference(saved);
      })
      .catch((caught: unknown) => {
        if (previous) useMeta.getState().setSidebarPreference(previous);
        notify({
          tone: "danger",
          // i18n: Toast title when saving the user's customized sidebar layout to the server fails; the body is the reason.
          title: currentIntl().formatMessage({ id: "lf7minho", defaultMessage: "Couldn’t save sidebar layout" }),
          body: errorShape(caught).message,
        });
      });
  }
}

function currentBasePreference(): { policy: RoleSidebarPolicy | null; pref: UserSidebarPreference; effective: EffectiveSidebar } {
  const account = accountOf(useMeta.getState().meta);
  const policy = account?.sidebarPolicy ?? null;
  const rawPref = account ? (account.sidebarPreference ?? null) : useSidebarStore.getState().preference;
  const effective = resolveEffectiveSidebar(policy, rawPref);
  const pref: UserSidebarPreference = rawPref
    ? normalizeUserSidebarPreference(rawPref)
    : {
        mode: effective.mode,
        order: [...effective.allowed],
        hidden: [...effective.hidden],
      };
  return { policy, pref, effective };
}

/** Mutations for modes, drag-and-drop ordering, visibility, collections, and saved custom modes. */
export function useSidebarActions() {
  const applyPreset = useCallback((preset: SidebarPresetId) => {
    const { policy, pref, effective } = currentBasePreference();
    if (!effective.canCustomize) return;
    const next = preferenceForPreset(preset, pref);
    if (policy) {
      const allowedSet = new Set(policy.allowedItems);
      next.order = next.order.filter((id) => allowedSet.has(id));
      next.hidden = next.hidden.filter((id) => allowedSet.has(id));
    }
    commitPreference(next);
  }, []);

  const applySavedMode = useCallback((modeId: string) => {
    const { pref, effective } = currentBasePreference();
    if (!effective.canCustomize) return;
    const found = pref.savedModes?.find((candidate) => candidate.id === modeId);
    if (!found) return;
    commitPreference({
      ...pref,
      mode: found.id,
      order: [...found.order],
      hidden: [...found.hidden],
      ...(found.collectionOrder ? { collectionOrder: [...found.collectionOrder] } : { collectionOrder: undefined }),
      ...(found.hiddenCollections ? { hiddenCollections: [...found.hiddenCollections] } : { hiddenCollections: undefined }),
    });
  }, []);

  const saveCustomMode = useCallback((rawName: string): { ok: true; mode: CustomSidebarMode } | { ok: false; error: string } => {
    const intl = currentIntl();
    const { pref, effective } = currentBasePreference();
    if (!effective.canCustomize) {
      return {
        ok: false,
        // i18n: Error shown when a user whose role locks the sidebar tries to save a custom workspace mode.
        error: intl.formatMessage({ id: "nm6xsh0z", defaultMessage: "Your role manages the sidebar layout." }),
      };
    }
    const name = rawName.trim().replace(/\s+/g, " ");
    if (!name) {
      return {
        ok: false,
        // i18n: Validation error when saving a custom sidebar workspace mode without entering a name.
        error: intl.formatMessage({ id: "fzueth93", defaultMessage: "Give this mode a name." }),
      };
    }
    const existing = pref.savedModes ?? [];
    if (existing.length >= MAX_SAVED_SIDEBAR_MODES) {
      return {
        ok: false,
        // i18n: Validation error when the user has already saved the maximum number of custom sidebar modes. {max} is the limit.
        error: intl.formatMessage({ id: "i1uo9el2", defaultMessage: "You can save at most {max} custom modes." }, { max: MAX_SAVED_SIDEBAR_MODES }),
      };
    }
    if (existing.some((candidate) => candidate.name.toLowerCase() === name.toLowerCase())) {
      return {
        ok: false,
        // i18n: Validation error when saving a custom sidebar mode whose name is already used. {name} is the duplicate mode name.
        error: intl.formatMessage({ id: "fctnixf9", defaultMessage: "A mode named “{name}” already exists." }, { name }),
      };
    }
    const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const saved: CustomSidebarMode = {
      id,
      name,
      order: [...effective.allowed],
      hidden: [...effective.hidden],
      ...(effective.collectionOrder.length > 0 ? { collectionOrder: [...effective.collectionOrder] } : {}),
      ...(effective.hiddenCollections.length > 0 ? { hiddenCollections: [...effective.hiddenCollections] } : {}),
    };
    commitPreference({
      ...pref,
      mode: id,
      order: [...effective.allowed],
      hidden: [...effective.hidden],
      savedModes: [...existing, saved],
    });
    return { ok: true, mode: saved };
  }, []);

  const deleteCustomMode = useCallback((modeId: string) => {
    const { pref, effective } = currentBasePreference();
    if (!effective.canCustomize) return;
    const savedModes = (pref.savedModes ?? []).filter((candidate) => candidate.id !== modeId);
    commitPreference({
      ...pref,
      mode: pref.mode === modeId ? "custom" : pref.mode,
      savedModes,
    });
  }, []);

  const reorderItems = useCallback((fromId: SidebarItemId, toId: SidebarItemId) => {
    const { pref, effective } = currentBasePreference();
    if (!effective.canCustomize || fromId === toId) return;
    const order = [...effective.allowed];
    const fromIndex = order.indexOf(fromId);
    const toIndex = order.indexOf(toId);
    if (fromIndex < 0 || toIndex < 0) return;
    commitPreference({
      ...pref,
      mode: "custom",
      order: moveInList(order, fromIndex, toIndex),
      hidden: [...effective.hidden],
    });
  }, []);

  const moveItemBy = useCallback((id: SidebarItemId, delta: -1 | 1) => {
    const { pref, effective } = currentBasePreference();
    if (!effective.canCustomize) return;
    const visible = effective.visible;
    const visIndex = visible.indexOf(id);
    const targetVisIndex = visIndex + delta;
    if (visIndex < 0 || targetVisIndex < 0 || targetVisIndex >= visible.length) return;
    const targetId = visible[targetVisIndex]!;
    const order = [...effective.allowed];
    const fromIndex = order.indexOf(id);
    const toIndex = order.indexOf(targetId);
    if (fromIndex < 0 || toIndex < 0) return;
    commitPreference({
      ...pref,
      mode: "custom",
      order: moveInList(order, fromIndex, toIndex),
      hidden: [...effective.hidden],
    });
  }, []);

  const hideItem = useCallback((id: SidebarItemId) => {
    const { pref, effective } = currentBasePreference();
    if (!effective.canCustomize) return;
    if (id === "home" || effective.visible.length <= 1) return;
    const hidden = effective.hidden.includes(id) ? [...effective.hidden] : [...effective.hidden, id];
    commitPreference({
      ...pref,
      mode: "custom",
      order: [...effective.allowed],
      hidden,
    });
  }, []);

  const showItem = useCallback((id: SidebarItemId) => {
    const { pref, effective } = currentBasePreference();
    if (!effective.canCustomize) return;
    if (effective.disallowed.includes(id)) return;
    const hidden = effective.hidden.filter((item) => item !== id);
    commitPreference({
      ...pref,
      mode: "custom",
      order: [...effective.allowed],
      hidden,
    });
  }, []);

  const reorderCollections = useCallback((allCollectionIds: string[], fromId: string, toId: string) => {
    const { pref, effective } = currentBasePreference();
    if (!effective.canCustomize || fromId === toId) return;
    const merged = [
      ...effective.collectionOrder.filter((id) => allCollectionIds.includes(id)),
      ...allCollectionIds.filter((id) => !effective.collectionOrder.includes(id)),
    ];
    const fromIndex = merged.indexOf(fromId);
    const toIndex = merged.indexOf(toId);
    if (fromIndex < 0 || toIndex < 0) return;
    commitPreference({
      ...pref,
      mode: "custom",
      order: [...effective.allowed],
      hidden: [...effective.hidden],
      collectionOrder: moveInList(merged, fromIndex, toIndex),
    });
  }, []);

  const moveCollectionBy = useCallback((visibleCollectionIds: string[], allCollectionIds: string[], id: string, delta: -1 | 1) => {
    const visIndex = visibleCollectionIds.indexOf(id);
    const targetVisIndex = visIndex + delta;
    if (visIndex < 0 || targetVisIndex < 0 || targetVisIndex >= visibleCollectionIds.length) return;
    const targetId = visibleCollectionIds[targetVisIndex]!;
    reorderCollections(allCollectionIds, id, targetId);
  }, [reorderCollections]);

  const hideCollection = useCallback((collectionId: string) => {
    const { pref, effective } = currentBasePreference();
    if (!effective.canCustomize) return;
    const hiddenCollections = effective.hiddenCollections.includes(collectionId)
      ? [...effective.hiddenCollections]
      : [...effective.hiddenCollections, collectionId];
    commitPreference({
      ...pref,
      mode: "custom",
      order: [...effective.allowed],
      hidden: [...effective.hidden],
      hiddenCollections,
    });
  }, []);

  const showCollection = useCallback((collectionId: string) => {
    const { pref, effective } = currentBasePreference();
    if (!effective.canCustomize) return;
    const hiddenCollections = effective.hiddenCollections.filter((id) => id !== collectionId);
    commitPreference({
      ...pref,
      mode: "custom",
      order: [...effective.allowed],
      hidden: [...effective.hidden],
      hiddenCollections,
    });
  }, []);

  const resetToDefault = useCallback(() => {
    const { policy, pref, effective } = currentBasePreference();
    if (!effective.canCustomize) return;
    const next: UserSidebarPreference = policy
      ? {
          mode: policy.preset,
          order: [...(policy.defaultOrder ?? policy.allowedItems)],
          hidden: [...(policy.defaultHidden ?? [])],
          ...(pref.savedModes ? { savedModes: pref.savedModes } : {}),
        }
      : {
          mode: "advanced",
          order: [...SIDEBAR_ITEM_IDS],
          hidden: [],
          ...(pref.savedModes ? { savedModes: pref.savedModes } : {}),
        };
    commitPreference(next);
  }, []);

  return {
    applyPreset,
    applySavedMode,
    saveCustomMode,
    deleteCustomMode,
    reorderItems,
    moveItemBy,
    hideItem,
    showItem,
    reorderCollections,
    moveCollectionBy,
    hideCollection,
    showCollection,
    resetToDefault,
  };
}
