/**
 * The site kit's two file formats as zod schemas, in the engine: a form
 * (`src/content/forms/<id>.json`) and the scripts setup (`src/data/scripts.json`),
 * with the schemas a site declares a section's key and other versions with.
 *
 * These are the kit's own schemas (`packages/astro/src/schema.js`, which a
 * site's build validates its files with) written against the engine's zod,
 * because the engine can't load Astro's. They must stay the same schema:
 * `test/site-kit/schema-drift.test.ts` compares the two structurally and on
 * a corpus of files, and checks both against the contract types in kit.ts —
 * it fails if any of the three disagree. Change all three together.
 */
import { z } from "zod";
import { FORM_PROVIDERS, SCRIPT_INTEGRATIONS } from "../kit-catalog";
import type { FormDefinition, ScriptsConfig } from "../kit";
import { MAX_VARIANTS } from "../personalization/markup";
import type { JsonValue } from "../types";

const json: z.ZodType<JsonValue> = z.lazy(() => z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(json), z.record(z.string(), json)]));
const settings = z.record(z.string(), json);
const stringMap = z.record(z.string(), z.string());

export const FIELD_TYPES = [
  "text",
  "email",
  "tel",
  "url",
  "number",
  "textarea",
  "select",
  "radio",
  "checkbox",
  "checkboxes",
  "date",
  "hidden",
  "consent",
  "heading",
  "paragraph",
] as const;

/** Types that are only layout: they have no value and are never submitted. */
export const LAYOUT_TYPES: ReadonlySet<string> = new Set(["heading", "paragraph"]);
/** Types that need `options`. */
export const OPTION_TYPES: ReadonlySet<string> = new Set(["select", "radio", "checkboxes"]);

/** A form field's or a script's id (validate.ts says the rule in the person's language when one doesn't match). */
export const FIELD_ID = /^[a-z][a-z0-9_-]*$/;
const ID_MESSAGE = "Use lowercase letters, digits, hyphens and underscores, starting with a letter.";

export const formFieldSchema = z.object({
  id: z.string().regex(FIELD_ID, ID_MESSAGE),
  type: z.enum(FIELD_TYPES),
  label: z.string().optional(),
  name: z.string().optional(),
  placeholder: z.string().optional(),
  help: z.string().optional(),
  required: z.boolean().optional(),
  options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
  defaultValue: z.string().optional(),
  width: z.enum(["full", "half"]).optional(),
  validation: z
    .object({
      pattern: z.string().optional(),
      minLength: z.number().optional(),
      maxLength: z.number().optional(),
      min: z.number().optional(),
      max: z.number().optional(),
      message: z.string().optional(),
      businessEmailOnly: z.boolean().optional(),
    })
    .optional(),
  showWhen: z
    .object({
      field: z.string(),
      equals: z.string().optional(),
      notEquals: z.string().optional(),
      in: z.array(z.string()).optional(),
    })
    .optional(),
  autofill: z
    .object({
      from: z.enum(["query", "utm", "referrer", "page-url", "page-title", "cookie"]),
      key: z.string().optional(),
      touch: z.enum(["first", "last"]).optional(),
    })
    .optional(),
  text: z.string().optional(),
  step: z.number().int().min(0).optional(),
});

export const formDestinationSchema = z.object({
  provider: z.string().min(1),
  settings,
  mapping: stringMap.optional(),
  constants: stringMap.optional(),
  when: z.object({ field: z.string(), equals: z.string() }).optional(),
});

export const formActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("message"), title: z.string().optional(), text: z.string() }),
  z.object({ type: z.literal("redirect"), url: z.string(), passFields: z.array(z.string()).optional(), delaySeconds: z.number().optional() }),
  z.object({ type: z.literal("download"), url: z.string(), label: z.string().optional(), auto: z.boolean().optional() }),
  z.object({
    type: z.literal("event"),
    name: z.string(),
    target: z.enum(["dataLayer", "gtag", "dom"]).optional(),
    params: stringMap.optional(),
  }),
  z.object({ type: z.literal("webhook"), url: z.string() }),
  z.object({ type: z.literal("script"), code: z.string() }),
]);

export const formShape = z.object({
  name: z.string(),
  description: z.string().optional(),
  fields: z.array(formFieldSchema),
  submitLabel: z.string(),
  steps: z.array(z.object({ title: z.string().optional(), nextLabel: z.string().optional() })).optional(),
  destinations: z.array(formDestinationSchema),
  afterSubmit: z.array(formActionSchema),
  errorMessage: z.string().optional(),
  messages: stringMap.optional(),
  spam: z
    .object({
      honeypot: z.boolean().optional(),
      minSeconds: z.number().optional(),
      turnstileSiteKey: z.string().optional(),
    })
    .optional(),
  appearance: z
    .object({
      layout: z.enum(["stacked", "inline"]).optional(),
      size: z.enum(["regular", "compact"]).optional(),
      labels: z.enum(["above", "floating", "hidden"]).optional(),
    })
    .optional(),
});

/**
 * What a check across fields found, as data: the issue's `params`, beside the
 * kit's English `message`, so the engine says it in the person's language
 * (validate.ts) without reading the English.
 */
export type KitProblem =
  | { problem: "field-id-taken"; id: string }
  | { problem: "no-options"; id: string; type: string }
  | { problem: "no-text"; id: string; type: string }
  | { problem: "unreadable-pattern"; id: string }
  /** `step`: the field's step, counted from 1; `steps`: how many the form has. */
  | { problem: "step-past-last"; id: string; step: number; steps: number }
  | { problem: "unknown-condition-field"; id: string; field: string }
  | { problem: "no-destination" }
  | { problem: "unknown-destination-field"; field: string }
  | { problem: "unknown-mapping-field"; field: string }
  | { problem: "setting-missing"; provider: string; key: string }
  | { problem: "setting-malformed"; provider: string; key: string; value: string }
  | { problem: "unknown-passed-field"; field: string }
  | { problem: "script-id-taken"; id: string }
  | { problem: "script-setting-missing"; kind: string; key: string }
  | { problem: "script-setting-malformed"; kind: string; key: string; value: string }
  | { problem: "plausible-unnamed" }
  | { problem: "custom-script-empty" }
  | { problem: "attributes-shape" }
  | { problem: "attributes-refused" };

/** The checks across fields — the kit's `checkForm`, line for line, plus each problem as data (`KitProblem`). */
export function checkForm(form: FormDefinition, ctx: z.RefinementCtx): void {
  const ids = new Set<string>();
  const issue = (path: Array<string | number>, message: string, params: KitProblem) => ctx.addIssue({ code: "custom", path, message, params });

  form.fields.forEach((field, index) => {
    if (ids.has(field.id)) issue(["fields", index, "id"], `Two fields are called “${field.id}”. Each field needs its own id.`, { problem: "field-id-taken", id: field.id });
    ids.add(field.id);
    if (OPTION_TYPES.has(field.type) && !(field.options && field.options.length > 0)) {
      issue(["fields", index, "options"], `“${field.id}” is a ${field.type} field, so it needs at least one option.`, { problem: "no-options", id: field.id, type: field.type });
    }
    if ((field.type === "heading" || field.type === "paragraph" || field.type === "consent") && !field.text && !field.label) {
      issue(["fields", index, "text"], `“${field.id}” is a ${field.type}, so it needs its text.`, { problem: "no-text", id: field.id, type: field.type });
    }
    if (field.validation?.pattern !== undefined) {
      try {
        new RegExp(field.validation.pattern, "u");
      } catch {
        issue(["fields", index, "validation", "pattern"], `The pattern for “${field.id}” isn't a regular expression a browser can read.`, { problem: "unreadable-pattern", id: field.id });
      }
    }
    if (field.step !== undefined && (form.steps?.length ?? 1) <= field.step) {
      issue(["fields", index, "step"], `“${field.id}” is on step ${field.step + 1}, but the form has ${form.steps?.length ?? 1} step${(form.steps?.length ?? 1) === 1 ? "" : "s"}.`, {
        problem: "step-past-last",
        id: field.id,
        step: field.step + 1,
        steps: form.steps?.length ?? 1,
      });
    }
  });
  form.fields.forEach((field, index) => {
    if (field.showWhen && !ids.has(field.showWhen.field)) issue(["fields", index, "showWhen", "field"], `“${field.id}” depends on “${field.showWhen.field}”, which isn't a field of this form.`, { problem: "unknown-condition-field", id: field.id, field: field.showWhen.field });
  });
  if (form.destinations.length === 0) issue(["destinations"], "Add at least one destination, so submissions go somewhere.", { problem: "no-destination" });
  form.destinations.forEach((destination, index) => {
    if (destination.when && !ids.has(destination.when.field)) issue(["destinations", index, "when", "field"], `This destination depends on “${destination.when.field}”, which isn't a field of this form.`, { problem: "unknown-destination-field", field: destination.when.field });
    for (const key of Object.keys(destination.mapping ?? {})) {
      if (!ids.has(key)) issue(["destinations", index, "mapping", key], `The mapping names “${key}”, which isn't a field of this form.`, { problem: "unknown-mapping-field", field: key });
    }
    const info = FORM_PROVIDERS.find((entry) => entry.id === destination.provider);

    for (const setting of info?.settings ?? []) {
      const value = destination.settings[setting.key];

      if (value === undefined || value === "" || value === null) {
        if (setting.required) issue(["destinations", index, "settings", setting.key], `${info?.name} needs its ${setting.label.toLowerCase()} (settings.${setting.key}).`, { problem: "setting-missing", provider: destination.provider, key: setting.key });
        continue;
      }
      if (setting.pattern && !new RegExp(setting.pattern).test(String(value))) {
        issue(["destinations", index, "settings", setting.key], `“${String(value)}” doesn't look like a ${info?.name} ${setting.label.toLowerCase()}${setting.placeholder ? ` (for example ${setting.placeholder})` : ""}.`, {
          problem: "setting-malformed",
          provider: destination.provider,
          key: setting.key,
          value: String(value),
        });
      }
    }
  });
  form.afterSubmit.forEach((action, index) => {
    if (action.type === "redirect") {
      for (const field of action.passFields ?? []) if (!ids.has(field)) issue(["afterSubmit", index, "passFields"], `The redirect passes “${field}”, which isn't a field of this form.`, { problem: "unknown-passed-field", field });
    }
  });
}

/** A form file: src/content/forms/<id>.json. */
export const formSchema = formShape.superRefine((form, ctx) => checkForm(form as FormDefinition, ctx));

// ─────────────────────────────────────────────────────────────── scripts

const consentCategory = z.enum(["necessary", "analytics", "marketing", "preferences"]);
const placement = z.enum(["head", "body-start", "body-end"]);

export const scriptEntrySchema = z.object({
  id: z.string().regex(FIELD_ID, ID_MESSAGE),
  kind: z.string().min(1),
  label: z.string().optional(),
  enabled: z.boolean(),
  settings,
  placement: placement.optional(),
  load: z.enum(["eager", "idle", "interaction"]).optional(),
  consent: consentCategory.optional(),
  include: z.array(z.string()).optional(),
  exclude: z.array(z.string()).optional(),
  inPreview: z.boolean().optional(),
  note: z.string().optional(),
});

const categoryText = z.object({ label: z.string().optional(), description: z.string().optional() });

export const consentSettingsSchema = z.object({
  mode: z.enum(["none", "banner", "external"]),
  defaults: z.array(consentCategory).optional(),
  banner: z
    .object({
      title: z.string().optional(),
      text: z.string().optional(),
      acceptLabel: z.string().optional(),
      rejectLabel: z.string().optional(),
      settingsLabel: z.string().optional(),
      saveLabel: z.string().optional(),
      policyUrl: z.string().optional(),
      policyLabel: z.string().optional(),
      categories: z
        .object({
          necessary: categoryText.optional(),
          analytics: categoryText.optional(),
          marketing: categoryText.optional(),
          preferences: categoryText.optional(),
        })
        .optional(),
    })
    .optional(),
  googleConsentMode: z.boolean().optional(),
});

/** Each enabled entry of a known kind has the settings its snippet needs — the kit's `checkScripts`, line for line, plus each problem as data (`KitProblem`). */
export function checkScripts(config: ScriptsConfig, ctx: z.RefinementCtx): void {
  const ids = new Set<string>();
  const problem = (params: KitProblem) => params;

  config.scripts.forEach((entry, index) => {
    const at = (key: string) => ["scripts", index, "settings", key];

    if (ids.has(entry.id)) ctx.addIssue({ code: "custom", path: ["scripts", index, "id"], message: `Two scripts are called “${entry.id}”. Each needs its own id.`, params: problem({ problem: "script-id-taken", id: entry.id }) });
    ids.add(entry.id);
    const info = SCRIPT_INTEGRATIONS.find((item) => item.kind === entry.kind);

    if (!info) return;
    for (const setting of info.settings) {
      const value = entry.settings[setting.key];

      if (value === undefined || value === null || value === "") {
        if (setting.required && entry.enabled) ctx.addIssue({ code: "custom", path: at(setting.key), message: `${info.name} needs its ${setting.label} (settings.${setting.key}${setting.placeholder ? `, like ${setting.placeholder}` : ""}).`, params: problem({ problem: "script-setting-missing", kind: entry.kind, key: setting.key }) });
        continue;
      }
      if (setting.pattern && !new RegExp(setting.pattern).test(String(value))) {
        ctx.addIssue({
          code: "custom",
          path: at(setting.key),
          message: `“${String(value)}” doesn't look like a ${info.name} ${setting.label}${setting.placeholder ? ` (it looks like ${setting.placeholder})` : ""}.`,
          params: problem({ problem: "script-setting-malformed", kind: entry.kind, key: setting.key, value: String(value) }),
        });
      }
    }
    if (entry.enabled && entry.kind === "plausible" && !entry.settings.scriptId && !entry.settings.domain) {
      ctx.addIssue({ code: "custom", path: at("scriptId"), message: "Plausible needs its script ID (pa-…, from Site installation) or, for the older script, the site's domain.", params: problem({ problem: "plausible-unnamed" }) });
    }
    if (entry.enabled && entry.kind === "custom" && !entry.settings.src && !entry.settings.inline) {
      ctx.addIssue({ code: "custom", path: at("src"), message: "A custom script needs a script address (settings.src) or code (settings.inline).", params: problem({ problem: "custom-script-empty" }) });
    }
    if (entry.kind === "custom" && entry.settings.attributes !== undefined) {
      const attributes = entry.settings.attributes;

      if (typeof attributes !== "object" || attributes === null || Array.isArray(attributes) || Object.values(attributes).some((value) => typeof value !== "string" && typeof value !== "boolean")) {
        ctx.addIssue({ code: "custom", path: at("attributes"), message: "settings.attributes is a list of attribute names and their text (or true for a bare attribute).", params: problem({ problem: "attributes-shape" }) });
      } else if (Object.keys(attributes).some((name) => !/^[a-z][a-z0-9-]*$/i.test(name) || /^on/i.test(name) || name.toLowerCase() === "src" || name.toLowerCase() === "type")) {
        ctx.addIssue({ code: "custom", path: at("attributes"), message: "settings.attributes can't set src, type or on… handlers; use settings.src and settings.inline.", params: problem({ problem: "attributes-refused" }) });
      }
    }
  });
}

export const scriptsShape = z.object({
  scripts: z.array(scriptEntrySchema),
  consent: consentSettingsSchema.optional(),
});

/** The scripts setup: src/data/scripts.json. */
export const scriptsSchema = scriptsShape.superRefine((config, ctx) => checkScripts(config as ScriptsConfig, ctx));

// ─────────────────────────────────────────────────────────────── sections

/** One other version of a section, for an audience a host names. */
export const sectionVariantSchema = z.object({
  audience: z.string().min(1),
  fields: z.record(z.string(), json).optional(),
  hidden: z.literal(true).optional(),
  writtenAgainst: z.string(),
});

/** A section's key and its other versions, to spread into a section's object schema. */
export const personalizable = {
  _key: z.string().min(1).optional(),
  _variants: z.array(sectionVariantSchema).max(MAX_VARIANTS).optional(),
};
