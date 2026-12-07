import { useState } from "react";
import { useIntl } from "react-intl";
import type { JsonValue } from "@galley/core/types";
import { useFormValue } from "@/features/content/form/context";
import { insertOp, moveOp, removeOp } from "@/features/content/form/ops";
import { notify } from "@/lib/stores/toasts";
import { Button, Dialog, Field, IconButton, Textarea } from "@/ui";
import { ToolButton } from "@/ui/form/ToolButton";
import { fieldPath } from "../logic/fieldOps";
import { isObject, settingText, toJson } from "../logic/json";
import { uniqueName } from "../logic/names";
import { optionsFromLines, valueFromLabel } from "../logic/options";
import { useEdits } from "../file/hooks";

function OptionRow({ index, total, path, onRemove }: { index: number; total: number; path: Array<string | number>; onRemove: () => void }) {
  const intl = useIntl();
  const edits = useEdits();
  const labelPath = [...path, index, "label"];
  const valuePath = [...path, index, "value"];
  const label = settingText(useFormValue(labelPath));
  const value = settingText(useFormValue(valuePath));
  return (
    <li className="kit-option">
      <input
        className="g-input g-input--sm kit-option__label"
        // i18n: Field settings, Options: screen reader label of the box with an option's words, as visitors see them. {position} is its number in the list.
        aria-label={intl.formatMessage({ id: "w9zt34bq", defaultMessage: "Option {position}" }, { position: index + 1 })}
        value={label}
        onChange={(event) => edits.type(labelPath, event.target.value, true)}
        onBlur={() => edits.commit(labelPath)}
      />
      <input
        className="g-input g-input--sm g-input--mono kit-option__value"
        // i18n: Field settings, Options: screen reader label of the box with the value sent for an option. {position} is its number in the list.
        aria-label={intl.formatMessage({ id: "m0o33cdq", defaultMessage: "Value sent for option {position}" }, { position: index + 1 })}
        // i18n: Field settings, Options: tooltip of the box with the value sent for an option.
        title={intl.formatMessage({ id: "fis5x22t", defaultMessage: "The value sent when this option is chosen" })}
        value={value}
        onChange={(event) => edits.type(valuePath, event.target.value, true)}
        onBlur={() => edits.commit(valuePath)}
      />
      <span className="kit-option__tools">
        <ToolButton
          icon="arrow-up"
          label={
            label
              ? /* i18n: Field settings, Options: icon button that moves an option up the list. {label} is the option's words. */ intl.formatMessage({ id: "bvk117it", defaultMessage: "Move {label} up" }, { label })
              : /* i18n: Field settings, Options: icon button that moves an option with no words up the list. */ intl.formatMessage({ id: "eg4rkgzg", defaultMessage: "Move option up" })
          }
          disabled={index === 0}
          onClick={() => edits.apply(moveOp(path, index, index - 1))}
        />
        <ToolButton
          icon="arrow-down"
          label={
            label
              ? /* i18n: Field settings, Options: icon button that moves an option down the list. {label} is the option's words. */ intl.formatMessage({ id: "q393ub17", defaultMessage: "Move {label} down" }, { label })
              : /* i18n: Field settings, Options: icon button that moves an option with no words down the list. */ intl.formatMessage({ id: "ilizlwq8", defaultMessage: "Move option down" })
          }
          disabled={index === total - 1}
          onClick={() => edits.apply(moveOp(path, index, index + 1))}
        />
        <IconButton
          icon="close"
          label={
            label
              ? /* i18n: Field settings, Options: icon button that removes an option. {label} is the option's words. */ intl.formatMessage({ id: "yuxtk006", defaultMessage: "Remove {label}" }, { label })
              : /* i18n: Field settings, Options: icon button that removes an option with no words. */ intl.formatMessage({ id: "fpnf1q6h", defaultMessage: "Remove option" })
          }
          onClick={onRemove}
        />
      </span>
    </li>
  );
}

/** The choices of a dropdown, list or checkboxes: add, rename, reorder, remove — or paste them, one per line. */
export function OptionsEditor({ index }: { index: number }) {
  const intl = useIntl();
  const edits = useEdits();
  const path = fieldPath(index, "options");
  const raw = useFormValue(path);
  const options = (Array.isArray(raw) ? raw.filter(isObject) : []).map((option) => ({ value: settingText(option.value), label: settingText(option.label) }));
  const [pasting, setPasting] = useState(false);
  const [lines, setLines] = useState("");

  const add = () => {
    // i18n-ignore: site content, written into the form's file.
    const label = `Option ${options.length + 1}`;
    const value = uniqueName(valueFromLabel(label), options.map((option) => option.value));
    edits.apply(insertOp(path, options.length, { value, label }));
  };
  const remove = (at: number) => {
    const removed = Array.isArray(raw) ? raw[at] : undefined;
    edits.apply(removeOp(path, at));
    if (removed !== undefined) {
      const label = options[at]?.label;
      notify({
        tone: "neutral",
        title: label
          ? /* i18n: Toast title after removing an option of a Choice or Checkboxes field. {label} is the option's words. */ intl.formatMessage({ id: "ppln0dur", defaultMessage: "{label} removed" }, { label })
          : /* i18n: Toast title after removing an option with no words of a Choice or Checkboxes field. */ intl.formatMessage({ id: "vh6zj68z", defaultMessage: "Option removed" }),
        action: { label: /* i18n: Toast button that puts the removed option back. Short. */ intl.formatMessage({ id: "tbnx9bps", defaultMessage: "Undo" }), onClick: () => edits.apply(insertOp(path, at, removed as JsonValue)) },
        duration: 8000,
      });
    }
  };
  const replace = () => {
    const next = optionsFromLines(lines);
    if (next.length > 0) edits.apply({ op: "set", path, value: toJson(next) });
    setPasting(false);
  };

  return (
    <Field
      // i18n: Field settings: label of the list of options of a Choice or Checkboxes field.
      label={intl.formatMessage({ id: "sd6hksyw", defaultMessage: "Options" })}
      group
      // i18n: Field settings: hint under the list of options. Each option has two boxes side by side: its words and the value sent.
      hint={intl.formatMessage({ id: "qexmjdb1", defaultMessage: "The left box is what visitors see; the right is what’s sent." })}
    >
      <ul className="kit-options">
        {options.map((_, at) => (
          <OptionRow key={at} index={at} total={options.length} path={path} onRemove={() => remove(at)} />
        ))}
      </ul>
      <div className="kit-options__actions">
        <Button size="sm" variant="secondary" icon="plus" onClick={add}>
          {/* i18n: Field settings, Options: button that adds an option to the list. */ intl.formatMessage({ id: "atymf1h4", defaultMessage: "Add option" })}
        </Button>
        <Button
          size="sm"
          variant="quiet"
          onClick={() => {
            setLines(options.map((option) => option.label).join("\n"));
            setPasting(true);
          }}
        >
          {/* i18n: Field settings, Options: button that opens a dialog to paste the options, one per line. */ intl.formatMessage({ id: "btyjmucj", defaultMessage: "Paste a list…" })}
        </Button>
      </div>
      <Dialog
        open={pasting}
        onClose={() => setPasting(false)}
        // i18n: Title of the dialog where the options of a Choice or Checkboxes field are pasted.
        title={intl.formatMessage({ id: "kk09ocm1", defaultMessage: "Paste the options" })}
        // i18n: Under the title of the Paste the options dialog.
        description={intl.formatMessage({ id: "qbyyi7fx", defaultMessage: "One option per line. They replace the options this field has now." })}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPasting(false)}>
              {/* i18n: Paste the options dialog: closes it and keeps the options the field has. */ intl.formatMessage({ id: "v08sxxr4", defaultMessage: "Keep the options" })}
            </Button>
            <Button variant="primary" onClick={replace} disabled={optionsFromLines(lines).length === 0}>
              {/* i18n: Paste the options dialog: replaces the field's options with the lines pasted. {count} is how many. */ intl.formatMessage(
                { id: "cyrbtv1x", defaultMessage: "{count, plural, one {Use # option} other {Use # options}}" },
                { count: optionsFromLines(lines).length },
              )}
            </Button>
          </>
        }
      >
        <Textarea
          // i18n: Paste the options dialog: screen reader label of the box the options are pasted into.
          aria-label={intl.formatMessage({ id: "gzmim8nj", defaultMessage: "Options, one per line" })}
          rows={8}
          maxRows={16}
          value={lines}
          onChange={(event) => setLines(event.target.value)}
          data-autofocus
        />
      </Dialog>
    </Field>
  );
}
