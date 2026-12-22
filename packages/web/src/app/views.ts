/**
 * A person's own site sidebar: the views they choose from (the app's
 * built-in ones and those they saved) and their own arrangement, made by
 * moving and hiding rows. The decisions are pure functions over the kept
 * preference (core's `SidebarPreference`); the hooks at the end keep it with
 * the account on a hosted install, otherwise in this browser.
 *
 * Arranging only orders and hides the rows it is given: a screen the
 * person's role or custom role leaves out never reaches it (nav.ts
 * `siteScreens`), so no view or arrangement brings one back.
 */
import { useCallback } from "react";
import type { Collection } from "@galley/core/types";
import { DEFAULT_SIDEBAR, SIDEBAR_LIMITS, collectionRowKey, readSidebarPreference, sameViewName, sidebarViewName, type SidebarLayout, type SidebarPreference, type SidebarShowing } from "@galley/core/install/accounts";
import { api, errorShape } from "@/lib/api";
import { coalesce } from "@/lib/coalesce";
import { currentIntl, message, type Descriptor } from "@/lib/intl";
import { accountOf } from "@/lib/may";
import { useMeta } from "@/lib/stores/meta";
import { notify } from "@/lib/stores/toasts";
import { useUi } from "@/lib/stores/ui";
import { SITE_SCREENS, type SiteScreen, type SiteScreenId } from "./nav";

/** The sidebar's groups a row moves within: beside Proof, Content, Site, and the Site settings sub-list. */
export type RowGroup = "top" | "content" | "site" | "settings";
const ROW_GROUPS: readonly RowGroup[] = ["top", "content", "site", "settings"];

/** A row a person can move and hide. Search, Site home and Proof are fixed, never rows. */
export interface Row {
  /** A screen's id, or a collection's `collectionRowKey`. */
  key: string;
  group: RowGroup;
}

export type SidebarRow = Row & ({ screen: SiteScreen; collection?: never } | { collection: Collection; screen?: never });

export interface IndexedSidebarRow {
  row: SidebarRow;
  index: number;
}

export type ContentNavEntry =
  | { kind: "row"; row: SidebarRow; index: number }
  | { kind: "parent"; row: SidebarRow; index: number; children: IndexedSidebarRow[] }
  | { kind: "group"; name: string; children: IndexedSidebarRow[] };

/**
 * Organises visible content rows into standalone rows, parent collections with
 * nested children, and named collapsible groups. Only ungrouped collections can
 * act as parents, which prevents cycles and self-parenting.
 */
export function groupContentRows(rows: readonly SidebarRow[]): ContentNavEntry[] {
  const parentByKey = new Map<string, number>();
  rows.forEach((row, index) => {
    if (!row.collection || row.collection.group?.trim()) return;
    const idKey = row.collection.id.trim().toLowerCase();
    if (idKey && !parentByKey.has(idKey)) parentByKey.set(idKey, index);
  });
  rows.forEach((row, index) => {
    if (!row.collection || row.collection.group?.trim()) return;
    const labelKey = row.collection.label.trim().toLowerCase();
    if (labelKey && !parentByKey.has(labelKey)) parentByKey.set(labelKey, index);
  });

  const parentChildren = new Map<number, IndexedSidebarRow[]>();
  const groupsByKey = new Map<string, { name: string; firstIndex: number; children: IndexedSidebarRow[] }>();
  const groupAtIndex = new Map<number, { name: string; children: IndexedSidebarRow[] }>();
  const consumed = new Set<number>();

  rows.forEach((row, index) => {
    if (!row.collection) return;
    const rawGroup = row.collection.group?.trim();
    if (!rawGroup) return;
    const key = rawGroup.toLowerCase();
    const parentIndex = parentByKey.get(key);
    if (parentIndex !== undefined && parentIndex !== index) {
      const list = parentChildren.get(parentIndex) ?? [];
      list.push({ row, index });
      parentChildren.set(parentIndex, list);
      consumed.add(index);
      return;
    }
    const existing = groupsByKey.get(key);
    if (existing) {
      existing.children.push({ row, index });
      consumed.add(index);
    } else {
      const entry = { name: rawGroup, firstIndex: index, children: [{ row, index }] };
      groupsByKey.set(key, entry);
      groupAtIndex.set(index, entry);
    }
  });

  const entries: ContentNavEntry[] = [];
  rows.forEach((row, index) => {
    if (consumed.has(index)) return;
    const group = groupAtIndex.get(index);
    if (group) {
      entries.push({ kind: "group", name: group.name, children: group.children });
      return;
    }
    const children = parentChildren.get(index);
    if (children && children.length > 0) {
      entries.push({ kind: "parent", row, index, children });
      return;
    }
    entries.push({ kind: "row", row, index });
  });
  return entries;
}

interface BuiltInView {
  id: string;
  name: Descriptor;
  /** The screens it shows; null: every one. Collections always show. */
  shows: readonly SiteScreenId[] | null;
}

/** The app's own views. The first is the default (core `DEFAULT_SIDEBAR`). */
export const BUILT_IN_VIEWS = [
  { id: "everything", name: /* i18n: Sidebar view menu: the built-in view that shows every screen. Sidebar view is the arrangement of the site's sidebar. */ message({ id: "wo910ab4", defaultMessage: "Everything" }), shows: null },
  { id: "simple", name: /* i18n: Sidebar view menu: a built-in view with only the content and Media, for people who mostly write. */ message({ id: "tu0ylbpw", defaultMessage: "Simple" }), shows: ["media"] },
  { id: "marketing", name: /* i18n: Sidebar view menu: a built-in view for marketing work (Media, Forms, Brand, Search & AI, Languages, Redirects). Keep “&” or the language's “and”. */ message({ id: "esft6h7b", defaultMessage: "Content & Marketing" }), shows: ["media", "forms", "brand", "visibility", "languages", "redirects"] },
  { id: "review", name: /* i18n: Sidebar view menu: a built-in view for publishing and checking (Version history, Media, Forms, Online). Keep “&” or the language's “and”. */ message({ id: "ulwyn2wh", defaultMessage: "Publisher & Review" }), shows: ["history", "media", "forms", "online"] },
] as const satisfies readonly BuiltInView[];

const SCREEN_ROWS: readonly string[] = SITE_SCREENS.filter((screen) => screen.place !== "palette").map((screen) => screen.id);

/**
 * A site's rows in their default order: the screens beside Proof; the
 * collections of entries, then Media and Forms, then the other collections;
 * the site's screens; the Site settings sub-list.
 */
export function sidebarRows(screens: readonly SiteScreen[], collections: readonly Collection[]): SidebarRow[] {
  const screenRows = (group: RowGroup): SidebarRow[] => screens.filter((screen) => screen.place === group).map((screen) => ({ key: screen.id, group, screen }));
  const collectionRows = (entries: boolean): SidebarRow[] =>
    collections.filter((collection) => (collection.kind === "entries") === entries).map((collection) => ({ key: collectionRowKey(collection.id), group: "content", collection }));
  return [...screenRows("top"), ...collectionRows(true), ...screenRows("content"), ...collectionRows(false), ...screenRows("site"), ...screenRows("settings")];
}

/** The view showing as this app reads it: a built-in one it doesn't have (a newer app's), or a saved one that's gone, is Everything. */
export function showingNow(preference: SidebarPreference): SidebarShowing {
  const { showing } = preference;
  if (showing.kind === "custom") return showing;
  const there = showing.kind === "saved" ? preference.saved.some((view) => view.name === showing.name) : BUILT_IN_VIEWS.some((view) => view.id === showing.id);
  return there ? showing : DEFAULT_SIDEBAR.showing;
}

/** The layout showing. A built-in view hides the screens it doesn't list. */
export function layoutOf(preference: SidebarPreference): SidebarLayout {
  const showing = showingNow(preference);
  if (showing.kind === "custom") return preference.custom;
  if (showing.kind === "saved") {
    const view = preference.saved.find((candidate) => candidate.name === showing.name);
    return view ? { order: view.order, hidden: view.hidden } : preference.custom;
  }
  const shows: readonly string[] | null = BUILT_IN_VIEWS.find((view) => view.id === showing.id)?.shows ?? null;
  return { order: [], hidden: shows ? SCREEN_ROWS.filter((id) => !shows.includes(id)) : [] };
}

export interface Arranged<R extends Row> {
  /** Each group's shown rows, in the person's order. */
  shown: Record<RowGroup, R[]>;
  /** The rows they hid, in the default order: the Hidden tray. */
  hidden: R[];
}

/** One group's rows (shown and hidden) in the person's order: a row the order doesn't name sits right after the row before it by default. */
function ordered<R extends Row>(group: readonly R[], order: readonly string[]): R[] {
  const rank = new Map(order.map((key, index) => [key, index]));
  const placed = group.filter((row) => rank.has(row.key)).sort((a, b) => (rank.get(a.key) ?? 0) - (rank.get(b.key) ?? 0));
  group.forEach((row, index) => {
    if (rank.has(row.key)) return;
    const before = index === 0 ? undefined : group[index - 1];
    placed.splice(before ? placed.indexOf(before) + 1 : 0, 0, row);
  });
  return placed;
}

function inGroup<R extends Row>(rows: readonly R[], group: RowGroup): R[] {
  return rows.filter((row) => row.group === group);
}

/** Orders and splits the rows it is given, and only those: keys it doesn't know are ignored. */
export function arrange<R extends Row>(rows: readonly R[], layout: SidebarLayout): Arranged<R> {
  const hidden = new Set(layout.hidden);
  const shown = {} as Record<RowGroup, R[]>;
  for (const group of ROW_GROUPS) shown[group] = ordered(inGroup(rows, group), layout.order).filter((row) => !hidden.has(row.key));
  return { shown, hidden: rows.filter((row) => hidden.has(row.key)) };
}

/** An edit is the person's own arrangement: started from the layout showing, which it then replaces. */
function edit(preference: SidebarPreference, change: (layout: SidebarLayout) => SidebarLayout | null): SidebarPreference {
  const custom = change(layoutOf(preference));
  return custom ? { ...preference, showing: { kind: "custom" }, custom } : preference;
}

/**
 * `order` naming every row of `group` (as it shows now): a row it didn't name
 * goes in right after the row shown before it. Nothing already named moves,
 * so keys these rows don't include (another site's collections, a screen
 * this person doesn't have) keep their places among everything else.
 */
function naming(order: readonly string[], group: readonly Row[], rows: readonly Row[]): string[] {
  const next = withRoom(order, rows, group.length);
  group.forEach((row, index) => {
    if (next.includes(row.key)) return;
    const before = group
      .slice(0, index)
      .reverse()
      .find((candidate) => next.includes(candidate.key));
    next.splice(before ? next.indexOf(before.key) + 1 : 0, 0, row.key);
  });
  return next;
}

/**
 * `order` with room for `wanted` more keys within SIDEBAR_LIMITS.keys: keys
 * none of `rows` has (other sites' collections, in this browser) go first,
 * the earliest first.
 */
function withRoom(order: readonly string[], rows: readonly Row[], wanted: number): string[] {
  const mine = new Set(rows.map((row) => row.key));
  let over = order.length + wanted - SIDEBAR_LIMITS.keys;
  return order.filter((key) => {
    if (over <= 0 || mine.has(key)) return true;
    over -= 1;
    return false;
  });
}

/** Moves a row past the nearest shown row above (-1) or below (1) it in its group; at the group's end, nothing changes. Only the two rows change places. */
export function moveRow(preference: SidebarPreference, rows: readonly Row[], key: string, by: -1 | 1): SidebarPreference {
  return edit(preference, (layout) => {
    const row = rows.find((candidate) => candidate.key === key);
    if (!row || layout.hidden.includes(key)) return null;
    const group = ordered(inGroup(rows, row.group), layout.order);
    const shown = group.filter((candidate) => !layout.hidden.includes(candidate.key));
    const past = shown[shown.indexOf(row) + by];
    if (!past) return null;
    const order = naming(layout.order, group, rows);
    const [at, other] = [order.indexOf(row.key), order.indexOf(past.key)];
    order[at] = past.key;
    order[other] = row.key;
    return { order, hidden: layout.hidden };
  });
}

/** Puts a row just before `before` (null: at the end of its group). A drop on another group's row changes nothing; only the dropped row moves. */
export function dropRow(preference: SidebarPreference, rows: readonly Row[], key: string, before: string | null): SidebarPreference {
  return edit(preference, (layout) => {
    const row = rows.find((candidate) => candidate.key === key);
    const target = before === null ? null : rows.find((candidate) => candidate.key === before);
    if (!row || target === undefined || target === row || (target && target.group !== row.group)) return null;
    const group = ordered(inGroup(rows, row.group), layout.order);
    const at = group.indexOf(row);
    if (target ? group[at + 1] === target : at === group.length - 1) return null;
    const order = naming(layout.order, group, rows).filter((candidate) => candidate !== key);
    const last = group.filter((candidate) => candidate !== row).at(-1);
    order.splice(target ? order.indexOf(target.key) : last ? order.indexOf(last.key) + 1 : order.length, 0, key);
    return { order, hidden: layout.hidden };
  });
}

export function hideRow(preference: SidebarPreference, key: string): SidebarPreference {
  return edit(preference, (layout) => (layout.hidden.includes(key) ? null : { order: layout.order, hidden: [...layout.hidden, key] }));
}

export function showRow(preference: SidebarPreference, key: string): SidebarPreference {
  return edit(preference, (layout) => (layout.hidden.includes(key) ? { order: layout.order, hidden: layout.hidden.filter((hidden) => hidden !== key) } : null));
}

/** Shows another view. The person's own arrangement stays, to come back to. */
export function chooseView(preference: SidebarPreference, showing: SidebarShowing): SidebarPreference {
  return { ...preference, showing };
}

/** Whether the person has an arrangement of their own to offer beside the views. */
export function hasCustom(preference: SidebarPreference): boolean {
  return preference.showing.kind === "custom" || preference.custom.order.length > 0 || preference.custom.hidden.length > 0;
}

/** The saved view with this name, whatever its case. */
export function savedNamed(preference: SidebarPreference, name: string): SidebarPreference["saved"][number] | undefined {
  return preference.saved.find((view) => sameViewName(view.name, name));
}

/**
 * Saves the layout showing under `name` (tidied) and shows it; a view of the
 * same name, whatever its case, is replaced. Nothing changes for a name that
 * doesn't read, or when there's no room: past the limit of views, or of the
 * preference's size.
 */
export function saveView(preference: SidebarPreference, raw: string): SidebarPreference {
  const name = sidebarViewName(raw);
  if (!name) return preference;
  const same = savedNamed(preference, name);
  if (!same && preference.saved.length >= SIDEBAR_LIMITS.views) return preference;
  const { order, hidden } = layoutOf(preference);
  const view = { name, order, hidden };
  const saved = same ? preference.saved.map((candidate) => (candidate === same ? view : candidate)) : [...preference.saved, view];
  const next: SidebarPreference = { ...preference, saved, showing: { kind: "saved", name } };
  return JSON.stringify(next).length <= SIDEBAR_LIMITS.size ? next : preference;
}

/** Deletes a saved view. When it is showing, its layout becomes the person's own, so nothing moves. */
export function deleteView(preference: SidebarPreference, name: string): SidebarPreference {
  const view = preference.saved.find((candidate) => candidate.name === name);
  if (!view) return preference;
  const saved = preference.saved.filter((candidate) => candidate !== view);
  const showing = preference.showing.kind === "saved" && preference.showing.name === name;
  return showing ? { showing: { kind: "custom" }, custom: { order: view.order, hidden: view.hidden }, saved } : { ...preference, saved };
}

/* i18n: Toast title when the sidebar's arrangement couldn't be saved to the person's account; the
   sidebar goes back to what was saved. */
const NOT_SAVED = message({ id: "bitlsubk", defaultMessage: "Couldn’t save your sidebar" });

// One save in flight; changes made meanwhile go in one request after it, with whatever shows by then.
const sendToAccount = coalesce(async () => {
  const account = accountOf(useMeta.getState().meta);
  if (!account) return;
  try {
    await api("PATCH /api/account", { body: { sidebar: account.sidebar ?? null } });
  } catch (caught) {
    notify({ tone: "danger", title: currentIntl().formatMessage(NOT_SAVED), body: errorShape(caught).message });
    void useMeta.getState().load();
  }
});

/**
 * The person's sidebar and how to change it. With an account on a hosted
 * install it is theirs on the server: a change shows at once and is sent
 * after; refused, a toast says so and what the server holds comes back.
 * Everywhere else this browser keeps it.
 */
export function useSidebarPreference(): readonly [SidebarPreference, (next: SidebarPreference) => void] {
  const kept = useMeta((s) => {
    const account = accountOf(s.meta);
    return account ? (account.sidebar ?? DEFAULT_SIDEBAR) : null;
  });
  const local = useUi((s) => s.sidebar);
  const save = useCallback((wanted: SidebarPreference) => {
    // Held to the limits the server checks, so what is sent is never refused for its size or shape.
    const next = readSidebarPreference(wanted);
    if (accountOf(useMeta.getState().meta)) {
      useMeta.setState((state) => (state.meta?.account ? { meta: { ...state.meta, account: { ...state.meta.account, sidebar: next } } } : state));
      void sendToAccount();
    } else useUi.getState().setSidebar(next);
  }, []);
  return [kept ?? local, save] as const;
}
