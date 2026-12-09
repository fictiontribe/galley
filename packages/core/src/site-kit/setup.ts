/**
 * "Set it up for me": puts the site kit into an Astro site that doesn't have
 * it, as ordinary pending changes — so the result shows in Proof, can be
 * discarded file by file, and is published like any edit.
 *
 * What it does, each step only when it is still needed:
 *   1. the kit's files into src/galley/ (what `scripts/vendor.mjs` writes),
 *      with settings.json pointing forms at this app's inbox;
 *   2. a forms folder with a first form, "Contact";
 *   3. the scripts setup, src/data/scripts.json (asking for consent);
 *   4. the forms collection in the content config — only when the config
 *      has the standard `export const collections = { … }` shape;
 *   5. the three `<Scripts />` placements — only when the site has exactly
 *      one base layout with a literal <head> and <body>.
 * When 4 or 5 is ambiguous it does everything else and says what is left,
 * with a request the assistant can finish in build mode and the lines a
 * developer would add. It never guesses (Principle 4). The plan's words are
 * said when it is made, in the language of the request that asks for it.
 *
 * `planSiteKit` reads; `runSiteKitSetup` writes, through SiteService's
 * guarded writes in build mode (the kit is code, so a site with build mode
 * turned off is refused before anything is written).
 */
import type { SiteKitStatus, SiteKitStep } from "../api";
import { CONTACT_FORM } from "../forms/shared";
import { applyEdits } from "../content/index";
import { GalleyError } from "../errors";
import type { SiteModel, SiteService } from "../types";
import { FORMS_DIR, KIT_DIR, KIT_SETTINGS, SCRIPTS_FILE, VENDOR_HEADER } from "./detect";
import { loadKitBundle, type KitBundle } from "./source";
import { FORMS_COLLECTION_LINE, FORMS_TAKEN, isBaseLayout, kitImport, wireAstroConfig, wireContentConfig, wireLayout, type WiringResult } from "./wiring";
import { ASTRO_CONFIG_FILES } from "../adapters/astro/site-config";
import { message, say, type Said } from "../messages/said";
import { inSharedLanguage, speak } from "../messages/language";

const CONTENT_CONFIGS = ["src/content.config.ts", "src/content.config.mts", "src/content.config.mjs", "src/content.config.js", "src/content/config.ts", "src/content/config.mts", "src/content/config.mjs", "src/content/config.js"];
const LAYOUT_GLOB = "src/**/*.astro";
const CONTACT_PATH = `${FORMS_DIR}/contact.json`;
/** The data file the kit's build step reads (docs/ai-first-output.md). */
export const VISIBILITY_FILE = "src/data/visibility.json";

// i18n: A step of “Set it up for me” (Forms and Scripts), in its list of what it does: copying the site kit's own files into the site.
const ADD_FILES = say({ id: "f41yiimw", defaultMessage: "Add the site kit’s files" });
// i18n: A step of “Set it up for me” (Forms and Scripts), in its list: copying a newer version of the site kit's files over the site's older copy.
const UPDATE_FILES = say({ id: "d374bg6t", defaultMessage: "Update the site kit’s files" });
// i18n: A step of “Set it up for me” (Forms and Scripts), in its list: adding a folder for the site's forms with a first form in it.
const ADD_FORMS = say({ id: "uuz22i47", defaultMessage: "Add a forms folder and a first form" });
// i18n: The name of the first form “Set it up for me” (Forms and Scripts) writes into the site, said in the language everyone on the install shares (its default): a form for people to get in touch. Short, like a page's name.
const CONTACT_NAME = message({ id: "dlg8ey9o", defaultMessage: "Contact" });
// i18n: A step of “Set it up for me” (Forms and Scripts), in its list: adding the scripts setup, the file that lists the scripts the site loads.
const ADD_SCRIPTS = say({ id: "z0fcjegl", defaultMessage: "Add the scripts setup" });
// i18n: A step of “Set it up for me” (Forms and Scripts), in its list: adding the forms collection to the site's content config, so the site's build reads the forms.
const CONNECT_FORMS = say({ id: "rwb0k120", defaultMessage: "Connect forms to the site’s content" });
// i18n: A step of “Set it up for me” (Forms and Scripts), in its list: adding the scripts to the layout every page of the site uses.
const ADD_LAYOUT = say({ id: "miulokkt", defaultMessage: "Add the scripts to the page layout" });
// i18n: Why “Set it up for me” (Forms and Scripts) left adding the scripts to the page layout: no file in the site writes a whole page. <html>, <head>, <body> and src/ stay as written. No full stop at the end: it is shown as a sentence, and said after a colon in the request for the assistant.
const NO_LAYOUT = message({ id: "a9h018wk", defaultMessage: "No layout in src/ writes its own '<'html>, '<'head> and '<'body>, so where the scripts go isn’t clear" });
/* i18n: Why “Set it up for me” (Forms and Scripts) left adding the scripts to the page layout: several files write a whole page.
   {count} is how many (2 or more); {files} up to three of their paths, separated by commas, with … when there are more. <html>,
   <head> and <body> stay as written. No full stop at the end: it is shown as a sentence, and said after a colon in the request for the assistant. */
const MANY_LAYOUTS = message({ id: "itfqyvlw", defaultMessage: "{count, plural, other {# files write their own '<'html>, '<'head> and '<'body> ({files}), so which one every page uses isn’t clear}}" });

/** The scripts setup a site starts with: nothing loads, and the banner asks once a script needs consent. */
export const FIRST_SCRIPTS = { consent: { mode: "banner", googleConsentMode: true }, scripts: [] } as const;

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/**
 * An address the live site may be given: http(s), and not this computer or a
 * private network — a page on the internet can't reach those, and a file
 * that is published must never point at them.
 */
export function isPublicAddress(address: string): boolean {
  try {
    const url = new URL(address);
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();

    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    if (host === "localhost" || host === "::1" || host === "0.0.0.0" || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^169\.254\./.test(host)) return false;
    if (/\.(local|localhost|internal|lan|home\.arpa)$/.test(host) || (!host.includes(".") && !host.includes(":"))) return false;
    return true;
  } catch {
    return false;
  }
}

/** Whether a form sends to the inbox with no address of its own. */
function needsInbox(form: unknown): boolean {
  const destinations = form && typeof form === "object" ? (form as { destinations?: unknown }).destinations : undefined;

  return Array.isArray(destinations) && destinations.some((destination) => destination && typeof destination === "object" && (destination as { provider?: unknown }).provider === "galley" && !((destination as { settings?: { endpoint?: unknown } }).settings?.endpoint));
}

/** The inbox address part of the status: whether forms use it, and what the kit's settings say (after `writes`, when given). */
async function inboxStatus(site: SiteService, inbox: SiteKitStatus["inbox"], writes: Map<string, string>): Promise<SiteKitStatus["inbox"]> {
  const forms = await site.listFiles({ glob: `${FORMS_DIR}/*.json`, limit: 500 }).catch(() => [] as string[]);
  const texts = [...new Set([...forms, ...[...writes.keys()].filter((path) => path.startsWith(`${FORMS_DIR}/`))])];
  let used = false;

  for (const path of texts) {
    const text = writes.get(path) ?? (await readText(site, path));

    try {
      if (text && needsInbox(JSON.parse(text))) used = true;
    } catch {
      // A form that can't be read is Proof's to report.
    }
  }
  let endpoint: string | null = null;
  const settings = writes.get(KIT_SETTINGS) ?? (await readText(site, KIT_SETTINGS));

  try {
    const value = settings ? (JSON.parse(settings) as { forms?: { endpoint?: unknown } }).forms?.endpoint : undefined;

    endpoint = typeof value === "string" && value.trim() !== "" ? value.trim() : null;
  } catch {
    endpoint = null;
  }
  return { ...inbox, used, endpoint };
}

/**
 * Points the live site's forms at this app's inbox: `forms.endpoint` in the
 * kit's settings, changed in place (the rest of the file stays as it is), as
 * a pending change. Refuses an address visitors can't reach.
 */
export async function setInboxEndpoint(site: SiteService, address: string): Promise<void> {
  if (!isPublicAddress(address)) {
    throw new GalleyError("invalid", say({ id: "v5bayos4", defaultMessage: "Visitors' browsers can't reach this app's inbox at that address, so it isn't written into the site. Run the app on a server with a public address, or send the form to another destination." }));
  }
  // One key set in the file as it is: when the file changed between reading it and writing it, it is read again.
  for (let attempt = 1; ; attempt += 1) {
    let file: { content: string; hash: string };

    try {
      file = await site.readFile(KIT_SETTINGS);
    } catch {
      throw new GalleyError("not-found", say({ id: "q1c80615", defaultMessage: "The site kit's settings file (src/galley/settings.json) isn't there. Set up forms first." }));
    }
    const edited = applyEdits(file.content, "json", [{ op: "set", path: ["forms", "endpoint"], value: address }]);

    if (edited.refused.length > 0) throw new GalleyError("invalid", say({ id: "ljxt6t45", defaultMessage: "The site kit's settings couldn't be changed: {reason}" }, { reason: edited.refused[0]!.reason }));
    if (edited.content === file.content) return;
    try {
      await site.writeFile(KIT_SETTINGS, edited.content, { origin: "user", mode: "build", baseHash: file.hash });
      return;
    } catch (error) {
      if (!(error instanceof GalleyError && error.code === "conflict") || attempt >= 3) throw error;
    }
  }
}

export interface PlanOptions {
  /** The site's capture address (this app's inbox for the site). */
  captureAddress?: string | null;
  /**
   * Whether visitors' browsers can reach that address from the internet. Only
   * then is it written into the kit's settings, which are published; otherwise
   * the preview gets it at run time and the live site's choice is left to the person.
   */
  captureReachable?: boolean;
}

/**
 * A step as the plan makes it: its words said once the plan is done. A step that is left always says why, as a clause
 * without its full stop: said as a sentence under the step, and after a colon in the request for the assistant.
 */
type PlannedStep = { id: SiteKitStep["id"]; label: Said; snippet?: SiteKitStep["snippet"] } & ({ state: "done" | "ready" } | { state: "left"; detail: Said });

// i18n: Why “Set it up for me” (Forms and Scripts) left a step, said as a sentence under the step in its list. {reason} is why, without a full stop at the end (“The site has no content config (src/content.config.ts) to add the forms collection to”).
const REASON_SENTENCE = message({ id: "lxfsqckh", defaultMessage: "{reason}." });

/** A planned step as the answer carries it, in the request's language. */
function stepSaid(step: PlannedStep): SiteKitStep {
  return { id: step.id, label: speak(step.label), state: step.state, ...(step.state === "left" ? { detail: speak(say(REASON_SENTENCE, { reason: step.detail })) } : {}), ...(step.snippet ? { snippet: step.snippet } : {}) };
}

interface Planned {
  status: SiteKitStatus;
  /** What running the plan writes, by path. */
  writes: Map<string, string>;
  /** Which step each write belongs to. */
  owners: Map<string, SiteKitStep["id"]>;
  /** Why the site can't take the kit (`status.reason`, said), when it can't. */
  unsupported?: Said;
}

async function readText(site: SiteService, path: string): Promise<string | null> {
  try {
    const file = await site.readFile(path);

    return file.content;
  } catch {
    return null;
  }
}

/** The kit files the site is missing or has from another version, and files under src/galley/ that aren't the kit's. */
async function kitFiles(site: SiteService, kit: KitBundle, options: PlanOptions): Promise<{ writes: Map<string, string>; foreign: string[]; current: boolean; present: boolean }> {
  const writes = new Map<string, string>();
  const existing = await site.listFiles({ glob: `${KIT_DIR}/**`, limit: 2000 }).catch(() => [] as string[]);
  const ours = new Set(Object.keys(kit.files).map((file) => `${KIT_DIR}/${file}`));
  const foreign: string[] = [];

  for (const path of existing) {
    if (ours.has(path) || path === KIT_SETTINGS) continue;
    const text = await readText(site, path);

    // A file an older kit had (it carries the header) may stay; anything else under src/galley/ isn't the kit's.
    if (!text || !VENDOR_HEADER.test(text)) foreign.push(path);
  }
  for (const [file, text] of Object.entries(kit.files)) {
    const path = `${KIT_DIR}/${file}`;

    if ((await readText(site, path)) !== text) writes.set(path, text);
  }
  if (!existing.includes(KIT_SETTINGS)) {
    const settings = JSON.parse(kit.settings) as { forms: { endpoint: string } };

    if (options.captureAddress && options.captureReachable && isPublicAddress(options.captureAddress)) settings.forms.endpoint = options.captureAddress;
    writes.set(KIT_SETTINGS, json(settings));
  }
  return { writes, foreign, current: writes.size === 0, present: existing.length > 0 };
}

/* i18n: The request “Set it up for me” (Forms and Scripts) offers to put in the person's chat box, as their own message to
   the assistant, when it left some steps: one step it left. step is which: copying the site kit's files, a forms folder with a
   first form, the scripts setup, connecting forms to the site's content, the scripts in the page layout, or the version of the
   site AI assistants can read. withCode is no when there are no lines of code to add; {file} is the file they go in and {code}
   the lines, both kept as written. {reason} is why set-up left the step, a sentence without its full stop, said after a colon
   (“The site has no content config (src/content.config.ts) to add the forms collection to”). */
const LEFT_STEP = message({
  id: "jevjzr5f",
  defaultMessage:
    "{step, select, files {add the site kit’s files} forms {add a forms folder and a first form} scripts {add the scripts setup} collection {connect forms to the site’s content} layout {add the scripts to the page layout} other {publish a version AI assistants can read}}{withCode, select, no {} other { ({file}: {code})}} — set-up left it: {reason}",
});
// i18n: In the request “Set it up for me” (Forms and Scripts) offers for the assistant: two or more of the steps it left, one after the other. {first} is one step; {rest} the next ones.
const AND_THEN = message({ id: "i9ol9r6t", defaultMessage: "{first}; and {rest}" });

/** The request for the assistant, in the person's own words, when set-up left steps: whole sentences, said where the answer is made. */
function leftRequest(steps: PlannedStep[]): Said | undefined {
  const parts = steps.flatMap((step) =>
    step.state === "left"
      ? [say(LEFT_STEP, { step: step.id, withCode: step.snippet ? "yes" : "no", file: step.snippet?.file ?? "", code: step.snippet?.code.replace(/\n/g, " ") ?? "", reason: step.detail })]
      : [],
  );

  if (parts.length === 0) return undefined;
  const tasks = parts.reduceRight((rest, first) => say(AND_THEN, { first, rest }));

  /* i18n: The request “Set it up for me” (Forms and Scripts) offers to put in the person's chat box, as their own message to the
     assistant, when it left some steps. Build mode lets the assistant change the site's code. {tasks} is the steps it left, as
     phrases joined together. Written as the person speaking to the assistant (“tell me”). */
  return say({ id: "p5a1jc2f", defaultMessage: "Finish setting up the site kit on this site. Use build mode: {tasks}. Change only what that needs, run the build to check it, then tell me what changed." }, { tasks });
}

/** What the site has of the kit, and what setting it up would do. Reads only. */
export async function planSiteKit(site: SiteService, options: PlanOptions = {}): Promise<Planned> {
  const model = await site.model();
  const framework = { id: model.framework.id, name: model.framework.name };
  const inbox: SiteKitStatus["inbox"] = { used: false, endpoint: null, settable: model.kit?.source !== "package", address: options.captureAddress ?? null, reachable: options.captureReachable === true };
  const status: SiteKitStatus = { framework, supported: true, buildAllowed: model.ai.allowBuild, kit: model.kit ?? null, available: null, steps: [], ready: false, inbox };
  const writes = new Map<string, string>();
  const owners = new Map<string, SiteKitStep["id"]>();
  const put = (id: SiteKitStep["id"], path: string, text: string) => {
    writes.set(path, text);
    owners.set(path, id);
  };

  const unsupported = (said: Said): Planned => {
    status.supported = false;
    status.reason = speak(said);
    return { status, writes, owners, unsupported: said };
  };

  if (model.framework.id !== "astro") {
    // i18n: The site kit adds forms and managed scripts to a site. {framework} is a site framework's name, such as Hugo.
    return unsupported(say({ id: "seop06gl", defaultMessage: "The site kit works with Astro sites today, and this site is built with {framework}. An adapter guide explains how to bring forms and managed scripts to another framework." }, { framework: framework.name }));
  }
  if (model.routesDir && !model.routesDir.startsWith("src/")) {
    // i18n: The site kit adds forms and managed scripts to a site.
    return unsupported(say({ id: "nqbbtiw5", defaultMessage: "The site keeps its pages outside src/, and the site kit expects the standard src/ folder." }));
  }
  if (model.kit?.source === "package") {
    // A site using the published package needs no vendored copy; only the wiring can be missing.
    status.available = model.kit.version ?? null;
  }
  const kit = model.kit?.source === "package" ? null : await loadKitBundle();

  if (kit) status.available = kit.version;
  const steps: PlannedStep[] = [];

  // 1. the kit's files
  if (kit) {
    const files = await kitFiles(site, kit, options);

    if (files.foreign.length > 0) {
      steps.push({
        id: "files",
        label: ADD_FILES,
        state: "left",
        // i18n: Why “Set it up for me” (Forms and Scripts) left copying the site kit's files: the folder they go in already has other files. {files} is up to three of their paths, separated by commas, with … when there are more. No full stop at the end: it is shown as a sentence, and said after a colon in the request for the assistant.
        detail: say({ id: "cmhqjcsd", defaultMessage: "src/galley/ already holds files that aren't the kit’s ({files}), so they are left as they are" }, { files: `${files.foreign.slice(0, 3).join(", ")}${files.foreign.length > 3 ? "…" : ""}` }),
      });
    } else {
      steps.push({ id: "files", label: files.present && !files.current ? UPDATE_FILES : ADD_FILES, state: files.current ? "done" : "ready" });
      for (const [path, text] of files.writes) put("files", path, text);
    }
  }

  // 2. the forms folder and a first form
  const formsCollection = model.collections.find((collection) => collection.kit === "forms");
  const otherForms = model.collections.find((collection) => collection.id === "forms" && collection.kit !== "forms");
  const formFiles = await site.listFiles({ glob: `${FORMS_DIR}/*.json`, limit: 10 }).catch(() => [] as string[]);

  if (formsCollection || formFiles.length > 0) steps.push({ id: "forms", label: ADD_FORMS, state: "done" });
  else if (otherForms) {
    steps.push({
      id: "forms",
      label: ADD_FORMS,
      state: "left",
      // i18n: Why “Set it up for me” (Forms and Scripts) left adding a forms folder: the site already has a collection named forms. {path} is that collection's folder. No full stop at the end: it is shown as a sentence, and said after a colon in the request for the assistant.
      detail: say({ id: "vskuv15n", defaultMessage: "The site already has a collection called “forms” in {path}, which isn’t one of the kit’s" }, { path: otherForms.path }),
    });
  } else {
    const form = { ...CONTACT_FORM, name: inSharedLanguage(() => speak(say(CONTACT_NAME))) };

    steps.push({
      id: "forms",
      // i18n: A step of “Set it up for me” (Forms and Scripts), in its list: adding a folder for forms with a first form in it. {name} is that form's name as written into the site, in the language everyone on the install shares (“Contact” in English), kept as written.
      label: say({ id: "htle929f", defaultMessage: "Add a forms folder and a first form, “{name}”" }, { name: form.name }),
      state: "ready",
    });
    put("forms", CONTACT_PATH, json(form));
  }

  // 3. the scripts setup
  const scriptsFile = model.collections.find((collection) => collection.kit === "scripts");

  if (scriptsFile) steps.push({ id: "scripts", label: ADD_SCRIPTS, state: "done" });
  else if ((await readText(site, SCRIPTS_FILE)) !== null) {
    steps.push({
      id: "scripts",
      label: ADD_SCRIPTS,
      state: "left",
      // i18n: Why “Set it up for me” (Forms and Scripts) left adding the scripts setup: its file is already there with something else in it. {file} is its path (src/data/scripts.json). No full stop at the end: it is shown as a sentence, and said after a colon in the request for the assistant.
      detail: say({ id: "ns6aag39", defaultMessage: "{file} already exists and isn’t a scripts setup" }, { file: SCRIPTS_FILE }),
    });
  } else {
    steps.push({ id: "scripts", label: ADD_SCRIPTS, state: "ready" });
    put("scripts", SCRIPTS_FILE, json(FIRST_SCRIPTS));
  }

  // 4. the forms collection in the content config
  let configPath: string | null = null;

  for (const candidate of CONTENT_CONFIGS) {
    if ((await readText(site, candidate)) !== null) {
      configPath = candidate;
      break;
    }
  }
  const collectionStep = (result: WiringResult, file: string): PlannedStep => {
    const snippet = { file, code: `import { formSchema } from "${kitImport(file, "schema.js")}";\n// in export const collections = { … }:\nforms: ${FORMS_COLLECTION_LINE},` };

    if (result.state === "done") return { id: "collection", label: CONNECT_FORMS, state: "done" };
    if (result.state === "left") return { id: "collection", label: CONNECT_FORMS, state: "left", detail: result.reason, snippet };
    return { id: "collection", label: CONNECT_FORMS, state: "ready" };
  };

  if (!configPath) {
    steps.push({
      id: "collection",
      label: CONNECT_FORMS,
      state: "left",
      // i18n: Why “Set it up for me” (Forms and Scripts) left connecting forms to the site's content: the site has no content config file. src/content.config.ts is a path, kept as written. No full stop at the end: it is shown as a sentence, and said after a colon in the request for the assistant.
      detail: say({ id: "nnjk3h5g", defaultMessage: "The site has no content config (src/content.config.ts) to add the forms collection to" }),
      snippet: { file: "src/content.config.ts", code: `import { defineCollection } from "astro:content";\nimport { glob } from "astro/loaders";\nimport { formSchema } from "./galley/schema.js";\n\nexport const collections = {\n  forms: ${FORMS_COLLECTION_LINE},\n};` },
    });
  } else {
    const text = (await readText(site, configPath)) ?? "";
    const result: WiringResult = otherForms ? { state: "left", reason: say(FORMS_TAKEN, { file: configPath }) } : wireContentConfig(text, configPath);

    steps.push(collectionStep(result, configPath));
    if (result.state === "edited") put("collection", configPath, result.text);
  }

  // 5. the scripts in the base layout
  const astroFiles = await site.listFiles({ glob: LAYOUT_GLOB, limit: 2000 }).catch(() => [] as string[]);
  const layouts: Array<{ path: string; text: string }> = [];

  for (const path of astroFiles) {
    if (path.startsWith(`${KIT_DIR}/`)) continue;
    const text = await readText(site, path);

    if (text && isBaseLayout(text)) layouts.push({ path, text });
  }
  const layoutSnippet = (file: string) => ({
    file,
    code: `import { Scripts } from "${kitImport(file, "components/index.js")}";\n<!-- after <meta charset>: --> <Scripts placement="head" />\n<!-- after <body>: --> <Scripts placement="body-start" />\n<!-- before </body>: --> <Scripts placement="body-end" />`,
  });

  if (layouts.length !== 1) {
    steps.push({
      id: "layout",
      label: ADD_LAYOUT,
      state: "left",
      detail:
        layouts.length === 0
          ? say(NO_LAYOUT)
          : say(MANY_LAYOUTS, {
              count: layouts.length,
              files: `${layouts
                .slice(0, 3)
                .map((layout) => layout.path)
                .join(", ")}${layouts.length > 3 ? "…" : ""}`,
            }),
      snippet: layoutSnippet(layouts[0]?.path ?? "src/layouts/Base.astro"),
    });
  } else {
    const layout = layouts[0]!;
    const result = wireLayout(layout.text, layout.path);

    if (result.state === "done") steps.push({ id: "layout", label: ADD_LAYOUT, state: "done" });
    else if (result.state === "left") steps.push({ id: "layout", label: ADD_LAYOUT, state: "left", detail: result.reason, snippet: layoutSnippet(layout.path) });
    else {
      steps.push({
        id: "layout",
        // i18n: A step of “Set it up for me” (Forms and Scripts), in its list: adding the scripts to the one layout every page uses. {file} is that layout's file name (Base.astro).
        label: say({ id: "ay7at3ux", defaultMessage: "Add the scripts to the page layout ({file})" }, { file: layout.path.split("/").pop() ?? layout.path }),
        state: "ready",
      });
      put("layout", layout.path, result.text);
    }
  }

  // 6. the version AI assistants can read: the kit's build step in astro.config, and its data file
  steps.push(await visibilityStep(site, model, put));

  status.steps = steps.map(stepSaid);
  status.ready = steps.every((step) => step.state === "done");
  status.inbox = await inboxStatus(site, inbox, writes);
  const request = leftRequest(steps);

  if (request) status.assistantRequest = speak(request);
  return { status, writes, owners };
}

/**
 * The first src/data/visibility.json: the starters' defaults, with
 * structured data for articles only on the collections this site shows as
 * dated posts (a date field and pages of their own), and the policy pages it
 * actually has listed as secondary in llms.txt.
 */
export async function firstVisibility(site: SiteService, model: SiteModel): Promise<string> {
  const articles = model.collections.filter((collection) => collection.kind === "entries" && collection.url !== null && Boolean(collection.dateField) && !collection.kit).map((collection) => collection.id);
  const optional: string[] = [];

  for (const page of ["/privacy/", "/terms/"]) if (await site.entryForUrl(page).catch(() => null)) optional.push(page);
  return json({
    crawlers: {},
    robots: { disallow: [] },
    sitemap: { exclude: [], lastmod: "content" },
    structuredData: { website: true, organization: { sameAs: [] }, articles, breadcrumbs: true },
    agentReadable: { llmsTxt: true, llmsFullTxt: true, markdownTwins: true, agentPage: true, optional, exclude: [] },
  });
}

// i18n: A step of “Set it up for me” (Forms and Scripts), in its list: turning on the version of the site AI assistants can read (the site kit's build step, and its settings file).
const VISIBILITY_LABEL = say({ id: "fkrdk1xh", defaultMessage: "Publish a version AI assistants can read" });

async function visibilityStep(site: SiteService, model: SiteModel, put: (id: SiteKitStep["id"], path: string, text: string) => void): Promise<PlannedStep> {
  let configPath: string | null = null;

  for (const candidate of ASTRO_CONFIG_FILES) {
    if ((await readText(site, candidate)) !== null) {
      configPath = candidate;
      break;
    }
  }
  const snippet = (file: string) => ({ file, code: `import galley from "${kitImport(file, "integration.js")}";
// in export default defineConfig({ … }):
integrations: [galley()],` });
  const data = (await readText(site, VISIBILITY_FILE)) === null ? await firstVisibility(site, model) : null;

  if (!configPath) {
    return {
      id: "visibility",
      label: VISIBILITY_LABEL,
      state: "left",
      // i18n: Why “Set it up for me” left turning on the version of the site AI assistants can read (the site kit's build step): the site has no astro.config file. astro.config is a file name, kept as written. No full stop at the end: it is shown as a sentence, and said after a colon in the request for the assistant.
      detail: say({ id: "b06xsful", defaultMessage: "The site has no astro.config file to turn the kit’s build step on in" }),
      snippet: snippet("astro.config.mjs"),
    };
  }
  const result = wireAstroConfig((await readText(site, configPath)) ?? "", configPath);

  if (data) put("visibility", VISIBILITY_FILE, data);
  if (result.state === "left") return { id: "visibility", label: VISIBILITY_LABEL, state: "left", detail: result.reason, snippet: snippet(configPath) };
  if (result.state === "edited") put("visibility", configPath, result.text);
  return { id: "visibility", label: VISIBILITY_LABEL, state: result.state === "done" && !data ? "done" : "ready" };
}

/** The three kinds of file the set-up writes, in the order it writes them (`order` in runSiteKitSetup). */
const STAGES = ["kit", "content", "code"] as const;

export interface SetupProgress {
  /** A step started: what it does, said where it is shown. */
  step(label: Said, progress: number): void;
}

export interface SetupOutcome {
  status: SiteKitStatus;
  /** Every file written, in order. */
  written: string[];
  build: { ok: boolean; output: string } | null;
}

/**
 * Runs the plan. Writes in the order a site can take them — kit files, then
 * content, then the config and layout that point at them — and re-reads the
 * site at the end so the Forms and Scripts screens work straight away. When
 * the site can build, builds it once to check the result.
 */
export async function runSiteKitSetup(site: SiteService, options: PlanOptions & { progress?: SetupProgress; build?: boolean; only?: Array<SiteKitStep["id"]> } = {}): Promise<SetupOutcome> {
  const before = await planSiteKit(site, options);
  const model = await site.model();

  if (!before.status.supported) throw new GalleyError("invalid", before.unsupported ?? say({ id: "ivt5gvny", defaultMessage: "This site can’t take the site kit." }));
  if (!model.ai.allowBuild) {
    throw new GalleyError("forbidden", say({ id: "h7dpn6le", defaultMessage: "Setting up forms and scripts changes the site’s code, and this site’s settings turn that off. Turn on “Allow build mode” in Site settings › Assistant, or have a developer add the kit." }));
  }
  const order = (path: string) => (path.startsWith(`${KIT_DIR}/`) ? 0 : path.startsWith("src/content/") || path.startsWith("src/data/") ? 1 : 2);
  // `only`: just those steps (a kit site turning on the AI-readable version updates the kit's files with it).
  const wanted = (path: string) => !options.only || options.only.includes(before.owners.get(path) ?? "files");
  const paths = [...before.writes.keys()].filter(wanted).sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  const written: string[] = [];
  // i18n: The progress line of “Set it up for me” (Forms and Scripts) while it writes files, one stage at a time: the site kit's own files, then a first form and the scripts setup, then the edits to the site's code that connect them.
  const stageLine = (stage: number) => say({ id: "zbzmaesy", defaultMessage: "{stage, select, kit {Adding the site kit’s files} content {Adding a first form and the scripts setup} other {Connecting them to the site’s code}}" }, { stage: STAGES[stage] ?? "code" });
  let stage = -1;

  for (const [index, path] of paths.entries()) {
    if (order(path) !== stage) {
      stage = order(path);
      options.progress?.step(stageLine(stage), index / Math.max(1, paths.length));
    }
    await site.writeFile(path, before.writes.get(path)!, { origin: "user", mode: "build" });
    written.push(path);
  }
  // i18n: The progress line of “Set it up for me” (Forms and Scripts) once its files are written.
  options.progress?.step(say({ id: "sgjaig60", defaultMessage: "Reading the site again" }), 0.9);
  await site.refresh();
  let build: SetupOutcome["build"] = null;

  if (options.build !== false && written.length > 0 && model.build && model.installed) {
    // i18n: The progress line of “Set it up for me” (Forms and Scripts) while it builds the site to check nothing broke.
    options.progress?.step(say({ id: "z3woghkm", defaultMessage: "Checking that the site still builds" }), 0.95);
    try {
      const result = await site.build();

      build = { ok: result.ok, output: result.output };
    } catch (error) {
      build = { ok: false, output: error instanceof Error ? error.message : String(error) };
    }
  }
  const after = await planSiteKit(site, options);

  return { status: after.status, written, build };
}
