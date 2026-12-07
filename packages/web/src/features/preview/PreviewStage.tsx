import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { useIntl } from "react-intl";
import { fitSheet } from "./fit";

export interface SheetProps {
  frameRef: RefObject<HTMLIFrameElement | null>;
  /** Address the frame starts at. Later moves go through the frame's own location, so this is read once. */
  src: string;
  title: string;
  /** Pixel width the page is drawn at. */
  width: number;
  /** Draw it wider when the table has the room (the desktop layout). */
  grow?: boolean;
  caption?: ReactNode;
  /** The frame finished loading a page (the host greets its overlay then). */
  onLoad?: () => void;
  /**
   * The frame's name. The site kit keeps a page's third-party scripts inert
   * when its frame's name starts with "galley-preview" (docs/scripts.md), so
   * every frame the app shows a site in carries one.
   */
  name: string;
  /** Shown over the page (a page that couldn't be drawn); the frame stays loaded underneath. */
  cover?: ReactNode;
  /** How much the page is shrunk to fit, each time that changes (the overlay draws its controls that much larger). */
  onScale?: (scale: number) => void;
}

/** The content box of `element`, kept current. */
function useRoom(element: RefObject<HTMLElement | null>): { width: number; height: number } | null {
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const target = element.current;
    if (!target) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setRoom({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [element]);
  return room;
}

/** One page on the proofing table: the site's own page in a frame, set like a sheet, shrunk to fit. */
export function Sheet({ frameRef, src, title, width, grow, caption, onLoad, name, cover, onScale }: SheetProps) {
  const [initial] = useState(src);
  const table = useRef<HTMLDivElement>(null);
  const room = useRoom(table);
  const fit = room ? fitSheet(width, room, grow) : null;
  const scale = fit?.scale;
  useEffect(() => {
    if (scale !== undefined) onScale?.(scale);
    // The callback is the pane's; only a new scale is news.
  }, [scale]);
  return (
    <div className="preview-side">
      {caption ? <p className="g-eyebrow preview-side__caption">{caption}</p> : null}
      <div ref={table} className="g-preview preview-table">
        <div className="g-preview__frame g-crop preview-sheet" style={fit ? { inlineSize: fit.width * fit.scale, blockSize: fit.height * fit.scale } : undefined}>
          <iframe
            ref={frameRef}
            name={name}
            className="preview-sheet__iframe"
            src={initial}
            title={title}
            onLoad={onLoad}
            style={fit ? { inlineSize: fit.width, blockSize: fit.height, transform: fit.scale < 1 ? `scale(${fit.scale})` : undefined } : undefined}
          />
        </div>
        {cover ? <div className="app-preview-state preview-cover">{cover}</div> : null}
      </div>
    </div>
  );
}

const STEP = 0.05;
const clamp = (value: number) => Math.min(0.8, Math.max(0.2, value));

/** The divider between the live and proposed pages: drag it, or use ←/→ (Home/End for the ends). */
export function Divider({ ratio, onRatio, stage }: { ratio: number; onRatio: (ratio: number) => void; stage: RefObject<HTMLDivElement | null> }) {
  const intl = useIntl();
  const dragging = useRef(false);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    document.documentElement.classList.add("app-resizing");
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const box = stage.current?.getBoundingClientRect();
    if (box && box.width > 0) onRatio(clamp((event.clientX - box.left) / box.width));
  };
  const stop = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    event.currentTarget.releasePointerCapture(event.pointerId);
    document.documentElement.classList.remove("app-resizing");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = event.key === "ArrowLeft" ? ratio - STEP : event.key === "ArrowRight" ? ratio + STEP : event.key === "Home" ? 0.2 : event.key === "End" ? 0.8 : event.key === "Enter" ? 0.5 : null;
    if (next === null) return;
    event.preventDefault();
    onRatio(clamp(next));
  };

  return (
    <div
      className="preview-divider"
      role="separator"
      aria-orientation="vertical"
      // i18n: Screen reader name of the divider between the live site and the page with the person's changes, in the side-by-side preview.
      aria-label={intl.formatMessage({ id: "d9d5unrg", defaultMessage: "Live site and proposed page" })}
      aria-valuemin={20}
      aria-valuemax={80}
      aria-valuenow={Math.round(ratio * 100)}
      // i18n: What screen readers say for the side-by-side preview's divider: how much of the width the live site takes. {share} is a percentage, such as 50%.
      aria-valuetext={intl.formatMessage({ id: "kv49ozuk", defaultMessage: "Live site {share, number, percent}" }, { share: Math.round(ratio * 100) / 100 })}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
      onKeyDown={onKeyDown}
    >
      <span className="preview-divider__grip" aria-hidden="true" />
    </div>
  );
}
