/**
 * Plugins in the words people read: where one came from, what it adds (and
 * where in the app that shows up), its problems as plain sentences, and a
 * secret's status. Pure, so it is tested without a screen.
 */
import type { PluginConflict, PluginContributions, PluginInfo, PluginSettingInfo, PluginSource } from "@galley/core/types";
import { joinWords } from "@/lib/format";
import { currentIntl, message, type Descriptor } from "@/lib/intl";

/** Where a plugin came from, as its messages select on it: one added with the command is on this computer, or on the server in hosted mode. */
type Origin = "builtin" | "computer" | "server" | "site";

const originOf = (source: PluginSource, hosted: boolean): Origin => (source === "user" ? (hosted ? "server" : "computer") : source);

/** In hosted mode the app runs on a server, not "this computer". */
export function sourceWords(source: PluginSource, hosted: boolean): string {
  return currentIntl().formatMessage(
    /* i18n: Where a plugin came from: a group heading on the Plugins screen, and the line under a plugin's name in its
       details. builtin: part of the app; computer and server: added with a command where the app runs; other: listed
       in the site's own settings file. */
    { id: "ld418k8h", defaultMessage: "{origin, select, builtin {Comes with the app} computer {Added on this computer} server {Added on this server} other {Named by this site}}" },
    { origin: originOf(source, hosted) },
  );
}

/** The tooltip on "Always on": where the plugin came from, and that it can't be turned off. */
export function alwaysOnWords(source: PluginSource, hosted: boolean): string {
  return currentIntl().formatMessage(
    /* i18n: Tooltip on "Always on" on a plugin's card, for a plugin that can't be turned off. Before the dash, where
       it came from, as in the Plugins screen's group headings ("Comes with the app"). */
    { id: "hg6c098o", defaultMessage: "{origin, select, builtin {Comes with the app — always on} computer {Added on this computer — always on} server {Added on this server — always on} other {Named by this site — always on}}" },
    { origin: originOf(source, hosted) },
  );
}

/** Words a plugin's card and its details both show, formatted where they show. */
export const PLUGIN_WORDS = {
  // i18n: Red badge on a plugin's card and in its details: it is switched on, but a problem stops it. Keep it short.
  notWorking: message({ id: "m61yphr3", defaultMessage: "Not working" }),
  // i18n: Yellow badge on a plugin's card and in its details: it is switched on, but a setting it needs is missing. Keep it short.
  needsSetup: message({ id: "kpgx6s9g", defaultMessage: "Needs setup" }),
  // i18n: Where the on/off switch would be, on a plugin's card and in its details, for a plugin that can't be turned off. Keep it short.
  alwaysOn: message({ id: "llt5991n", defaultMessage: "Always on" }),
  // i18n: Screen-reader label of a plugin's on/off switch. {plugin} is the plugin's name, like "OpenRouter".
  use: message({ id: "b7og6bno", defaultMessage: "Use {plugin}" }),
  // i18n: A plugin's version, beside its name. {version} is a version number, like 1.0.0.
  version: message({ id: "xkmz6ldl", defaultMessage: "v{version}" }),
  // i18n: Screen-reader label of the list of what a plugin adds (image generators, scripts, assistant tools…).
  capabilities: message({ id: "y0phx8dc", defaultMessage: "Capabilities" }),
};

/**
 * The toast after a plugin is switched on or off. `why` says where the reason
 * is when it's on but not working yet: in its details, or the note below (in
 * the details themselves).
 */
export function turnedToast(plugin: Pick<PluginInfo, "displayName" | "active">, enabled: boolean, why: "details" | "below"): { title: string; body: string } {
  const intl = currentIntl();
  if (!enabled) {
    return {
      // i18n: Toast title after a plugin is switched off. {plugin} is its name, like "OpenRouter".
      title: intl.formatMessage({ id: "mul2qsiq", defaultMessage: "{plugin} is off" }, { plugin: plugin.displayName }),
      // i18n: Toast body after a plugin is switched off.
      body: intl.formatMessage({ id: "xfa6t6vc", defaultMessage: "What it adds is gone from the app until you turn it on again." }),
    };
  }
  return {
    // i18n: Toast title after a plugin is switched on. {plugin} is its name, like "OpenRouter".
    title: intl.formatMessage({ id: "h0mt4t1c", defaultMessage: "{plugin} is on" }, { plugin: plugin.displayName }),
    body: plugin.active
      ? /* i18n: Toast body after a plugin is switched on and works. */ intl.formatMessage({ id: "ggddxykw", defaultMessage: "What it adds is in use now." })
      : intl.formatMessage(
          /* i18n: Toast body after a plugin is switched on, when a problem or a missing setting still stops it.
             details: said on its card, where its details open from; below: said in its details, above the note
             that explains. */
          { id: "kv8j1zhy", defaultMessage: "{why, select, below {It’s on, but not working yet — see the note below.} other {It’s on, but not working yet — open details to see why.}}" },
          { why },
        ),
  };
}

/** The toast title when switching a plugin on or off failed. */
export function turnFailedTitle(displayName: string, enabled: boolean): string {
  const intl = currentIntl();
  return enabled
    ? /* i18n: Toast title when switching a plugin on failed. {plugin} is its name, like "OpenRouter". */ intl.formatMessage({ id: "fn08wqla", defaultMessage: "Couldn’t turn {plugin} on" }, { plugin: displayName })
    : /* i18n: Toast title when switching a plugin off failed. {plugin} is its name, like "OpenRouter". */ intl.formatMessage({ id: "pt7ukzhw", defaultMessage: "Couldn’t turn {plugin} off" }, { plugin: displayName });
}

/** One thing a plugin adds, as a line, and where it shows up in the app (none when it has no screen). */
export interface ContributionLine {
  kind: keyof PluginContributions;
  /** "2 image generators: OpenRouter and Pictures"; just the count when the names are left out. */
  text: string;
  /** App path; absent when the thing has no screen (adapters, hooks) or needs a site and none is at hand. */
  to?: string;
  /** Where the link goes, for its tooltip and screen readers. */
  where?: string;
}

/** Each kind of thing a plugin adds, counted, in the words of its line: "2 image generators". */
const COUNTED = {
  // i18n: What a plugin adds, counted: on its card and in its details (then followed by their names). An image generator makes images from a description.
  imageProviders: message({ id: "nz5hamaa", defaultMessage: "{count, plural, one {# image generator} other {# image generators}}" }),
  // i18n: What a plugin adds, counted: on its card and in its details (then followed by their names). A video generator makes video clips from a description.
  videoProviders: message({ id: "r3koajdj", defaultMessage: "{count, plural, one {# video generator} other {# video generators}}" }),
  // i18n: What a plugin adds, counted: on its card and in its details (then followed by their names). A service is an AI company's models the assistant can use for its answers, like Gemini; it is chosen in App settings › Assistant.
  assistantProviders: message({ id: "qi66eifj", defaultMessage: "{count, plural, one {# service the assistant can run on} other {# services the assistant can run on}}" }),
  // i18n: What a plugin adds, counted: on its card and in its details (then followed by their names). A form destination is where a form's submissions go (Glossary: Destination).
  formProviders: message({ id: "otqabhhf", defaultMessage: "{count, plural, one {# form destination} other {# form destinations}}" }),
  // i18n: What a plugin adds, counted: on its card and in its details (then followed by their names). A script is third-party code added to the site's pages (Glossary: Scripts).
  scriptIntegrations: message({ id: "bmuer61e", defaultMessage: "{count, plural, one {# script} other {# scripts}}" }),
  // i18n: What a plugin adds, counted: on its card and in its details (then followed by their names). An importer brings a site in from another CMS, like WordPress.
  importers: message({ id: "f35phqri", defaultMessage: "{count, plural, one {# importer} other {# importers}}" }),
  // i18n: What a plugin adds, counted: on its card and in its details (then followed by their names). A host is a service that puts sites on the internet, like Cloudflare.
  deployTargets: message({ id: "bnan6j4x", defaultMessage: "{count, plural, one {# host to put sites online} other {# hosts to put sites online}}" }),
  // i18n: What a plugin adds, counted: on its card and in its details (then followed by their names). A kind of site is a framework the app can open and edit, like Astro.
  adapters: message({ id: "f2t2a7zl", defaultMessage: "{count, plural, one {# kind of site it can read} other {# kinds of site it can read}}" }),
  // i18n: What a plugin adds, counted: on its card and in its details. An assistant tool is an action the assistant can take in chat.
  tools: message({ id: "ub2reffq", defaultMessage: "{count, plural, one {# assistant tool} other {# assistant tools}}" }),
  // i18n: What a plugin adds, counted: on its card and in its details (then followed by their names). A data source offers values to pick in a field, like products from a shop.
  dataSources: message({ id: "jv62vy7m", defaultMessage: "{count, plural, one {# data source for fields} other {# data sources for fields}}" }),
};

/** The screens a line links to, as its tooltip names them ("Shows up in App settings › Images"). */
const PLACES = {
  // i18n: A screen and its section, in "Shows up in …" on a plugin's details. Glossary: App settings.
  images: message({ id: "fd0xdu1a", defaultMessage: "App settings › Images" }),
  // i18n: A screen and its section, in "Shows up in …" on a plugin's details. Glossary: App settings.
  videos: message({ id: "ykset62k", defaultMessage: "App settings › Videos" }),
  // i18n: A screen and its section, in "Shows up in …" on a plugin's details. Glossary: App settings.
  assistantSettings: message({ id: "mchshjtv", defaultMessage: "App settings › Assistant" }),
  // i18n: The Forms screen, in "Shows up in …" on a plugin's details. Glossary term.
  forms: message({ id: "t9tirqso", defaultMessage: "Forms" }),
  // i18n: The Scripts screen and its Add a script dialog, in "Shows up in …" on a plugin's details. Glossary: Scripts.
  scripts: message({ id: "buggnq9t", defaultMessage: "Scripts › Add a script" }),
  // i18n: The Online screen, in "Shows up in …" on a plugin's details. Glossary term.
  online: message({ id: "ya3cmdc0", defaultMessage: "Online" }),
  // i18n: The assistant (the AI you chat with), in "Shows up in …" on a plugin's details. Lower case in running text. Glossary term.
  assistant: message({ id: "arhsqu11", defaultMessage: "the assistant" }),
};

/** Names inline when they fit; "and N more" when they don't. */
function named(names: readonly string[], limit = 3): string {
  if (names.length <= limit) return joinWords([...names]);
  const intl = currentIntl();
  return intl.formatMessage(
    /* i18n: The names of what a plugin adds, when there are too many to list: the first three, then how many more.
       {names} is a comma list, like "GTM, GA4, Meta Pixel"; {count} is how many are left out. */
    { id: "h0vxpp6h", defaultMessage: "{names} and {count, plural, other {# more}}" },
    { names: intl.formatList(names.slice(0, limit), { style: "narrow" }), count: names.length - limit },
  );
}

/** A plugin's steps (its hooks): one said whole, several as a list. */
function hooksLine(hooks: readonly string[]): string {
  const intl = currentIntl();
  if (hooks.length === 1) {
    return intl.formatMessage(
      /* i18n: What a plugin adds: one step the app runs at a certain moment. On its card and in its details.
         {hook} is the moment's code name, shown only in the last branch, for a moment this version doesn't know. */
      { id: "dwqmqyqz", defaultMessage: "{hook, select, beforePublish {A step that checks each publish first} afterPublish {A step that runs after each publish} afterDeploy {A step that runs after each time the site is put online} onSubmission {A step that runs on each form submission} other {A step that runs on “{hook}”}}" },
      { hook: hooks[0]! },
    );
  }
  const steps = hooks.map((hook) =>
    intl.formatMessage(
      /* i18n: One of a plugin's steps, in the list after "Steps that …" (several steps, so a verb agrees with a
         plural subject; English keeps "checks"). {hook} is the moment's code name, shown only in the last branch. */
      { id: "l1eym37f", defaultMessage: "{hook, select, beforePublish {checks each publish first} afterPublish {runs after each publish} afterDeploy {runs after each time the site is put online} onSubmission {runs on each form submission} other {runs on “{hook}”}}" },
      { hook },
    ),
  );
  return intl.formatMessage(
    // i18n: What a plugin adds: several steps the app runs at certain moments. {steps} is a list, like "checks each publish first and runs after each publish".
    { id: "fle5nfrx", defaultMessage: "Steps that {steps}" },
    { steps: joinWords(steps) },
  );
}

/**
 * "2 image generators: OpenRouter and Pictures", "3 assistant tools", each
 * pointed at the screen where it appears. `siteId` is the site whose screens
 * the site-wide things (forms, scripts, the assistant, hosting) link to.
 * `listNames: false` leaves out the names (a card's chips).
 */
export function contributionLines(contributes: PluginContributions, siteId: string | null, { listNames = true } = {}): ContributionLine[] {
  const intl = currentIntl();
  const lines: ContributionLine[] = [];
  const site = siteId ? `/sites/${siteId}` : null;
  const at = (to: string, where: Descriptor) => ({ to, where: intl.formatMessage(where) });
  const add = (kind: keyof typeof COUNTED, names: readonly string[], link?: { to: string; where: string } | null, withNames = listNames) => {
    if (names.length === 0) return;
    const head = intl.formatMessage(COUNTED[kind], { count: names.length });
    const text = withNames
      ? intl.formatMessage(
          // i18n: A line in a plugin's details: what it adds, then their names. {kinds} is a count, like "2 image generators"; {names} is a list, like "OpenRouter and Pictures".
          { id: "asnep6mn", defaultMessage: "{kinds}: {names}" },
          { kinds: head, names: named(names) },
        )
      : head;
    lines.push({ kind, text, ...(link ? link : {}) });
  };

  add("imageProviders", contributes.imageProviders, at("/settings#images", PLACES.images));
  add("videoProviders", contributes.videoProviders, at("/settings#videos", PLACES.videos));
  add("assistantProviders", contributes.assistantProviders ?? [], at("/settings#assistant", PLACES.assistantSettings));
  add("formProviders", contributes.formProviders, site ? at(`${site}/forms`, PLACES.forms) : null);
  add("scriptIntegrations", contributes.scriptIntegrations, site ? at(`${site}/scripts`, PLACES.scripts) : null);
  add("importers", contributes.importers);
  add("deployTargets", contributes.deployTargets, site ? at(`${site}/online`, PLACES.online) : null);
  add("adapters", contributes.adapters);
  add("tools", contributes.tools.map((tool) => tool.title), site ? at(`${site}/edit`, PLACES.assistant) : null, false);
  add("dataSources", contributes.dataSources ?? []);
  if (contributes.hooks.length) lines.push({ kind: "hooks", text: hooksLine(contributes.hooks) });
  return lines;
}

/** Whether a plugin adds anything at all (a broken one adds nothing). */
export function addsAnything(contributes: PluginContributions): boolean {
  return Object.values(contributes).some((list) => (list?.length ?? 0) > 0);
}

/**
 * The engine's problem sentences, made plain: the "<location>: " lead and
 * anything in parentheses (an error message, an environment variable) move
 * to the technical detail; the sentence that is left starts with a capital.
 */
export function plainProblem(problem: string, plugin: Pick<PluginInfo, "name" | "location">): { plain: string; detail: string | null } {
  let text = problem.trim();
  for (const lead of [plugin.name, plugin.location].filter((value): value is string => Boolean(value))) {
    if (text.startsWith(`${lead}: `)) text = text.slice(lead.length + 2);
  }
  // Parenthesised detail (one level of nesting): "It couldn't start (TypeError: x is not a function), so …".
  text = text.replace(/\s*\([^()]*(?:\([^()]*\)[^()]*)*\)/g, "");
  text = text.replace(/\s+([,.;])/g, "$1").replace(/\s{2,}/g, " ").trim();
  const plain = text ? text.charAt(0).toUpperCase() + text.slice(1) : problem;
  // The full sentence goes behind "Technical details" only when something was taken out of it.
  return { plain, detail: plain.toLowerCase() !== problem.trim().toLowerCase() ? problem : null };
}

/** "Example plugin and Harbour tools both add the script “fathom”. The one from Harbour tools is used." — said on the plugins on both sides. */
export function conflictSentence(conflict: PluginConflict, nameOf: (plugin: string) => string): string {
  return currentIntl().formatMessage(
    /* i18n: In a plugin's details, when two or more plugins add the same thing and only one of them is used.
       {others} is the names of the plugins that are ignored, like "Example plugin"; {used} is the name of the one
       used; {id} is the thing's code name, like "fathom". Each branch is one kind of thing (as in "2 image
       generators" on the card); other is for a kind this version doesn't know. */
    {
      id: "y1j1ixle",
      defaultMessage:
        "{kind, select, adapter {{others} and {used} both add the kind of site “{id}”.} imageProvider {{others} and {used} both add the image generator “{id}”.} videoProvider {{others} and {used} both add the video generator “{id}”.} formProvider {{others} and {used} both add the form destination “{id}”.} scriptIntegration {{others} and {used} both add the script “{id}”.} importer {{others} and {used} both add the importer “{id}”.} deployTarget {{others} and {used} both add the host “{id}”.} editorHost {{others} and {used} both add the place to host the editor “{id}”.} tool {{others} and {used} both add the assistant tool “{id}”.} dataSource {{others} and {used} both add the data source for fields “{id}”.} theme {{others} and {used} both add the theme “{id}”.} other {{others} and {used} both add “{id}”.}} The one from {used} is used.",
    },
    { kind: conflict.kind, others: joinWords(conflict.ignored.map(nameOf)), used: nameOf(conflict.used), id: conflict.id },
  );
}

/** The conflicts a plugin is part of, from its own side: won or lost. */
export function conflictsOf(name: string, conflicts: readonly PluginConflict[]): { lost: PluginConflict[]; won: PluginConflict[] } {
  return {
    lost: conflicts.filter((conflict) => conflict.ignored.includes(name)),
    won: conflicts.filter((conflict) => conflict.used === name),
  };
}

/** A secret's state in one line, never its value: "Set · ends in 4f2a". */
export function secretLine(setting: PluginSettingInfo): string {
  const intl = currentIntl();
  if (!setting.configured) {
    return setting.required
      ? /* i18n: A plugin's secret setting (a key or token) that has no value yet, and the plugin needs it. In the plugin's details. */ intl.formatMessage({ id: "sbwx8p4t", defaultMessage: "Not set — needed" })
      : /* i18n: A plugin's optional secret setting (a key or token) that has no value yet. In the plugin's details. */ intl.formatMessage({ id: "c9y8cljc", defaultMessage: "Not set" });
  }
  return intl.formatMessage(
    /* i18n: A plugin's secret setting (a key or token) that has a value, never shown: only its last four characters.
       environment: the value comes from the environment the app was started in; {hint} is the last four characters,
       like "4f2a". */
    { id: "wbih7hf3", defaultMessage: "{line, select, environmentEnds {Set by this computer’s environment · ends in {hint}} environment {Set by this computer’s environment} storedEnds {Set · ends in {hint}} other {Set}}" },
    { line: setting.source === "env" ? (setting.hint ? "environmentEnds" : "environment") : setting.hint ? "storedEnds" : "stored", hint: setting.hint ?? "" },
  );
}

/** Whether a value would be accepted, and the plain sentence when it wouldn't. */
export function settingProblem(setting: PluginSettingInfo, value: string): string | null {
  const intl = currentIntl();
  const text = value.trim();
  if (!text) {
    return setting.required
      ? /* i18n: Error under a plugin's setting left empty that the plugin needs. {label} is the setting's name from the plugin, like "API key". */ intl.formatMessage({ id: "kdpr2vom", defaultMessage: "{label} is needed." }, { label: setting.label })
      : null;
  }
  if (!setting.pattern) return null;
  let pattern: RegExp;
  try {
    pattern = new RegExp(setting.pattern);
  } catch {
    // The server checks again; a pattern the browser can't read isn't the person's problem.
    return null;
  }
  if (pattern.test(text)) return null;
  // English: "an" before a vowel. The sentence ends in "." unless what it ends with already ends in "…".
  const values = { article: /^[aeiou]/i.test(setting.label) ? "an" : "a", label: setting.label, stop: (setting.placeholder || setting.label).endsWith("…") ? "none" : "period" };
  return setting.placeholder
    ? intl.formatMessage(
        /* i18n: Error under a plugin's setting whose value isn't in the form the plugin expects. {label} is the
           setting's name from the plugin, like "API key"; {example} is a sample value, like "sk-or-v1-…". {article}
           picks English "a" or "an": your branches may be the same. {stop} is none when the sample already ends in
           "…", else period. */
        { id: "zvk0mxse", defaultMessage: "{article, select, an {That doesn’t look like an {label} — it looks like {example}} other {That doesn’t look like a {label} — it looks like {example}}}{stop, select, none {} other {.}}" },
        { ...values, example: setting.placeholder },
      )
    : intl.formatMessage(
        /* i18n: Error under a plugin's setting whose value isn't in the form the plugin expects. {label} is the
           setting's name from the plugin, like "API key". {article} picks English "a" or "an": your branches may be
           the same. {stop} is none when the name already ends in "…", else period. */
        { id: "iiwax7nd", defaultMessage: "{article, select, an {That doesn’t look like an {label}} other {That doesn’t look like a {label}}}{stop, select, none {} other {.}}" },
        values,
      );
}

/** Plugins whose `apiKey` setting is supplied by managed AI mode rather than a user-pasted key. */
export const MANAGED_KEY_PLUGINS: ReadonlySet<string> = new Set(["@galley/plugin-openrouter", "@galley/plugin-gemini"]);

/** Settings the plugin needs that aren't there yet — why an enabled plugin may still do nothing. */
export function missingSettings(plugin: Pick<PluginInfo, "settings"> & Partial<Pick<PluginInfo, "name">>, managed = false): PluginSettingInfo[] {
  return plugin.settings.filter((setting) => setting.required && !setting.configured && !(managed && plugin.name !== undefined && MANAGED_KEY_PLUGINS.has(plugin.name) && setting.key === "apiKey"));
}

/** Sort for the list: what needs attention first, then the built-ins, then by name. */
export function sortPlugins(plugins: readonly PluginInfo[]): PluginInfo[] {
  const rank = (plugin: PluginInfo) => (plugin.problems.length ? 0 : plugin.source === "builtin" ? 1 : plugin.source === "user" ? 2 : 3);
  return [...plugins].sort((a, b) => rank(a) - rank(b) || a.displayName.localeCompare(b.displayName));
}

/** The command that installs a plugin for this computer, quoted where the shell needs it. */
export function addCommand(slug: string, name = "<name>"): string {
  const safe = /^[@\w./:<>-]+$/.test(name) ? name : `'${name.replace(/'/g, "'\\''")}'`;
  // i18n-ignore: a shell command
  return `${slug} plugin add ${safe}`;
}
