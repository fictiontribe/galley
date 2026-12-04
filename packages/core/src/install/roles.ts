/**
 * Custom roles, workspace modes, and customizable sidebar contracts.
 *
 * Pure contract + pure normalization/resolution helpers: safe to import in
 * both Node (core/server) and the browser (web app).
 */
import type { AccountRole } from "./accounts";

/** Every canonical navigation item inside a site's left sidebar. */
export const SIDEBAR_ITEM_IDS = [
  "home",
  "proof",
  "content",
  "media",
  "forms",
  "inbox",
  "scripts",
  "brand",
  "visibility",
  "languages",
  "history",
  "online",
  "redirects",
  "settings",
] as const;

export type SidebarItemId = (typeof SIDEBAR_ITEM_IDS)[number];

const SIDEBAR_ITEM_SET: ReadonlySet<string> = new Set(SIDEBAR_ITEM_IDS);

export interface SidebarItemMeta {
  id: SidebarItemId;
  label: string;
  description: string;
  group: "core" | "site";
  icon: string;
}

export const SIDEBAR_ITEM_META: Record<SidebarItemId, SidebarItemMeta> = {
  home: {
    id: "home",
    label: "Site home",
    description: "Site overview, status, and quick links.",
    group: "core",
    icon: "home",
  },
  proof: {
    id: "proof",
    label: "Proof",
    description: "Review unpublished changes before going live.",
    group: "core",
    icon: "proof",
  },
  content: {
    id: "content",
    label: "Content",
    description: "Pages, posts, and site collections.",
    group: "core",
    icon: "page",
  },
  media: {
    id: "media",
    label: "Media",
    description: "Images, files, and media library.",
    group: "core",
    icon: "image",
  },
  forms: {
    id: "forms",
    label: "Forms",
    description: "Site forms and field builders.",
    group: "site",
    icon: "form",
  },
  inbox: {
    id: "inbox",
    label: "Inbox",
    description: "Visitor submissions sent through forms.",
    group: "site",
    icon: "inbox",
  },
  scripts: {
    id: "scripts",
    label: "Scripts",
    description: "Analytics, tags, and consent snippets.",
    group: "site",
    icon: "scripts",
  },
  brand: {
    id: "brand",
    label: "Brand",
    description: "Colours, fonts, and brand voice.",
    group: "site",
    icon: "brand",
  },
  visibility: {
    id: "visibility",
    label: "Search & AI",
    description: "SEO, crawlers, and AI visibility.",
    group: "site",
    icon: "visibility",
  },
  languages: {
    id: "languages",
    label: "Languages",
    description: "Translations and multi-language locales.",
    group: "site",
    icon: "languages",
  },
  history: {
    id: "history",
    label: "Version history",
    description: "Published versions and rollbacks.",
    group: "site",
    icon: "history",
  },
  online: {
    id: "online",
    label: "Online",
    description: "Deployments, domains, and live hosting.",
    group: "site",
    icon: "globe",
  },
  redirects: {
    id: "redirects",
    label: "Redirects",
    description: "URL redirects and routing rules.",
    group: "site",
    icon: "link",
  },
  settings: {
    id: "settings",
    label: "Settings",
    description: "Site configuration and connections.",
    group: "site",
    icon: "settings",
  },
};

export const SIDEBAR_PRESET_IDS = ["simple", "content", "publisher", "advanced"] as const;

export type SidebarPresetId = (typeof SIDEBAR_PRESET_IDS)[number];

const SIDEBAR_PRESET_SET: ReadonlySet<string> = new Set(SIDEBAR_PRESET_IDS);

export interface SidebarPreset {
  id: SidebarPresetId;
  name: string;
  description: string;
  items: SidebarItemId[];
}

export const SIDEBAR_PRESETS: Record<SidebarPresetId, SidebarPreset> = {
  simple: {
    id: "simple",
    name: "Simple",
    description: "Essentials only: Site home, Proof, Content, and Media.",
    items: ["home", "proof", "content", "media"],
  },
  content: {
    id: "content",
    name: "Content & Marketing",
    description: "Pages, media, forms, inbox, brand, Search & AI, languages, and redirects.",
    items: ["home", "proof", "content", "media", "forms", "inbox", "brand", "visibility", "languages", "redirects"],
  },
  publisher: {
    id: "publisher",
    name: "Publisher & Review",
    description: "Proof, content, media, inbox, version history, and going online.",
    items: ["home", "proof", "content", "media", "inbox", "history", "online"],
  },
  advanced: {
    id: "advanced",
    name: "Advanced",
    description: "Every tool visible in the sidebar.",
    items: [...SIDEBAR_ITEM_IDS],
  },
};

export const SIDEBAR_PRESET_LIST: SidebarPreset[] = SIDEBAR_PRESET_IDS.map((id) => SIDEBAR_PRESETS[id]);

export const MAX_CUSTOM_ROLES = 20;
export const MAX_SAVED_SIDEBAR_MODES = 12;
export const ROLE_NAME_MIN = 1;
export const ROLE_NAME_MAX = 60;
export const ROLE_DESCRIPTION_MAX = 240;
export const SAVED_MODE_NAME_MAX = 48;
export const MAX_COLLECTION_IDS = 200;

export interface RoleSidebarPolicy {
  preset: SidebarPresetId | "custom";
  allowedItems: SidebarItemId[];
  defaultOrder?: SidebarItemId[];
  defaultHidden?: SidebarItemId[];
  allowedCollections?: string[] | null;
  allowCustomizeSidebar: boolean;
}

export interface CustomRole {
  id: string;
  name: string;
  description: string;
  baseRole: AccountRole;
  sidebar: RoleSidebarPolicy;
  createdAt: string;
  updatedAt: string;
}

export interface CustomRoleInput {
  name: string;
  description?: string;
  baseRole: AccountRole;
  sidebar: Partial<RoleSidebarPolicy> & { preset?: SidebarPresetId | "custom" };
}

export interface CustomRolePatch {
  name?: string;
  description?: string;
  baseRole?: AccountRole;
  sidebar?: Partial<RoleSidebarPolicy> & { preset?: SidebarPresetId | "custom" };
}

export interface CustomSidebarMode {
  id: string;
  name: string;
  order: SidebarItemId[];
  hidden: SidebarItemId[];
  collectionOrder?: string[];
  hiddenCollections?: string[];
}

export interface UserSidebarPreference {
  mode: SidebarPresetId | "custom" | string;
  order: SidebarItemId[];
  hidden: SidebarItemId[];
  collectionOrder?: string[];
  hiddenCollections?: string[];
  savedModes?: CustomSidebarMode[];
}

export interface EffectiveSidebar {
  /** Ordered visible items — always a non-empty subset of `allowed`. */
  visible: SidebarItemId[];
  /** Ordered hidden-but-permitted items — always disjoint from `visible` and a subset of `allowed`. */
  hidden: SidebarItemId[];
  /** Items disallowed by the role policy — can never appear in `visible` or `hidden`. */
  disallowed: SidebarItemId[];
  /** All permitted items in effective order. */
  allowed: SidebarItemId[];
  /** Whether the user is allowed to customize item order/visibility. */
  canCustomize: boolean;
  /** Active mode id (preset, custom, or saved mode id). */
  mode: string;
  /** User's preferred order of collections (empty = site default). */
  collectionOrder: string[];
  /** Collections hidden by the user (only when customization is permitted). */
  hiddenCollections: string[];
  /** Role policy collection allowlist (null = all collections allowed). */
  allowedCollections: string[] | null;
}

export function isSidebarItemId(value: unknown): value is SidebarItemId {
  return typeof value === "string" && SIDEBAR_ITEM_SET.has(value);
}

export function isSidebarPresetId(value: unknown): value is SidebarPresetId {
  return typeof value === "string" && SIDEBAR_PRESET_SET.has(value);
}

function dedupeItems(raw: unknown): SidebarItemId[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<SidebarItemId>();
  const out: SidebarItemId[] = [];
  for (const item of raw) {
    if (isSidebarItemId(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function dedupeStrings(raw: unknown, maxItems = MAX_COLLECTION_IDS, maxLength = 200): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim();
    if (!trimmed || trimmed.length > maxLength || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

/** Builds a RoleSidebarPolicy from one of the 4 built-in workspace presets. */
export function policyForPreset(preset: SidebarPresetId, allowCustomizeSidebar = true): RoleSidebarPolicy {
  const items = [...SIDEBAR_PRESETS[preset].items];
  return {
    preset,
    allowedItems: items,
    defaultOrder: [...items],
    allowCustomizeSidebar,
  };
}

/**
 * Validates and normalizes a RoleSidebarPolicy:
 * - deduplicates and filters invalid item IDs
 * - guarantees a non-empty `allowedItems` (falling back to preset items, or `["home", "content"]`)
 * - constrains `defaultOrder` and `defaultHidden` to `allowedItems`
 * - prevents `defaultHidden` from hiding every allowed item
 */
export function normalizeSidebarPolicy(input: unknown): RoleSidebarPolicy {
  const raw = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const rawPreset = isSidebarPresetId(raw.preset) ? raw.preset : "custom";
  const providedAllowed = dedupeItems(raw.allowedItems);
  const allowedItems: SidebarItemId[] =
    providedAllowed.length > 0
      ? providedAllowed
      : rawPreset !== "custom"
        ? [...SIDEBAR_PRESETS[rawPreset].items]
        : ["home", "content"];
  const allowedSet = new Set<SidebarItemId>(allowedItems);

  // If a preset was named, keep it when allowedItems matches that preset's set; otherwise mark as custom.
  let preset: SidebarPresetId | "custom" = rawPreset;
  if (preset !== "custom") {
    const presetItems = SIDEBAR_PRESETS[preset].items;
    const sameSet = presetItems.length === allowedItems.length && presetItems.every((id) => allowedSet.has(id));
    if (!sameSet) preset = "custom";
  }

  const rawOrder = dedupeItems(raw.defaultOrder).filter((id) => allowedSet.has(id));
  const defaultOrder = rawOrder.length > 0 ? [...rawOrder, ...allowedItems.filter((id) => !rawOrder.includes(id))] : undefined;

  let defaultHidden = dedupeItems(raw.defaultHidden).filter((id) => allowedSet.has(id));
  if (defaultHidden.length >= allowedItems.length) {
    const keep: SidebarItemId = allowedSet.has("home") ? "home" : (defaultOrder?.[0] ?? allowedItems[0]!);
    defaultHidden = defaultHidden.filter((id) => id !== keep);
  }

  let allowedCollections: string[] | null | undefined;
  if (raw.allowedCollections === null) {
    allowedCollections = null;
  } else if (Array.isArray(raw.allowedCollections)) {
    allowedCollections = dedupeStrings(raw.allowedCollections);
  }

  const allowCustomizeSidebar = typeof raw.allowCustomizeSidebar === "boolean" ? raw.allowCustomizeSidebar : true;

  return {
    preset,
    allowedItems,
    ...(defaultOrder ? { defaultOrder } : {}),
    ...(defaultHidden.length > 0 ? { defaultHidden } : {}),
    ...(allowedCollections !== undefined ? { allowedCollections } : {}),
    allowCustomizeSidebar,
  };
}

/** Validates and normalizes a CustomSidebarMode; returns null if missing a valid name/id. */
function normalizeSavedMode(input: unknown, index: number): CustomSidebarMode | null {
  if (typeof input !== "object" || input === null) return null;
  const raw = input as Record<string, unknown>;
  const name = typeof raw.name === "string" ? raw.name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > SAVED_MODE_NAME_MAX) return null;
  const rawId = typeof raw.id === "string" ? raw.id.trim() : "";
  const id = rawId && rawId.length <= 64 ? rawId : `mode-${index + 1}`;
  const order = dedupeItems(raw.order);
  const hidden = dedupeItems(raw.hidden);
  const collectionOrder = raw.collectionOrder !== undefined ? dedupeStrings(raw.collectionOrder) : undefined;
  const hiddenCollections = raw.hiddenCollections !== undefined ? dedupeStrings(raw.hiddenCollections) : undefined;
  return {
    id,
    name,
    order,
    hidden,
    ...(collectionOrder && collectionOrder.length > 0 ? { collectionOrder } : {}),
    ...(hiddenCollections && hiddenCollections.length > 0 ? { hiddenCollections } : {}),
  };
}

/** Validates and normalizes a UserSidebarPreference, capping saved modes and filtering unknown item IDs. */
export function normalizeUserSidebarPreference(input: unknown): UserSidebarPreference {
  const raw = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const rawMode = typeof raw.mode === "string" ? raw.mode.trim() : "";
  const mode = rawMode && rawMode.length <= 64 ? rawMode : "advanced";
  const order = dedupeItems(raw.order);
  const hidden = dedupeItems(raw.hidden);
  const collectionOrder = raw.collectionOrder !== undefined ? dedupeStrings(raw.collectionOrder) : undefined;
  const hiddenCollections = raw.hiddenCollections !== undefined ? dedupeStrings(raw.hiddenCollections) : undefined;

  let savedModes: CustomSidebarMode[] | undefined;
  if (Array.isArray(raw.savedModes)) {
    const seenIds = new Set<string>();
    const list: CustomSidebarMode[] = [];
    for (let i = 0; i < raw.savedModes.length && list.length < MAX_SAVED_SIDEBAR_MODES; i += 1) {
      const normalized = normalizeSavedMode(raw.savedModes[i], i);
      if (!normalized || seenIds.has(normalized.id)) continue;
      seenIds.add(normalized.id);
      list.push(normalized);
    }
    if (list.length > 0) savedModes = list;
  }

  return {
    mode,
    order,
    hidden,
    ...(collectionOrder && collectionOrder.length > 0 ? { collectionOrder } : {}),
    ...(hiddenCollections && hiddenCollections.length > 0 ? { hiddenCollections } : {}),
    ...(savedModes ? { savedModes } : {}),
  };
}

/** Builds a UserSidebarPreference for applying a prebuilt workspace preset. */
export function preferenceForPreset(
  preset: SidebarPresetId,
  existing?: Partial<UserSidebarPreference> | null,
): UserSidebarPreference {
  const presetSet = new Set<SidebarItemId>(SIDEBAR_PRESETS[preset].items);
  const hidden = SIDEBAR_ITEM_IDS.filter((id) => !presetSet.has(id));
  return normalizeUserSidebarPreference({
    mode: preset,
    order: [...SIDEBAR_ITEM_IDS],
    hidden,
    ...(existing?.collectionOrder ? { collectionOrder: existing.collectionOrder } : {}),
    ...(existing?.hiddenCollections ? { hiddenCollections: existing.hiddenCollections } : {}),
    ...(existing?.savedModes ? { savedModes: existing.savedModes } : {}),
  });
}

/** Whether every item in `preset` is allowed by `policy` (true when no policy restricts the user). */
export function isPresetCompatibleWithPolicy(
  preset: SidebarPresetId,
  policy: RoleSidebarPolicy | null | undefined,
): boolean {
  if (!policy) return true;
  const normalized = normalizeSidebarPolicy(policy);
  const allowed = new Set<SidebarItemId>(normalized.allowedItems);
  return SIDEBAR_PRESETS[preset].items.every((id) => allowed.has(id));
}

/**
 * Resolves the effective sidebar layout from a role's policy and a user's
 * saved preferences.
 *
 * Security / RBAC invariant:
 * An item NOT in `policy.allowedItems` can NEVER appear in `visible` OR `hidden`
 * regardless of what `preference` asks for.
 */
export function resolveEffectiveSidebar(
  policy: RoleSidebarPolicy | null | undefined,
  preference: UserSidebarPreference | null | undefined,
): EffectiveSidebar {
  const normalizedPolicy = policy ? normalizeSidebarPolicy(policy) : null;
  const allowedList: SidebarItemId[] = normalizedPolicy ? normalizedPolicy.allowedItems : [...SIDEBAR_ITEM_IDS];
  const allowedSet = new Set<SidebarItemId>(allowedList);
  const disallowed = SIDEBAR_ITEM_IDS.filter((id) => !allowedSet.has(id));
  const canCustomize = normalizedPolicy ? normalizedPolicy.allowCustomizeSidebar : true;

  // Base order: role's defaultOrder first, then remaining allowedItems, then any canonical items in allowedSet.
  const baseOrder: SidebarItemId[] = [];
  const pushUnique = (id: SidebarItemId) => {
    if (allowedSet.has(id) && !baseOrder.includes(id)) baseOrder.push(id);
  };
  for (const id of normalizedPolicy?.defaultOrder ?? []) pushUnique(id);
  for (const id of allowedList) pushUnique(id);
  for (const id of SIDEBAR_ITEM_IDS) pushUnique(id);

  const allowedCollections = normalizedPolicy?.allowedCollections ?? null;

  if (!canCustomize || !preference) {
    const hiddenSet = new Set<SidebarItemId>((normalizedPolicy?.defaultHidden ?? []).filter((id) => allowedSet.has(id)));
    if (hiddenSet.size >= baseOrder.length && baseOrder.length > 0) {
      const keep: SidebarItemId = allowedSet.has("home") ? "home" : baseOrder[0]!;
      hiddenSet.delete(keep);
    }
    return {
      visible: baseOrder.filter((id) => !hiddenSet.has(id)),
      hidden: baseOrder.filter((id) => hiddenSet.has(id)),
      disallowed,
      allowed: baseOrder,
      canCustomize,
      mode: normalizedPolicy?.preset ?? "advanced",
      collectionOrder: [],
      hiddenCollections: [],
      allowedCollections,
    };
  }

  const pref = normalizeUserSidebarPreference(preference);

  // If the preference names a preset with empty order & hidden (e.g. a minimal `{ mode: "simple", order: [], hidden: [] }`),
  // derive hidden items from the preset automatically.
  let prefOrder = pref.order;
  let prefHidden = pref.hidden;
  if (isSidebarPresetId(pref.mode) && prefOrder.length === 0 && prefHidden.length === 0) {
    const presetSet = new Set<SidebarItemId>(SIDEBAR_PRESETS[pref.mode].items);
    prefHidden = baseOrder.filter((id) => !presetSet.has(id));
  }

  // Merge user's order with baseOrder so newly added canonical items always appear safely at the end.
  const ordered: SidebarItemId[] = [];
  for (const id of prefOrder) {
    if (allowedSet.has(id) && !ordered.includes(id)) ordered.push(id);
  }
  for (const id of baseOrder) {
    if (!ordered.includes(id)) ordered.push(id);
  }

  const hiddenSet = new Set<SidebarItemId>(prefHidden.filter((id) => allowedSet.has(id)));
  if (hiddenSet.size >= ordered.length && ordered.length > 0) {
    const keep: SidebarItemId = allowedSet.has("home") ? "home" : ordered[0]!;
    hiddenSet.delete(keep);
  }

  const visible = ordered.filter((id) => !hiddenSet.has(id));
  const hidden = ordered.filter((id) => hiddenSet.has(id));

  return {
    visible,
    hidden,
    disallowed,
    allowed: ordered,
    canCustomize,
    mode: pref.mode,
    collectionOrder: pref.collectionOrder ?? [],
    hiddenCollections: pref.hiddenCollections ?? [],
    allowedCollections,
  };
}
