/**
 * Checking a site-kit file — a form, or the scripts setup — as what it is:
 * with the kit's own schema (the same one the site's build runs, so what
 * Proof calls a problem is what would stop the build), plus the few things
 * the engine can say that a build can't: a pattern too slow to run safely, a
 * redirect with no address, a page address that matches no page, code the
 * site's settings leave out.
 *
 * Every message names its place in the builder's words —
 * "Fields › Work email › Required", "Destinations › HubSpot › Hub ID" — so a
 * person can find it without knowing the file's layout. Both are said when
 * the check runs, in the language of the request it runs in: nothing here is
 * kept.
 */
import type { z } from "zod";
import { FORM_PROVIDERS, SCRIPT_INTEGRATIONS } from "../kit-catalog";
import { formProviderIn, scriptIntegrationIn } from "../kit-words";
import type { FieldPath, JsonValue, ValidationIssue } from "../types";
import { compilePattern, patternRisk } from "../forms/shared";
import { SOURCE_LANGUAGE } from "../app-language";
import { currentLanguage, speak } from "../messages/language";
import { english, message, say, type Said } from "../messages/said";
import { KIT_FORM_FIELDS, KIT_SCRIPTS_FIELDS, type KitField } from "./fields";
import { checkForm, checkScripts, FIELD_ID, formSchema, scriptsSchema, type KitProblem } from "./schema";

export type KitKind = "forms" | "scripts";

export interface KitCheckContext {
  /** Whether the site lets forms run custom code (`forms.allowFormScripts`). */
  allowFormScripts?: boolean;
  /** Whether a page address exists on the site. */
  routeExists?: (urlPath: string) => boolean;
}

type Json = { [key: string]: JsonValue };

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const clip = (value: string) => (value.length > 40 ? `${value.slice(0, 39)}…` : value);

/** A built-in destination or script with its words (name, setting labels) in the request's language (kit-words.ts); undefined for any other. */
function builtIn(list: "destinations" | "scripts", id: unknown) {
  if (list === "destinations") {
    const entry = FORM_PROVIDERS.find((candidate) => candidate.id === id);

    return entry && formProviderIn(entry, speak);
  }
  const entry = SCRIPT_INTEGRATIONS.find((candidate) => candidate.kind === id);

  return entry && scriptIntegrationIn(entry, speak);
}

// i18n: Proof names where a problem is in a form file, joined by › (“Fields › Field 3 › Required”): a field that has no label, text or id, by its number in the list.
const FIELD_NUMBER = message({ id: "mnx9bf2l", defaultMessage: "Field {number}" });
// i18n: Proof names where a problem is in a form file, joined by › (“Fields › Topic › Option 2 › Value sent”): a field's choice that has no text or value, by its number in the list.
const OPTION_NUMBER = message({ id: "c02c89uz", defaultMessage: "Option {number}" });
// i18n: Proof names where a problem is in a form file, joined by › (“Steps › Step 2 › Title”): a step of a form in steps that has no title, by its number.
const STEP_NUMBER = message({ id: "d1gauygp", defaultMessage: "Step {number}" });
// i18n: Proof names where a problem is in a form file, joined by › (“Destinations › Destination 2 › Settings”): a destination that doesn't say where it sends, by its number in the list.
const DESTINATION_NUMBER = message({ id: "qj427mep", defaultMessage: "Destination {number}" });
// i18n: Proof names where a problem is in the scripts setup, joined by › (“Scripts › Script 2 › Kind”): a script with no name, kind or id, by its number in the list.
const SCRIPT_NUMBER = message({ id: "i6vr12mm", defaultMessage: "Script {number}" });

/** What one item of a list is called in a trail: its own name, else its kind's, else its number. */
function itemName(listKey: string, item: unknown, index: number): string {
  const record = isObject(item) ? item : {};
  const number = index + 1;

  switch (listKey) {
    case "fields":
      return clip(text(record.label) || text(record.text) || text(record.id) || speak(say(FIELD_NUMBER, { number })));
    case "options":
      return clip(text(record.label) || text(record.value) || speak(say(OPTION_NUMBER, { number })));
    case "steps":
      return clip(text(record.title) || speak(say(STEP_NUMBER, { number })));
    case "destinations": {
      const provider = text(record.provider);

      return builtIn("destinations", provider)?.name ?? (provider || speak(say(DESTINATION_NUMBER, { number })));
    }
    case "scripts":
      return clip(text(record.label) || builtIn("scripts", text(record.kind))?.name || text(record.id) || speak(say(SCRIPT_NUMBER, { number })));
    default:
      return `${number}`;
  }
}

/**
 * A path in a kit file as the builder names it, in the request's language:
 * ["fields", 2, "required"] → ["Fields", "Work email", "Required"]. A form's
 * own words (a field's label, a script's name) stay as the file has them.
 */
export function kitTrail(kind: KitKind, data: unknown, path: FieldPath): string[] {
  const out: string[] = [];
  let fields: KitField[] | undefined = kind === "forms" ? KIT_FORM_FIELDS : KIT_SCRIPTS_FIELDS;
  let current: KitField | undefined;
  let value: unknown = data;
  /** The list item a "settings" key belongs to, to name settings from the catalogue. */
  let owner: { list: "destinations" | "scripts"; item: unknown } | null = null;
  let listKey = "";

  for (let index = 0; index < path.length; index += 1) {
    const segment = path[index]!;

    if (typeof segment === "number") {
      const item = Array.isArray(value) ? value[segment] : undefined;

      if (current?.type === "blocks") {
        const type = isObject(item) ? text(item.type) : "";
        const block = current.blocks?.find((candidate) => candidate.type === type);

        out.push(block ? speak(block.label) : `${segment + 1}`);
        fields = block?.fields;
      } else {
        out.push(itemName(listKey, item, segment));
        fields = current?.of?.fields;
      }
      if (listKey === "destinations" || listKey === "scripts") owner = { list: listKey, item };
      current = undefined;
      value = item;
      continue;
    }
    const parent = current;

    // Settings, mappings and fixed values are keyed by what the provider or integration calls them.
    if (parent && (parent.key === "settings" || parent.key === "mapping" || parent.key === "constants") && owner) {
      const record = isObject(owner.item) ? owner.item : {};

      if (parent.key === "settings") {
        const known = builtIn(owner.list, owner.list === "destinations" ? record.provider : record.kind)?.settings;

        out.push(known?.find((setting) => setting.key === segment)?.label ?? segment);
      } else if (parent.key === "mapping" && isObject(data) && Array.isArray(data.fields)) {
        const field = data.fields.find((candidate) => isObject(candidate) && candidate.id === segment);

        out.push(isObject(field) ? itemName("fields", field, 0) : segment);
      } else {
        out.push(segment);
      }
      current = undefined;
      fields = undefined;
      value = isObject(value) ? value[segment] : undefined;
      continue;
    }
    const field = fields?.find((candidate) => candidate.key === segment);

    // "Destinations › HubSpot › Hub ID": a setting is named by itself, not under "Settings".
    if (!(segment === "settings" && owner && index < path.length - 1)) out.push(field ? speak(field.label) : segment);
    current = field;
    listKey = segment;
    fields = field?.type === "object" ? field.fields : undefined;
    value = isObject(value) ? value[segment] : undefined;
  }
  return out;
}

function valueAt(data: unknown, path: ReadonlyArray<PropertyKey>): unknown {
  let value = data;

  for (const segment of path) {
    if (Array.isArray(value) && typeof segment === "number") value = value[segment];
    else if (isObject(value) && typeof segment === "string") value = value[segment];
    else return undefined;
  }
  return value;
}

// i18n: A problem in Proof, after where it is in a form file or the scripts setup. {place} is that place, its parts joined by › (“Fields › Work email › Checks › Custom pattern”); {problem} is a whole sentence about it.
const AT_PLACE = message({ id: "opj2qgcu", defaultMessage: "{place}: {problem}" });

/** `problem` after its place, when it has one. */
function atPlace(place: string, problem: Said): Said {
  return place ? say(AT_PLACE, { place, problem }) : problem;
}

/**
 * A built-in destination's or script's name, one setting's label and its
 * example, in the request's language. `lower`: inside a destination's
 * sentence English writes the label lower case ("needs its hub id"); another
 * language keeps it as its translator wrote it.
 */
function settingWords(list: "destinations" | "scripts", owner: string, key: string, lower: boolean): { name: string; setting: string; example: string } {
  const entry = builtIn(list, owner);
  const setting = entry?.settings.find((candidate) => candidate.key === key);
  const label = setting?.label ?? key;

  return { name: entry?.name ?? owner, setting: lower && currentLanguage() === SOURCE_LANGUAGE ? label.toLowerCase() : label, example: setting?.placeholder ?? "" };
}

/** A check across fields in the person's language, from the problem it carries (schema.ts); the kit's English when it carries none. */
function problemSaid(params: Record<string, unknown> | undefined, fallback: string): Said {
  const problem = params as KitProblem | undefined;

  switch (problem?.problem) {
    case "field-id-taken":
      // i18n: A problem in Proof with a form file: two fields have the same id. {id} is that id, as the file writes it.
      return say({ id: "y2jz0d22", defaultMessage: "Two fields are called “{id}”. Each field needs its own id." }, { id: problem.id });
    case "no-options":
      // i18n: A problem in Proof with a form file: a field with choices has none. {id} is the field's id; {type} its type as the file writes it (select, radio or checkboxes), a code to keep as written.
      return say({ id: "l4ax6ywm", defaultMessage: "“{id}” is a {type} field, so it needs at least one option." }, { id: problem.id, type: problem.type });
    case "no-text":
      // i18n: A problem in Proof with a form file: a heading, a paragraph or a consent box has no text. {id} is the field's id; {type} its type as the file writes it (heading, paragraph or consent), a code to keep as written.
      return say({ id: "airkbg98", defaultMessage: "“{id}” is a {type}, so it needs its text." }, { id: problem.id, type: problem.type });
    case "unreadable-pattern":
      // i18n: A problem in Proof with a form file: a field's own pattern (a regular expression an answer must match) isn't valid. {id} is the field's id.
      return say({ id: "gnrlqox6", defaultMessage: "The pattern for “{id}” isn't a regular expression a browser can read." }, { id: problem.id });
    case "step-past-last":
      // i18n: A problem in Proof with a form file: a field is on a step the form doesn't have. {id} is the field's id; {step} the step's number, counted from 1; {steps} how many steps the form has.
      return say({ id: "ed00wrc5", defaultMessage: "“{id}” is on step {step}, but the form has {steps, plural, one {# step} other {# steps}}." }, { id: problem.id, step: problem.step, steps: problem.steps });
    case "unknown-condition-field":
      // i18n: A problem in Proof with a form file: a field shows only when another field has an answer, and that field isn't in the form. {id} is the field's id; {field} the id it names.
      return say({ id: "yfo5ooqg", defaultMessage: "“{id}” depends on “{field}”, which isn't a field of this form." }, { id: problem.id, field: problem.field });
    case "no-destination":
      // i18n: A problem in Proof with a form file: the form sends its submissions nowhere. A destination is where a form's submissions go.
      return say({ id: "ndfi2an5", defaultMessage: "Add at least one destination, so submissions go somewhere." });
    case "unknown-destination-field":
      // i18n: A problem in Proof with a form file: a destination is used only when a field has an answer, and that field isn't in the form. {field} is the id it names.
      return say({ id: "d7tlpcak", defaultMessage: "This destination depends on “{field}”, which isn't a field of this form." }, { field: problem.field });
    case "unknown-mapping-field":
      // i18n: A problem in Proof with a form file: a destination's mapping (the names it receives answers under) names a field the form doesn't have. {field} is that field's id.
      return say({ id: "y217sur9", defaultMessage: "The mapping names “{field}”, which isn't a field of this form." }, { field: problem.field });
    case "setting-missing": {
      const words = settingWords("destinations", problem.provider, problem.key, true);

      // i18n: A problem in Proof with a form file: a destination lacks a setting it needs. {provider} is the destination's name (HubSpot, Webhook…); {setting} the setting's label, lower case in English (hub id, form id); {key} the setting's name in the file, a code to keep as written.
      return say({ id: "vnhfinco", defaultMessage: "{provider} needs its {setting} (settings.{key})." }, { provider: words.name, setting: words.setting, key: problem.key });
    }
    case "setting-malformed": {
      const words = settingWords("destinations", problem.provider, problem.key, true);

      /* i18n: A problem in Proof with a form file: a destination's setting isn't in the shape the service uses. {value} is what the
         file has; {provider} the destination's name (HubSpot, Marketo…); {setting} the setting's label, lower case in English (hub id,
         form id); {example} an example of the right shape; withExample is no when there is none. */
      return say(
        { id: "n101n738", defaultMessage: "{withExample, select, no {“{value}” doesn't look like a {provider} {setting}.} other {“{value}” doesn't look like a {provider} {setting} (for example {example}).}}" },
        { value: problem.value, provider: words.name, setting: words.setting, example: words.example, withExample: words.example ? "yes" : "no" },
      );
    }
    case "unknown-passed-field":
      // i18n: A problem in Proof with a form file: after sending, the visitor goes to a page with answers passed on in its address, and one of them names a field the form doesn't have. {field} is that field's id.
      return say({ id: "zd8riuuz", defaultMessage: "The redirect passes “{field}”, which isn't a field of this form." }, { field: problem.field });
    case "script-id-taken":
      // i18n: A problem in Proof with the scripts setup: two scripts have the same id. {id} is that id, as the file writes it.
      return say({ id: "h3h6t4k1", defaultMessage: "Two scripts are called “{id}”. Each needs its own id." }, { id: problem.id });
    case "script-setting-missing": {
      const words = settingWords("scripts", problem.kind, problem.key, false);

      /* i18n: A problem in Proof with the scripts setup: a script that is on lacks a setting it needs. {script} is the script's name
         (Google Tag Manager, Plausible…); {setting} the setting's label (Container ID); {key} the setting's name in the file, a code to
         keep as written; {example} an example of the right shape; withExample is no when there is none. */
      return say(
        { id: "mgodrive", defaultMessage: "{withExample, select, no {{script} needs its {setting} (settings.{key}).} other {{script} needs its {setting} (settings.{key}, like {example}).}}" },
        { script: words.name, setting: words.setting, key: problem.key, example: words.example, withExample: words.example ? "yes" : "no" },
      );
    }
    case "script-setting-malformed": {
      const words = settingWords("scripts", problem.kind, problem.key, false);

      /* i18n: A problem in Proof with the scripts setup: a script's setting isn't in the shape the service uses. {value} is what the
         file has; {script} the script's name (Google Tag Manager…); {setting} the setting's label (Container ID); {example} an example
         of the right shape (GTM-XXXXXXX); withExample is no when there is none. */
      return say(
        { id: "a7ysgl96", defaultMessage: "{withExample, select, no {“{value}” doesn't look like a {script} {setting}.} other {“{value}” doesn't look like a {script} {setting} (it looks like {example}).}}" },
        { value: problem.value, script: words.name, setting: words.setting, example: words.example, withExample: words.example ? "yes" : "no" },
      );
    }
    case "plausible-unnamed":
      // i18n: A problem in Proof with the scripts setup: the Plausible script (Plausible is a product name) has neither of the settings that say which site it counts. Site installation is the name of a page in Plausible's own settings; pa-… stays as written.
      return say({ id: "gn3ctcg4", defaultMessage: "Plausible needs its script ID (pa-…, from Site installation) or, for the older script, the site's domain." });
    case "custom-script-empty":
      // i18n: A problem in Proof with the scripts setup: a custom script has neither a file to load nor code to run. settings.src and settings.inline are names in the file, kept as written.
      return say({ id: "zumluuln", defaultMessage: "A custom script needs a script address (settings.src) or code (settings.inline)." });
    case "attributes-shape":
      // i18n: A problem in Proof with the scripts setup: a custom script's extra attributes for its <script> tag aren't written as names and their text. settings.attributes and true are written in the file as they are.
      return say({ id: "pkslrfev", defaultMessage: "settings.attributes is a list of attribute names and their text (or true for a bare attribute)." });
    case "attributes-refused":
      // i18n: A problem in Proof with the scripts setup: a custom script's extra attributes try to set what the setup sets itself, or event handlers (onload, onclick…). The settings. names, src, type and on… are written in the file as they are.
      return say({ id: "yfbwlxty", defaultMessage: "settings.attributes can't set src, type or on… handlers; use settings.src and settings.inline." });
    default:
      return english(fallback);
  }
}

// i18n: A problem in Proof with a form file or the scripts setup: how a field's or a script's id must be written. Follows the sentence that quotes the id.
const ID_RULE = message({ id: "b0yzhjuk", defaultMessage: "Use lowercase letters, digits, hyphens and underscores, starting with a letter." });

/** A zod issue in plain words, after its place in the builder. */
function describe(issue: z.core.$ZodIssue, data: unknown, place: string): Said {
  // The issue's place, or the whole file when it is the file's.
  const at = place ? "place" : "file";

  switch (issue.code) {
    case "custom":
      return atPlace(place, problemSaid(issue.params, issue.message));
    case "invalid_type": {
      if (valueAt(data, issue.path) === undefined) {
        // i18n: A problem in Proof with a form file or the scripts setup: a part it must have is missing. at is file when the whole file is meant; {place} is where it is, its parts joined by › (“Destinations › HubSpot › Settings”).
        return say({ id: "zvpc3bd2", defaultMessage: "{at, select, file {This file is missing.} other {“{place}” is missing.}}" }, { at, place });
      }
      /* i18n: A problem in Proof with a form file or the scripts setup: a part holds the wrong kind of value. at is file when the
         whole file is meant; {place} is where it is, its parts joined by › (“Fields › Work email › Required”). expected is the kind of
         value it should hold; {expected} in the last branch is a code (such as null) to keep as written. */
      return say(
        {
          id: "v3evk0w8",
          defaultMessage:
            "{at, select, file {{expected, select, string {This file should be text.} number {This file should be a number.} int {This file should be a whole number.} boolean {This file should be on or off (true or false).} array {This file should be a list.} object {This file should be a group of settings.} record {This file should be a group of settings.} other {This file should be {expected}.}}} other {{expected, select, string {“{place}” should be text.} number {“{place}” should be a number.} int {“{place}” should be a whole number.} boolean {“{place}” should be on or off (true or false).} array {“{place}” should be a list.} object {“{place}” should be a group of settings.} record {“{place}” should be a group of settings.} other {“{place}” should be {expected}.}}}}",
        },
        { at, place, expected: issue.expected },
      );
    }
    case "invalid_value": {
      const given = String(valueAt(data, issue.path));
      const values = issue.values.map((item) => String(item)).join(", ");

      /* i18n: A problem in Proof with a form file or the scripts setup: a part holds a value that isn't one of those allowed. at is
         file when the whole file is meant; {place} is where it is, its parts joined by ›; {given} what the file has; {values} the
         allowed values, separated by commas, as the file writes them. */
      return say({ id: "zld8rlhu", defaultMessage: "{at, select, file {This file is “{given}”, which isn't one of: {values}.} other {“{place}” is “{given}”, which isn't one of: {values}.}}" }, { at, place, given, values });
    }
    case "invalid_union": {
      const given = valueAt(data, issue.path[issue.path.length - 1] === "type" ? issue.path : [...issue.path, "type"]);

      if (typeof given === "string") {
        // i18n: A problem in Proof with a form file: one of the things that happen after sending is of a kind the site kit doesn't know. at is file when the whole file is meant; {place} is where it is, its parts joined by ›; {given} the kind the file names, as written.
        return say({ id: "k6ayzpgp", defaultMessage: "{at, select, file {This file is a “{given}” action, which the site kit doesn't have.} other {“{place}” is a “{given}” action, which the site kit doesn't have.}}" }, { at, place, given });
      }
      // i18n: A problem in Proof with a form file: one of the things that happen after sending doesn't say its kind. at is file when the whole file is meant; {place} is where it is, its parts joined by ›.
      return say({ id: "cxmtp1yl", defaultMessage: "{at, select, file {This file doesn't say what kind of action it is.} other {“{place}” doesn't say what kind of action it is.}}" }, { at, place });
    }
    case "too_small":
      if (issue.origin === "string") {
        // i18n: A problem in Proof with a form file or the scripts setup: a part is empty and mustn't be. at is file when the whole file is meant; {place} is where it is, its parts joined by ›.
        return say({ id: "zk349efa", defaultMessage: "{at, select, file {This file can't be empty.} other {“{place}” can't be empty.}}" }, { at, place });
      }
      // i18n: A problem in Proof with a form file or the scripts setup: a number is too small. at is file when the whole file is meant; {place} is where it is, its parts joined by ›; {minimum} the smallest it may be, as written.
      return say({ id: "db24hutt", defaultMessage: "{at, select, file {This file should be {minimum} or more.} other {“{place}” should be {minimum} or more.}}" }, { at, place, minimum: String(issue.minimum) });
    case "invalid_format": {
      const given = String(valueAt(data, issue.path));
      const problem = issue.format === "regex" && issue.pattern === String(FIELD_ID) ? say(ID_RULE) : english(issue.message);

      // i18n: A problem in Proof with a form file or the scripts setup: a part isn't written the way it must be. at is file when the whole file is meant; {place} is where it is, its parts joined by ›; {given} what the file has; {problem} a whole sentence on how it must be written.
      return say({ id: "ec2j0o4s", defaultMessage: "{at, select, file {This file is “{given}”. {problem}} other {“{place}” is “{given}”. {problem}}}" }, { at, place, given, problem });
    }
    default:
      return atPlace(place, english(issue.message));
  }
}

function toPath(path: ReadonlyArray<PropertyKey>): FieldPath {
  return path.filter((segment): segment is string | number => typeof segment === "string" || typeof segment === "number");
}

/** Problems in a kit file, as Proof lists them. `entryPath` is the file's repo path. */
export function validateKitFile(kind: KitKind, data: unknown, entryPath: string, ctx: KitCheckContext = {}): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (severity: ValidationIssue["severity"], code: string, field: FieldPath, said: Said) => issues.push({ severity, code, message: speak(said), path: entryPath, field });
  const place = (field: FieldPath) => kitTrail(kind, data, field).join(" › ");
  const parsed = (kind === "forms" ? formSchema : scriptsSchema).safeParse(data);

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      // A wrong action kind is reported on the action, not on its "type" key.
      const field = toPath(issue.code === "invalid_union" && issue.path[issue.path.length - 1] === "type" ? issue.path.slice(0, -1) : issue.path);

      add("error", issue.code === "custom" ? "kit" : issue.code === "invalid_type" && valueAt(data, issue.path) === undefined ? "required" : "type", field, describe(issue, data, place(field)));
    }
    // zod skips the checks across fields once the shape is wrong, but they are
    // still worth saying: run them on what can be read (they stop at the first
    // part they can't), so one mistake doesn't hide another.
    if (!parsed.error.issues.some((issue) => issue.code === "custom")) {
      const custom: Array<{ path: FieldPath; message: string; params?: Record<string, unknown> }> = [];
      const ctx = {
        addIssue: (issue: { path?: Array<string | number>; message?: string; params?: Record<string, unknown> }) => custom.push({ path: issue.path ?? [], message: issue.message ?? "", params: issue.params }),
      } as unknown as z.RefinementCtx;

      try {
        if (kind === "forms") checkForm(data as never, ctx);
        else checkScripts(data as never, ctx);
      } catch {
        // The rest of the file is too far from a form to check across it.
      }
      for (const issue of custom) {
        if (!issues.some((known) => JSON.stringify(known.field) === JSON.stringify(issue.path))) add("error", "kit", issue.path, say(AT_PLACE, { place: place(issue.path), problem: problemSaid(issue.params, issue.message) }));
      }
    }
  }
  if (kind === "forms" && isObject(data)) issues.push(...formExtras(data, entryPath, ctx, place));
  return issues;
}

// i18n: A problem in Proof with a form file: a field's own pattern (a regular expression) could take the server too long to check an answer against. The same words as the form builder's (forms/shared's PATTERN_RISK_MESSAGE).
const SLOW_PATTERN = message({ id: "xzk6vad2", defaultMessage: "This pattern could be slow enough to stall the site's form; simplify it." });

/** What the engine adds to the schema's checks for a form. */
function formExtras(form: Json, entryPath: string, ctx: KitCheckContext, place: (field: FieldPath) => string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (severity: ValidationIssue["severity"], code: string, field: FieldPath, said: Said) => issues.push({ severity, code, message: speak(said), path: entryPath, field });

  (Array.isArray(form.fields) ? form.fields : []).forEach((field, index) => {
    const pattern = isObject(field) && isObject(field.validation) ? field.validation.pattern : undefined;

    // A pattern a browser can't compile is the schema's problem; one that compiles but could stall the server is ours.
    if (typeof pattern === "string" && pattern !== "" && compilePattern(pattern) && patternRisk(pattern)) {
      const at: FieldPath = ["fields", index, "validation", "pattern"];

      add("error", "slow-pattern", at, say(AT_PLACE, { place: place(at), problem: say(SLOW_PATTERN) }));
    }
  });
  /** The key each kind of action can't leave empty. */
  const needs: Record<string, string> = { redirect: "url", download: "url", webhook: "url", event: "name" };

  (Array.isArray(form.afterSubmit) ? form.afterSubmit : []).forEach((action, index) => {
    if (!isObject(action) || typeof action.type !== "string") return;
    const need = needs[action.type];

    if (need && typeof action[need] === "string" && text(action[need]) === "") {
      /* i18n: A problem in Proof with a form file: one of the things that happen after sending lacks what it needs. {place} is where
         it is, its parts joined by › (“After sending › Go to a page”). type is its kind: going to a page, a download, notifying
         another service's address, or recording a conversion (an analytics event). */
      add("error", "required", ["afterSubmit", index, need], say(
        {
          id: "l5es8nec",
          defaultMessage:
            "{type, select, redirect {{place}: it needs the address to go to.} download {{place}: it needs the file to offer.} webhook {{place}: it needs the address to send to.} other {{place}: it needs the event's name.}}",
        },
        { place: place(["afterSubmit", index]), type: action.type },
      ));
    }
    if (action.type === "redirect" && typeof action.url === "string" && /^\/(?!\/)/.test(action.url) && ctx.routeExists) {
      const target = action.url.split(/[?#]/)[0] ?? action.url;

      if (target !== "/" && !ctx.routeExists(target)) {
        // i18n: A warning in Proof with a form file: after sending, the visitor goes to a page address the site doesn't have. {place} is where it is, its parts joined by › (“After sending › Go to a page”); {address} the page's address.
        add("warning", "broken-link", ["afterSubmit", index, "url"], say({ id: "sx2zy4fa", defaultMessage: "{place}: no page lives at {address}." }, { place: place(["afterSubmit", index]), address: target }));
      }
    }
    if (action.type === "script" && !ctx.allowFormScripts) {
      add(
        "warning",
        "form-scripts-off",
        ["afterSubmit", index],
        /* i18n: A warning in Proof with a form file: after sending, the form runs code of its own, which the site's settings leave out.
           {place} is where it is, its parts joined by › (“After sending › Custom code”). forms.allowFormScripts is the setting's name in
           the site kit's settings file, kept as written. */
        say({ id: "wvp3zx68", defaultMessage: "{place}: the site leaves this code out of its pages, because its site kit settings don't allow form code (forms.allowFormScripts)." }, { place: place(["afterSubmit", index]) }),
      );
    }
  });
  return issues;
}
