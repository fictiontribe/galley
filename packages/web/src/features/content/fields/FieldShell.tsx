import type { ReactNode } from "react";
import { useIntl } from "react-intl";
import type { Field as FieldDef, FieldPath } from "@galley/core/types";
import { FieldFrameAdditions, FieldHeaderAdditions, FieldNoticeAdditions } from "@/additions/places";
import { Field, ProofMark } from "@/ui";
import { useChangeKind, useEditCount, useForm, useIssues, useRefusal, useSaveState } from "../form/context";
import { getAt, pathKey } from "../form/paths";
import { PutBack } from "./PutBack";

export interface FieldShellProps {
  field: FieldDef;
  path: FieldPath;
  children: ReactNode;
  /** Show the field's key in mono beside the label (top-level fields, like the specimen). */
  showKey?: boolean;
  /** fieldset/legend instead of label-for (toggles, chip sets). */
  group?: boolean;
  id?: string;
  /** Extra note under the control (e.g. "This isn’t a number yet."). */
  note?: ReactNode;
  className?: string;
  /** A control for the label row, beside the save state rather than over it (see Field's `tools`). */
  tools?: ReactNode;
}

/** A required marker people can see and screen readers say. */
export function RequiredMark() {
  const intl = useIntl();
  return (
    <>
      <span className="app-required" aria-hidden="true">
        *
      </span>
      <span className="g-sr"> {/* i18n: Read by screen readers after a field's name when it must be filled in. */ intl.formatMessage({ id: "kxjfd012", defaultMessage: "(required)" })}</span>
    </>
  );
}

function SaveNote({ path }: { path: FieldPath }) {
  const intl = useIntl();
  const state = useSaveState(path);
  if (!state) return null;
  return (
    <span className={`app-save-note app-save-note--${state}`} aria-hidden="true">
      {state === "saving" ? /* i18n: Beside a field's name while its change is being saved. Short. */ intl.formatMessage({ id: "idqu5lh3", defaultMessage: "Saving…" }) : /* i18n: Beside a field's name once its change is saved. Short. */ intl.formatMessage({ id: "axdz7pb1", defaultMessage: "Saved" })}
    </span>
  );
}

/**
 * Label, edited mark, save state, errors and hints around one control. The
 * engine's refusal wins over validation errors; warnings sit with the hint.
 */
export function FieldShell({ field, path, children, showKey, group, id, note, className, tools }: FieldShellProps) {
  const intl = useIntl();
  const { siteId, entryPath, i18nRef, store } = useForm();
  const refusal = useRefusal(path);
  const issues = useIssues(path);
  const edits = useEditCount(path);
  const kind = useChangeKind(path);
  const error = refusal ?? issues.find((issue) => issue.severity === "error")?.message;
  const warnings = issues.filter((issue) => issue.severity === "warning");

  const refKey = pathKey(path);
  const sourceVal = i18nRef && (field.type === "string" || field.type === "text" || field.type === "markdown") ? getAt(i18nRef.sourceData, path) : undefined;
  const sourceText = typeof sourceVal === "string" && sourceVal.trim() ? sourceVal : null;
  const tmMatch = i18nRef?.tmMatches[refKey] ?? null;

  const hint =
    warnings.length > 0 || field.description || note ? (
      <>
        {note ? <span className="app-field-note">{note}</span> : null}
        {warnings.map((warning) => (
          <span key={warning.code + warning.message} className="app-field-warning">
            <ProofMark kind="bang" />
            {warning.message}
          </span>
        ))}
        {field.description ? <span>{field.description}</span> : null}
      </>
    ) : undefined;

  return (
    <Field
      id={id}
      group={group}
      className={className}
      label={
        <>
          {field.label}
          {field.required ? <RequiredMark /> : null}
        </>
      }
      fieldKey={showKey ? field.key : undefined}
      edited={edits > 0 ? (kind === "added" ? "new" : "edited") : undefined}
      error={error}
      hint={hint}
      aside={
        <>
          <FieldHeaderAdditions siteId={siteId} entryPath={entryPath} path={path} field={field} />
          <SaveNote path={path} />
          {edits > 0 ? <PutBack path={path} label={field.label} /> : null}
        </>
      }
      tools={tools}
    >
      <FieldFrameAdditions siteId={siteId} entryPath={entryPath} path={path} field={field}>
        {sourceText && i18nRef ? (
          <div className="i18n-field-ref">
            <div className="i18n-field-ref__head">
              <span className="i18n-field-ref__label">
                {/* i18n: Above a translated field, over the text in the site's original language. {locale} is that language's code in capitals, such as EN. */ intl.formatMessage({ id: "qk9v7167", defaultMessage: "Original ({locale})" }, { locale: i18nRef.sourceLocale.toUpperCase() })}
              </span>
              {tmMatch ? (
                <button
                  type="button"
                  className="i18n-tm-pill"
                  onClick={() => store.actions.edit(path, tmMatch.target, { required: field.required, immediate: true })}
                  // i18n: Tooltip of the Use memory match button above a translated field. Translation Memory is the feature (Languages) that keeps earlier translations; {target} is the saved translation it would put in the field.
                  title={intl.formatMessage({ id: "rac2xdw4", defaultMessage: "Apply Translation Memory match: {target}" }, { target: tmMatch.target })}
                >
                  {/* i18n: Button above a translated field: put in the translation Translation Memory has saved for this text. Short. */ intl.formatMessage({ id: "t7ntfjkf", defaultMessage: "Use memory match" })}
                </button>
              ) : null}
            </div>
            <p className="i18n-field-ref__text">{sourceText}</p>
          </div>
        ) : null}
        <div className="app-field-control" data-path={pathKey(path)}>
          {children}
        </div>
      </FieldFrameAdditions>
      <FieldNoticeAdditions siteId={siteId} entryPath={entryPath} path={path} field={field} />
    </Field>
  );
}
