/**
 * The sidebar as its icon rail. The person's own choice (the collapse
 * button) holds everywhere; besides, below 1200 px the editor, Proof and the
 * form builder open with the rail, since they need the width more than the
 * sidebar's words. The expand button stays there, and opening the full
 * sidebar on such a screen holds until it is folded again or the app
 * reloads. Below 1024 px CSS keeps the rail regardless (styles/app.css).
 */
import { useCallback, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { create } from "zustand";
import { useUi } from "@/lib/stores/ui";

export const RAIL_QUERY = "(max-width: 1199px)";
/** Below this, CSS shows the rail whatever the person chose. */
const RAIL_ALWAYS_QUERY = "(max-width: 1023px)";

/** The screens that take the rail on a narrow window. */
const WIDE_WORK = /^\/sites\/[^/]+\/(edit|proof|forms\/[^/]+)\/?$/;

export function railByDefault(pathname: string, narrow: boolean): boolean {
  return narrow && WIDE_WORK.test(pathname);
}

/** Whether the rail shows: the person folded the sidebar, or the screen takes it by default and they haven't opened it. */
export function showsRail({ collapsed, byDefault, opened }: { collapsed: boolean; byDefault: boolean; opened: boolean }): boolean {
  return collapsed || (byDefault && !opened);
}

/** Opened the full sidebar on a screen that takes the rail by default (this visit only). */
const useOpened = create<{ opened: boolean }>(() => ({ opened: false }));

function useMatches(media: string): boolean {
  return useSyncExternalStore(
    (change) => {
      if (typeof window.matchMedia !== "function") return () => undefined;
      const query = window.matchMedia(media);
      query.addEventListener("change", change);
      return () => query.removeEventListener("change", change);
    },
    () => typeof window.matchMedia === "function" && window.matchMedia(media).matches,
  );
}

export function useSidebarRail(): { rail: boolean; toggle: () => void } {
  const collapsed = useUi((s) => s.sidebarCollapsed);
  const toggleSidebar = useUi((s) => s.toggleSidebar);
  const opened = useOpened((s) => s.opened);
  const byDefault = railByDefault(useLocation().pathname, useMatches(RAIL_QUERY));
  const rail = showsRail({ collapsed, byDefault, opened });
  const toggle = useCallback(() => {
    if (!byDefault) return toggleSidebar();
    if (rail) {
      useOpened.setState({ opened: true });
      if (collapsed) toggleSidebar();
    } else useOpened.setState({ opened: false });
  }, [byDefault, rail, collapsed, toggleSidebar]);
  return { rail, toggle };
}

/** Whether the sidebar shows only its icons now: the rail, or a window too narrow for anything else. */
export function useIconsOnly(): boolean {
  const { rail } = useSidebarRail();
  return useMatches(RAIL_ALWAYS_QUERY) || rail;
}
