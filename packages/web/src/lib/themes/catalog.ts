/// <reference types="vite/client" />
/**
 * Every theme this app can show, and where each comes from:
 *   builtin    Quiet, Plate and Desk (with a white-label brand's accent as their pencil)
 *   community  the repository's themes/ folder, bundled when the app was built (no network)
 *   saved      saved for everyone here, on the server
 *   plugin     added by a plugin
 *   mine       saved for me only, in this browser (a hosted install)
 * Every one is checked before it is listed; one that fails is left out.
 */
import { checkTheme, knownThemes, type PluginTheme, type ThemeFile } from "@galley/core/themes";
import { currentIntl, message, type Descriptor } from "../intl";

export type ThemeOrigin = "builtin" | "community" | "saved" | "plugin" | "mine";

export interface ListedTheme {
  theme: ThemeFile;
  origin: ThemeOrigin;
  plugin?: string;
}

/** The community folder, read when the app is built. */
const COMMUNITY_FILES = import.meta.glob<ThemeFile>("../../../../../themes/*.json", { eager: true, import: "default" });

export const COMMUNITY_THEMES: ThemeFile[] = Object.values(COMMUNITY_FILES)
  .map((file) => checkTheme(file))
  .filter((check) => check.ok && check.theme)
  .map((check) => check.theme!)
  .sort((a, b) => a.name.localeCompare(b.name));

const ORIGIN_MESSAGES = {
  // i18n: Where a theme in the list comes from: it is one of the app's own (Quiet, Plate, Desk).
  builtin: message({ id: "wcyp3vw8", defaultMessage: "Comes with the app" }),
  // i18n: Where a theme in the list comes from: shared by other people in Galley's community folder.
  community: message({ id: "t9wga2jg", defaultMessage: "From the community" }),
  // i18n: Where a theme in the list comes from: saved on this editor for everyone who signs in to it.
  saved: message({ id: "thbpdf0z", defaultMessage: "Saved for everyone here" }),
  // i18n: Where a theme in the list comes from: added by a plugin.
  plugin: message({ id: "vhmkx2lc", defaultMessage: "From a plugin" }),
  // i18n: Where a theme in the list comes from: saved by the person signed in, for themselves only.
  mine: message({ id: "r0xmtrnw", defaultMessage: "Saved for me" }),
} satisfies Record<ThemeOrigin, Descriptor>;

/** Where each theme comes from, in words. Each reads in the language showing when it is read. */
export const ORIGIN_WORDS: Readonly<Record<ThemeOrigin, string>> = {
  get builtin() {
    return currentIntl().formatMessage(ORIGIN_MESSAGES.builtin);
  },
  get community() {
    return currentIntl().formatMessage(ORIGIN_MESSAGES.community);
  },
  get saved() {
    return currentIntl().formatMessage(ORIGIN_MESSAGES.saved);
  },
  get plugin() {
    return currentIntl().formatMessage(ORIGIN_MESSAGES.plugin);
  },
  get mine() {
    return currentIntl().formatMessage(ORIGIN_MESSAGES.mine);
  },
};

/**
 * The list in the order the picker shows it: the built-ins, then saved for
 * everyone, plugins', mine, and the community's last. An id appears once:
 * the first source wins, so nothing can stand in for a built-in or for what
 * was saved here.
 */
export function listThemes(input: { brandAccent?: string | null; saved: ThemeFile[]; plugins: PluginTheme[]; mine: ThemeFile[]; community?: ThemeFile[] }): ListedTheme[] {
  const known = knownThemes({ brand: { accent: input.brandAccent ?? null }, saved: input.saved, plugins: input.plugins });
  const out: ListedTheme[] = known.map((entry) => ({ theme: entry.theme, origin: entry.source, ...(entry.plugin ? { plugin: entry.plugin } : {}) }));
  const taken = new Set(out.map((entry) => entry.theme.id));

  for (const [origin, themes] of [["mine", input.mine], ["community", input.community ?? COMMUNITY_THEMES]] as const) {
    for (const theme of themes) {
      if (taken.has(theme.id)) continue;
      taken.add(theme.id);
      out.push({ theme, origin });
    }
  }
  return out;
}
