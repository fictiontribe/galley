/**
 * The field types offered in the palette, and the field each one starts as.
 * Defaults are what most forms want: an email field is labelled "Email",
 * required, and sent as `email`.
 */
import type { FormAutofill, FormField, FormFieldOption, FormFieldType } from "@galley/core/kit";
import { currentIntl, message, type Descriptor } from "@/lib/intl";
import { nameFromLabel, uniqueName } from "./names";
import { valueFromLabel } from "./options";

export type PaletteKind =
  | "text"
  | "email"
  | "tel"
  | "textarea"
  | "choice"
  | "checkboxes"
  | "checkbox"
  | "date"
  | "number"
  | "url"
  | "consent"
  | "hidden"
  | "heading"
  | "paragraph";

export interface PaletteItem {
  kind: PaletteKind;
  /** The type it is written as. */
  type: FormFieldType;
  label: Descriptor;
  /** Spoken and shown on hover: what it adds. */
  description: Descriptor;
  group: "fields" | "layout";
  /** A two-character glyph for the palette tile. */
  glyph: string;
}

export const PALETTE: readonly PaletteItem[] = [
  {
    kind: "text",
    type: "text",
    // i18n: Form builder: a field type, in the palette, the ＋ menu between fields and over the field's settings: a field for a one-line answer. Short.
    label: message({ id: "wu8p6223", defaultMessage: "Text" }),
    // i18n: Form builder palette: what the “Text” tile adds, shown on hover and read by screen readers.
    description: message({ id: "o0rfs5l3", defaultMessage: "A one-line answer" }),
    group: "fields",
    glyph: "Aa",
  },
  {
    kind: "email",
    type: "email",
    // i18n: Form builder: a field type, in the palette, the ＋ menu between fields and over the field's settings: a field for an email address. Short.
    label: message({ id: "vahkxrb5", defaultMessage: "Email" }),
    // i18n: Form builder palette: what the “Email” tile adds, shown on hover and read by screen readers.
    description: message({ id: "w1d4kph1", defaultMessage: "An email address, checked as it’s typed" }),
    group: "fields",
    glyph: "@",
  },
  {
    kind: "tel",
    type: "tel",
    // i18n: Form builder: a field type, in the palette, the ＋ menu between fields and over the field's settings: a field for a phone number. Short.
    label: message({ id: "dvrgchu4", defaultMessage: "Phone" }),
    // i18n: Form builder palette: what the “Phone” tile adds, shown on hover and read by screen readers.
    description: message({ id: "pdza25an", defaultMessage: "A phone number" }),
    group: "fields",
    glyph: "☏",
  },
  {
    kind: "textarea",
    type: "textarea",
    // i18n: Form builder: a field type, in the palette, the ＋ menu between fields and over the field's settings: a field for several lines of text. Short.
    label: message({ id: "yabzhc9c", defaultMessage: "Long text" }),
    // i18n: Form builder palette: what the “Long text” tile adds, shown on hover and read by screen readers.
    description: message({ id: "itcw93j9", defaultMessage: "Several lines, for messages" }),
    group: "fields",
    glyph: "¶",
  },
  {
    kind: "choice",
    type: "select",
    // i18n: Form builder: a field type, in the palette, the ＋ menu between fields and over the field's settings: a field where the visitor picks one of several options. Short.
    label: message({ id: "gj7ymc0j", defaultMessage: "Choice" }),
    // i18n: Form builder palette: what the “Choice” tile adds, shown on hover and read by screen readers.
    description: message({ id: "x7puoq8r", defaultMessage: "One of several options, as a dropdown or a list" }),
    group: "fields",
    glyph: "▾",
  },
  {
    kind: "checkboxes",
    type: "checkboxes",
    // i18n: Form builder: a field type, in the palette, the ＋ menu between fields and over the field's settings: a field where the visitor ticks any number of options. Short.
    label: message({ id: "yrzhcvlq", defaultMessage: "Checkboxes" }),
    // i18n: Form builder palette: what the “Checkboxes” tile adds, shown on hover and read by screen readers.
    description: message({ id: "nrubp0w5", defaultMessage: "Any number of options" }),
    group: "fields",
    glyph: "☑",
  },
  {
    kind: "checkbox",
    type: "checkbox",
    // i18n: Form builder: a field type, in the palette, the ＋ menu between fields and over the field's settings: a single box the visitor ticks or leaves empty. Short.
    label: message({ id: "w38ps62s", defaultMessage: "Yes-no box" }),
    // i18n: Form builder palette: what the “Yes-no box” tile adds, shown on hover and read by screen readers.
    description: message({ id: "nvdmpqbe", defaultMessage: "One box to tick" }),
    group: "fields",
    glyph: "✓",
  },
  {
    kind: "date",
    type: "date",
    // i18n: Form builder: a field type, in the palette, the ＋ menu between fields and over the field's settings: a field for a date. Short.
    label: message({ id: "dqzjpe5r", defaultMessage: "Date" }),
    // i18n: Form builder palette: what the “Date” tile adds, shown on hover and read by screen readers.
    description: message({ id: "bp0tur4y", defaultMessage: "A day from a calendar" }),
    group: "fields",
    glyph: "31",
  },
  {
    kind: "number",
    type: "number",
    // i18n: Form builder: a field type, in the palette, the ＋ menu between fields and over the field's settings: a field for a number. Short.
    label: message({ id: "y9uy69yz", defaultMessage: "Number" }),
    // i18n: Form builder palette: what the “Number” tile adds, shown on hover and read by screen readers.
    description: message({ id: "cxx0m0t9", defaultMessage: "A number, with an optional range" }),
    group: "fields",
    glyph: "#",
  },
  {
    kind: "url",
    type: "url",
    // i18n: Form builder: a field type, in the palette, the ＋ menu between fields and over the field's settings: a field for a website's address (URL). Short.
    label: message({ id: "lxl7s8b7", defaultMessage: "Web address" }),
    // i18n: Form builder palette: what the “Web address” tile adds, shown on hover and read by screen readers.
    description: message({ id: "gdiabgbt", defaultMessage: "A link to a website" }),
    group: "fields",
    glyph: "↗",
  },
  {
    kind: "consent",
    type: "consent",
    // i18n: Form builder: a field type, in the palette, the ＋ menu between fields and over the field's settings: a box the visitor ticks to agree to something, such as a privacy policy. Short.
    label: message({ id: "dwjnssb1", defaultMessage: "Consent" }),
    // i18n: Form builder palette: what the “Consent” tile adds, shown on hover and read by screen readers.
    description: message({ id: "bdpkngdj", defaultMessage: "An agreement with its own text" }),
    group: "fields",
    glyph: "§",
  },
  {
    kind: "hidden",
    type: "hidden",
    // i18n: Form builder: a field type, in the palette, the ＋ menu between fields and over the field's settings: a field visitors never see, filled in on the page, such as a campaign code. Short.
    label: message({ id: "x2na0ks9", defaultMessage: "Hidden / tracking" }),
    // i18n: Form builder palette: what the “Hidden / tracking” tile adds, shown on hover and read by screen readers.
    description: message({ id: "gouuxy57", defaultMessage: "Sent with the answers, never shown — campaign codes, the page address" }),
    group: "fields",
    glyph: "◌",
  },
  {
    kind: "heading",
    type: "heading",
    // i18n: Form builder: a layout item (not a field), in the palette, the ＋ menu between fields and over its settings: a sub-heading inside the form. Short.
    label: message({ id: "g7vr111x", defaultMessage: "Heading" }),
    // i18n: Form builder palette: what the “Heading” tile adds, shown on hover and read by screen readers.
    description: message({ id: "nc248roz", defaultMessage: "A sub-heading inside the form" }),
    group: "layout",
    glyph: "H",
  },
  {
    kind: "paragraph",
    type: "paragraph",
    // i18n: Form builder: a layout item (not a field), in the palette, the ＋ menu between fields and over its settings: a line of explanation inside the form, not a field. Short.
    label: message({ id: "a4oxt1bi", defaultMessage: "Text" }),
    // i18n: Form builder palette: what the “Text” tile adds, shown on hover and read by screen readers.
    description: message({ id: "popft1dr", defaultMessage: "A line of explanation" }),
    group: "layout",
    glyph: "≡",
  },
];

export function paletteItem(kind: PaletteKind): PaletteItem {
  return PALETTE.find((item) => item.kind === kind) ?? (PALETTE[0] as PaletteItem);
}

/** The palette tile a field belongs to (select and radio are both "Choice"). */
export function kindOfField(field: Pick<FormField, "type">): PaletteKind {
  if (field.type === "select" || field.type === "radio") return "choice";
  return (PALETTE.find((item) => item.type === field.type)?.kind ?? "text") as PaletteKind;
}

/** The plain name of a field's type, for the inspector and screen readers. */
export function typeLabel(field: Pick<FormField, "type">): string {
  const intl = currentIntl();
  if (field.type === "select") {
    // i18n: Form builder: the type of a Choice field shown as a dropdown, over the field's settings and read by screen readers. “Choice” is the palette's name for it. Short.
    return intl.formatMessage({ id: "rf47e1h3", defaultMessage: "Choice · dropdown" });
  }
  if (field.type === "radio") {
    // i18n: Form builder: the type of a Choice field shown as a list of options, over the field's settings and read by screen readers. “Choice” is the palette's name for it. Short.
    return intl.formatMessage({ id: "lz5lfui2", defaultMessage: "Choice · list" });
  }
  if (field.type === "paragraph") {
    // i18n: Form builder: the type of a line of explanation (the palette's layout “Text”, not a field), over its settings and read by screen readers. Short.
    return intl.formatMessage({ id: "jga5tvyh", defaultMessage: "Text (layout)" });
  }
  return intl.formatMessage(paletteItem(kindOfField(field)).label);
}

/** Layout items take no answer and are never sent. */
export function isLayout(field: Pick<FormField, "type">): boolean {
  return field.type === "heading" || field.type === "paragraph";
}

export function hasOptions(field: Pick<FormField, "type">): boolean {
  return field.type === "select" || field.type === "radio" || field.type === "checkboxes";
}

const options = (...labels: string[]): FormFieldOption[] => labels.map((label) => ({ value: valueFromLabel(label), label }));

interface Start {
  label: string;
  required?: boolean;
  placeholder?: string;
  options?: FormFieldOption[];
  text?: string;
  autofill?: FormAutofill;
}

/**
 * What a new field starts as. All of it is written into the form's file and
 * shown to the site's visitors, in the site's language, not the editor's: it
 * stays as it is, and the field's id comes from the label.
 */
const STARTS: Record<PaletteKind, Start> = {
  // i18n-ignore: site content, written into the form's file.
  text: { label: "Short answer" },
  // i18n-ignore: site content, written into the form's file.
  email: { label: "Email", required: true },
  // i18n-ignore: site content, written into the form's file.
  tel: { label: "Phone" },
  // i18n-ignore: site content, written into the form's file.
  textarea: { label: "Message" },
  // i18n-ignore: site content, written into the form's file.
  choice: { label: "Choose one", options: options("Option 1", "Option 2", "Option 3") },
  // i18n-ignore: site content, written into the form's file.
  checkboxes: { label: "Choose any", options: options("Option 1", "Option 2", "Option 3") },
  // i18n-ignore: site content, written into the form's file.
  checkbox: { label: "Keep me updated" },
  // i18n-ignore: site content, written into the form's file.
  date: { label: "Date" },
  // i18n-ignore: site content, written into the form's file.
  number: { label: "Number" },
  // i18n-ignore: site content, written into the form's file.
  url: { label: "Website", placeholder: "https://" },
  // i18n-ignore: site content, written into the form's file.
  consent: { label: "Consent", required: true, text: "I agree to the privacy policy." },
  // i18n-ignore: site content, written into the form's file.
  hidden: { label: "Campaign", autofill: { from: "query", key: "campaign" } },
  // i18n-ignore: site content, written into the form's file.
  heading: { label: "Heading", text: "About you" },
  // i18n-ignore: site content, written into the form's file.
  paragraph: { label: "Text", text: "A line of explanation for the people filling this in." },
};

/**
 * A new field of this kind, with an id no other field has. Keys come in the
 * order people read them in the file: id, type, label, then the rest.
 */
export function defaultField(kind: PaletteKind, taken: Iterable<string>, step = 0): FormField {
  const item = paletteItem(kind);
  const start = STARTS[kind];
  const base = item.group === "layout" ? kind : nameFromLabel(start.label);
  const field: FormField = { id: uniqueName(base, taken), type: item.type, label: start.label };
  if (start.required) field.required = true;
  if (start.placeholder) field.placeholder = start.placeholder;
  if (start.options) field.options = start.options.map((option) => ({ ...option }));
  if (start.text) field.text = start.text;
  if (start.autofill) field.autofill = { ...start.autofill };
  if (step > 0) field.step = step;
  return field;
}
