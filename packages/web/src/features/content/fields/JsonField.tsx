import { useState } from "react";
import { useIntl } from "react-intl";
import type { JsonValue } from "@galley/core/types";
import { CodeEditor } from "@/ui/form/CodeEditor";
import { useBinding } from "./binding";
import { type FieldProps } from "./common";
import { FieldShell } from "./FieldShell";

function format(value: JsonValue | undefined): string {
  return value === undefined ? "" : JSON.stringify(value, null, 2);
}

/** `json`: anything the form has no control for, edited as structured text. Only readable text is saved. */
export function JsonField({ field, path, showKey }: FieldProps) {
  const intl = useIntl();
  const { value, change, commit, focus } = useBinding(field, path);
  const [unreadable, setUnreadable] = useState(false);
  return (
    <FieldShell
      field={field}
      path={path}
      showKey={showKey}
      group
      note={unreadable ? /* i18n: Under a field edited as JSON text while what is typed isn't valid JSON. */ intl.formatMessage({ id: "nhidclzz", defaultMessage: "This can’t be read yet — check the brackets, quotes and commas. It isn’t saved until it can." }) : undefined}
    >
      <CodeEditor
        value={format(value)}
        language="json"
        label={field.label}
        onFocus={focus}
        onBlur={commit}
        onChange={(text) => {
          if (text.trim() === "") {
            setUnreadable(false);
            change(undefined);
            return;
          }
          try {
            change(JSON.parse(text) as JsonValue);
            setUnreadable(false);
          } catch {
            setUnreadable(true);
          }
        }}
      />
    </FieldShell>
  );
}
