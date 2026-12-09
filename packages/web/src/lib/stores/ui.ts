import { create } from "zustand";
import { persist } from "zustand/middleware";
import { isThemeId } from "@galley/core/themes";
import { DEFAULT_SIDEBAR, readSidebarPreference, type SidebarPreference } from "@galley/core/install/accounts";
import { isAppLanguage, type AppLanguage } from "../language";
import type { ThemeSetting } from "../theme";

export type { ThemeSetting } from "../theme";
export type PreviewMode = "proposed" | "live" | "split";
/** The width the preview draws a page at (features/preview/PreviewToolbar WIDTHS). */
export type PreviewWidth = "desktop" | "tablet" | "phone";
const PREVIEW_WIDTHS: readonly PreviewWidth[] = ["desktop", "tablet", "phone"];

/** Where these preferences are kept; public/theme.js reads the theme from it before the app paints. */
export const UI_STORAGE_KEY = "galley.ui";

interface UiStore {
  theme: ThemeSetting;
  /**
   * The person chose the theme in this browser. On a hosted install that
   * makes it theirs: the install's own setting no longer replaces it (see
   * lib/theme.ts). Local mode keeps the theme in the server's settings and
   * ignores this.
   */
  themeChosen: boolean;
  /**
   * The theme (Quiet, Plate, Desk or another, by id) this browser shows.
   * In local mode and the desktop app a copy of the server's default (App
   * settings); on a hosted install the person's own once `lookChosen`
   * (lib/themes/choice.ts). Null: the install's default.
   */
  look: string | null;
  lookChosen: boolean;
  /**
   * The language the person chose for the app's screens, and on a hosted
   * install the default an owner set for everyone who hasn't, as this browser
   * last knew them (null: none). Both live on the server (lib/language.ts
   * `SavedLanguage`); these copies only let the app open in the right
   * language before it answers.
   */
  language: AppLanguage | null;
  installLanguage: AppLanguage | null;
  /** Sidebar shows icons only. Forced below 1024 px by CSS regardless. */
  sidebarCollapsed: boolean;
  /** The site sidebar's views and arrangement, where no account keeps them (app/views.ts). */
  sidebar: SidebarPreference;
  /** Pixel widths of fixed panes, keyed "splitId.paneId". */
  paneSizes: Record<string, number>;
  /** Collapsed panes, keyed "splitId.paneId". */
  collapsed: Record<string, boolean>;
  previewMode: PreviewMode;
  previewWidth: PreviewWidth;
  /** The person chose a theme. */
  setTheme: (theme: ThemeSetting) => void;
  /** Show the theme the server's settings hold, without making it this browser's own choice. */
  followTheme: (theme: ThemeSetting) => void;
  /** The person chose a theme (null: go back to the install's default). */
  setLook: (look: string | null) => void;
  /** Show the install's default theme without making it this browser's own choice. */
  followLook: (look: string | null) => void;
  setLanguage: (language: AppLanguage | null) => void;
  setInstallLanguage: (language: AppLanguage | null) => void;
  toggleSidebar: () => void;
  setSidebar: (sidebar: SidebarPreference) => void;
  setPaneSize: (key: string, size: number) => void;
  setCollapsed: (key: string, collapsed: boolean) => void;
  setPreviewMode: (mode: PreviewMode) => void;
  setPreviewWidth: (width: PreviewWidth) => void;
}

/** Local preferences, persisted to localStorage so the app opens the way it was left. */
export const useUi = create<UiStore>()(
  persist(
    (set, get) => ({
      theme: "system",
      themeChosen: false,
      look: null,
      lookChosen: false,
      language: null,
      installLanguage: null,
      sidebarCollapsed: false,
      sidebar: DEFAULT_SIDEBAR,
      paneSizes: {},
      collapsed: {},
      previewMode: "proposed",
      previewWidth: "desktop",
      setTheme: (theme) => set({ theme, themeChosen: true }),
      followTheme: (theme) => set({ theme }),
      setLook: (look) => set({ look, lookChosen: look !== null }),
      followLook: (look) => set({ look }),
      setLanguage: (language) => set({ language }),
      setInstallLanguage: (installLanguage) => set({ installLanguage }),
      toggleSidebar: () => set({ sidebarCollapsed: !get().sidebarCollapsed }),
      setSidebar: (sidebar) => set({ sidebar }),
      setPaneSize: (key, size) => set({ paneSizes: { ...get().paneSizes, [key]: Math.round(size) } }),
      setCollapsed: (key, collapsed) => set({ collapsed: { ...get().collapsed, [key]: collapsed } }),
      setPreviewMode: (previewMode) => set({ previewMode }),
      setPreviewWidth: (previewWidth) => set({ previewWidth }),
    }),
    {
      name: UI_STORAGE_KEY,
      version: 2,
      // Version 1 had no record of a choice. A theme other than the default
      // was somebody's choice (or the server's, which is the same thing to
      // the person), so it stays; the default keeps following the install.
      // What was stored is read back only as far as it holds: a theme id that isn't one is no theme (the default), never a crash.
      merge: (persisted, current) => {
        const stored = (typeof persisted === "object" && persisted !== null ? persisted : {}) as Partial<UiStore>;
        const look = isThemeId(stored.look) ? stored.look : null;
        const previewWidth = PREVIEW_WIDTHS.includes(stored.previewWidth as PreviewWidth) ? (stored.previewWidth as PreviewWidth) : current.previewWidth;
        const language = isAppLanguage(stored.language) ? stored.language : null;
        const installLanguage = isAppLanguage(stored.installLanguage) ? stored.installLanguage : null;
        return { ...current, ...stored, look, lookChosen: look !== null && stored.lookChosen === true, previewWidth, language, installLanguage, sidebar: readSidebarPreference(stored.sidebar) };
      },
      migrate: (persisted, version) => {
        const state = (persisted ?? {}) as Partial<UiStore>;
        if (version < 2) return { ...state, themeChosen: state.theme !== undefined && state.theme !== "system" } as UiStore;
        return state as UiStore;
      },
    },
  ),
);
