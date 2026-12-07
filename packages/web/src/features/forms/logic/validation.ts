/**
 * Validation, in friendly presets first and a custom pattern last, and the
 * checks the "Test" run makes on an answer — the same rules the field's
 * settings describe.
 */
import type { FormField } from "@galley/core/kit";
import { FREE_MAILBOXES, patternRisk } from "@galley/core/forms/shared";
import { currentIntl, message, type Descriptor } from "@/lib/intl";
import { isLayout } from "./fieldTypes";

export type Validation = NonNullable<FormField["validation"]>;

export interface PatternPreset {
  id: string;
  /** The preset's name in the field's settings. */
  label: Descriptor;
  /** How the canvas line under the field names it, in the middle of a list of its rules. */
  rule: Descriptor;
  pattern: string;
  /** What visitors are told when an answer doesn't match: written into the form's file, in the site's language. */
  message: string;
}

/** Patterns people ask for, by what they mean. */
export const PATTERN_PRESETS: readonly PatternPreset[] = [
  {
    id: "letters",
    // i18n: Form builder, a field's settings: a choice in “Must look like”. Short.
    label: message({ id: "idbmgkkf", defaultMessage: "Letters and spaces only" }),
    // i18n: Form builder: one of a field's rules in the line under it on the canvas, among others such as “work email only” and “up to 80 characters”. Lower case.
    rule: message({ id: "vkqeib9l", defaultMessage: "letters and spaces only" }),
    pattern: "^[\\p{L} .'-]+$",
    // i18n-ignore: site content, written into the form's file.
    message: "Use letters only.",
  },
  {
    id: "digits",
    // i18n: Form builder, a field's settings: a choice in “Must look like”. Short.
    label: message({ id: "ccadzdgx", defaultMessage: "Digits only" }),
    // i18n: Form builder: one of a field's rules in the line under it on the canvas, among others such as “work email only” and “up to 80 characters”. Lower case.
    rule: message({ id: "lukwokws", defaultMessage: "digits only" }),
    pattern: "^[0-9]+$",
    // i18n-ignore: site content, written into the form's file.
    message: "Use digits only.",
  },
  {
    id: "us-zip",
    // i18n: Form builder, a field's settings: a choice in “Must look like”: a United States postal code. Short.
    label: message({ id: "lxblox42", defaultMessage: "US ZIP code" }),
    // i18n: Form builder: one of a field's rules in the line under it on the canvas (a United States postal code), among others such as “work email only”. Lower case, as English writes it here.
    rule: message({ id: "i840a9t2", defaultMessage: "us zip code" }),
    pattern: "^[0-9]{5}(-[0-9]{4})?$",
    // i18n-ignore: site content, written into the form's file.
    message: "Enter a 5-digit ZIP code.",
  },
  {
    id: "no-links",
    // i18n: Form builder, a field's settings: a choice in “Must look like”: the answer may not contain web links. Short.
    label: message({ id: "sj3qm633", defaultMessage: "No links" }),
    // i18n: Form builder: one of a field's rules in the line under it on the canvas (the answer may not contain web links), among others such as “work email only”. Lower case.
    rule: message({ id: "jfk0pzrh", defaultMessage: "no links" }),
    pattern: "^(?![\\s\\S]*(https?://|www\\.))[\\s\\S]*$",
    // i18n-ignore: site content, written into the form's file.
    message: "Leave out links, please.",
  },
];

export type PatternChoice = "none" | "custom" | (string & {});

/** Which preset a field's pattern is (or "custom" for anything else, "none" when there is none). */
export function patternChoice(validation: Validation | undefined): PatternChoice {
  const pattern = validation?.pattern;
  if (!pattern) return "none";
  return PATTERN_PRESETS.find((preset) => preset.pattern === pattern)?.id ?? "custom";
}

export function presetById(id: string): PatternPreset | undefined {
  return PATTERN_PRESETS.find((preset) => preset.id === id);
}

/** Whether a custom pattern can be used at all; the plain reason when it can't, or when it could stall the site's form. */
export function patternProblem(pattern: string): string | null {
  if (!pattern) return null;
  const intl = currentIntl();
  try {
    new RegExp(pattern, "u");
  } catch {
    // i18n: Form builder, a field's settings: under a custom pattern (a regular expression) that isn't valid.
    return intl.formatMessage({ id: "k9d08toa", defaultMessage: "This pattern can’t be read, so it won’t be checked. Check its brackets and backslashes." });
  }
  // The same rule the capture server applies (its words are core's PATTERN_RISK_MESSAGE), so the builder says it before Proof does.
  if (!patternRisk(pattern)) return null;
  // i18n: Form builder, a field's settings: under a custom pattern (a regular expression) that could take so long to check that the site's form stops responding.
  return intl.formatMessage({ id: "nyj9a6ns", defaultMessage: "This pattern could be slow enough to stall the site’s form; simplify it." });
}

/**
 * Free mailbox providers refused by "business email only": the one list the
 * capture server uses too, from the engine's dependency-free shared module
 * (the site kit's free-email-domains.js is its source; a test keeps them equal).
 */
export { FREE_MAILBOXES };

/**
 * What visitors are told — the site runtime's own default words (a site may
 * change them; packages/astro/src/forms/messages.js). The Test run shows them as
 * visitors would read them, so they are not the editor's words to translate.
 */
export const RUNTIME_MESSAGES = {
  // i18n-ignore: the site runtime's words, shown as visitors will see them.
  required: "Fill in this answer.",
  // i18n-ignore: the site runtime's words, shown as visitors will see them.
  requiredChoice: "Choose an answer.",
  // i18n-ignore: the site runtime's words, shown as visitors will see them.
  requiredCheck: "Tick this box to continue.",
  // i18n-ignore: the site runtime's words, shown as visitors will see them.
  email: "Enter an email address, like name@example.com.",
  // i18n-ignore: the site runtime's words, shown as visitors will see them.
  businessEmail: "Use your work email address. {domain} is a personal mailbox.",
  // i18n-ignore: the site runtime's words, shown as visitors will see them.
  url: "Enter a full web address, starting with https://.",
  // i18n-ignore: the site runtime's words, shown as visitors will see them.
  tel: "Enter a phone number, using digits.",
  // i18n-ignore: the site runtime's words, shown as visitors will see them.
  number: "Enter a number.",
  // i18n-ignore: the site runtime's words, shown as visitors will see them.
  date: "Enter a date.",
  // i18n-ignore: the site runtime's words, shown as visitors will see them.
  min: "Enter {min} or more.",
  // i18n-ignore: the site runtime's words, shown as visitors will see them.
  max: "Enter {max} or less.",
  // i18n-ignore: the site runtime's words, shown as visitors will see them.
  minLength: "Use at least {min} characters.",
  // i18n-ignore: the site runtime's words, shown as visitors will see them.
  maxLength: "Use {max} characters or fewer.",
  // i18n-ignore: the site runtime's words, shown as visitors will see them.
  pattern: "Check the format of this answer.",
} as const;

export type Answer = string | string[];

const asList = (value: Answer | undefined): string[] => (Array.isArray(value) ? value : value ? [value] : []).filter((item) => item !== "");

/**
 * What's wrong with an answer, in the words a visitor would see, or null when
 * it's fine. Mirrors the site runtime's check (`@galleycms/astro` forms/logic.js
 * `problem`) so a test run refuses exactly what the live form refuses: the
 * field's own message, when it has one, replaces every default.
 */
export function checkAnswer(field: FormField, value: Answer | undefined): string | null {
  const rules = field.validation ?? {};
  const say = (key: keyof typeof RUNTIME_MESSAGES, vars: Record<string, string | number> = {}) =>
    rules.message || RUNTIME_MESSAGES[key].replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? ""));
  const list = asList(value);
  const text = Array.isArray(value) ? value.join(",") : (value ?? "");
  if (isLayout(field) || field.type === "hidden") return null;
  if (list.length === 0 || ((field.type === "checkbox" || field.type === "consent") && text !== "true")) {
    if (!field.required) return null;
    if (field.type === "checkbox" || field.type === "consent") return say("requiredCheck");
    return say(field.type === "select" || field.type === "radio" || field.type === "checkboxes" ? "requiredChoice" : "required");
  }
  switch (field.type) {
    case "email": {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return say("email");
      const domain = text.split("@").pop()?.toLowerCase() ?? "";
      if (rules.businessEmailOnly && FREE_MAILBOXES.includes(domain)) return say("businessEmail", { domain });
      break;
    }
    case "url":
      try {
        if (!/^https?:$/.test(new URL(text).protocol)) return say("url");
      } catch {
        return say("url");
      }
      break;
    case "tel":
      if (!/^[+()\d\s./-]+$/.test(text) || text.replace(/\D/g, "").length < 5) return say("tel");
      break;
    case "number": {
      const number = Number(text);
      if (!Number.isFinite(number) || text.trim() === "") return say("number");
      if (rules.min !== undefined && number < rules.min) return say("min", { min: rules.min });
      if (rules.max !== undefined && number > rules.max) return say("max", { max: rules.max });
      break;
    }
    case "date":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) return say("date");
      break;
    case "select":
    case "radio":
    case "checkboxes":
      if (field.options && !list.every((item) => field.options?.some((option) => option.value === item))) return say("requiredChoice");
      break;
  }
  if (field.type !== "checkboxes" && field.type !== "number") {
    if (rules.minLength !== undefined && text.length < rules.minLength) return say("minLength", { min: rules.minLength });
    if (rules.maxLength !== undefined && text.length > rules.maxLength) return say("maxLength", { max: rules.maxLength });
  }
  if (rules.pattern) {
    try {
      if (!new RegExp(`^(?:${rules.pattern})$`, "u").test(text)) return say("pattern");
    } catch {
      return null;
    }
  }
  return null;
}

/** One line for the canvas: what the field's rules are, or null when it has none beyond required. */
export function describeValidation(field: FormField): string | null {
  const v = field.validation;
  if (!v) return null;
  const intl = currentIntl();
  const parts: string[] = [];
  if (v.businessEmailOnly) parts.push(/* i18n: Form builder: one of a field's rules in the line under it on the canvas: free mailboxes (gmail.com and the like) are refused. Lower case. */ intl.formatMessage({ id: "qcaq7x5a", defaultMessage: "work email only" }));
  if (v.minLength !== undefined && v.maxLength !== undefined) {
    parts.push(
      /* i18n: Form builder: one of a field's rules in the line under it on the canvas: how long the answer may be. {min} and {max} are numbers of characters. Lower case. */ intl.formatMessage(
        { id: "hv9kig1n", defaultMessage: "{min, number}–{max, plural, one {# character} other {# characters}}" },
        { min: v.minLength, max: v.maxLength },
      ),
    );
  } else if (v.minLength !== undefined) {
    parts.push(
      /* i18n: Form builder: one of a field's rules in the line under it on the canvas: the fewest characters the answer may have. Lower case. */ intl.formatMessage(
        { id: "va2a4u3h", defaultMessage: "at least {min, plural, one {# character} other {# characters}}" },
        { min: v.minLength },
      ),
    );
  } else if (v.maxLength !== undefined) {
    parts.push(
      /* i18n: Form builder: one of a field's rules in the line under it on the canvas: the most characters the answer may have. Lower case. */ intl.formatMessage(
        { id: "zxhw1c7l", defaultMessage: "up to {max, plural, one {# character} other {# characters}}" },
        { max: v.maxLength },
      ),
    );
  }
  if (v.min !== undefined && v.max !== undefined) {
    parts.push(/* i18n: Form builder: one of a number field's rules in the line under it on the canvas: the smallest and largest number allowed. Lower case. */ intl.formatMessage({ id: "x8akytp1", defaultMessage: "{min, number} to {max, number}" }, { min: v.min, max: v.max }));
  } else if (v.min !== undefined) {
    parts.push(/* i18n: Form builder: one of a number field's rules in the line under it on the canvas: the smallest number allowed. Lower case. */ intl.formatMessage({ id: "xd8rznzq", defaultMessage: "{min, number} or more" }, { min: v.min }));
  } else if (v.max !== undefined) {
    parts.push(/* i18n: Form builder: one of a number field's rules in the line under it on the canvas: the largest number allowed. Lower case. */ intl.formatMessage({ id: "kxd2k064", defaultMessage: "{max, number} or less" }, { max: v.max }));
  }
  const choice = patternChoice(v);
  if (choice === "custom") parts.push(/* i18n: Form builder: one of a field's rules in the line under it on the canvas: the answer must match a custom pattern (a regular expression). Lower case. */ intl.formatMessage({ id: "dbf292e5", defaultMessage: "custom check" }));
  else if (choice !== "none") {
    const preset = presetById(choice);
    parts.push(preset ? intl.formatMessage(preset.rule) : "");
  }
  return parts.length ? parts.join(" · ") : null;
}
