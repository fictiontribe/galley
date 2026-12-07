import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import type { FormField } from "@galley/core/kit";
import { useForm } from "@/features/content/form/context";
import { Field, Input } from "@/ui";
import { fieldPath, renameFieldOps } from "../logic/fieldOps";
import { readForm } from "../logic/json";
import { cleanName, sentName } from "../logic/names";
import { useEdits } from "../file/hooks";
import { useBuilder } from "../editor/builderState";

/**
 * The name an answer is sent under. Usually the field's id: renaming it also
 * renames every rule and mapping that points at it. When the file gives the
 * field a separate `name`, that is what's edited.
 */
export function NameEditor({ index, field }: { index: number; field: FormField }) {
  const intl = useIntl();
  const { store } = useForm();
  const edits = useEdits();
  const select = useBuilder((s) => s.select);
  const [typed, setTyped] = useState<string | null>(null);
  const shown = typed ?? sentName(field);
  useEffect(() => setTyped(null), [field.id, field.name]);

  const others = readForm(store.getState().data).fields.filter((_, at) => at !== index);
  const clean = cleanName(shown);
  const taken = Boolean(clean) && others.some((other) => other.id === clean || other.name === clean);
  const problem = !clean
    ? /* i18n: Field settings, Name that is sent: the error when it is empty. */ intl.formatMessage({ id: "tbzl79cz", defaultMessage: "A field needs a name to be sent under." })
    : taken
      ? /* i18n: Field settings, Name that is sent: the error when another field of the form has that name. {name} is the name. */ intl.formatMessage(
          { id: "uneh8jcq", defaultMessage: "Another field is already sent as “{name}”." },
          { name: clean },
        )
      : clean !== shown
        ? /* i18n: Field settings, Name that is sent: the error when the name has other characters. */ intl.formatMessage({ id: "so1rl50z", defaultMessage: "Names use letters, digits, hyphens and underscores only." })
        : null;

  const save = () => {
    if (typed === null) return;
    setTyped(null);
    if (!clean || taken || clean === sentName(field)) return;
    if (field.name) {
      edits.apply({ op: "set", path: fieldPath(index, "name"), value: clean });
      return;
    }
    edits.apply(...renameFieldOps(readForm(store.getState().data), index, clean));
    select(clean);
  };

  return (
    <Field
      // i18n: Field settings, Advanced: label of the name the field's answer is sent under (to the inbox, e-mail, a CRM).
      label={intl.formatMessage({ id: "f9fgd57p", defaultMessage: "Name that is sent" })}
      hint={problem ? undefined : /* i18n: Field settings, Advanced: hint under “Name that is sent”. A destination maps a name when it sends the answer under another one. */ intl.formatMessage({ id: "mq04v4sd", defaultMessage: "What destinations receive this answer as, unless a destination maps it to another name." })}
      error={problem}
    >
      <Input
        mono
        value={shown}
        spellCheck={false}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") save();
          if (event.key === "Escape") setTyped(null);
        }}
      />
    </Field>
  );
}
