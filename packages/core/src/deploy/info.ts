/**
 * What each built-in host tells the person setting it up — the access-key
 * steps from the host's current docs, what the key allows, preview rules,
 * limits — and the project-name rules. Data and pure functions only, with
 * type-only imports besides messages/said (no catalogs), so the web app's
 * fixture backend can load this file on its own (see packages/web/mock/deploy.ts).
 */
// Through the package name: the web's dev server loads this file with Node's own loader, which follows only the package's exports.
import { say, type Said } from "@galley/core/messages/said";
import type { DeployCredentialInfo, DeployTargetInfo } from "../types";

/**
 * A built-in host as written here: its words are messages, said in one
 * language by `hostInfoIn` where the answer is made (the server: the
 * request's language; the web's mock: English). Ids, URLs and limits are
 * data, the same in every language.
 */
export interface HostInfo extends Omit<DeployTargetInfo, "secrets" | "blurb" | "keySteps" | "keyStepsByHand" | "keyGrants" | "narrowKey" | "accountHelp" | "previewNote"> {
  blurb: Said;
  keySteps: Said[];
  keyStepsByHand?: Said[];
  keyGrants: Said;
  narrowKey?: { text: Said; url: string };
  accountHelp: Said;
  previewNote: Said;
}

/** A built-in host's access key, its label and help said as `HostInfo`'s words are. */
export interface HostCredential extends Omit<DeployCredentialInfo, "label" | "help"> {
  label: Said;
  help: Said;
}

/** `info` with its words said by `put`. */
export function hostInfoIn(info: HostInfo, put: (said: Said) => string): Omit<DeployTargetInfo, "secrets"> {
  const { blurb, keySteps, keyStepsByHand, keyGrants, narrowKey, accountHelp, previewNote, ...data } = info;

  return {
    ...data,
    blurb: put(blurb),
    keySteps: keySteps.map(put),
    ...(keyStepsByHand ? { keyStepsByHand: keyStepsByHand.map(put) } : {}),
    keyGrants: put(keyGrants),
    ...(narrowKey ? { narrowKey: { text: put(narrowKey.text), url: narrowKey.url } } : {}),
    accountHelp: put(accountHelp),
    previewNote: put(previewNote),
  };
}

/** `credentials` with their label and help said by `put`. */
export function credentialsIn(credentials: readonly HostCredential[], put: (said: Said) => string): DeployCredentialInfo[] {
  return credentials.map(({ label, help, ...data }) => ({ ...data, label: put(label), help: put(help) }));
}

export const VALID_PROJECT = /^[a-z0-9](?:[a-z0-9-]{0,52}[a-z0-9])?$/;
export const MAX_PROJECT_LENGTH = 54;

export function projectNameProblem(name: string): Said | null {
  // i18n: The project is the site's place on its host (a Worker on Cloudflare, a project on Vercel).
  if (!name) return say({ id: "eik0krxe", defaultMessage: "Give the project a name." });
  if (name.length > MAX_PROJECT_LENGTH) return say({ id: "dipl8f8w", defaultMessage: "Keep the name to {max} characters or fewer." }, { max: MAX_PROJECT_LENGTH });
  // i18n: “my-site” is an example name; keep it as written.
  if (!VALID_PROJECT.test(name)) return say({ id: "mxf5gl3x", defaultMessage: "Use lowercase letters, digits and dashes, starting and ending with a letter or digit — like “my-site”." });
  return null;
}

/** "Lowfield Studio" → "lowfield-studio": a name both hosts accept, from the site's own name. */
export function defaultProjectName(siteName: string): string {
  const slug = siteName
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_PROJECT_LENGTH)
    .replace(/-+$/g, "");

  return slug || "my-site";
}

/**
 * Cloudflare's documented API token template URL
 * (developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template/):
 * the dashboard's "Create Token" form opens pre-filled. User-token form:
 * `permissionGroupKeys` (URL-encoded JSON of { key, type }), `accountId` (`*`
 * = all accounts, narrowed by the person in the form), `zoneId` (required;
 * `all` grants nothing without a zone permission), `name`.
 */
export const CLOUDFLARE_TOKEN_PERMISSIONS = [
  { key: "workers_scripts", type: "edit" },
  { key: "account_settings", type: "read" },
] as const;

export const CLOUDFLARE_TOKEN_TEMPLATE_URL =
  "https://dash.cloudflare.com/profile/api-tokens" +
  `?permissionGroupKeys=${encodeURIComponent(JSON.stringify(CLOUDFLARE_TOKEN_PERMISSIONS))}` +
  "&accountId=%2A&zoneId=all" +
  `&name=${encodeURIComponent("Website publishing")}`;

// i18n: A step on the setup screen for putting a site online with Cloudflare or Vercel. “Website publishing” is an example name for the key; translate it.
const NAME_IT = say({ id: "drzuu1g6", defaultMessage: "Name it after this site, for example “Website publishing”." });
// i18n: A step on the setup screen for Cloudflare's access key. “Continue to summary” and “Create Token” are Cloudflare's own button names: keep them as Cloudflare shows them.
const CONTINUE_THEN_CREATE = say({ id: "i0p2qem2", defaultMessage: "Select “Continue to summary”, then “Create Token”." });
// i18n: The last step on the setup screen for Cloudflare's access key (the paste box is below it).
const COPY_CLOUDFLARE_KEY = say({ id: "pm0x9foo", defaultMessage: "Copy the key Cloudflare shows — it’s shown only once — and paste it below." });

export const CLOUDFLARE_CREDENTIALS: HostCredential[] = [
  {
    secret: "cloudflare",
    // i18n: The label of the box for Cloudflare's access key, on the setup screen for putting a site online.
    label: say({ id: "pvyifcsl", defaultMessage: "Cloudflare access key" }),
    // i18n: Under the box for Cloudflare's access key. “API token” is Cloudflare's own name for it.
    help: say({ id: "g8s98l5m", defaultMessage: "Cloudflare calls it an API token. It lets this app upload the site to your Cloudflare account. It's kept on this computer only." }),
    docsUrl: "https://developers.cloudflare.com/fundamentals/api/get-started/create-token/",
  },
];

export const CLOUDFLARE_INFO: HostInfo = {
  id: "cloudflare",
  name: "Cloudflare",
  // i18n: One line under Cloudflare's name where a person picks where to put the site online.
  blurb: say({ id: "plcf61tc", defaultMessage: "Free for most small sites, fast everywhere, and its access key can be limited to just this job." }),
  recommended: true,
  credentials: [],
  keySteps: [
    // i18n: Step 1 of making Cloudflare's access key on the setup screen (the page's link is below the steps). “Create Token” is Cloudflare's own name: keep it as Cloudflare shows it.
    say({ id: "g0lt94qg", defaultMessage: "Open Cloudflare’s page below. It opens “Create Token” already filled in with the two permissions this app needs." }),
    // i18n: Step 2 of making Cloudflare's access key on the setup screen. “Account Resources” is Cloudflare's own name: keep it as Cloudflare shows it.
    say({ id: "e3wqfrvr", defaultMessage: "Under “Account Resources”, choose the account the site should live in (it starts as all of your accounts)." }),
    CONTINUE_THEN_CREATE,
    COPY_CLOUDFLARE_KEY,
  ],
  keyStepsByHand: [
    // i18n: Step 1 of making Cloudflare's access key by hand, on the setup screen. API Tokens, My Profile › API Tokens and “Create Token” are Cloudflare's own names: keep them as Cloudflare shows them.
    say({ id: "t588fnwe", defaultMessage: "Open Cloudflare’s API Tokens page (My Profile › API Tokens) and select “Create Token”." }),
    // i18n: Step 2 of making Cloudflare's access key by hand. “Create Custom Token” and “Get started” are Cloudflare's own names: keep them as Cloudflare shows them.
    say({ id: "v26w31bc", defaultMessage: "Next to “Create Custom Token”, select “Get started”." }),
    NAME_IT,
    // i18n: Step 4 of making Cloudflare's access key by hand. “Permissions” and Account › Workers Scripts › Edit are Cloudflare's own names: keep them as Cloudflare shows them.
    say({ id: "zpdzwdde", defaultMessage: "Under “Permissions”, choose Account › Workers Scripts › Edit." }),
    // i18n: Step 5 of making Cloudflare's access key by hand. “Add more” and Account › Account Settings › Read are Cloudflare's own names: keep them as Cloudflare shows them.
    say({ id: "ouh5shsp", defaultMessage: "Select “Add more” and choose Account › Account Settings › Read, so the account can be picked from a list. (You can skip this and type the account ID instead.)" }),
    // i18n: Step 6 of making Cloudflare's access key by hand. “Account Resources” and Include are Cloudflare's own names: keep them as Cloudflare shows them.
    say({ id: "pwggi2jl", defaultMessage: "Under “Account Resources”, choose Include and the account the site should live in." }),
    CONTINUE_THEN_CREATE,
    COPY_CLOUDFLARE_KEY,
  ],
  keyUrl: CLOUDFLARE_TOKEN_TEMPLATE_URL,
  keyUrlByHand: "https://dash.cloudflare.com/profile/api-tokens",
  // i18n: On the setup screen for Cloudflare: what its access key lets this app do. Workers are Cloudflare's name for the sites it serves.
  keyGrants: say({ id: "nyv847rf", defaultMessage: "It lets this app create and update Workers — the sites Cloudflare serves — in the accounts the key covers (the one you choose on Cloudflare, or all of them), and read their names. It can't change your domains, DNS, email, billing, or anything else." }),
  narrowKey: {
    // i18n: Shown after connecting Cloudflare with a key that reaches more than one account: how to limit it. “Account Resources” and Include are Cloudflare's own names.
    text: say({ id: "rxq9495d", defaultMessage: "On Cloudflare's API Tokens page, edit this key and under “Account Resources” choose Include and just the account the site lives in. The key keeps working." }),
    url: "https://dash.cloudflare.com/profile/api-tokens",
  },
  accountNoun: "account",
  // i18n: On the setup screen for Cloudflare, when the account can't be picked from a list. Workers & Pages is Cloudflare's own name; keep dash.cloudflare.com/ as written.
  accountHelp: say({ id: "p8jsjida", defaultMessage: "The account ID is on the Workers & Pages overview in the Cloudflare dashboard, and in the dashboard's address right after dash.cloudflare.com/." }),
  // i18n: On the setup screen for Cloudflare: who can open a preview link and how long it works.
  previewNote: say({ id: "kbbb2vbs", defaultMessage: "Anyone with a preview link can open it. It keeps working until Cloudflare's version retention removes that version, and turning off preview addresses in the Worker's settings stops them all." }),
  limits: { maxFiles: 100_000, maxFileBytes: 25 * 1024 * 1024, maxTotalBytes: null },
  pricingUrl: "https://developers.cloudflare.com/workers/platform/pricing/",
  domainsUrl: "https://developers.cloudflare.com/workers/configuration/routing/custom-domains/",
};

export const VERCEL_CREDENTIALS: HostCredential[] = [
  {
    secret: "vercel",
    // i18n: The label of the box for Vercel's access key, on the setup screen for putting a site online.
    label: say({ id: "l39y9zlp", defaultMessage: "Vercel access key" }),
    // i18n: Under the box for Vercel's access key. “access token” is Vercel's own name for it.
    help: say({ id: "yxkar9og", defaultMessage: "Vercel calls it an access token. It lets this app upload the site to your Vercel team. It's kept on this computer only." }),
    docsUrl: "https://vercel.com/kb/guide/how-do-i-use-a-vercel-api-access-token",
  },
];

export const VERCEL_INFO: HostInfo = {
  id: "vercel",
  name: "Vercel",
  // i18n: One line under Vercel's name where a person picks where to put the site online.
  blurb: say({ id: "w6rilfmv", defaultMessage: "A good fit if your team already uses Vercel. Preview links are private to your team unless you open them up." }),
  recommended: false,
  credentials: [],
  keySteps: [
    // i18n: Step 1 of making Vercel's access key on the setup screen (the page's link is below the steps). Account Tokens is Vercel's own name: keep it as Vercel shows it.
    say({ id: "gsh5iz54", defaultMessage: "Open Vercel’s Account Tokens page below." }),
    NAME_IT,
    // i18n: Step 3 of making Vercel's access key. “Scope” is Vercel's own name: keep it as Vercel shows it.
    say({ id: "vzfms2ac", defaultMessage: "Under “Scope”, choose the team the site should live in. Don't limit it to one project: this app needs to create the site's project." }),
    // i18n: Step 4 of making Vercel's access key. “Create” is Vercel's own button name: keep it as Vercel shows it.
    say({ id: "ppg7ylzy", defaultMessage: "Choose when it expires, then select “Create”." }),
    // i18n: The last step of making Vercel's access key (the paste box is below it).
    say({ id: "lhoytrni", defaultMessage: "Copy the key Vercel shows — it's shown only once — and paste it below." }),
  ],
  keyUrl: "https://vercel.com/account/tokens",
  // i18n: On the setup screen for Vercel: what its access key lets this app do.
  keyGrants: say({ id: "bl5ylujd", defaultMessage: "Vercel keys can't be limited to particular actions: this one can do anything in the team you chose, so choose that team carefully and delete the key on Vercel if you stop using this app. This app only uses it to create the site's project, upload its files and read its deployments." }),
  accountNoun: "team",
  // i18n: On the setup screen for Vercel, when the team can't be picked from a list. Settings and General are Vercel's own page names.
  accountHelp: say({ id: "k5iek4kq", defaultMessage: "The team ID is in the team's Settings on Vercel, under General." }),
  // i18n: On the setup screen for Vercel: who can open a preview link and how long it is kept. Deployment Protection is Vercel's own name for the setting.
  previewNote: say({ id: "i44g2yn4", defaultMessage: "Vercel asks anyone who opens a preview link to sign in with access to your team, unless Deployment Protection is turned off in the project's settings. Previews are kept for as long as the project's deployment retention setting says." }),
  limits: { maxFiles: 15_000, maxFileBytes: null, maxTotalBytes: 1024 * 1024 * 1024 },
  pricingUrl: "https://vercel.com/pricing",
  domainsUrl: "https://vercel.com/docs/domains/working-with-domains/add-a-domain",
};
