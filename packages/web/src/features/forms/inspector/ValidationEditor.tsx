import { useIntl } from "react-intl";
import type { FormField } from "@galley/core/kit";
import { Field, Select } from "@/ui";
import { fieldPath } from "../logic/fieldOps";
import { PATTERN_PRESETS, patternChoice, patternProblem, presetById } from "../logic/validation";
import { BoundNumber, BoundText, BoundToggle } from "../file/Bound";
import { useEdits } from "../file/hooks";

const LENGTH_TYPES = new Set<FormField["type"]>(["text", "textarea", "tel", "url", "email"]);
const PATTERN_TYPES = new Set<FormField["type"]>(["text", "textarea", "tel", "number"]);

/** Checks on an answer: friendly presets first, a custom pattern last, and the message visitors see. */
export function ValidationEditor({ index, field }: { index: number; field: FormField }) {
  const intl = useIntl();
  const edits = useEdits();
  const path = (key: string) => fieldPath(index, "validation", key);
  const choice = patternChoice(field.validation);
  const pattern = field.validation?.pattern ?? "";
  const options = [
    { value: "none", label: /* i18n: Field settings, Checks, Must look like: no format is checked. */ intl.formatMessage({ id: "z5b2v0e8", defaultMessage: "No pattern" }) },
    ...PATTERN_PRESETS.map((preset) => ({ value: preset.id, label: intl.formatMessage(preset.label) })),
    { value: "custom", label: /* i18n: Field settings, Checks, Must look like: a regular expression of one's own, typed in below. */ intl.formatMessage({ id: "tklpixt4", defaultMessage: "Custom pattern…" }) },
  ];
  const choose = (next: string) => {
    if (next === "none") {
      edits.apply({ op: "unset", path: path("pattern") });
      return;
    }
    if (next === "custom") {
      edits.choose(path("pattern"), pattern || "^.+$");
      return;
    }
    const preset = presetById(next);
    if (!preset) return;
    edits.apply({ op: "set", path: path("pattern"), value: preset.pattern }, ...(field.validation?.message ? [] : [{ op: "set" as const, path: path("message"), value: preset.message }]));
  };

  return (
    <div className="kit-insp__group">
      {field.type === "email" ? (
        <BoundToggle
          path={path("businessEmailOnly")}
          // i18n: Field settings of an Email field, Checks: a switch that refuses personal mailboxes.
          label={intl.formatMessage({ id: "ifhr7aps", defaultMessage: "Work email only" })}
          // i18n: Field settings of an Email field, Checks: under the Work email only switch. gmail.com and outlook.com are mailbox domains; keep them as they are.
          description={intl.formatMessage({ id: "leat2jjp", defaultMessage: "Refuses free mailboxes like gmail.com and outlook.com." })}
        />
      ) : null}
      {LENGTH_TYPES.has(field.type) ? (
        <div className="app-form-row">
          <BoundNumber path={path("minLength")} label={/* i18n: Field settings, Checks: the fewest characters an answer may have. Short. */ intl.formatMessage({ id: "js8zgy1e", defaultMessage: "Fewest characters" })} min={0} />
          <BoundNumber path={path("maxLength")} label={/* i18n: Field settings, Checks: the most characters an answer may have. Short. */ intl.formatMessage({ id: "ue7ev7v1", defaultMessage: "Most characters" })} min={0} />
        </div>
      ) : null}
      {field.type === "number" ? (
        <div className="app-form-row">
          <BoundNumber path={path("min")} label={/* i18n: Field settings of a Number field, Checks: the smallest number allowed. Short. */ intl.formatMessage({ id: "mgf4njci", defaultMessage: "Smallest number" })} />
          <BoundNumber path={path("max")} label={/* i18n: Field settings of a Number field, Checks: the largest number allowed. Short. */ intl.formatMessage({ id: "xr15w1ut", defaultMessage: "Largest number" })} />
        </div>
      ) : null}
      {PATTERN_TYPES.has(field.type) ? (
        <Field label={/* i18n: Field settings, Checks: label of the menu of formats the answer must have (a pattern). */ intl.formatMessage({ id: "k3rognwu", defaultMessage: "Must look like" })}>
          <Select value={choice} options={options} onChange={choose} />
        </Field>
      ) : null}
      {choice === "custom" ? (
        <BoundText
          path={path("pattern")}
          // i18n: Field settings, Checks: label of the box for a regular expression of one's own.
          label={intl.formatMessage({ id: "o64x67sr", defaultMessage: "Custom pattern" })}
          mono
          // i18n: Field settings, Checks: hint under “Custom pattern”.
          hint={intl.formatMessage({ id: "w78dvezq", defaultMessage: "For developers: a regular expression the whole answer must match." })}
          error={patternProblem(pattern)}
        />
      ) : null}
      {field.validation ? (
        <BoundText
          path={path("message")}
          // i18n: Field settings, Checks: label of the message visitors see when the answer fails the checks. “When it doesn’t” means when the answer doesn’t pass the checks above.
          label={intl.formatMessage({ id: "n1gmis5n", defaultMessage: "Message when it doesn’t" })}
          // i18n: Field settings, Checks: placeholder of the message visitors see when the answer fails the checks, a sample of what to write there.
          placeholder={intl.formatMessage({ id: "kmq5bqcr", defaultMessage: "Check this and try again." })}
          // i18n: Field settings, Checks: hint under “Message when it doesn’t”.
          hint={intl.formatMessage({ id: "xei71kua", defaultMessage: "Shown under the field to the visitor." })}
        />
      ) : null}
    </div>
  );
}
