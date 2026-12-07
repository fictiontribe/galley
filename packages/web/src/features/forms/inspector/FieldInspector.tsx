import { useEffect, useRef } from "react";
import { useIntl } from "react-intl";
import type { FormField } from "@galley/core/kit";
import { useForm, useFormValue } from "@/features/content/form/context";
import { Field, IconButton, Input, SegmentedControl, Select } from "@/ui";
import { fieldPath, stepOf, stepTitles } from "../logic/fieldOps";
import { hasOptions, isLayout, typeLabel } from "../logic/fieldTypes";
import { readForm, settingText } from "../logic/json";
import { idFollowingLabel } from "../logic/names";
import { BoundText, BoundToggle } from "../file/Bound";
import { useEdits, useFormDoc } from "../file/hooks";
import { useBuilder } from "../editor/builderState";
import { useFieldActions } from "../editor/useFieldActions";
import { AutofillEditor } from "./AutofillEditor";
import { ConditionEditor } from "./ConditionEditor";
import { NameEditor } from "./NameEditor";
import { OptionsEditor } from "./OptionsEditor";
import { ValidationEditor } from "./ValidationEditor";

const PLACEHOLDER_TYPES = new Set<FormField["type"]>(["text", "email", "tel", "url", "number", "textarea", "select", "date"]);

function LabelInput({ index, field, fresh }: { index: number; field: FormField; fresh: boolean }) {
  const intl = useIntl();
  const { store } = useForm();
  const edits = useEdits();
  const select = useBuilder((s) => s.select);
  const markFresh = useBuilder((s) => s.markFresh);
  const input = useRef<HTMLInputElement>(null);
  const path = fieldPath(index, "label");
  const value = settingText(useFormValue(path));
  // A field just added: put the cursor in its label, ready to type.
  const focused = useRef(false);
  useEffect(() => {
    if (fresh && !focused.current) input.current?.select();
    focused.current = true;
  }, [fresh]);
  return (
    <Field
      label={
        field.type === "consent"
          ? /* i18n: Field settings of a consent box: label of the name the agreement has in the submitted answers (its own text is set below). */ intl.formatMessage({ id: "e6ttp09t", defaultMessage: "Name in the answers" })
          : /* i18n: Field settings: label of the field's label, the words visitors see above it. */ intl.formatMessage({ id: "o8svss3p", defaultMessage: "Label" })
      }
      hint={field.type === "consent" ? /* i18n: Field settings of a consent box: hint under “Name in the answers”. */ intl.formatMessage({ id: "hh60bly4", defaultMessage: "What this agreement is called where the answers arrive." }) : undefined}
    >
      <Input
        ref={input}
        value={value}
        // i18n: Field settings: placeholder of the field's label.
        placeholder={intl.formatMessage({ id: "fvjkidck", defaultMessage: "What visitors see above the field" })}
        onChange={(event) => {
          const next = event.target.value;
          // While new, the name it's sent under follows the label ("Company size" → company_size).
          const id = fresh ? idFollowingLabel(readForm(store.getState().data), index, next) : null;
          edits.type(path, next === "" ? undefined : next);
          if (id) {
            edits.type(fieldPath(index, "id"), id, true);
            markFresh(id);
            select(id);
          }
        }}
        onBlur={() => {
          edits.commit(path);
          edits.commit(fieldPath(index, "id"));
        }}
      />
    </Field>
  );
}

function ChoiceStyle({ index, field }: { index: number; field: FormField }) {
  const intl = useIntl();
  const edits = useEdits();
  if (field.type !== "select" && field.type !== "radio") return null;
  return (
    <Field label={/* i18n: Field settings of a Choice field: label of the choice between a dropdown and a list of options. */ intl.formatMessage({ id: "td54zf2i", defaultMessage: "Show as" })} group>
      <SegmentedControl
        // i18n: Field settings of a Choice field: label of the choice between a dropdown and a list of options.
        label={intl.formatMessage({ id: "j4ryqf4p", defaultMessage: "Show as" })}
        options={[
          { value: "select", label: /* i18n: Field settings of a Choice field: show the options in a dropdown. Short (a segmented control). */ intl.formatMessage({ id: "ydjws0m5", defaultMessage: "Dropdown" }) },
          { value: "radio", label: /* i18n: Field settings of a Choice field: show every option, one under another. Short (a segmented control). */ intl.formatMessage({ id: "cyma9o4p", defaultMessage: "List" }) },
        ]}
        value={field.type}
        onChange={(next) => edits.choose(fieldPath(index, "type"), next)}
      />
    </Field>
  );
}

/** Everything about the selected field, in the order people decide it. */
export function FieldInspector({ index, fieldKey }: { index: number; fieldKey: string }) {
  const intl = useIntl();
  const form = useFormDoc();
  const field = form.fields[index];
  const fresh = useBuilder((s) => s.fresh.has(fieldKey));
  const select = useBuilder((s) => s.select);
  const actions = useFieldActions();
  if (!field) return null;
  const layout = isLayout(field);
  const hidden = field.type === "hidden";
  const titles = stepTitles(form);
  const p = (...rest: Array<string | number>) => fieldPath(index, ...rest);

  return (
    <div
      className="kit-insp"
      aria-label={
        field.label
          ? /* i18n: Form builder: screen reader label of the right-hand panel with a field's settings. {label} is the field's label. */ intl.formatMessage({ id: "e5jqewoc", defaultMessage: "{label} settings" }, { label: field.label })
          : /* i18n: Form builder: screen reader label of the right-hand panel with the settings of a field that has no label. */ intl.formatMessage({ id: "cjompwhc", defaultMessage: "Field settings" })
      }
      role="region"
    >
      <div className="kit-insp__head">
        <div className="kit-insp__titles">
          <span className="g-eyebrow">{typeLabel(field)}</span>
          <span className="kit-insp__title">{field.label || field.text || /* i18n: Field settings: the title of a field that has no label yet. */ intl.formatMessage({ id: "jbmk4zcq", defaultMessage: "Untitled field" })}</span>
        </div>
        <IconButton icon="copy" label={/* i18n: Field settings: icon button that adds a copy of the field below it. */ intl.formatMessage({ id: "om1i7ipm", defaultMessage: "Duplicate field" })} onClick={() => actions.duplicate(index)} />
        <IconButton icon="trash" label={/* i18n: Field settings: icon button that removes the field from the form. */ intl.formatMessage({ id: "uaogn0x1", defaultMessage: "Remove field" })} onClick={() => actions.remove(index)} />
        <IconButton icon="close" label={/* i18n: Field settings: icon button that closes them and shows the form's own settings. */ intl.formatMessage({ id: "bnlvb92q", defaultMessage: "Back to the form’s settings" })} onClick={() => select(null)} />
      </div>

      {field.type === "heading" || field.type === "paragraph" ? (
        <BoundText
          path={p("text")}
          label={
            field.type === "heading"
              ? /* i18n: Settings of a heading inside a form: label of its words. */ intl.formatMessage({ id: "i952xtev", defaultMessage: "Heading" })
              : /* i18n: Settings of a line of explanation inside a form: label of its words. */ intl.formatMessage({ id: "zn4q0yzi", defaultMessage: "Text" })
          }
          multiline={field.type === "paragraph"}
          keep
          hint={
            field.type === "paragraph"
              ? /* i18n: Settings of a line of explanation inside a form: the formatting it takes. Keep the Markdown marks (** * [ ] ( )) and /privacy/ as they are; translate the words inside them. */ intl.formatMessage({
                  id: "uvuzrpbg",
                  defaultMessage: "**bold**, *italic* and [links](/privacy/) work here.",
                })
              : undefined
          }
        />
      ) : (
        <LabelInput index={index} field={field} fresh={fresh} />
      )}
      {field.type === "consent" ? (
        <BoundText
          path={p("text")}
          // i18n: Field settings of a consent box: label of the words beside the box visitors tick.
          label={intl.formatMessage({ id: "muzottdx", defaultMessage: "Agreement text" })}
          multiline
          keep
          // i18n: Field settings of a consent box: hint under “Agreement text”. Keep the Markdown link marks ([ ] ( )) and /privacy/ as they are; translate the word inside them.
          hint={intl.formatMessage({ id: "fdsp4m3s", defaultMessage: "What the box says. [Links](/privacy/) work here." })}
        />
      ) : null}
      {PLACEHOLDER_TYPES.has(field.type) ? (
        <BoundText
          path={p("placeholder")}
          // i18n: Field settings: label of the field's placeholder, the faint words inside it before visitors type.
          label={intl.formatMessage({ id: "mxki2pvq", defaultMessage: "Placeholder" })}
          // i18n: Field settings: placeholder of the field's placeholder.
          placeholder={intl.formatMessage({ id: "wjseqp64", defaultMessage: "Shown faintly inside the empty field" })}
        />
      ) : null}
      {!layout && !hidden ? (
        <BoundText
          path={p("help")}
          // i18n: Field settings: label of the field's help, a line visitors see under it.
          label={intl.formatMessage({ id: "ijbst4te", defaultMessage: "Help" })}
          // i18n: Field settings: placeholder of the field's help.
          placeholder={intl.formatMessage({ id: "tfwxyqjp", defaultMessage: "A line under the field" })}
        />
      ) : null}
      {!layout && !hidden ? (
        <BoundToggle
          path={p("required")}
          // i18n: Field settings: a switch that makes an answer to the field required.
          label={intl.formatMessage({ id: "duuvgejq", defaultMessage: "Required" })}
          description={
            field.required
              ? /* i18n: Field settings: under the Required switch when it is on. */ intl.formatMessage({ id: "obvdz37z", defaultMessage: "Visitors can’t send the form without it." })
              : /* i18n: Field settings: under the Required switch when it is off. */ intl.formatMessage({ id: "a3k5m2r0", defaultMessage: "Visitors may leave it empty." })
          }
        />
      ) : null}
      <ChoiceStyle index={index} field={field} />
      {hasOptions(field) ? <OptionsEditor index={index} /> : null}
      {!layout && !hidden ? (
        <Field
          // i18n: Field settings: label of the choice of the field's width.
          label={intl.formatMessage({ id: "k9iptch7", defaultMessage: "Width" })}
          group
          // i18n: Field settings: hint under the Width choice.
          hint={intl.formatMessage({ id: "whxco8d4", defaultMessage: "Two half-width fields sit side by side on wide screens." })}
        >
          <SegmentedControl
            // i18n: Field settings: label of the choice of the field's width.
            label={intl.formatMessage({ id: "se64ohi9", defaultMessage: "Width" })}
            options={[
              { value: "full", label: /* i18n: Field settings, Width: the whole width of the form. Short (a segmented control). */ intl.formatMessage({ id: "equ9g2ox", defaultMessage: "Full" }) },
              { value: "half", label: /* i18n: Field settings, Width: half the width of the form. Short (a segmented control). */ intl.formatMessage({ id: "gau05ykz", defaultMessage: "Half" }) },
            ]}
            value={field.width === "half" ? "half" : "full"}
            onChange={(next) => actions.width(index, next)}
          />
        </Field>
      ) : null}
      {titles.length > 1 ? (
        <Field label={/* i18n: Field settings, multi-step form: label of the menu of the step the field is on. */ intl.formatMessage({ id: "ws84czfd", defaultMessage: "Step" })}>
          <Select
            value={String(stepOf(field))}
            options={titles.map((title, step) => ({
              value: String(step),
              label: /* i18n: Field settings, multi-step form: a step in the Step menu. {number} counts from 1; {title} is the step's title, or “Step 1”, “Step 2”… when it has none. */ intl.formatMessage(
                { id: "eihvtmbp", defaultMessage: "{number}. {title}" },
                { number: step + 1, title },
              ),
            }))}
            onChange={(next) => actions.toStep(index, Number(next))}
          />
        </Field>
      ) : null}
      {hidden ? <AutofillEditor index={index} autofill={field.autofill} /> : null}
      {!layout ? (
        <BoundText
          path={p("defaultValue")}
          label={
            hidden
              ? /* i18n: Settings of a hidden field: label of the value sent when nothing on the page fills it. */ intl.formatMessage({ id: "w02mydhz", defaultMessage: "Default value" })
              : /* i18n: Field settings: label of an answer already filled in when the form shows. */ intl.formatMessage({ id: "f9mz8htm", defaultMessage: "Starts with" })
          }
          placeholder={
            hidden
              ? /* i18n: Settings of a hidden field: placeholder of its default value. */ intl.formatMessage({ id: "algu4b6l", defaultMessage: "Sent when nothing fills it" })
              : /* i18n: Field settings: placeholder of the answer already filled in. */ intl.formatMessage({ id: "pz616si8", defaultMessage: "An answer filled in already" })
          }
        />
      ) : null}

      {!layout && !hidden ? (
        <details className="app-details kit-insp__more" open={Boolean(field.validation)}>
          <summary>{/* i18n: Field settings: a section that opens, with checks on the answer (length, a pattern, a work email). */ intl.formatMessage({ id: "mwupvkzh", defaultMessage: "Checks" })}</summary>
          <ValidationEditor index={index} field={field} />
        </details>
      ) : null}

      <ConditionEditor
        path={p("showWhen")}
        rule={field.showWhen}
        fields={form.fields}
        selfId={field.id}
        // i18n: Field settings: label of the rule that shows the field only when another field has a given answer.
        label={intl.formatMessage({ id: "h045x1ro", defaultMessage: "Show only when…" })}
        // i18n: Field settings, Show only when…: the button that adds the rule.
        addLabel={intl.formatMessage({ id: "xcuge6xa", defaultMessage: "Add a rule" })}
        // i18n: Field settings: hint under “Show only when…”.
        hint={intl.formatMessage({ id: "kn8vf7lu", defaultMessage: "Shown, and sent, only when another field has a given answer." })}
      />

      {!layout ? (
        <details className="app-details kit-insp__more">
          <summary>{/* i18n: Field settings: a section that opens, with the name the answer is sent under and where a value comes from. */ intl.formatMessage({ id: "ukfq4gdc", defaultMessage: "Advanced" })}</summary>
          <NameEditor index={index} field={field} />
          {!hidden ? <AutofillEditor index={index} autofill={field.autofill} /> : null}
        </details>
      ) : null}
    </div>
  );
}
