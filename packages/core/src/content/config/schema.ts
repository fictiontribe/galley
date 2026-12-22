/**
 * galley.config.json: the zod schema that validates it, the JSON Schema
 * editors use for autocompletion, and readable error messages.
 */
import { z } from "zod";

import { CONFIG_SCHEMA_URL, PRODUCT } from "../../brand";
import { formatList } from "../../lists";
import { currentLanguage, speak } from "../../messages/language";
import { quoted } from "../../messages/quoted";
import { message, say, type Descriptor, type Said, type Values } from "../../messages/said";
import type { GalleyConfig } from "../../types";

/**
 * What a check found wrong with one setting: said when a config is checked, in the language of whoever's work that
 * is (never when the schema is built), and shown after the setting's name and a colon.
 */
function problem(descriptor: Descriptor, values?: Values): { error: () => string } {
  return { error: () => speak(say(descriptor, values)) };
}

// i18n: What is wrong with a field's data source setting, shown after the setting's name and a colon. “shopify-products” is an example id: keep it as written.
const DATA_SOURCE_ID = message({ id: "lykc7s2c", defaultMessage: "must be a data source id, like “shopify-products”." });
// i18n: What is wrong with a template's id setting, shown after the setting's name and a colon. “landing-page” is an example id: keep it as written.
const TEMPLATE_ID = message({ id: "a2v4ludv", defaultMessage: "must be letters, digits and dashes, like “landing-page”." });
// i18n: What is wrong with a web address setting, shown after the setting's name and a colon.
const HTTPS_ONLY = message({ id: "sgtf3lt2", defaultMessage: "must start with https://." });
// i18n: What is wrong with the media storage connector setting, shown after the setting's name and a colon. The quoted ids are kept as written.
const CONNECTOR_ID = message({ id: "dwsorx18", defaultMessage: "must be a connector id, like “r2”, “s3” or “s3-compatible”." });
// i18n: What is wrong with the media storage bucket setting, shown after the setting's name and a colon.
const BUCKET_NAME = message({ id: "kjyxzmtd", defaultMessage: "must be a bucket name: 3 to 63 lowercase letters, digits, dots and dashes." });
// i18n: What is wrong with the Cloudflare Images account setting, shown after the setting's name and a colon.
const CLOUDFLARE_ACCOUNT = message({ id: "ibj1ps67", defaultMessage: "must be the 32-character Cloudflare account ID." });
// i18n: What is wrong with the Cloudflare Images scope setting (the mark the editor puts on a site's pictures), shown after the setting's name and a colon. {product} is the editor's name.
const IMAGES_SCOPE = message({ id: "grg58q16", defaultMessage: "must be the mark {product} made: lowercase letters, digits and dashes." });
// i18n: What is wrong with the Cloudflare Images variant setting, shown after the setting's name and a colon. “public” is an example name: keep it as written.
const VARIANT_NAME = message({ id: "dmgwuti8", defaultMessage: "must be a variant's name, like “public”." });
// i18n: What is wrong with a site address (domain) setting, shown after the setting's name and a colon. “www.example.com” is an example: keep it as written.
const HOST_NAME = message({ id: "m63mapei", defaultMessage: "must be a host name like “www.example.com”." });
// i18n: What is wrong with the setting that names where the site is put online, shown after the setting's name and a colon. The quoted ids are kept as written.
const DEPLOY_TARGET = message({ id: "qp6l9ghh", defaultMessage: "must be a host id, like “cloudflare” or “vercel”." });
// i18n: What is wrong with the hosting project name setting, shown after the setting's name and a colon. “my-site” is an example: keep it as written.
const PROJECT_NAME = message({ id: "oj8kjrxm", defaultMessage: "must be lowercase letters, digits and dashes (up to 54), like “my-site”." });
// i18n: What is wrong with the hosted editor's address setting, shown after the setting's name and a colon. The quoted address is an example: keep it as written.
const EDITOR_ADDRESS = message({ id: "c2xeb4gc", defaultMessage: "must be the editor's https:// address, with nothing after the name, like “https://cms.example.com”." });
// i18n: What is wrong with the setting that names where the hosted editor runs, shown after the setting's name and a colon. The quoted ids are kept as written.
const EDITOR_HOST = message({ id: "td8cb23p", defaultMessage: "must be a host id, like “fly”, “cloudflare” or “own-server”." });
// i18n: What is wrong with the setting that names the Redirects list's file, shown after the setting's name and a colon. The quoted path is an example: keep it as written.
const REDIRECTS_FILE = message({ id: "iah4qz61", defaultMessage: "must be a JSON file inside the site, like “src/data/redirects.json”." });
// i18n: What is wrong with a domain setting for Cloudflare redirects, shown after the setting's name and a colon. “www.example.com” is an example: keep it as written.
const DOMAIN_NAME = message({ id: "znralur8", defaultMessage: "must be a domain name, like “www.example.com”." });
// i18n: What is wrong with a site language's code setting, shown after the setting's name and a colon. The quoted codes are examples: keep them as written.
const LANGUAGE_CODE = message({ id: "iciltbpx", defaultMessage: "must be a BCP-47 language code, like “en”, “es” or “fr-CA”." });
// i18n: What is wrong with a site language's address prefix setting, shown after the setting's name and a colon. The quoted prefixes are examples: keep them as written.
const LANGUAGE_PREFIX = message({ id: "iw5gm3ae", defaultMessage: "must be lowercase letters, digits and dashes, like “es” or “pt-br”." });
// i18n: What is wrong with the site's default language setting, shown after the setting's name and a colon. “en” is an example code: keep it as written.
const DEFAULT_LANGUAGE_CODE = message({ id: "nl6ro4od", defaultMessage: "must be a BCP-47 language code, like “en”." });
// i18n: What is wrong with the framework setting (which adapter reads the site), shown after the setting's name and a colon. The quoted ids are examples: keep them as written.
const FRAMEWORK_ID = message({ id: "cx055y5y", defaultMessage: "must be an adapter id: lowercase letters, digits and dashes, like “astro” or “eleventy”." });
// i18n: What is wrong with the brand folder setting, shown after the setting's name and a colon. The quoted path is an example: keep it as written.
const BRAND_FOLDER = message({ id: "m69ghls5", defaultMessage: "must be a folder inside the site, like “galley/brand”." });
// i18n: What is wrong with the brand stylesheet setting, shown after the setting's name and a colon. The quoted path is an example: keep it as written.
const TOKENS_FILE = message({ id: "ited2lrf", defaultMessage: "must be a stylesheet inside the site, like “src/styles/tokens.css”." });

const FIELD_TYPES = ["string", "text", "markdown", "number", "boolean", "date", "datetime", "image", "url", "color", "select", "tags", "list", "object", "blocks", "reference", "json"] as const;
const FORMATS = ["markdown", "mdx", "json", "yaml", "toml"] as const;
/** The built-in adapter ids — offered for autocompletion; any lowercase adapter id is accepted. */
export const KNOWN_FRAMEWORKS = ["astro", "eleventy", "hugo", "jekyll", "next", "nuxt", "sveltekit", "docusaurus", "generic"] as const;
const ADAPTER_ID = /^[a-z][a-z0-9-]*$/;
const FRAMEWORK_DESCRIPTION = "The adapter that describes this site, by id. Leave it out to let detection choose.";
const PLUGINS_DESCRIPTION =
  'Plugins to load from this site: package names installed in its node_modules, or paths to files inside it, such as "./tools/plugin.mjs". This runs the site\'s own code inside the app, so only what is listed is loaded.';
const ADAPTERS_DESCRIPTION =
  'Adapters to load from this site, before the built-in ones: package names installed in its node_modules, or paths to files inside it, such as "./tools/my-adapter.mjs".';

const jsonValue: z.ZodType<unknown> = z.lazy(() => z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(jsonValue), z.record(z.string(), jsonValue)]));

/** One field's settings. A list's item (`of`) is a field too, but has no key of its own in the file, so there it may be left out. */
const fieldSettings = (key: z.ZodType<unknown>): z.ZodType<unknown> =>
  z
    .object({
      key,
      label: z.string().optional(),
      type: z.enum(FIELD_TYPES).optional(),
      required: z.boolean().optional(),
      description: z.string().optional().describe("Help text shown under the field and given to the assistant."),
      options: z.array(z.string()).optional(),
      discriminator: z.string().optional(),
      collection: z.string().optional(),
      default: jsonValue.optional(),
      examples: z.array(jsonValue).optional(),
      hidden: z.boolean().optional(),
      dataSource: z
        .string()
        .regex(/^[a-z][a-z0-9-]*$/, problem(DATA_SOURCE_ID))
        .optional()
        .describe("Pick the value from a plugin's data source (a product, a collection). The file keeps a plain string."),
      get of() {
        return listItemConfig.optional();
      },
      get fields() {
        return z.array(fieldConfig).optional();
      },
      get blocks() {
        return z
          .array(
            z
              .object({
                type: z.string().min(1),
                label: z.string().optional(),
                description: z.string().optional(),
                count: z.number().optional(),
                example: z.record(z.string(), jsonValue).optional(),
                thumbnail: z.string().min(1).optional().describe("A picture of this section, repo-relative, shown in the section palette."),
                fields: z.array(fieldConfig).optional(),
              })
              .strict()
          )
          .optional();
      },
    })
    .strict();

const fieldConfig = fieldSettings(z.string().min(1).describe("The field's key in the file."));
const listItemConfig = fieldSettings(z.string().min(1).optional().describe('A name for one item. Left out, it is "item".'));

const collectionConfig = z
  .object({
    id: z.string().min(1).describe("Matches a detected collection to adjust it, or adds a new one."),
    label: z.string().optional(),
    singular: z.string().optional(),
    description: z.string().optional(),
    kind: z.enum(["entries", "data"]).optional(),
    path: z.string().optional().describe("Folder (entries) or file (data), relative to the repository root."),
    pattern: z.string().optional(),
    format: z.enum(FORMATS).optional(),
    body: z.boolean().optional(),
    url: z.string().nullable().optional().describe('Public URL pattern with {slug}, e.g. "/blog/{slug}/". null = no page of its own.'),
    titleField: z.string().optional(),
    dateField: z.string().optional(),
    imageField: z.string().optional(),
    draftField: z.string().optional(),
    create: z.boolean().optional(),
    hidden: z.boolean().optional(),
    group: z.string().trim().min(1).max(80).optional().describe("Sidebar group name, or the id or label of another collection to nest this collection under in the sidebar."),
    plain: z.boolean().optional().describe("The site shows this collection's Markdown as written and runs no code in it, so its Markdown (never .mdx) may be changed below build-mode level on any framework. If the site does run code in this content, anyone who can edit it can run code."),
    fields: z.array(fieldConfig).optional(),
  })
  .strict();

const templateConfig = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/i, problem(TEMPLATE_ID)),
    label: z.string().min(1),
    description: z.string().optional(),
    collection: z.string().min(1).describe("The collection a new entry made from it goes in."),
    file: z.string().min(1).describe("The template file, repo-relative, in the same format as that collection's entries."),
    thumbnail: z.string().min(1).optional().describe("A picture of the finished page, repo-relative."),
  })
  .strict();

const mediaRoot = z.object({ dir: z.string().min(1), publicPath: z.string().min(1) }).strict();

/** An https:// address (http:// only for this computer, which the engine allows only when not hosted). */
const webAddress = z.string().url().refine((value) => /^https:\/\//i.test(value) || /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(value), problem(HTTPS_ONLY));

/** Ids only: the access key and its secret are kept in the site's key store, never in this file. */
const mediaStorage = z
  .object({
    connector: z.string().regex(ADAPTER_ID, problem(CONNECTOR_ID)).describe("Which kind of bucket: “r2” (Cloudflare R2), “s3” (Amazon S3), or “s3-compatible” (another S3-compatible store)."),
    bucket: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, problem(BUCKET_NAME)).describe("The bucket's name."),
    account: z.string().max(64).optional().describe("Cloudflare R2: the account ID the bucket is in."),
    region: z.string().max(40).optional().describe("Amazon S3: the bucket's Region code (“eu-west-1”). S3-compatible: the store's region name."),
    endpoint: webAddress.optional().describe("The store's S3 address. S3-compatible stores, and R2 buckets in a jurisdiction. https:// only."),
    pathStyle: z.boolean().optional().describe("The bucket name in the path (address/bucket/key) rather than the host name. Default: true except for Amazon S3."),
    prefix: z.string().max(200).optional().describe("The folder inside the bucket this site's files are kept under (“lowfield/”). Absent: the bucket's top."),
    publicUrl: webAddress.describe("Where visitors load the files from (“https://media.example.com”). Pages store full addresses under it."),
  })
  .strict()
  .describe("New media goes to this bucket instead of the repository. Set by Media › Storage (or `galley media connect`).");

/** Ids only: the API token is kept in the site's key store, never in this file. */
const mediaImages = z
  .object({
    connector: z.literal("cloudflare-images").describe("Cloudflare Images."),
    account: z.string().regex(/^[0-9a-f]{32}$/, problem(CLOUDFLARE_ACCOUNT)).describe("The Cloudflare account ID."),
    accountHash: z.string().min(8).max(64).describe("The Images account hash, from Hosted Images › Developer Resources."),
    scope: z.string().regex(/^[a-z0-9-]{8,64}$/, problem(IMAGES_SCOPE, { product: PRODUCT.name })).optional().describe("This site's mark on its pictures in the account (Cloudflare's creator field); made by Galley when connecting. Only pictures with it are listed, shown, moved or deleted."),
    variant: z.string().regex(/^[A-Za-z0-9_-]{1,99}$/, problem(VARIANT_NAME)).optional().describe("The variant pages ask for. Default: public."),
    deliveryUrl: webAddress.optional().describe("Deliver from a domain of the same Cloudflare account (its /cdn-cgi/imagedelivery/ path). Default: https://imagedelivery.net."),
  })
  .strict()
  .describe("Pictures go to Cloudflare Images instead; files it doesn't take go to `media.storage`, else the repository.");

/** Project names both built-in hosts accept, short enough for a preview address label (`<8 chars>-<name>`). */
const DEPLOY_PROJECT = /^[a-z0-9](?:[a-z0-9-]{0,52}[a-z0-9])?$/;

const deployDomainConfig = z
  .object({
    hostname: z.string().regex(/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, problem(HOST_NAME)),
    attached: z.boolean(),
    pending: z.boolean().optional(),
  })
  .strict();

const deployConfig = z
  .object({
    target: z.string().regex(ADAPTER_ID, problem(DEPLOY_TARGET)),
    account: z.string().min(1).max(100),
    project: z.string().regex(DEPLOY_PROJECT, problem(PROJECT_NAME)),
    productionUrl: z.string().url().optional(),
    defaultUrl: z.string().url().optional(),
    domain: deployDomainConfig.optional(),
    domains: z.array(deployDomainConfig).max(20).optional(),
    autoDeploy: z.boolean().optional(),
    previewOnShare: z.boolean().optional(),
  })
  .strict();

/**
 * Where the site's editor is hosted ("Host the editor online"): its address
 * and the host's id. Written by the app once the hosted editor has the site;
 * no secrets, safe to publish with the site.
 */
const editorConfig = z
  .object({
    url: z
      .string()
      .url()
      .regex(/^https:\/\/[^/?#]+\/?$/, problem(EDITOR_ADDRESS))
      .describe("The editor's address, like https://cms.example.com."),
    host: z.string().regex(ADAPTER_ID, problem(EDITOR_HOST)).optional().describe("Where it is hosted: fly, cloudflare, own-server, or a plugin's host."),
  })
  .strict();

const redirectsConfig = z
  .object({
    file: z
      .string()
      .regex(/^(?!\/)(?!.*\.\.)[^\\]+\.json$/, problem(REDIRECTS_FILE))
      .optional()
      .describe("The redirects list, relative to the repository root. Default: beside the site's data files."),
    host: z.enum(["cloudflare", "netlify", "vercel", "other"]).optional().describe("Where the site is served from, when `deploy` doesn't say. Decides which redirect file is generated."),
    cloudflare: z
      .object({
        account: z.string().min(1).max(100).optional(),
        hostnames: z.array(z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, problem(DOMAIN_NAME))).max(20).optional(),
      })
      .strict()
      .optional()
      .describe("Setting the redirects on Cloudflare itself (Bulk Redirects): the account and the site's own domains. Ids only."),
  })
  .strict();

const LOCALE_CODE = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/;
const LOCALE_PREFIX = /^[a-z0-9][a-z0-9-]{0,31}$/;

const i18nLocaleConfig = z
  .object({
    code: z.string().regex(LOCALE_CODE, problem(LANGUAGE_CODE)).describe("BCP-47 language code (for example “en”, “es”, “pt-BR”)."),
    label: z.string().min(1).max(60).describe("Human-readable label shown in selectors and the editor."),
    prefix: z.string().regex(LOCALE_PREFIX, problem(LANGUAGE_PREFIX)).optional().describe("Optional URL path prefix. Defaults to the lowercase language code."),
    direction: z.enum(["ltr", "rtl"]).optional().describe("Text direction: “ltr” (default) or “rtl”."),
  })
  .strict();

const i18nConfig = z
  .object({
    defaultLocale: z.string().regex(LOCALE_CODE, problem(DEFAULT_LANGUAGE_CODE)).describe("The default language code; must match one entry in `locales`."),
    locales: z.array(i18nLocaleConfig).min(1).max(50).describe("Languages configured for the site."),
    strategy: z.enum(["folder", "suffix"]).optional().describe("How translated files sit beside default ones: “folder” (`es/about.md`, default) or “suffix” (`about.es.md`)."),
    prefixDefaultLocale: z.boolean().optional().describe("Whether default-locale URLs carry their locale prefix (`/en/pricing/` vs `/pricing/`). Default: false."),
    localizeSlugs: z.boolean().optional().describe("Whether translated pages may use localized URL slugs (`/pricing/` ↔ `/es/precios/`). Default: true."),
  })
  .strict()
  .superRefine((i18n, ctx) => {
    const seen = new Set<string>();

    i18n.locales.forEach((locale, index) => {
      const lower = locale.code.toLowerCase();

      if (seen.has(lower)) {
        ctx.addIssue({
          code: "custom",
          path: ["locales", index, "code"],
          // i18n: A problem with the site's languages in the site settings file, shown after the setting's name and a colon. {code} is a language code, such as fr-CA.
          message: speak(say({ id: "d4ehb5r4", defaultMessage: "“{code}” is listed more than once." }, { code: locale.code })),
        });
      }
      seen.add(lower);
    });
    if (!seen.has(i18n.defaultLocale.toLowerCase())) {
      ctx.addIssue({
        code: "custom",
        path: ["defaultLocale"],
        // i18n: A problem with the site's default language in the site settings file, shown after the setting's name and a colon. {code} is a language code, such as en.
        message: speak(say({ id: "pq40d7wg", defaultMessage: "“{code}” must match one of the configured locales." }, { code: i18n.defaultLocale })),
      });
    }
  });

export const galleyConfigSchema = z
  .object({
    $schema: z.string().optional(),
    name: z.string().optional(),
    framework: z
      .string()
      .regex(ADAPTER_ID, problem(FRAMEWORK_ID))
      .optional()
      .describe(FRAMEWORK_DESCRIPTION),
    adapters: z.array(z.string().min(1)).optional().describe(ADAPTERS_DESCRIPTION),
    plugins: z.array(z.string().min(1)).optional().describe(PLUGINS_DESCRIPTION),
    dev: z
      .object({
        command: z.string().optional(),
        port: z.number().int().positive().optional(),
        trustPort: z
          .boolean()
          .optional()
          .describe(
            "Take whatever answers on the dev server's port for the dev server, without checking which program on the computer has it. For a dev command that runs its server where Galley can't see it as its own, such as a container. Only an owner can set it (it switches a safety check off)."
          ),
      })
      .strict()
      .optional(),
    build: z.object({ command: z.string().optional(), outDir: z.string().optional(), sources: z.array(z.string()).optional() }).strict().optional(),
    urls: z.object({ production: z.string().url().optional(), staging: z.string().url().optional() }).strict().optional(),
    media: z.object({ dir: z.string().optional(), publicPath: z.string().optional(), roots: z.array(mediaRoot).optional(), storage: mediaStorage.optional(), images: mediaImages.optional() }).strict().optional(),
    publish: z
      .object({ branch: z.string().optional(), mode: z.enum(["commit", "pull-request"]).optional(), remote: z.string().nullable().optional(), push: z.boolean().optional() })
      .strict()
      .optional(),
    ai: z.object({ instructions: z.array(z.string()).optional(), allowBuild: z.boolean().optional() }).strict().optional(),
    writable: z.object({ content: z.array(z.string()).optional(), build: z.array(z.string()).optional() }).strict().optional(),
    collections: z.array(collectionConfig).optional(),
    templates: z.array(templateConfig).optional().describe("Ready-made entries to start a new one from (a landing page, a pricing page)."),
    deploy: deployConfig.optional().describe("Where the site is put online. Ids only: the host's access key is kept in the app's secrets, never in this file."),
    redirects: redirectsConfig.optional().describe("Where the redirects list lives and which host applies it. See the redirects guide."),
    i18n: i18nConfig.optional().describe("Languages, URL routing and translation settings for multilingual sites. See the languages guide."),
    editor: editorConfig.optional().describe("Where this site's editor is hosted online, when it has one. An address and the host's id: no secrets, safe to publish."),
    siteBrand: z
      .object({
        dir: z.string().regex(/^(?!\/)(?!.*\.\.)[A-Za-z0-9._/-]+$/, problem(BRAND_FOLDER)).optional(),
        largeFileMB: z.number().min(0).max(1000).optional(),
        tokensFile: z.string().regex(/^(?!\/)(?!.*\.\.)[^\\]+\.(css|scss|less|pcss)$/, problem(TOKENS_FILE)).optional(),
      })
      .strict()
      .optional()
      .describe("The site's own brand (look and voice): where its files live, the size above which added material stays out of the repository, and the stylesheet that holds its design values. See the brand guide."),
  })
  .strict()
  .superRefine((config, ctx) => {
    const seen = new Set<string>();

    (config.templates ?? []).forEach((template, index) => {
      if (seen.has(template.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["templates", index, "id"],
          // i18n: A problem with a template in the site settings file, shown after the setting's name and a colon. {id} is the template's id, such as landing-page.
          message: speak(say({ id: "qzzzdqg4", defaultMessage: "“{id}” is used by another template too." }, { id: template.id })),
        });
      }
      seen.add(template.id);
    });
  });

/** Where a problem is: the setting's path, such as `collections[1].format`, or the whole file when it has none. */
function where(path: PropertyKey[]): string | Said {
  // i18n: Stands for the whole site settings file where a setting's name would go, as in “The config: should be an object.”.
  if (path.length === 0) return say({ id: "b9x8rnpf", defaultMessage: "The config" });
  return path.reduce<string>((out, segment) => (typeof segment === "number" ? `${out}[${segment}]` : out ? `${out}.${String(segment)}` : String(segment)), "");
}

/** Turns zod issues into sentences: `collections[1].format: must be one of markdown, mdx, …`. */
export function describeIssues(error: z.ZodError): Said[] {
  return error.issues.map((issue) => {
    const setting = where(issue.path);

    switch (issue.code) {
      case "unrecognized_keys":
        // The list is joined now, in the language of the work in progress, the one validateConfig says these in.
        /* i18n: A problem in the site settings file. {setting} is where it is, such as collections[0], or “The config” for the whole file.
           {key} is the one name it doesn't know (=1); {keys} the names it doesn't know (other), already a list, each in quotation marks.
           {product} is the editor's name. */
        return say(
          { id: "b0kdg9oa", defaultMessage: "{setting}: {count, plural, =1 {{key} is not a setting {product} knows.} other {{keys} are not settings {product} knows.}}" },
          { setting, count: issue.keys.length, key: quoted(issue.keys[0]!), keys: formatList(currentLanguage(), issue.keys.map((key) => speak(quoted(key))), { style: "narrow" }), product: PRODUCT.name }
        );
      case "invalid_value":
        // i18n: A problem in the site settings file. {setting} is the setting's name, such as collections[1].format. {values} lists the values it takes, as written in the file.
        return say({ id: "gesbrmf9", defaultMessage: "{setting}: must be one of {values}." }, { setting, values: issue.values.map((value) => JSON.stringify(value)).join(", ") });
      case "invalid_type":
        // zod does not echo the input back, but its message says when nothing was given.
        // i18n: A problem in the site settings file. {setting} is the setting's name, such as templates[0].file.
        if (/received undefined/.test(issue.message)) return say({ id: "gp40hfej", defaultMessage: "{setting}: is required." }, { setting });
        // i18n: A problem in the site settings file. {setting} is the setting's name, such as dev.port, or “The config” for the whole file. {expected} is the kind of value the setting takes; one the branches don't name is a name the settings check gives it (such as date), kept as written.
        return say(
          { id: "xok21sh9", defaultMessage: "{setting}: should be {expected, select, array {a list} object {an object} number {a number} string {a string} boolean {a boolean} record {a record} other {a {expected}}}." },
          { setting, expected: issue.expected }
        );
      case "invalid_format":
        // i18n: A problem in the site settings file. {setting} is the setting's name, such as urls.production. {format} is the kind of text the setting takes; one other than a web address is a name the settings check gives it (such as email), kept as written.
        if (issue.format !== "regex") return say({ id: "xt112q0d", defaultMessage: "{setting}: should be a valid {format, select, url {web address (https://…)} other {{format}}}." }, { setting, format: issue.format });
        return settingProblem(setting, issue.message);
      case "too_small":
        // i18n: A problem in the site settings file. {setting} is the setting's name, such as collections[0].id.
        return say({ id: "uux2h08g", defaultMessage: "{setting}: must not be empty." }, { setting });
      default:
        return settingProblem(setting, issue.message);
    }
  });
}

/** A check's own problem after the setting's name: a phrase said when the config was checked, or the check's own English. */
function settingProblem(setting: string | Said, problem: string): Said {
  // i18n: A problem in the site settings file. {setting} is the setting's name, such as templates[0].id. {problem} says what is wrong with it, a phrase such as “must be a host id” or a sentence.
  return say({ id: "so0dhh9w", defaultMessage: "{setting}: {problem}" }, { setting, problem });
}

export function validateConfig(value: unknown): { ok: true; config: GalleyConfig } | { ok: false; errors: string[] } {
  const result = galleyConfigSchema.safeParse(value);

  if (result.success) return { ok: true, config: result.data as GalleyConfig };
  // Said here, in the language of whoever's work this is: the callers put them in a sentence of that language.
  return { ok: false, errors: describeIssues(result.error).map(speak) };
}

export { CONFIG_SCHEMA_URL };

export function configJsonSchema(): object {
  const schema = z.toJSONSchema(galleyConfigSchema, { unrepresentable: "any" }) as Record<string, unknown>;
  const properties = schema.properties as Record<string, unknown> | undefined;

  // Editors autocomplete an enum, so list the built-in ids while still accepting any adapter's.
  if (properties) {
    properties.framework = { description: FRAMEWORK_DESCRIPTION, anyOf: [{ enum: [...KNOWN_FRAMEWORKS] }, { type: "string", pattern: ADAPTER_ID.source }] };
  }
  return { ...schema, $id: CONFIG_SCHEMA_URL, title: `${PRODUCT.name} site configuration`, description: `Optional corrections and additions to what ${PRODUCT.name} detects in a site.` };
}
