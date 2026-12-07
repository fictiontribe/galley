import { useId, useRef } from "react";
import { useIntl } from "react-intl";
import type { FieldPath } from "@galley/core/types";
import type { FormField } from "@galley/core/kit";
import { useFormValue } from "@/features/content/form/context";
import { ToolButton } from "@/ui/form/ToolButton";
import { Field, Menu, Textarea, type MenuItem } from "@/ui";
import { wrapSelection } from "../logic/inline";
import { settingText } from "../logic/json";
import { sendableFields } from "../logic/mapping";
import { useEdits } from "../file/hooks";

export interface MessageEditorProps {
  path: FieldPath;
  label: string;
  fields: readonly FormField[];
  hint?: string;
}

/** The thank-you text, with bold, italic, links, and "insert a field's answer" (`{{field}}`). */
export function MessageEditor({ path, label, fields, hint }: MessageEditorProps) {
  const intl = useIntl();
  const edits = useEdits();
  const value = settingText(useFormValue(path));
  const area = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();

  const replace = (make: (text: string, start: number, end: number) => { text: string; start: number; end: number }) => {
    const element = area.current;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    const next = make(value, start, end);
    edits.type(path, next.text, true);
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(next.start, next.end);
    });
  };
  const answers: MenuItem[] = sendableFields(fields)
    .filter((field) => field.type !== "hidden")
    .map((field) => ({
      id: field.id,
      label: field.label?.trim() || field.id,
      hint: `{{${field.id}}}`,
      onSelect: () =>
        replace((text, start, end) => {
          const token = `{{${field.id}}}`;
          return { text: `${text.slice(0, start)}${token}${text.slice(end)}`, start: start + token.length, end: start + token.length };
        }),
    }));

  return (
    <Field label={label} hint={hint}>
      <div className="kit-message">
        <div className="kit-message__bar" role="toolbar" aria-label={/* i18n: Forms, After sending: screen reader label of the toolbar over the thank-you text (bold, italic, link). */ intl.formatMessage({ id: "cvxp14y1", defaultMessage: "Formatting" })}>
          <ToolButton icon="bold" label={/* i18n: Forms, thank-you text toolbar: makes the selected words bold. Short. */ intl.formatMessage({ id: "rr8yfego", defaultMessage: "Bold" })} onClick={() => replace((text, start, end) => wrapSelection(text, start, end, "**"))} />
          <ToolButton icon="italic" label={/* i18n: Forms, thank-you text toolbar: makes the selected words italic. Short. */ intl.formatMessage({ id: "urj9tccv", defaultMessage: "Italic" })} onClick={() => replace((text, start, end) => wrapSelection(text, start, end, "*"))} />
          <ToolButton icon="link" label={/* i18n: Forms, thank-you text toolbar: makes the selected words a link. Short. */ intl.formatMessage({ id: "hcm38pid", defaultMessage: "Link" })} onClick={() => replace((text, start, end) => wrapSelection(text, start, end, "[", "](/)", "link text"))} />
          <span className="g-toolbar__spacer" />
          <Menu
            // i18n: Forms, thank-you text toolbar: screen reader label of the menu of the form's fields, whose answer is put into the text.
            label={intl.formatMessage({ id: "pzjm659o", defaultMessage: "Insert an answer" })}
            items={
              answers.length
                ? answers
                : [{ id: "none", label: /* i18n: Forms, thank-you text toolbar: the only item of Insert an answer while the form has no fields. */ intl.formatMessage({ id: "xuh87go3", defaultMessage: "No fields to quote yet" }), disabled: true, onSelect: () => undefined }]
            }
            placement="bottom-end"
            trigger={(props) => (
              <button {...props} type="button" className="g-btn g-btn--quiet g-btn--sm">
                {/* i18n: Forms, thank-you text toolbar: button that opens the menu of the form's fields, whose answer is put into the text. */ intl.formatMessage({ id: "uygesft6", defaultMessage: "Insert an answer" })}
              </button>
            )}
          />
        </div>
        <Textarea ref={area} value={value} rows={3} maxRows={10} aria-describedby={hintId} onChange={(event) => edits.type(path, event.target.value, true)} onBlur={() => edits.commit(path)} />
        <span id={hintId} className="g-sr">
          {/* i18n: Forms: screen reader hint of the thank-you text box. Double braces are {{ and }} around a field's name. */ intl.formatMessage({ id: "ss410ouf", defaultMessage: "Answers appear where you put their names in double braces." })}
        </span>
      </div>
    </Field>
  );
}
