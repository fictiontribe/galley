import { useIntl } from "react-intl";
import type { FormAutofill } from "@galley/core/kit";
import { message, type Descriptor } from "@/lib/intl";
import { Field, SegmentedControl, Select } from "@/ui";
import { fieldPath } from "../logic/fieldOps";
import { BoundText } from "../file/Bound";
import { useEdits } from "../file/hooks";

const SOURCES: Array<{ value: FormAutofill["from"] | "none"; label: Descriptor }> = [
  { value: "none", label: /* i18n: Field settings, Filled from: the field isn't filled from the page; its default value is sent. */ message({ id: "ohp8sviw", defaultMessage: "Nothing — use the default value" }) },
  { value: "utm", label: /* i18n: Field settings, Filled from: one of the campaign codes in the page address (utm_source…). UTM is their name. */ message({ id: "lfm0ilfd", defaultMessage: "A campaign code (UTM)" }) },
  { value: "query", label: /* i18n: Field settings, Filled from: a named part of the page address after “?” (a query parameter). */ message({ id: "qkwei6e1", defaultMessage: "Part of the page address" }) },
  { value: "page-url", label: /* i18n: Field settings, Filled from: the address of the page the form was sent from. */ message({ id: "k202kume", defaultMessage: "The page address" }) },
  { value: "page-title", label: /* i18n: Field settings, Filled from: the title of the page the form was sent from. */ message({ id: "reh3aumm", defaultMessage: "The page title" }) },
  { value: "referrer", label: /* i18n: Field settings, Filled from: the address of the page before (the referrer). */ message({ id: "o3rm2d0p", defaultMessage: "The page the visitor came from" }) },
  { value: "cookie", label: /* i18n: Field settings, Filled from: a cookie the site sets. */ message({ id: "gmha1itv", defaultMessage: "A cookie" }) },
];

/** The box for the key a source reads; the placeholder is also the key a new source starts with, written into the form's file. */
const KEY_LABEL: Partial<Record<FormAutofill["from"], { label: Descriptor; placeholder: string; hint: Descriptor }>> = {
  utm: {
    // i18n: Field settings, Filled from a campaign code: label of which code (utm_source, utm_medium…).
    label: message({ id: "w9fxf2nl", defaultMessage: "Which code" }),
    // i18n-ignore: code, written into the form's file.
    placeholder: "utm_source",
    // i18n: Field settings, Filled from a campaign code: hint listing the five codes. Keep the code names as they are.
    hint: message({ id: "t4xlptzb", defaultMessage: "utm_source, utm_medium, utm_campaign, utm_term or utm_content." }),
  },
  query: {
    // i18n: Field settings, Filled from part of the page address: label of the name of that part (a query parameter).
    label: message({ id: "kso9ly2s", defaultMessage: "Name in the address" }),
    // i18n-ignore: code, written into the form's file.
    placeholder: "ref",
    // i18n: Field settings, Filled from part of the page address: hint with an example. Keep ?ref=spring and ref as they are.
    hint: message({ id: "fbexzwe3", defaultMessage: "For ?ref=spring, the name is ref." }),
  },
  cookie: {
    // i18n: Field settings, Filled from a cookie: label of the cookie's name.
    label: message({ id: "hkj3tf7m", defaultMessage: "Cookie name" }),
    // i18n-ignore: code, written into the form's file.
    placeholder: "_ga",
    // i18n: Field settings, Filled from a cookie: hint under the cookie's name.
    hint: message({ id: "qjydzffi", defaultMessage: "Only cookies the site itself sets can be read." }),
  },
};

/** Where a hidden (or prefilled) field takes its value from on the page. */
export function AutofillEditor({ index, autofill }: { index: number; autofill: FormAutofill | undefined }) {
  const intl = useIntl();
  const edits = useEdits();
  const path = fieldPath(index, "autofill");
  const from = autofill?.from ?? "none";
  const key = autofill && KEY_LABEL[autofill.from];
  return (
    <div className="kit-insp__group">
      <Field label={/* i18n: Field settings: label of the menu of where on the page a field's value comes from. */ intl.formatMessage({ id: "pa7ia1lw", defaultMessage: "Filled from" })}>
        <Select
          value={from}
          options={SOURCES.map((source) => ({ value: source.value, label: intl.formatMessage(source.label) }))}
          onChange={(next) => {
            if (next === "none") edits.apply({ op: "unset", path });
            else {
              const source = next as FormAutofill["from"];
              const value: { from: string; key?: string } = { from: source };
              if (KEY_LABEL[source]) value.key = autofill?.key ?? KEY_LABEL[source]?.placeholder;
              edits.apply({ op: "set", path, value });
            }
          }}
        />
      </Field>
      {key ? <BoundText path={[...path, "key"]} label={intl.formatMessage(key.label)} placeholder={key.placeholder} hint={intl.formatMessage(key.hint)} mono keep /> : null}
      {autofill?.from === "utm" ? (
        <Field
          // i18n: Field settings, Filled from a campaign code: label of the choice between the visitor's latest and first visit.
          label={intl.formatMessage({ id: "npmd2ct1", defaultMessage: "From which visit" })}
          group
          hint={
            autofill.touch === "first"
              ? /* i18n: Field settings, From which visit: under the choice when First is chosen. */ intl.formatMessage({ id: "v2byexzm", defaultMessage: "The code from the visitor’s first arrival, even weeks before." })
              : /* i18n: Field settings, From which visit: under the choice when Latest is chosen. */ intl.formatMessage({ id: "fun1m0r8", defaultMessage: "The code from the visit when the form was sent." })
          }
        >
          <SegmentedControl
            // i18n: Field settings, Filled from a campaign code: label of the choice between the visitor's latest and first visit.
            label={intl.formatMessage({ id: "npmd2ct1", defaultMessage: "From which visit" })}
            options={[
              { value: "last", label: /* i18n: Field settings, From which visit: the visit when the form was sent. Short (a segmented control). */ intl.formatMessage({ id: "tjp4rll9", defaultMessage: "Latest" }) },
              { value: "first", label: /* i18n: Field settings, From which visit: the visitor's first visit. Short (a segmented control). */ intl.formatMessage({ id: "xnv2yphy", defaultMessage: "First" }) },
            ]}
            value={autofill.touch === "first" ? "first" : "last"}
            onChange={(next) => edits.choose([...path, "touch"], next === "last" ? undefined : next)}
          />
        </Field>
      ) : null}
    </div>
  );
}
