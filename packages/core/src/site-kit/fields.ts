/**
 * The site kit's files described as the engine's `Field`s, in the words of
 * the app's form builder and scripts screen — so a kit collection carries
 * its real shape (not what inference guesses from the files: a form's
 * `fields` list looks like page sections to inference) and anything that
 * labels a path (search, the change list, the assistant's view of a file)
 * says "Fields › Required", not "Sections › 2 (Tel) › Required".
 *
 * Each label is a Said (`KitField`), said where a place is named in a
 * person's language (Proof's problems: validate.ts's `kitTrail`). The site
 * model carries the same fields in English (`FORM_FIELDS`, `SCRIPTS_FIELDS`):
 * it is kept and shared across requests.
 *
 * Validation does not walk these: `validate.ts` checks a kit file with the
 * kit's own schema. They follow `schema.ts` key for key (a test checks it).
 */
import type { BlockType, Field, FieldType } from "../types";
import { englishOf, say, type Said } from "../messages/said";
import { FIELD_TYPES } from "./schema";

/** A kit file's field, its label a Said. */
export interface KitField extends Omit<Field, "label" | "of" | "fields" | "blocks"> {
  label: Said;
  of?: KitField;
  fields?: KitField[];
  blocks?: KitBlockType[];
}

export interface KitBlockType extends Omit<BlockType, "label" | "fields"> {
  label: Said;
  fields: KitField[];
}

type Extra = Partial<Omit<KitField, "key" | "label" | "type" | "source">>;

const f = (key: string, label: Said, type: FieldType, extra: Extra = {}): KitField => ({ key, label, type, required: false, source: "schema", ...extra });
const req = (key: string, label: Said, type: FieldType, extra: Extra = {}): KitField => f(key, label, type, { ...extra, required: true });
const obj = (key: string, label: Said, fields: KitField[], extra: Extra = {}): KitField => f(key, label, "object", { ...extra, fields });
const list = (key: string, label: Said, of: KitField, extra: Extra = {}): KitField => f(key, label, "list", { ...extra, of });
const block = (type: string, label: Said, fields: KitField[]): KitBlockType => ({
  type,
  label,
  fields: [
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by › (“After sending › Go to a page”): the kind of one thing that happens after sending. Short.
    req("type", say({ id: "t0l93y53", defaultMessage: "Kind" }), "string"),
    ...fields,
  ],
  count: 0,
});

const option = obj(
  "option",
  // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: one choice of a field with options (a list, radio buttons). Short.
  say({ id: "i4sk8uza", defaultMessage: "Option" }),
  [
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a choice's value, the one sent with the answers. Short.
    req("value", say({ id: "bjwvbw6a", defaultMessage: "Value sent" }), "string"),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a choice's text, the one visitors see. Short.
    req("label", say({ id: "a00f6dgy", defaultMessage: "Shown as" }), "string"),
  ],
);

const formField = obj(
  "field",
  // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: one field of the form. Short.
  say({ id: "jqrjsc0w", defaultMessage: "Field" }),
  [
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a field's id, the name the file knows it by. Short.
    req("id", say({ id: "z223c2nj", defaultMessage: "Id" }), "string"),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a field's type (text, e-mail, a list of choices…). Short.
    req("type", say({ id: "bzi0dul7", defaultMessage: "Type" }), "select", { options: [...FIELD_TYPES] }),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a field's label, the words visitors see by it. Short.
    f("label", say({ id: "hv9jbrn0", defaultMessage: "Label" }), "string"),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the name a field's answer is sent under. Short.
    f("name", say({ id: "t7wevtnu", defaultMessage: "Name sent" }), "string"),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a field's placeholder, the example in it while it is empty. Short.
    f("placeholder", say({ id: "naf1rmks", defaultMessage: "Placeholder" }), "string"),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a field's help, the hint under it. Short.
    f("help", say({ id: "nhl5yxjc", defaultMessage: "Help" }), "string"),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: whether a field must be answered. Short.
    f("required", say({ id: "is8bntom", defaultMessage: "Required" }), "boolean"),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a field's choices. Short.
    list("options", say({ id: "m5bmybrm", defaultMessage: "Options" }), option),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the answer a field starts with. Short.
    f("defaultValue", say({ id: "fy83pacu", defaultMessage: "Default answer" }), "string"),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a field's width (full or half). Short.
    f("width", say({ id: "pg5bqkdk", defaultMessage: "Width" }), "select", { options: ["full", "half"] }),
    obj(
      "validation",
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the checks an answer must pass. Short.
      say({ id: "kiyw3l4j", defaultMessage: "Checks" }),
      [
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a check's own pattern (a regular expression) an answer must match. Short.
        f("pattern", say({ id: "v3y1rvvj", defaultMessage: "Custom pattern" }), "string"),
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the fewest characters an answer may have. Short.
        f("minLength", say({ id: "tnbaw6i2", defaultMessage: "Fewest characters" }), "number"),
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the most characters an answer may have. Short.
        f("maxLength", say({ id: "p7jgofon", defaultMessage: "Most characters" }), "number"),
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the smallest number an answer may be. Short.
        f("min", say({ id: "l2eqcg2j", defaultMessage: "Smallest number" }), "number"),
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the largest number an answer may be. Short.
        f("max", say({ id: "wl23xved", defaultMessage: "Largest number" }), "number"),
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the message visitors see when an answer doesn't pass the checks. Short.
        f("message", say({ id: "im99737c", defaultMessage: "Message when it doesn't" }), "string"),
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a check that turns away e-mail addresses from free mail services. Short.
        f("businessEmailOnly", say({ id: "a0pd05a4", defaultMessage: "Work email only" }), "boolean"),
      ],
    ),
    obj(
      "showWhen",
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the condition for showing a field, set by another field's answer. Short; the … stays.
      say({ id: "ov5v3d27", defaultMessage: "Show only when…" }),
      [
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: in a field's condition, the other field whose answer counts. Short.
        req("field", say({ id: "t8dzben3", defaultMessage: "Field" }), "string"),
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: in a field's condition, the answer the other field must be. Short.
        f("equals", say({ id: "vkupdqok", defaultMessage: "Is" }), "string"),
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: in a field's condition, the answer the other field must not be. Short.
        f("notEquals", say({ id: "j1ykhz1t", defaultMessage: "Isn't" }), "string"),
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: in a field's condition, the answers the other field must be one of. Short.
        f("in", say({ id: "bimii5qg", defaultMessage: "Is one of" }), "tags"),
      ],
    ),
    obj(
      "autofill",
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: where a hidden field takes its answer from (the page address, a cookie…). Short.
      say({ id: "swxwus1l", defaultMessage: "Filled from" }),
      [
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: what a hidden field is filled from (the page address, a campaign tag, a cookie…). Short.
        req("from", say({ id: "rr2xxtv8", defaultMessage: "Source" }), "select", { options: ["query", "utm", "referrer", "page-url", "page-title", "cookie"] }),
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the name of the address parameter or cookie a hidden field is filled from. Short.
        f("key", say({ id: "kz03o7cn", defaultMessage: "Name" }), "string"),
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: whether a hidden field keeps the visitor's first visit or their last. Short.
        f("touch", say({ id: "dc55bgoq", defaultMessage: "From which visit" }), "select", { options: ["first", "last"] }),
      ],
    ),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the text of a heading, a paragraph or a consent box in the form. Short.
    f("text", say({ id: "m773xp9d", defaultMessage: "Text" }), "markdown"),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: which step of a form in steps a field is on. Short.
    f("step", say({ id: "zacldo29", defaultMessage: "Step" }), "number"),
  ],
  { required: true },
);

const destination = obj(
  "destination",
  // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: one destination, a place submissions go. Short.
  say({ id: "xzml5usm", defaultMessage: "Destination" }),
  [
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the service a destination sends to. Short.
    req("provider", say({ id: "cfj64xlk", defaultMessage: "Sends to" }), "string"),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a destination's settings. Short.
    req("settings", say({ id: "or7c2g1g", defaultMessage: "Settings" }), "json"),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a destination's mapping, the names it receives each answer under. Short.
    f("mapping", say({ id: "z3r1jicj", defaultMessage: "Field names there" }), "json"),
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a destination's fixed values, sent with every submission. Short.
    f("constants", say({ id: "gcr9wc7r", defaultMessage: "Fixed values" }), "json"),
    obj(
      "when",
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the condition for sending to a destination, set by a field's answer. Short; the … stays.
      say({ id: "qfd1zr2z", defaultMessage: "Only when…" }),
      [
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: in a destination's condition, the field whose answer counts. Short.
        req("field", say({ id: "nh5fynfb", defaultMessage: "Field" }), "string"),
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: in a destination's condition, the answer the field must be. Short.
        req("equals", say({ id: "qhfbtbjc", defaultMessage: "Is" }), "string"),
      ],
    ),
  ],
  { required: true },
);

const actions: KitBlockType[] = [
  block(
    "message",
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: after sending, a thank-you message on the page. Short.
    say({ id: "qi9y8cjb", defaultMessage: "Thank-you message" }),
    [
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a thank-you message's title. Short.
      f("title", say({ id: "ce4xf6q6", defaultMessage: "Title" }), "string"),
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a thank-you message's text. Short.
      req("text", say({ id: "y0kptys4", defaultMessage: "Text" }), "markdown"),
    ],
  ),
  block(
    "redirect",
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: after sending, sending the visitor to another page. Short.
    say({ id: "lea8ur4k", defaultMessage: "Go to a page" }),
    [
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the address of the page the visitor goes to after sending. Short.
      req("url", say({ id: "c10w48tm", defaultMessage: "Address" }), "url"),
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the answers passed on to that page in its address. Short.
      f("passFields", say({ id: "ez4e62np", defaultMessage: "Answers passed on" }), "tags"),
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: how many seconds to wait before going to that page. Short.
      f("delaySeconds", say({ id: "dma6g90r", defaultMessage: "Wait (seconds)" }), "number"),
    ],
  ),
  block(
    "download",
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: after sending, a file the visitor downloads. Short.
    say({ id: "fd52zx18", defaultMessage: "Download" }),
    [
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the file a download offers. Short.
      req("url", say({ id: "rlhxfmfh", defaultMessage: "File" }), "url"),
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the words on a download's button. Short.
      f("label", say({ id: "zg7lpz0h", defaultMessage: "Button" }), "string"),
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: whether a download starts by itself, without a click. Short.
      f("auto", say({ id: "wvl7dzlk", defaultMessage: "Start straight away" }), "boolean"),
    ],
  ),
  block(
    "event",
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: after sending, an event sent to the site's analytics, to count a conversion. Short.
    say({ id: "ma2xyhfh", defaultMessage: "Record a conversion" }),
    [
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the name of the analytics event a conversion sends. Short.
      req("name", say({ id: "y6iqttip", defaultMessage: "Event name" }), "string"),
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: where a conversion's event goes (dataLayer, gtag or the page). Short.
      f("target", say({ id: "eqietyqc", defaultMessage: "Sent to" }), "select", { options: ["dataLayer", "gtag", "dom"] }),
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the details a conversion's event carries. Short.
      f("params", say({ id: "rwrlbrsj", defaultMessage: "Details" }), "json"),
    ],
  ),
  block(
    "webhook",
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: after sending, a message to another service's address in the visitor's browser. Short.
    say({ id: "gwwh50m7", defaultMessage: "Notify another service" }),
    [
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the address another service is notified at. Short.
      req("url", say({ id: "yd203p2t", defaultMessage: "Address" }), "url"),
    ],
  ),
  block(
    "script",
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: after sending, code of the site's own that runs in the visitor's browser. Short.
    say({ id: "swbgqfsm", defaultMessage: "Custom code" }),
    [
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the code that runs after sending. Short.
      req("code", say({ id: "soch3cmi", defaultMessage: "Code" }), "text"),
    ],
  ),
];

/** A form file, its labels said where they are shown. */
export const KIT_FORM_FIELDS: KitField[] = [
  // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the form's name. Short.
  req("name", say({ id: "sb67c55f", defaultMessage: "Name" }), "string"),
  // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the form's description. Short.
  f("description", say({ id: "sogkbgqy", defaultMessage: "Description" }), "text"),
  // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the form's fields. Short.
  list("fields", say({ id: "ucgis3uo", defaultMessage: "Fields" }), formField, { required: true }),
  // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the words on the form's send button. Short.
  req("submitLabel", say({ id: "lvb7lwh8", defaultMessage: "Button" }), "string"),
  list(
    "steps",
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the steps of a form asked over several screens. Short.
    say({ id: "pllftp4d", defaultMessage: "Steps" }),
    obj(
      "step",
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: one step of a form in steps. Short.
      say({ id: "x2js3zri", defaultMessage: "Step" }),
      [
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a step's title. Short.
        f("title", say({ id: "zrxs9o5i", defaultMessage: "Title" }), "string"),
        // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the words on a step's button to the next one. Short.
        f("nextLabel", say({ id: "vm5365tx", defaultMessage: "Next button" }), "string"),
      ],
    ),
  ),
  // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the form's destinations, the places submissions go. Short.
  list("destinations", say({ id: "cjdk7d3i", defaultMessage: "Destinations" }), destination, { required: true }),
  // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: what happens after a visitor sends the form (the After sending tab). Short.
  f("afterSubmit", say({ id: "m7h0p9r6", defaultMessage: "After sending" }), "blocks", { required: true, discriminator: "type", blocks: actions }),
  // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the message visitors see when the form can't be sent. Short.
  f("errorMessage", say({ id: "g4dc4vta", defaultMessage: "If it can't be sent" }), "text"),
  // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the form's own wording for its buttons and messages. Short.
  f("messages", say({ id: "e6nub5zn", defaultMessage: "Wording" }), "json"),
  obj(
    "spam",
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the form's checks against spam. Short.
    say({ id: "dqq0qa7t", defaultMessage: "Spam checks" }),
    [
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: a hidden field only spam robots fill in. Short.
      f("honeypot", say({ id: "ohb3l51x", defaultMessage: "Hidden trap field" }), "boolean"),
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the fewest seconds a person takes to fill in the form; faster sends are turned away. Short.
      f("minSeconds", say({ id: "ib533d3m", defaultMessage: "Refuse faster than (seconds)" }), "number"),
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the site key of Cloudflare Turnstile, a spam check. Cloudflare Turnstile is a product name. Short.
      f("turnstileSiteKey", say({ id: "wrx52jmg", defaultMessage: "Cloudflare Turnstile site key" }), "string"),
    ],
  ),
  obj(
    "appearance",
    // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: how the form looks. Short.
    say({ id: "ew491bzq", defaultMessage: "Appearance" }),
    [
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the form's layout (stacked or inline). Short.
      f("layout", say({ id: "u9b5nyhs", defaultMessage: "Layout" }), "select", { options: ["stacked", "inline"] }),
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: the form's size (regular or compact). Short.
      f("size", say({ id: "r4rcr856", defaultMessage: "Size" }), "select", { options: ["regular", "compact"] }),
      // i18n: Proof names where a problem is in a form file with the form builder's words, joined by ›: where the fields' labels go (above, floating or hidden). Short.
      f("labels", say({ id: "l1atq0y1", defaultMessage: "Labels" }), "select", { options: ["above", "floating", "hidden"] }),
    ],
  ),
];

const categories = ["necessary", "analytics", "marketing", "preferences"];
const categoryText = (key: string, label: Said) =>
  obj(key, label, [
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the name the consent banner gives a kind of cookie. Short.
    f("label", say({ id: "xa80ui98", defaultMessage: "Name" }), "string"),
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the consent banner's description of a kind of cookie. Short.
    f("description", say({ id: "mqmx7214", defaultMessage: "Description" }), "text"),
  ]);

const scriptEntry = obj(
  "script",
  // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: one script the site loads. Short.
  say({ id: "zfnsptx9", defaultMessage: "Script" }),
  [
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: a script's id, the name the file knows it by. Short.
    req("id", say({ id: "br0uf8md", defaultMessage: "Id" }), "string"),
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: which script it is (Google Tag Manager, Plausible, a custom script…). Short.
    req("kind", say({ id: "ys9lbh72", defaultMessage: "Kind" }), "string"),
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: a script's own name in the list. Short.
    f("label", say({ id: "wtrllrkg", defaultMessage: "Name" }), "string"),
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: whether a script is on. Short.
    req("enabled", say({ id: "x31v8rmy", defaultMessage: "On" }), "boolean"),
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: a script's settings. Short.
    req("settings", say({ id: "f6bha7sa", defaultMessage: "Settings" }), "json"),
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: where in the page a script goes (head, start or end of body). Short.
    f("placement", say({ id: "t4gu8ili", defaultMessage: "Where" }), "select", { options: ["head", "body-start", "body-end"] }),
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: when a script loads (at once, when the page is idle, at the first interaction). Short.
    f("load", say({ id: "pny9v9fe", defaultMessage: "When" }), "select", { options: ["eager", "idle", "interaction"] }),
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the kind of cookie consent a script waits for. Short.
    f("consent", say({ id: "bjo83c4a", defaultMessage: "Needs consent for" }), "select", { options: categories }),
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the pages a script loads on, and no others. Short.
    f("include", say({ id: "rst1p4nm", defaultMessage: "Only on" }), "tags"),
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the pages a script never loads on. Short.
    f("exclude", say({ id: "lr9bjf87", defaultMessage: "Never on" }), "tags"),
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: whether a script also loads in the editor's preview. Short.
    f("inPreview", say({ id: "rzmxef3i", defaultMessage: "Also in the preview" }), "boolean"),
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: a note kept with a script. Short.
    f("note", say({ id: "mwa6rx68", defaultMessage: "Note" }), "text"),
  ],
  { required: true },
);

/** The scripts setup file, its labels said where they are shown. */
export const KIT_SCRIPTS_FIELDS: KitField[] = [
  // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the list of scripts the site loads. Short.
  list("scripts", say({ id: "urysms3h", defaultMessage: "Scripts" }), scriptEntry, { required: true }),
  obj(
    "consent",
    // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: how the site asks visitors' consent to cookies. Short.
    say({ id: "l33mhs5a", defaultMessage: "Consent" }),
    [
      // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: how the site asks for consent (not at all, with its banner, or with another tool). Short.
      req("mode", say({ id: "p7kp42vr", defaultMessage: "Asking for consent" }), "select", { options: ["none", "banner", "external"] }),
      // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the kinds of cookies allowed before a visitor chooses. Short.
      f("defaults", say({ id: "qfik6rc1", defaultMessage: "On before a choice" }), "tags", { options: categories }),
      obj(
        "banner",
        // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the consent banner visitors see. Short.
        say({ id: "u36hzrhe", defaultMessage: "Banner" }),
        [
          // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the consent banner's title. Short.
          f("title", say({ id: "a0o2uslc", defaultMessage: "Title" }), "string"),
          // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the consent banner's text. Short.
          f("text", say({ id: "ppp02gmn", defaultMessage: "Text" }), "text"),
          // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the words on the consent banner's accept button. Short.
          f("acceptLabel", say({ id: "ue5wwuvv", defaultMessage: "Accept button" }), "string"),
          // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the words on the consent banner's reject button. Short.
          f("rejectLabel", say({ id: "kixvqhwm", defaultMessage: "Reject button" }), "string"),
          // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the words on the consent banner's button that opens the choice of cookies. Short.
          f("settingsLabel", say({ id: "d28lqs7u", defaultMessage: "Choose button" }), "string"),
          // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the words on the consent banner's button that saves the visitor's choice. Short.
          f("saveLabel", say({ id: "jepfql25", defaultMessage: "Save button" }), "string"),
          // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the address of the site's privacy policy page. Short.
          f("policyUrl", say({ id: "b4c8b5fk", defaultMessage: "Policy page" }), "url"),
          // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the words of the consent banner's link to the privacy policy. Short.
          f("policyLabel", say({ id: "k03qyp82", defaultMessage: "Policy link" }), "string"),
          obj(
            "categories",
            // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the kinds of cookies the consent banner lets visitors choose. Short.
            say({ id: "n0wgr7mw", defaultMessage: "Categories" }),
            [
              // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the kind of cookies a site needs to work. Short.
              categoryText("necessary", say({ id: "mdhlwxmx", defaultMessage: "Necessary" })),
              // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the kind of cookies that count visits. Short.
              categoryText("analytics", say({ id: "dfoqj3o6", defaultMessage: "Analytics" })),
              // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the kind of cookies used for advertising. Short.
              categoryText("marketing", say({ id: "vqhsjz8j", defaultMessage: "Marketing" })),
              // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: the kind of cookies that remember a visitor's choices. Short.
              categoryText("preferences", say({ id: "vo9pik96", defaultMessage: "Preferences" })),
            ],
          ),
        ],
      ),
      // i18n: Proof names where a problem is in the scripts setup with the Scripts screen's words, joined by ›: Google Consent Mode, which tells Google's tags the visitor's choice. A product name. Short.
      f("googleConsentMode", say({ id: "nkjjyqbb", defaultMessage: "Google Consent Mode" }), "boolean"),
    ],
  ),
];

/** A kit field with its labels in English, keys in the same order (the model's JSON stays the same). */
function inEnglish(field: KitField): Field {
  const { key, label, of, fields, blocks, ...rest } = field;

  return {
    key,
    label: englishOf(label),
    ...rest,
    ...(of ? { of: inEnglish(of) } : {}),
    ...(fields ? { fields: fields.map(inEnglish) } : {}),
    ...(blocks ? { blocks: blocks.map((block) => ({ ...block, label: englishOf(block.label), fields: block.fields.map(inEnglish) })) } : {}),
  };
}

/** A form file, in English: the site model's, shared by every request. */
export const FORM_FIELDS: Field[] = KIT_FORM_FIELDS.map(inEnglish);

/** The scripts setup file, in English: the site model's, shared by every request. */
export const SCRIPTS_FIELDS: Field[] = KIT_SCRIPTS_FIELDS.map(inEnglish);

const plain = (key: string, label: string, type: FieldType, extra: Partial<Field> = {}): Field => ({ key, label, type, required: false, source: "schema", ...extra });

/**
 * The kit's data file for the version AI assistants read (src/data/visibility.json,
 * docs/ai-first-output.md). Every key is optional and every part may be `false`,
 * so the parts are free-form here: the site's build checks them in full. Only
 * the site model reads these labels (Proof doesn't check this file as a kit
 * file), so they stay English with it.
 */
export const VISIBILITY_FIELDS: Field[] = [
  plain("site", "Site", "object", { fields: [plain("name", "Name", "string"), plain("summary", "Summary", "text")] }),
  plain("crawlers", "AI crawlers", "json"),
  plain("robots", "Crawling rules", "json"),
  plain("sitemap", "Sitemap", "json"),
  plain("structuredData", "Structured data", "json"),
  plain("agentReadable", "AI-readable version", "json"),
];
