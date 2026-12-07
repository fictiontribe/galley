import { currentIntl, message, type Descriptor } from "@/lib/intl";

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

// i18n: The Control key as printed on keyboards, in keyboard shortcuts (Windows and Linux). Keep it as short as the key's label.
const CTRL = message({ id: "aplclpqt", defaultMessage: "Ctrl" });
// i18n: The Alt key as printed on keyboards, in keyboard shortcuts (Windows and Linux). Keep it as short as the key's label.
const ALT = message({ id: "a90fdm5x", defaultMessage: "Alt" });

/** Symbols read the same everywhere; the names printed on keys are words a language may print its own way. */
const NAMES: Record<string, string | Descriptor> = {
  mod: IS_MAC ? "⌘" : CTRL,
  shift: "⇧",
  alt: IS_MAC ? "⌥" : ALT,
  enter: "↵",
  // i18n: The Escape key as printed on keyboards, in keyboard shortcuts. Keep it as short as the key's label.
  escape: message({ id: "z5hos0gc", defaultMessage: "Esc" }),
  up: "↑",
  down: "↓",
};

/** The platform's name for a key: "mod" → ⌘ or Ctrl. */
export function keyName(key: string): string {
  const name = NAMES[key] ?? key;
  return typeof name === "string" ? name : currentIntl().formatMessage(name);
}

export interface KbdProps {
  /** Keys pressed together: ["mod", "K"]. */
  keys: string[];
  className?: string;
}

export function Kbd({ keys, className }: KbdProps) {
  return (
    <span className={className ? `app-kbd-group ${className}` : "app-kbd-group"}>
      {keys.map((key) => (
        <kbd key={key} className="g-kbd">
          {keyName(key)}
        </kbd>
      ))}
    </span>
  );
}
