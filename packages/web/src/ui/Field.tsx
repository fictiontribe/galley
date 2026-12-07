import { createContext, useContext, useId, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { message, type Descriptor } from "@/lib/intl";
import { ProofMark } from "./ProofMark";
import { cx } from "./cx";

interface FieldControl {
  /** Absent in a group: its legend names it, and the several controls inside need ids of their own. */
  id: string | undefined;
  describedBy: string | undefined;
  invalid: boolean;
}

const FieldContext = createContext<FieldControl | null>(null);

/** Inputs inside a <Field> pick up its id, description and invalid state from here. */
export function useFieldControl(): FieldControl | null {
  return useContext(FieldContext);
}

export interface FieldProps {
  label: ReactNode;
  /** The content key (`hero.heading`), shown small in mono for people who want it. */
  fieldKey?: string;
  /** One-line hint under the control (no full stop for fragments). */
  hint?: ReactNode;
  /** What's wrong and, when known, how to fix it. */
  error?: ReactNode;
  /** Show the field's proof state beside the label: changed since the live site, or new. */
  edited?: EditKind;
  /** Visually hide the label (it's still the accessible name). */
  hideLabel?: boolean;
  /** Use a group (fieldset/legend) instead of label-for, for radio sets and toggles. */
  group?: boolean;
  /** Extra content on the right of the label row. */
  aside?: ReactNode;
  /**
   * A control that belongs in the label row (a markdown field's Write/Preview
   * switch). It takes its own place there, after `aside`, and the row wraps
   * when it runs out of width, so it never lands on the save state.
   */
  tools?: ReactNode;
  id?: string;
  className?: string;
  children: ReactNode;
}

export type EditKind = "edited" | "new" | "moved";

const EDIT_WORDS = {
  // i18n: Beside a field or a card that differs from the live site: it was changed. Keep it short.
  edited: message({ id: "mgdj1p4k", defaultMessage: "Edited" }),
  // i18n: Beside a field or a card that isn't on the live site yet: it was added. Keep it short.
  new: message({ id: "ekywba59", defaultMessage: "New" }),
  // i18n: Beside a card that changed place since the live site. Keep it short.
  moved: message({ id: "an6k8goi", defaultMessage: "Moved" }),
} satisfies Record<EditKind, Descriptor>;

/**
 * What changed since the live site, beside a field or a card: a mark and a
 * word, never colour alone. Edited and moved take the transpose in the change
 * colour, as Proof shows them; only something new takes the caret, in the
 * insert colour. `children` replaces the word ("3 edits").
 */
export function EditMark({ kind = "edited", children, className }: { kind?: EditKind; children?: ReactNode; className?: string }) {
  const intl = useIntl();
  return (
    <span className={cx("g-field__state", kind === "new" && "g-field__state--new", className)}>
      <ProofMark kind={kind === "new" ? "caret" : "transpose"} />
      {children ?? intl.formatMessage(EDIT_WORDS[kind])}
    </span>
  );
}

/** Label + hint + error around one control, wired for screen readers. */
export function Field({ label, fieldKey, hint, error, edited, hideLabel, group, aside, tools, id, className, children }: FieldProps) {
  const autoId = useId();
  const controlId = id ?? `f${autoId}`;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  const head = (
    <div className={cx("g-field__head", tools ? "app-field-head--tools" : null, hideLabel && "g-sr")}>
      {group ? (
        <legend className="g-label">{label}</legend>
      ) : (
        <label className="g-label" htmlFor={controlId}>
          {label}
        </label>
      )}
      {fieldKey ? <span className="g-field__key">{fieldKey}</span> : null}
      {edited ? <EditMark kind={edited} /> : null}
      {aside ? <span className="app-field-aside">{aside}</span> : null}
      {tools ? <span className="app-field-tools">{tools}</span> : null}
    </div>
  );

  const body = (
    <FieldContext.Provider value={{ id: group ? undefined : controlId, describedBy, invalid: Boolean(error) }}>
      {head}
      {children}
      {error ? (
        <p className="g-error-text" id={errorId}>
          <ProofMark kind="bang" />
          <span>{error}</span>
        </p>
      ) : null}
      {hint ? (
        <p className="g-hint app-hint" id={hintId}>
          {hint}
        </p>
      ) : null}
    </FieldContext.Provider>
  );

  return group ? (
    <fieldset className={cx("g-field app-fieldset", className)} aria-describedby={describedBy}>
      {body}
    </fieldset>
  ) : (
    <div className={cx("g-field", className)}>{body}</div>
  );
}
