import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useIntl } from "react-intl";
import { useToasts, type Toast } from "@/lib/stores/toasts";
import { Button, IconButton } from "./Button";
import { ProofMark, type MarkKind } from "./ProofMark";
import { cx } from "./cx";

const MARK: Record<Toast["tone"], MarkKind> = { neutral: "stet", success: "reg", warning: "bang", danger: "bang" };

function ToastItem({ toast }: { toast: Toast }) {
  const intl = useIntl();
  const dismiss = useToasts((s) => s.dismiss);
  const [paused, setPaused] = useState(false);
  const remaining = useRef(toast.duration ?? (toast.action || toast.tone === "danger" ? 0 : 6000));
  const first = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (toast.focus) first.current?.focus();
  }, [toast.focus]);

  useEffect(() => {
    if (paused || remaining.current <= 0) return;
    const started = Date.now();
    const timer = setTimeout(() => dismiss(toast.id), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current -= Date.now() - started;
    };
  }, [paused, dismiss, toast.id]);

  const urgent = toast.tone === "danger";
  return (
    <div
      className={cx("g-toast", toast.tone !== "neutral" && `g-toast--${toast.tone}`, "app-toast")}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <ProofMark kind={MARK[toast.tone]} />
      <span className="g-toast__title" id={`${id}title`}>
        {toast.title}
      </span>
      <div className="g-toast__actions">
        {[toast.action, toast.also].map((action, index) =>
          action ? (
            <Button
              key={index}
              ref={index === 0 ? first : undefined}
              size="sm"
              variant={urgent && index === 0 ? "secondary" : "quiet"}
              aria-describedby={toast.body ? `${id}title ${id}body` : `${id}title`}
              onClick={() => {
                action.onClick();
                dismiss(toast.id);
              }}
            >
              {action.label}
            </Button>
          ) : null,
        )}
        <IconButton icon="close" label={/* i18n: Screen reader label of the close button on a notification (toast). */ intl.formatMessage({ id: "jc36sv13", defaultMessage: "Dismiss" })} onClick={() => dismiss(toast.id)} tooltip={false} />
      </div>
      {toast.body ? (
        <span className="g-toast__body" id={`${id}body`}>
          {toast.body}
        </span>
      ) : null}
      {toast.detail ? (
        <details className="g-toast__body app-details">
          <summary>{/* i18n: Folded part under an error message that holds the raw error text, for a developer. */ intl.formatMessage({ id: "mn9478ek", defaultMessage: "Technical details" })}</summary>
          <pre className="app-error__detail">{toast.detail}</pre>
        </details>
      ) : null}
    </div>
  );
}

export interface ToastViewportProps {
  /** Rendered above the toasts in the same corner (the activity tray). */
  children?: ReactNode;
}

/**
 * The room the stack takes at the foot of the screen, as a CSS length: its
 * height and a gap above and below. The screen gives up that much of its
 * height while notifications show (`.app-content`), so they sit in space of
 * their own. Floating over the screen they covered whatever was at its foot
 * — a confirm bar, a crawler's switch, a status-bar link — and lifting them
 * over the bars a screen marked only moved them onto the controls above.
 */
export function toastRoom(stackHeight: number): string {
  return stackHeight > 0 ? `calc(${Math.ceil(stackHeight)}px + var(--space-2) * 2)` : "0px";
}

/** Keeps `--toast-room` on the document in step with the stack's height. */
function useToastRoom(region: RefObject<HTMLDivElement | null>): void {
  useLayoutEffect(() => {
    const element = region.current;
    const root = document.documentElement;
    if (!element) return;
    const measure = () => root.style.setProperty("--toast-room", toastRoom(element.getBoundingClientRect().height));
    measure();
    if (typeof ResizeObserver === "undefined") return () => root.style.removeProperty("--toast-room");
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--toast-room");
    };
  }, [region]);
}

/** Bottom-right stack for toasts, in room of its own at the foot of the screen (see `toastRoom`). Successes leave after 6 s (paused on hover/focus); errors and toasts with an action stay unless given a duration. */
export function ToastViewport({ children }: ToastViewportProps) {
  const intl = useIntl();
  const toasts = useToasts((s) => s.toasts);
  const region = useRef<HTMLDivElement>(null);
  useToastRoom(region);
  // The toasts go into live regions that are always there: a status node added together with its words is often not read out.
  // Errors interrupt from one beside the polite one, never inside it: a live region in another is read twice or not at all.
  // A toast that takes focus is read by the focus, through its action's description, so it sits outside both.
  const placeOf = (toast: Toast) => (toast.focus && toast.action ? "focus" : toast.tone === "danger" ? "assertive" : "polite");
  const list = (place: ReturnType<typeof placeOf>) => toasts.filter((toast) => placeOf(toast) === place).map((toast) => <ToastItem key={toast.id} toast={toast} />);
  return (
    <div ref={region} className="g-toast-region app-toast-region" role="region" aria-label={/* i18n: Screen reader name of the corner where notifications (toasts) appear. */ intl.formatMessage({ id: "k67io0ct", defaultMessage: "Notifications" })}>
      {children}
      <div className="app-toast-list" aria-live="assertive">
        {list("assertive")}
      </div>
      <div className="app-toast-list" aria-live="polite">
        {list("polite")}
      </div>
      <div className="app-toast-list">{list("focus")}</div>
    </div>
  );
}
