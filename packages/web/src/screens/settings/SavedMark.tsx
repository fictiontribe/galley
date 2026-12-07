import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useIntl } from "react-intl";
import "./settings.css";

/** How long "Saved" stays: long enough to read, then the row is as it was. */
const SHOWN_MS = 2400;

function SavedMark({ at }: { at: number }) {
  const intl = useIntl();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!at) return;
    setShown(at);
    const timer = window.setTimeout(() => setShown(0), SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [at]);
  // The live region stays put, empty at rest; a new word inside it is announced on each save.
  return (
    <span className="app-saved" role="status">
      {shown ? (
        <span key={shown} className="app-saved__word">
          {/* i18n: Shown for a moment beside a setting that saves as it changes (App settings, Your account), and announced to screen readers: the change took effect. Keep it short. */ intl.formatMessage({ id: "eri9no82", defaultMessage: "Saved" })}
        </span>
      ) : null}
    </span>
  );
}

/**
 * "Saved" for a moment beside a control that saves as it changes. Put the
 * mark in the control's label row and call `saved()` once the change has
 * taken effect, never before.
 */
export function useSavedMark(): [mark: ReactNode, saved: () => void] {
  const [at, setAt] = useState(0);
  const saved = useCallback(() => setAt((value) => value + 1), []);
  return [<SavedMark at={at} />, saved];
}
