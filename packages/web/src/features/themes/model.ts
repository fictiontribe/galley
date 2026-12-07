/**
 * The theme editor's decisions, kept pure so they can be tested without a
 * browser: the words for each colour and switch, starting a theme from
 * another one, ids that don't collide, what an edit changes, and reading a
 * colour someone typed.
 */
import { normalizeColor } from "@galley/core/sitebrand/color";
import { SWITCHES, darkFromLight, themeIdFrom, type SeedName, type SwitchName, type ThemeFile, type ThemeMode, type ThemeSeeds } from "@galley/core/themes";
import { currentIntl, message } from "@/lib/intl";

/**
 * Each colour, in plain words, with one line on what it colours. Its name is
 * a label people learn (Paper, Ink, Pencil…), and so is its dark one.
 */
export const SEED_WORDS = {
  paper: {
    // i18n: Name of a theme color on the Themes screen: the ground this app's screens sit on. Theme color names are labels (Glossary: Themes). Short.
    label: message({ id: "k7tfp926", defaultMessage: "Paper" }),
    // i18n: The Paper theme color's name when dark mode shows. Short.
    dark: message({ id: "l2wuzt69", defaultMessage: "Dark paper" }),
    // i18n: Themes screen, under the Paper color: what it colors. Sheets are the panels on the paper; wells are sunken boxes.
    what: message({ id: "w8hjejt6", defaultMessage: "The ground everything sits on; sheets, wells and lines are drawn from it" }),
  },
  ink: {
    // i18n: Name of a theme color on the Themes screen: the color of this app's text. Theme color names are labels (Glossary: Themes). Short.
    label: message({ id: "rfk57sny", defaultMessage: "Ink" }),
    // i18n: The Ink theme color's name when dark mode shows. Short.
    dark: message({ id: "d1mh44o6", defaultMessage: "Dark ink" }),
    // i18n: Themes screen, under the Ink color: what it colors.
    what: message({ id: "etjs4ih4", defaultMessage: "Text, and every quieter text, line and edge drawn from it" }),
  },
  pencil: {
    // i18n: Name of a theme color on the Themes screen: this app's accent color. Theme color names are labels (Glossary: Themes). Short.
    label: message({ id: "f27v2v21", defaultMessage: "Pencil" }),
    // i18n: The Pencil theme color's name when dark mode shows. Short.
    dark: message({ id: "uvdb8xyv", defaultMessage: "Dark pencil" }),
    // i18n: Themes screen, under the Pencil color: what it colors. "The one action" is the main button; "the assistant’s hand" is what the assistant (the AI) marks.
    what: message({ id: "ahsoch61", defaultMessage: "The one action, where you are, focus and the assistant’s hand" }),
  },
  plate: {
    // i18n: Name of a theme color on the Themes screen: the dark sidebar's color, like an inked printing plate. Theme color names are labels (Glossary: Themes). Short.
    label: message({ id: "gdlo9erq", defaultMessage: "Plate" }),
    // i18n: The Plate theme color's name when dark mode shows. Short.
    dark: message({ id: "balb5ahc", defaultMessage: "Dark plate" }),
    // i18n: Themes screen, under the Plate color: what it colors. "When the sidebar is a plate" refers to the Sidebar choice named Plate.
    what: message({ id: "ayqu6got", defaultMessage: "The dark sidebar and status line, when the sidebar is a plate" }),
  },
  table: {
    // i18n: Name of a theme color on the Themes screen: the ground under a page shown on Proof, like a work table. Theme color names are labels (Glossary: Themes). Short.
    label: message({ id: "w8k2padv", defaultMessage: "Table" }),
    // i18n: The Table theme color's name when dark mode shows. Short.
    dark: message({ id: "ylvm68ch", defaultMessage: "Dark table" }),
    // i18n: Themes screen, under the Table color: what it colors. To proof is to check changes on Proof, the screen of changes waiting to be published.
    what: message({ id: "yg62o8ny", defaultMessage: "The ground under a page while you proof it" }),
  },
} satisfies Record<SeedName, unknown>;

export const SWITCH_WORDS = {
  sidebar: {
    // i18n: Themes screen heading of a choice: how this app's sidebar looks. Short.
    label: message({ id: "c4p0qksi", defaultMessage: "Sidebar" }),
    choices: {
      sheet: {
        // i18n: Themes screen, a Sidebar choice: the sidebar is the Paper color (a theme color's name). Short.
        label: message({ id: "qvwnqm75", defaultMessage: "Paper" }),
        // i18n: Themes screen, hint under the Sidebar choice Paper. A sheet is a raised panel.
        hint: message({ id: "cf8y7nfy", defaultMessage: "On the page’s edge; where you are is a sheet" }),
      },
      desk: {
        // i18n: Themes screen, a Sidebar choice: the sidebar is a toned desk under the page. Theme material name, a label. Short.
        label: message({ id: "hyse3dhh", defaultMessage: "Desk" }),
        // i18n: Themes screen, hint under the Sidebar choice Desk.
        hint: message({ id: "baqoqm3b", defaultMessage: "A toned desk, a step darker than the page" }),
      },
      plate: {
        // i18n: Themes screen, a Sidebar choice: the sidebar is the Plate color (a theme color's name). Short.
        label: message({ id: "e6f5spg1", defaultMessage: "Plate" }),
        // i18n: Themes screen, hint under the Sidebar choice Plate.
        hint: message({ id: "tyebjd39", defaultMessage: "An inked plate with light words" }),
      },
    },
  },
  assist: {
    // i18n: Themes screen heading of a choice: how the assistant's fields and panel look. The assistant is the AI you chat with. Short.
    label: message({ id: "m2jkpt68", defaultMessage: "Assistant" }),
    choices: {
      ruled: {
        // i18n: Themes screen, an Assistant choice: its fields have a pencil-colored edge. Short.
        label: message({ id: "drqjlewj", defaultMessage: "Ruled" }),
        // i18n: Themes screen, hint under the Assistant choice Ruled. Pencil is the theme's accent color.
        hint: message({ id: "o5e27quq", defaultMessage: "Its fields edged in pencil" }),
      },
      washed: {
        // i18n: Themes screen, an Assistant choice: its fields and panel are tinted with a wash of pencil color. Short.
        label: message({ id: "zehwxvgw", defaultMessage: "Washed" }),
        // i18n: Themes screen, hint under the Assistant choice Washed. Pencil is the theme's accent color.
        hint: message({ id: "h1xkvl0e", defaultMessage: "Its fields, pane and suggestions washed in pencil" }),
      },
    },
  },
  icons: {
    // i18n: Themes screen heading of a choice: how this app's icons look. Short.
    label: message({ id: "zgjo3exp", defaultMessage: "Icons" }),
    choices: {
      "one-tone": {
        // i18n: Themes screen, an Icons choice: icons in one color. Short.
        label: message({ id: "y2jtree4", defaultMessage: "One tone" }),
        // i18n: Themes screen, hint under the Icons choice One tone. Ink is the theme's text color.
        hint: message({ id: "chf5nqdl", defaultMessage: "One ink at rest" }),
      },
      duotone: {
        // i18n: Themes screen, an Icons choice: icons in two colors. Short.
        label: message({ id: "e1q7xdj6", defaultMessage: "Two tone" }),
        // i18n: Themes screen, hint under the Icons choice Two tone. Pencil is the theme's accent color.
        hint: message({ id: "snlhpawo", defaultMessage: "A pencil tint at rest in lists of places" }),
      },
    },
  },
  depth: {
    // i18n: Themes screen heading of a choice: how raised panels and edges look. Short.
    label: message({ id: "vdswywk5", defaultMessage: "Depth" }),
    choices: {
      soft: {
        // i18n: Themes screen, a Depth choice: thin lines and faint shadows. Short.
        label: message({ id: "xz18btzv", defaultMessage: "Soft" }),
        // i18n: Themes screen, hint under the Depth choice Soft.
        hint: message({ id: "yxtptbv5", defaultMessage: "Hairlines and a whisper of shadow" }),
      },
      lit: {
        // i18n: Themes screen, a Depth choice: sharper edges and deeper shadows, as if lit. Short.
        label: message({ id: "n86zf8q7", defaultMessage: "Lit" }),
        // i18n: Themes screen, hint under the Depth choice Lit.
        hint: message({ id: "lo9yum97", defaultMessage: "A crisp edge and a layered fall" }),
      },
    },
  },
} satisfies { [K in SwitchName]: { label: unknown; choices: Record<(typeof SWITCHES)[K][number], { label: unknown; hint: unknown }> } };

export const SWITCH_ORDER = Object.keys(SWITCHES) as SwitchName[];

/** A colour someone typed or picked, as `#RRGGBB`, or null when it can't be read as a colour. */
export function readColour(input: string): string | null {
  const text = input.trim();
  if (!text || text.length > 64) return null;
  const hex = normalizeColor(/^[0-9a-f]{6}$/i.test(text) ? `#${text}` : text);
  // Translucent colours aren't theme colours: a theme's paper can't be see-through.
  return hex && hex.length === 7 ? hex : null;
}

/** An id like the name's that no listed theme has yet: "harbour", "harbour-2", … */
export function freeId(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = themeIdFrom(name);
  if (!used.has(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base.slice(0, 32 - String(n).length - 1)}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${base.slice(0, 24)}-${Date.now().toString(36).slice(-7)}`;
}

/** The longest name a theme may have (core's themes/contract.ts). */
const NAME_LIMIT = 40;

/**
 * A name like `name` that no listed theme has: "Plate copy", "Plate copy 2", … in the language
 * showing. `name` is shortened by the words around it, so the whole stays within the limit.
 */
export function freeName(name: string, taken: Iterable<string>): string {
  const intl = currentIntl();
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  const fit = (say: (base: string) => string) => say(name.slice(0, Math.max(0, NAME_LIMIT - say("").length)));
  const first = fit((base) =>
    // i18n: The name of a new theme made from another one (a duplicate of it). {name} is that theme's name, such as “Plate copy”. The whole name may be up to 40 characters: the app shortens {name} to fit.
    intl.formatMessage({ id: "w0tgfb4z", defaultMessage: "{name} copy" }, { name: base }),
  );
  if (!used.has(first.toLowerCase())) return first;
  for (let n = 2; n < 1000; n++) {
    const candidate = fit((base) =>
      // i18n: The name of a new theme made from another one, when “{name} copy” is taken. {name} is that theme's name; {number} is 2, 3 and so on (“Plate copy 2”). The whole name may be up to 40 characters: the app shortens {name} to fit.
      intl.formatMessage({ id: "szkbqwsx", defaultMessage: "{name} copy {number}" }, { name: base, number: n }),
    );
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return first;
}

/** "Make a theme from this one": the same colours and switches, a new name and id, no author or description. */
export function themeFrom(source: ThemeFile, taken: { ids: Iterable<string>; names: Iterable<string> }): ThemeFile {
  const name = freeName(source.name, taken.names);
  const copy: ThemeFile = { contract: 1, id: freeId(name, taken.ids), name, light: { ...source.light }, switches: { ...source.switches } };
  if (source.dark) copy.dark = { ...source.dark };
  return copy;
}

/**
 * One colour changed. A theme's dark pencil is "the same pencil" unless
 * someone set it apart, so changing the pencil changes a dark pencil that
 * was the same as it.
 */
export function withSeed(theme: ThemeFile, mode: ThemeMode, seed: SeedName, value: string): ThemeFile {
  if (mode === "light") {
    const next: ThemeFile = { ...theme, light: { ...theme.light, [seed]: value } };
    if (seed === "pencil" && theme.dark && theme.dark.pencil === theme.light.pencil) next.dark = { ...theme.dark, pencil: value };
    return next;
  }
  const dark: ThemeSeeds = { ...(theme.dark ?? darkFromLight(theme.light)), [seed]: value };
  return { ...theme, dark };
}

/** "Set dark colors myself" on (the derived ones become the start) or off (dark is made from light again). */
export function withOwnDark(theme: ThemeFile, own: boolean): ThemeFile {
  if (own) return theme.dark ? theme : { ...theme, dark: darkFromLight(theme.light) };
  const { dark: _dark, ...rest } = theme;
  return rest;
}

export function withSwitch(theme: ThemeFile, name: SwitchName, value: string): ThemeFile {
  return { ...theme, switches: { ...theme.switches, [name]: value } };
}

export function sameTheme(a: ThemeFile | null, b: ThemeFile | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
