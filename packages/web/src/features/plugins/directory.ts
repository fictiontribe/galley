/**
 * Curated plugin directory and AI plugin prompt builder.
 *
 * Works offline with zero third-party network calls (like themes/catalog.ts):
 * lists first-party packages, the repository's example plugin, and curated
 * AI-buildable blueprints that pre-fill the "Create with AI" studio.
 */
import { currentIntl, message, type Descriptor } from "@/lib/intl";

export type DirectoryIcon = "image" | "data" | "upload" | "scripts" | "publish" | "form" | "proof" | "chat" | "inbox" | "plugin";

export type DirectoryCategory = "all" | "ai-media" | "commerce" | "forms" | "analytics" | "publishing" | "importers" | "workflows";
export type DirectoryKind = "official" | "community" | "blueprint";
/** Where an entry that isn't installed from npm lives: in the app itself, or in Galley's repository only. */
export type DirectoryOrigin = "built-in" | "repository";

/**
 * The npm packages Fiction Tribe publishes that the directory may offer to install. "Install" fills in
 * `galley plugin add <name>`, and that command installs whatever npm has under the name and runs it with the
 * server's rights: a name that isn't ours on npm could be registered by anyone. So a package is offered only from
 * this list, and adding one is a reviewed change (test/plugins/directory.test.ts holds the list). Empty today:
 * nothing Fiction Tribe makes is published to npm as a plugin.
 */
export const INSTALLABLE_PACKAGES: readonly string[] = [];

export interface DirectoryPlugin {
  id: string;
  /** The plugin's name, as written in every language. */
  name: string;
  tagline: Descriptor;
  description: Descriptor;
  category: Exclude<DirectoryCategory, "all">;
  kind: DirectoryKind;
  /** Who made it, by name. A blueprint has none: AI writes it, and the directory says so. */
  author?: string;
  icon: DirectoryIcon;
  capabilities: Descriptor[];
  /** The plugin's name: what it is registered as when it is installed or built in. Installable only from INSTALLABLE_PACKAGES. */
  packageName?: string;
  /** Where it lives when it isn't installed from npm: "built-in" ships with the app; "repository" is source to read. */
  origin?: DirectoryOrigin;
  /** Source or documentation URL. */
  sourceUrl?: string;
  /** Pre-filled idea for the "Create with AI" studio. */
  aiIdea?: Descriptor;
}

/** Search and filters show only on a list longer than this: a shorter one is read at a glance. */
export const FILTER_ABOVE = 12;

export const DIRECTORY_CATEGORIES: Array<{ id: DirectoryCategory; label: Descriptor }> = [
  {
    id: "all",
    // i18n: Category filter in the Plugins screen's Directory: every plugin. Keep it short.
    label: message({ id: "zdu6a4bi", defaultMessage: "All" }),
  },
  {
    id: "ai-media",
    // i18n: Category filter in the Plugins screen's Directory: plugins that generate images and video. Keep it short.
    label: message({ id: "en8yes6t", defaultMessage: "AI & Media" }),
  },
  {
    id: "commerce",
    // i18n: Category filter in the Plugins screen's Directory: plugins for shops. Keep it short.
    label: message({ id: "hb7i3595", defaultMessage: "Commerce" }),
  },
  {
    id: "forms",
    // i18n: Category filter in the Plugins screen's Directory: plugins for forms and customer databases (CRM). Keep it short.
    label: message({ id: "re0rmgn4", defaultMessage: "Forms & CRM" }),
  },
  {
    id: "analytics",
    // i18n: Category filter in the Plugins screen's Directory: plugins that measure visits. Keep it short.
    label: message({ id: "xoebpx5x", defaultMessage: "Analytics" }),
  },
  {
    id: "publishing",
    // i18n: Category filter in the Plugins screen's Directory: plugins that act when the site is published. Keep it short.
    label: message({ id: "vnbb0m4m", defaultMessage: "Publishing" }),
  },
  {
    id: "importers",
    // i18n: Category filter in the Plugins screen's Directory: plugins that bring a site in from another CMS. Keep it short.
    label: message({ id: "tl3eo6tl", defaultMessage: "Importers" }),
  },
  {
    id: "workflows",
    // i18n: Category filter in the Plugins screen's Directory: plugins for editors' everyday work. Keep it short.
    label: message({ id: "pidsn3ap", defaultMessage: "Workflows" }),
  },
];

export const PLUGIN_DOCS_URL = "https://galleycms.com/docs/plugins/";
export const COMMUNITY_SUBMIT_URL = "https://github.com/fictiontribe/galley/discussions/new?category=ideas&title=Plugin+submission%3A+";

/** What a directory entry adds, as the chips on its card say it. */
const CAPABILITY = {
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds (makes images from a description). Keep it short.
  imageGenerator: message({ id: "dxlrzlze", defaultMessage: "Image generator" }),
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds (makes video clips from a description). Keep it short.
  videoGenerator: message({ id: "ucibo3rh", defaultMessage: "Video generator" }),
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds (offer values to pick in fields, like products). Keep it short.
  dataSources: message({ id: "blg71mbj", defaultMessage: "Data sources" }),
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds (offers values to pick in fields, like products). Keep it short.
  dataSource: message({ id: "thienubi", defaultMessage: "Data source" }),
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds (actions the assistant can take in chat). Keep it short.
  aiTools: message({ id: "fp8p19ls", defaultMessage: "AI tools" }),
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds (an action the assistant can take in chat). Keep it short.
  aiTool: message({ id: "sq62x6n5", defaultMessage: "AI tool" }),
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds (a check that runs before each publish and can stop it). Keep it short.
  publishCheck: message({ id: "zdfbctho", defaultMessage: "Publish check" }),
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds (brings a site in from another CMS). Keep it short.
  importer: message({ id: "dun3zq09", defaultMessage: "Importer" }),
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds: third-party code added to the site's pages (Glossary: Scripts). Keep it short.
  script: message({ id: "ov3jyhfu", defaultMessage: "Script" }),
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds (a kind of script offered in the Scripts screen's picker). Keep it short.
  scriptIntegration: message({ id: "tkp901jw", defaultMessage: "Script integration" }),
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds (a step that runs when the site is published). Keep it short.
  publishHook: message({ id: "ah93eqd7", defaultMessage: "Publish hook" }),
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds (an AI service the assistant can run on). Keep it short.
  assistantService: message({ id: "e9y05ns0", defaultMessage: "Assistant service" }),
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds (a setting for a key or token, kept secret). Keep it short.
  secretSetting: message({ id: "r8tzalcx", defaultMessage: "Secret setting" }),
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds: where a form's submissions go (Glossary: Destination). Keep it short.
  formDestination: message({ id: "jrm7pb65", defaultMessage: "Form destination" }),
  // i18n: Chip on a plugin's card in the Plugins screen's Directory: what it adds (the plugin needs no other packages). Keep it short.
  zeroDependencies: message({ id: "f9f38z67", defaultMessage: "Zero dependencies" }),
};

// i18n-ignore: the name of the project that makes the official plugins
const GALLEY = "Galley";

export const DIRECTORY_PLUGINS: readonly DirectoryPlugin[] = [
  {
    id: "openrouter",
    name: "OpenRouter",
    // i18n: One-line summary of the OpenRouter plugin, on its card in the Plugins screen's Directory.
    tagline: message({ id: "ewmbobb9", defaultMessage: "Multi-model image and video generation on one key." }),
    // i18n: What the OpenRouter plugin does, on its card in the Plugins screen's Directory. FLUX, Gemini, GPT Image, Recraft, Veo and Kling are model names.
    description: message({ id: "o1co7qkn", defaultMessage: "Generate images with FLUX, Gemini, GPT Image, or Recraft and video clips with Veo or Kling through a single OpenRouter API key." }),
    category: "ai-media",
    kind: "official",
    author: GALLEY,
    icon: "image",
    capabilities: [CAPABILITY.imageGenerator, CAPABILITY.videoGenerator],
    packageName: "@galley/plugin-openrouter",
    origin: "built-in",
    sourceUrl: "https://github.com/fictiontribe/galley/tree/main/packages/plugins/openrouter",
  },
  {
    id: "gemini",
    name: "Gemini",
    // i18n: One-line summary of the Gemini plugin, on its card in the Plugins screen's Directory. Gemini is the name of Google's AI models.
    tagline: message({ id: "tso8wshr", defaultMessage: "Run the assistant on Google’s Gemini models." }),
    // i18n: What the Gemini plugin does, on its card in the Plugins screen's Directory. Gemini and Google AI are product names; Settings is the app's settings screen.
    description: message({ id: "iukyf7r0", defaultMessage: "Use your Google AI API key to run the assistant on Gemini instead of Anthropic. It is the same key that makes images, and you choose the service in Settings." }),
    category: "ai-media",
    kind: "official",
    author: GALLEY,
    icon: "image",
    capabilities: [CAPABILITY.assistantService, CAPABILITY.secretSetting],
    packageName: "@galley/plugin-gemini",
    origin: "built-in",
    sourceUrl: "https://github.com/fictiontribe/galley/tree/main/packages/plugins/gemini",
  },
  {
    id: "shopify",
    name: "Shopify",
    // i18n: One-line summary of the Shopify plugin, on its card in the Plugins screen's Directory.
    tagline: message({ id: "ub0a6hsy", defaultMessage: "Product pickers, store tools, and publish checks for shops." }),
    // i18n: What the Shopify plugin does, on its card in the Plugins screen's Directory. Shopify Storefront is a product name; a product handle is Shopify's id for a product.
    description: message({ id: "i41g1m4w", defaultMessage: "Connect a Shopify Storefront to pick products and collections in forms, give the assistant store lookup tools, and verify product handles before publish." }),
    category: "commerce",
    kind: "official",
    author: GALLEY,
    icon: "data",
    capabilities: [CAPABILITY.dataSources, CAPABILITY.aiTools, CAPABILITY.publishCheck],
    packageName: "@galley/plugin-shopify",
    origin: "built-in",
    sourceUrl: "https://github.com/fictiontribe/galley/tree/main/packages/plugins/shopify",
  },
  {
    id: "wordpress",
    name: "WordPress Importer",
    // i18n: One-line summary of the WordPress Importer plugin, on its card in the Plugins screen's Directory.
    tagline: message({ id: "ehmphqdx", defaultMessage: "Migrate posts, pages, media, and redirects in four steps." }),
    // i18n: What the WordPress Importer plugin does, on its card in the Plugins screen's Directory. Proof is the screen of changes waiting to be published. Glossary term.
    description: message({ id: "wrt0m2ck", defaultMessage: "Import a WordPress site from its live address or an XML export file straight into pending changes you can inspect in Proof." }),
    category: "importers",
    kind: "official",
    author: GALLEY,
    icon: "upload",
    capabilities: [CAPABILITY.importer],
    packageName: "@galley/import-wordpress",
    origin: "built-in",
    sourceUrl: "https://github.com/fictiontribe/galley/tree/main/packages/import-wordpress",
  },
  {
    id: "plugin-example",
    name: "Starter Example Plugin",
    // i18n: One-line summary of the Starter Example Plugin plugin, on its card in the Plugins screen's Directory.
    tagline: message({ id: "y954uh91", defaultMessage: "Fathom Analytics, publish webhook, and word-count tool." }),
    // i18n: What the Starter Example Plugin plugin does, on its card in the Plugins screen's Directory. Keep afterPublish as written: code names.
    description: message({ id: "zl3ngx0s", defaultMessage: "A complete reference plugin demonstrating script integrations, secret settings, an afterPublish webhook, and a read-only assistant tool." }),
    category: "analytics",
    kind: "community",
    author: GALLEY,
    icon: "scripts",
    capabilities: [CAPABILITY.script, CAPABILITY.publishHook, CAPABILITY.aiTool],
    packageName: "galley-plugin-example",
    origin: "repository",
    sourceUrl: "https://github.com/fictiontribe/galley/tree/main/examples/plugin-example",
  },
  {
    id: "bp-slack-publish",
    name: "Slack / Discord Publish Notifier",
    // i18n: One-line summary of the Slack / Discord Publish Notifier plugin, on its card in the Plugins screen's Directory.
    tagline: message({ id: "cw4cvqf2", defaultMessage: "Post a concise changelog summary to your team channel on publish." }),
    // i18n: What the Slack / Discord Publish Notifier plugin does, on its card in the Plugins screen's Directory. Keep afterPublish as written: code names.
    description: message({ id: "dn6td7wd", defaultMessage: "An afterPublish hook that sends the commit message, author, and changed pages to a Slack or Discord incoming webhook stored as a secret setting." }),
    category: "publishing",
    kind: "blueprint",
    icon: "publish",
    capabilities: [CAPABILITY.publishHook, CAPABILITY.secretSetting],
    // i18n: The idea Generate with AI puts in the Create a plugin with AI box, for the Slack / Discord Publish Notifier blueprint. The person reads and edits it, then AI writes the plugin from it. Keep afterPublish as written: code names.
    aiIdea: message({ id: "p9jmad91", defaultMessage: "Post a formatted summary (site name, author, commit message, and changed file count) to a Slack or Discord incoming webhook URL on afterPublish. Declare the webhook URL as a required secret setting." }),
  },
  {
    id: "bp-notion-forms",
    name: "Notion Form Destination",
    // i18n: One-line summary of the Notion Form Destination plugin, on its card in the Plugins screen's Directory.
    tagline: message({ id: "nzwm0mt7", defaultMessage: "Send form submissions straight into a Notion database." }),
    // i18n: What the Notion Form Destination plugin does, on its card in the Plugins screen's Directory.
    description: message({ id: "aysg8ewl", defaultMessage: "Adds a Notion destination to the Forms screen so every contact or lead form submission creates a new row in your chosen Notion database." }),
    category: "forms",
    kind: "blueprint",
    icon: "form",
    capabilities: [CAPABILITY.formDestination, CAPABILITY.secretSetting],
    // i18n: The idea Generate with AI puts in the Create a plugin with AI box, for the Notion Form Destination blueprint. The person reads and edits it, then AI writes the plugin from it.
    aiIdea: message({ id: "mo0md7jt", defaultMessage: "Add a Notion form destination that creates a page in a Notion database on submission. Declare a Notion integration token (secret) and default database ID setting." }),
  },
  {
    id: "bp-publish-guard",
    name: "Pre-publish Quality Guard",
    // i18n: One-line summary of the Pre-publish Quality Guard plugin, on its card in the Plugins screen's Directory.
    tagline: message({ id: "wg4z0hfq", defaultMessage: "Block publishes with missing alt text, broken links, or TODOs." }),
    // i18n: What the Pre-publish Quality Guard plugin does, on its card in the Plugins screen's Directory. Keep beforePublish as written: code names.
    description: message({ id: "q2ako3b0", defaultMessage: "A beforePublish hook that scans changed Markdown files for draft markers, missing image alt text, or localhost links and explains what to fix." }),
    category: "publishing",
    kind: "blueprint",
    icon: "proof",
    capabilities: [CAPABILITY.publishCheck, CAPABILITY.zeroDependencies],
    // i18n: The idea Generate with AI puts in the Create a plugin with AI box, for the Pre-publish Quality Guard blueprint. The person reads and edits it, then AI writes the plugin from it. Keep beforePublish as written: code names.
    aiIdea: message({ id: "s7xq37le", defaultMessage: "Add a beforePublish hook that reads changed Markdown files via the site facade and refuses publish if any image lacks alt text, contains a localhost URL, or leaves a TODO marker — naming the exact file and line." }),
  },
  {
    id: "bp-fathom-analytics",
    name: "Fathom / Plausible Analytics",
    // i18n: One-line summary of the Fathom / Plausible Analytics plugin, on its card in the Plugins screen's Directory.
    tagline: message({ id: "hivk2wfr", defaultMessage: "Cookieless privacy analytics in the Scripts picker." }),
    // i18n: What the Fathom / Plausible Analytics plugin does, on its card in the Plugins screen's Directory.
    description: message({ id: "hk02x2z9", defaultMessage: "Registers a privacy-first analytics script integration with a Site ID setting and clean script snippet that loads without a cookie banner." }),
    category: "analytics",
    kind: "blueprint",
    icon: "scripts",
    capabilities: [CAPABILITY.scriptIntegration],
    // i18n: The idea Generate with AI puts in the Create a plugin with AI box, for the Fathom / Plausible Analytics blueprint. The person reads and edits it, then AI writes the plugin from it.
    aiIdea: message({ id: "drtwp7in", defaultMessage: "Add a privacy-first analytics script integration (Fathom or Plausible) to the Scripts screen with a required site/domain setting, necessary consent level, and deferred head script snippet." }),
  },
  {
    id: "bp-airtable-source",
    name: "Airtable Field Data Source",
    // i18n: One-line summary of the Airtable Field Data Source plugin, on its card in the Plugins screen's Directory.
    tagline: message({ id: "cjt7umq7", defaultMessage: "Pick live records from an Airtable base inside content forms." }),
    // i18n: What the Airtable Field Data Source plugin does, on its card in the Plugins screen's Directory.
    description: message({ id: "szaddb2i", defaultMessage: "Contributes a searchable data source for form fields so editors can reference products, locations, or events stored in Airtable without copy-pasting IDs." }),
    category: "workflows",
    kind: "blueprint",
    icon: "data",
    capabilities: [CAPABILITY.dataSource, CAPABILITY.secretSetting],
    // i18n: The idea Generate with AI puts in the Create a plugin with AI box, for the Airtable Field Data Source blueprint. The person reads and edits it, then AI writes the plugin from it. Keep dataSource as written: code names.
    aiIdea: message({ id: "py9v8stl", defaultMessage: "Add a searchable dataSource backed by an Airtable table (personal access token as a secret setting, base ID and table name as text settings) so editors can pick records from a field picker." }),
  },
  {
    id: "bp-linear-tool",
    name: "Linear Editorial Task Tool",
    // i18n: One-line summary of the Linear Editorial Task Tool plugin, on its card in the Plugins screen's Directory.
    tagline: message({ id: "w98ayxak", defaultMessage: "Let the assistant file content or design follow-ups in Linear." }),
    // i18n: What the Linear Editorial Task Tool plugin does, on its card in the Plugins screen's Directory.
    description: message({ id: "glh8aijl", defaultMessage: "Adds a controlled assistant tool (gated by an explicit toggle) that creates a Linear issue linked to the current page when requested in chat." }),
    category: "workflows",
    kind: "blueprint",
    icon: "chat",
    capabilities: [CAPABILITY.aiTool, CAPABILITY.secretSetting],
    // i18n: The idea Generate with AI puts in the Create a plugin with AI box, for the Linear Editorial Task Tool blueprint. The person reads and edits it, then AI writes the plugin from it. Keep create_linear_issue as written: code names.
    aiIdea: message({ id: "abna611q", defaultMessage: "Add an assistant tool create_linear_issue that creates a Linear issue with title, description, and team ID using a Linear API key stored as a secret setting, gated behind a toggle setting." }),
  },
  {
    id: "bp-stripe-catalog",
    name: "Stripe Product Picker",
    // i18n: One-line summary of the Stripe Product Picker plugin, on its card in the Plugins screen's Directory.
    tagline: message({ id: "i3m7gxyk", defaultMessage: "Reference Stripe products and prices directly on landing pages." }),
    // i18n: What the Stripe Product Picker plugin does, on its card in the Plugins screen's Directory.
    description: message({ id: "en5qfn0c", defaultMessage: "Contributes a Stripe product data source and a read-only assistant lookup tool so pricing tables stay in sync with your live Stripe catalog." }),
    category: "commerce",
    kind: "blueprint",
    icon: "data",
    capabilities: [CAPABILITY.dataSource, CAPABILITY.aiTool],
    // i18n: The idea Generate with AI puts in the Create a plugin with AI box, for the Stripe Product Picker blueprint. The person reads and edits it, then AI writes the plugin from it. Keep dataSource and lookup_stripe_product as written: code names.
    aiIdea: message({ id: "f12ac56b", defaultMessage: "Add a Stripe product dataSource and a read-only lookup_stripe_product assistant tool using a restricted Stripe read-only API key (secret setting) to search active products and their prices." }),
  },
  {
    id: "bp-newsletter-hook",
    name: "Newsletter Broadcast Hook",
    // i18n: One-line summary of the Newsletter Broadcast Hook plugin, on its card in the Plugins screen's Directory.
    tagline: message({ id: "z2aa4usk", defaultMessage: "Draft a newsletter issue automatically when a new post publishes." }),
    // i18n: What the Newsletter Broadcast Hook plugin does, on its card in the Plugins screen's Directory. Keep afterPublish as written: code names.
    description: message({ id: "gtuj06vx", defaultMessage: "An afterPublish hook that detects newly published blog posts and creates a draft email in Buttondown or Kit using the post title, standfirst, and URL." }),
    category: "publishing",
    kind: "blueprint",
    icon: "inbox",
    capabilities: [CAPABILITY.publishHook, CAPABILITY.secretSetting],
    // i18n: The idea Generate with AI puts in the Create a plugin with AI box, for the Newsletter Broadcast Hook blueprint. The person reads and edits it, then AI writes the plugin from it. Keep afterPublish as written: code names.
    aiIdea: message({ id: "gjvngpai", defaultMessage: "Add an afterPublish hook that checks for newly added Markdown posts in the blog collection and creates a draft broadcast in Buttondown via its API using a secret API key setting." }),
  },
];

/** The package an entry may be installed as — only one on the INSTALLABLE_PACKAGES list — or null. */
export function installablePackage(entry: DirectoryPlugin): string | null {
  return entry.kind !== "blueprint" && entry.packageName !== undefined && INSTALLABLE_PACKAGES.includes(entry.packageName) ? entry.packageName : null;
}

export const AI_STARTER_IDEAS: Array<{ label: Descriptor; idea: Descriptor }> = [
  {
    // i18n: Chip in the Create a plugin with AI dialog that fills in an idea for an assistant tool (an action the assistant can take in chat). Keep it short.
    label: message({ id: "rpa0d9qv", defaultMessage: "Assistant tool" }),
    // i18n: The idea the Assistant tool chip puts in the Create a plugin with AI box. The person reads and edits it, then AI writes the plugin from it.
    idea: message({ id: "cazvdkg9", defaultMessage: "Add a read-only assistant tool that audits all blog posts for missing descriptions, duplicate titles, and word count, returning a concise report." }),
  },
  {
    // i18n: Chip in the Create a plugin with AI dialog that fills in an idea for a form destination (where a form's submissions go). Keep it short.
    label: message({ id: "zm8yv1i0", defaultMessage: "Form destination" }),
    // i18n: The idea the Form destination chip puts in the Create a plugin with AI box. The person reads and edits it, then AI writes the plugin from it. JSON is a format name.
    idea: message({ id: "d1el3rd0", defaultMessage: "Add a form destination that forwards submissions to a custom webhook URL (stored as a secret setting) with a clean JSON payload." }),
  },
  {
    // i18n: Chip in the Create a plugin with AI dialog that fills in an idea for a check that runs before each publish. Keep it short.
    label: message({ id: "kv5uhk2k", defaultMessage: "Publish check" }),
    // i18n: The idea the Publish check chip puts in the Create a plugin with AI box. The person reads and edits it, then AI writes the plugin from it. Keep beforePublish as written: a code name.
    idea: message({ id: "dtfputsd", defaultMessage: "Add a beforePublish hook that checks changed pages for broken internal links or TODO placeholders and stops the publish with a plain message." }),
  },
  {
    // i18n: Chip in the Create a plugin with AI dialog that fills in an idea for an analytics script. Keep it short.
    label: message({ id: "px63fk5o", defaultMessage: "Analytics script" }),
    // i18n: The idea the Analytics script chip puts in the Create a plugin with AI box. The person reads and edits it, then AI writes the plugin from it. Plausible Analytics is a product name.
    idea: message({ id: "z8r3cbi6", defaultMessage: "Add a script integration for Plausible Analytics with a required domain setting and deferred script snippet in the page head." }),
  },
];

/** The code the plugin prompt names: the same in every language, since the AI that reads the prompt copies it. */
const PROMPT_CODE = {
  contract: "apiVersion: 1",
  file: "`./tools/plugin.mjs`",
  folder: "`./tools/`",
  fetch: "`fetch`",
  type: "`GalleyPlugin`",
  nameField: "`name`",
  displayNameField: "`displayName`",
  descriptionField: "`description`",
  versionField: '`version: "1.0.0"`',
  apiField: "`apiVersion: 1`",
  settingsField: "`settings`",
  secretField: "`secret: true`",
  config: "`galley.config.json`",
  pluginsEntry: '`"plugins": ["./tools/…"]`',
};

/**
 * Builds a crisp, self-contained AI prompt targeting Galley's apiVersion 1 plugin contract. The person sees it in
 * the assistant's message box or pastes it into another agent, so it is in their language; the code in it isn't.
 */
export function buildPluginPrompt(idea: string): string {
  const intl = currentIntl();
  return [
    // i18n: First line of the prompt Create a plugin with AI writes for an AI coding assistant, shown in the assistant's message box or copied. {idea} is what the person asked for, in their words.
    intl.formatMessage({ id: "x6mmh0sv", defaultMessage: "Create a Galley CMS plugin for this site: {idea}" }, { idea: idea.trim() }),
    "",
    // i18n: A line of the prompt Create a plugin with AI writes for an AI coding assistant, before its numbered steps. {contract} is code: "apiVersion: 1".
    intl.formatMessage({ id: "hyie2rsq", defaultMessage: "Follow Galley's plugin contract ({contract}):" }, PROMPT_CODE),
    /* i18n: Step 1 of the prompt Create a plugin with AI writes for an AI coding assistant. {file}, {folder} and
       {fetch} are code in backticks, like `./tools/plugin.mjs`. ES module, npm and Node are technical names. */
    intl.formatMessage({ id: "p0yj3omw", defaultMessage: "1. Write it as a single self-contained ES module at {file} (or a descriptive filename in {folder}) with zero external npm dependencies if possible (use Node built-ins and the {fetch} provided in context)." }, PROMPT_CODE),
    /* i18n: Step 2 of the prompt Create a plugin with AI writes for an AI coding assistant. Every value is code in
       backticks: {type} is `GalleyPlugin`, the others are its fields, like `name` and `apiVersion: 1`. */
    intl.formatMessage({ id: "ay4yjla8", defaultMessage: "2. Default-export a plain {type} object with {nameField}, {displayNameField}, {descriptionField}, {versionField}, and {apiField}." }, PROMPT_CODE),
    // i18n: Step 3 of the prompt Create a plugin with AI writes for an AI coding assistant. {settingsField} and {secretField} are code in backticks: `settings` and `secret: true`.
    intl.formatMessage({ id: "kmlziyzg", defaultMessage: "3. Declare any API keys, tokens, or webhook URLs in {settingsField} with {secretField} (never hardcode credentials)." }, PROMPT_CODE),
    // i18n: Step 4 of the prompt Create a plugin with AI writes for an AI coding assistant. {config} is a file name and {pluginsEntry} a line of it, in backticks.
    intl.formatMessage({ id: "wjpjw8tf", defaultMessage: "4. Register the plugin path in the site's {config} under {pluginsEntry} (preserving existing entries)." }, PROMPT_CODE),
    // i18n: Step 5, the last, of the prompt Create a plugin with AI writes for an AI coding assistant.
    intl.formatMessage({ id: "mrf6tb76", defaultMessage: "5. Keep error messages short and plain, and verify the module has valid syntax before finishing." }),
  ].join("\n");
}
