import { useIntl } from "react-intl";
import type { FieldPath } from "@galley/core/types";
import type { FormField } from "@galley/core/kit";
import { Button, Field, Input, Select } from "@/ui";
import { conditionTargets, ruleValues } from "../logic/conditions";
import { useEdits } from "../file/hooks";

export interface Rule {
  field: string;
  equals?: string;
  notEquals?: string;
}

export interface ConditionEditorProps {
  /** Where the rule lives in the file (`fields.3.showWhen`, `destinations.1.when`). */
  path: FieldPath;
  rule: Rule | undefined;
  fields: readonly FormField[];
  /** The field the rule belongs to (left out of the choices). */
  selfId: string | null;
  /** Destinations only allow "is". */
  allowNot?: boolean;
  label: string;
  addLabel: string;
  hint: string;
}

/** "Show only when…": pick another field and the answer it must have. */
export function ConditionEditor({ path, rule, fields, selfId, allowNot = true, label, addLabel, hint }: ConditionEditorProps) {
  const intl = useIntl();
  const edits = useEdits();
  const targets = conditionTargets(fields, selfId);
  if (!rule) {
    return (
      <Field
        label={label}
        hint={targets.length === 0 ? /* i18n: Form builder: under the button that adds a rule (“Show only when…”, a destination's condition) when the form has no other field to look at. */ intl.formatMessage({ id: "o10iay6x", defaultMessage: "Add another field first — a rule needs a field to look at." }) : hint}
        group
      >
        <Button
          size="sm"
          variant="secondary"
          disabled={targets.length === 0}
          onClick={() => {
            const target = targets[0];
            if (!target) return;
            const first = ruleValues(target)?.[0]?.value;
            edits.apply({ op: "set", path, value: first !== undefined ? { field: target.id, equals: first } : allowNot ? { field: target.id } : { field: target.id, equals: "" } });
          }}
        >
          {addLabel}
        </Button>
      </Field>
    );
  }
  const target = fields.find((field) => field.id === rule.field);
  const values = ruleValues(target);
  const negated = rule.notEquals !== undefined;
  const filled = rule.equals === undefined && rule.notEquals === undefined;
  const current = negated ? (rule.notEquals ?? "") : (rule.equals ?? "");
  const valueKey = negated ? "notEquals" : "equals";
  const comparisons = [
    ...(allowNot && !values
      ? [{ value: "filled", label: /* i18n: Form builder, a rule: a choice in the menu between the field and the answer, read as “<field> has an answer” (no answer box follows). Lower case. Short. */ intl.formatMessage({ id: "vxq6gpxd", defaultMessage: "has an answer" }) }]
      : []),
    { value: "is", label: /* i18n: Form builder, a rule: a choice in the menu between the field and the answer, read as “<field> is <answer>”. Lower case. Short. */ intl.formatMessage({ id: "tiqwog97", defaultMessage: "is" }) },
    ...(allowNot ? [{ value: "not", label: /* i18n: Form builder, a rule: a choice in the menu between the field and the answer, read as “<field> isn’t <answer>”. Lower case. Short. */ intl.formatMessage({ id: "jo12z14u", defaultMessage: "isn’t" }) }] : []),
  ];
  return (
    <Field
      label={label}
      group
      hint={target ? undefined : /* i18n: Form builder: under a rule whose field was removed from the form. */ intl.formatMessage({ id: "qz6j83bb", defaultMessage: "The field this looked at was removed. Pick another, or remove the rule." })}
    >
      <div className="kit-rule">
        <Select
          // i18n: Form builder, a rule: screen reader label of the menu of the field the rule looks at.
          aria-label={intl.formatMessage({ id: "az0qy902", defaultMessage: "Field" })}
          value={target ? rule.field : ""}
          placeholder={target ? undefined : /* i18n: Form builder, a rule: the menu of fields when the one it looked at was removed. */ intl.formatMessage({ id: "pz0wi38s", defaultMessage: "Pick a field" })}
          options={targets.map((candidate) => ({ value: candidate.id, label: candidate.label?.trim() || candidate.id }))}
          onChange={(id) => {
            const first = ruleValues(fields.find((field) => field.id === id))?.[0]?.value;
            edits.apply({ op: "set", path, value: first !== undefined ? { field: id, [valueKey]: first } : allowNot ? { field: id } : { field: id, equals: "" } });
          }}
        />
        {comparisons.length > 1 ? (
          <Select
            // i18n: Form builder, a rule: screen reader label of the menu between the field and the answer (is, isn’t, has an answer).
            aria-label={intl.formatMessage({ id: "cxlxxv6y", defaultMessage: "Comparison" })}
            value={filled ? "filled" : negated ? "not" : "is"}
            options={comparisons}
            onChange={(next) => edits.apply({ op: "set", path, value: next === "filled" ? { field: rule.field } : { field: rule.field, [next === "not" ? "notEquals" : "equals"]: current } })}
          />
        ) : (
          <span className="kit-rule__word">{/* i18n: Form builder, a destination's condition: the word between the field and the answer, read as “<field> is <answer>”. Lower case. Short. */ intl.formatMessage({ id: "se34ydzx", defaultMessage: "is" })}</span>
        )}
        {filled && allowNot && !values ? null : values ? (
          <Select
            // i18n: Form builder, a rule: screen reader label of the menu of the answer the field must have.
            aria-label={intl.formatMessage({ id: "wch2rv70", defaultMessage: "Answer" })}
            value={current}
            options={values}
            onChange={(next) => edits.choose([...path, valueKey], next)}
          />
        ) : (
          <Input
            // i18n: Form builder, a rule: screen reader label of the box for the answer the field must have.
            aria-label={intl.formatMessage({ id: "fytj6znn", defaultMessage: "Answer" })}
            size="sm"
            value={current}
            // i18n: Form builder, a rule: placeholder of the box for the answer the field must have.
            placeholder={intl.formatMessage({ id: "g869umo2", defaultMessage: "An answer" })}
            onChange={(event) => edits.type([...path, valueKey], event.target.value, true)}
            onBlur={() => edits.commit([...path, valueKey])}
          />
        )}
      </div>
      <Button size="sm" variant="quiet" onClick={() => edits.apply({ op: "unset", path })}>
        {/* i18n: Form builder: button that removes a rule (“Show only when…”, a destination's condition). */ intl.formatMessage({ id: "pxarg8q4", defaultMessage: "Remove the rule" })}
      </Button>
    </Field>
  );
}
