/**
 * What "Keep pictures in Cloudflare Images" tells the person — the steps with
 * Cloudflare's own names, the fields, what the token allows — and the
 * settings checks. Data and pure functions with type-only imports, so the web
 * app's fixture backend loads it on its own. From Cloudflare's docs as read on
 * 24 November 2026 (docs/media-storage.md lists the pages).
 */
// Through the package name: the web's dev server loads this file with Node's own loader, which follows only the package's exports.
import { PRODUCT } from "@galley/core/brand";
import { say, type Said } from "@galley/core/messages/said";
import type { MediaImagesConfig } from "../types";
import type { BuiltInStore, SettingsProblem } from "./info";

/** https:// only (http:// for this computer); the same rule as info.ts, kept here so this file needs nothing of info.ts at run time (the web app's mock loads it in Node). */
function deliveryProblem(value: string, hosted = false): Said | null {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    return say({ id: "q9kiqoop", defaultMessage: "The domain to deliver from should be a full address starting with https://." });
  }
  if (url.protocol === "http:" && (hosted || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))) return say({ id: "epampntb", defaultMessage: "The domain to deliver from has to start with https://, so visitors' browsers load it." });
  if (url.protocol !== "https:" && url.protocol !== "http:") return say({ id: "y7o465yb", defaultMessage: "The domain to deliver from has to start with https://." });
  if (url.username || url.password || url.search || url.hash) return say({ id: "gmi6o2gz", defaultMessage: "The domain to deliver from can't carry a name, a password, or a ? or # part." });
  return null;
}

export const IMAGES_INFO: BuiltInStore = {
  id: "cloudflare-images",
  name: "Cloudflare Images",
  // i18n: One line under Cloudflare Images's name where a person picks where to keep the site's media.
  blurb: say({ id: "drazbtmy", defaultMessage: "Pictures only, resized and sent as WebP or AVIF by Cloudflare. Other files go to the bucket or the repository." }),
  // i18n: Why Cloudflare Images is recommended, where a person picks where to keep the site's media.
  why: say({ id: "kmvakoid", defaultMessage: "Cloudflare turns each picture into the size and format each visitor's browser does best with, so pages load faster without anyone making smaller copies." }),
  recommended: false,
  steps: [
    {
      // i18n: The heading of step 1 of setting up Cloudflare Images for media storage: what to do on Cloudflare's side.
      title: say({ id: "j8goy0h4", defaultMessage: "Turn on Images storage" }),
      text: [
        // i18n: Sentence 1 of step 1 of setting up Cloudflare Images for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "xs7i21yc", defaultMessage: "In the Cloudflare dashboard, open Images › Hosted Images. Keeping pictures there needs the Images Paid plan: if Cloudflare offers it, take it (it charges per picture stored and per picture delivered)." }),
      ],
      url: "https://dash.cloudflare.com/?to=/:account/images/hosted",
      // i18n: A link under step 1 of setting up Cloudflare Images for media storage, to the page on Cloudflare's side where it is done.
      linkLabel: say({ id: "fxgrbnzt", defaultMessage: "Open Hosted Images" }),
    },
    {
      // i18n: The heading of step 2 of setting up Cloudflare Images for media storage: what to do on Cloudflare's side.
      title: say({ id: "mm0qc8ib", defaultMessage: "Copy the account hash and the account ID" }),
      text: [
        // i18n: Sentence 1 of step 2 of setting up Cloudflare Images for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "dbwjo9j3", defaultMessage: "On the Hosted Images page, under “Developer Resources”, copy the account hash: it is the part after imagedelivery.net/ in the example address." }),
        // i18n: Sentence 2 of step 2 of setting up Cloudflare Images for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "rzebelzq", defaultMessage: "The account ID is 32 letters and digits, in the dashboard's address right after dash.cloudflare.com/ and on the account's home page." }),
      ],
    },
    {
      // i18n: The heading of step 3 of setting up Cloudflare Images for media storage: what to do on Cloudflare's side.
      title: say({ id: "f3oaeiau", defaultMessage: "Make a token for Images only" }),
      text: [
        // i18n: Sentence 1 of step 3 of setting up Cloudflare Images for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "xo4ak3cw", defaultMessage: "Open My Profile › API Tokens and select “Create Token”, then “Get started” next to “Create Custom Token”." }),
        // i18n: Sentence 2 of step 3 of setting up Cloudflare Images for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "t74zomxu", defaultMessage: "Under “Permissions”, choose Account › Cloudflare Images › Edit. Under “Account Resources”, choose Include and this account." }),
        // i18n: Sentence 3 of step 3 of setting up Cloudflare Images for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "bx02r2si", defaultMessage: "Select “Continue to summary”, then “Create Token”, and copy the token now: it is shown only once." }),
        // i18n: Sentence 4 of step 3 of setting up Cloudflare Images for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "aof755k1", defaultMessage: "If the site already has a Cloudflare key for putting it online, you can add Account › Cloudflare Images › Edit to that token instead, and choose to use it below." }),
      ],
      url: "https://dash.cloudflare.com/profile/api-tokens",
      // i18n: A link under step 3 of setting up Cloudflare Images for media storage, to the page on Cloudflare's side where it is done.
      linkLabel: say({ id: "zdu5434d", defaultMessage: "Open API Tokens" }),
    },
  ],
  fields: [
    {
      id: "account",
      // i18n: The label of a box in the media storage setup for Cloudflare Images: the Cloudflare account's ID.
      label: say({ id: "a9hwmezn", defaultMessage: "Account ID" }),
      // i18n: The hint under the box for the Cloudflare account's ID, in the media storage setup for Cloudflare Images. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
      help: say({ id: "yqtl3e9e", defaultMessage: "32 letters and digits, in the dashboard's address after dash.cloudflare.com/." }),
      placeholder: "4f0c…",
      required: true,
    },
    {
      id: "accountHash",
      // i18n: The label of a box in the media storage setup for Cloudflare Images: Cloudflare Images' account hash.
      label: say({ id: "ejnl97qj", defaultMessage: "Account hash" }),
      // i18n: The hint under the box for Cloudflare Images' account hash, in the media storage setup for Cloudflare Images. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
      help: say({ id: "ah7bubt6", defaultMessage: "Hosted Images › Developer Resources: the part after imagedelivery.net/." }),
      placeholder: "ZWd9g1K7eljCn_KDTu_MWA",
      required: true,
    },
    {
      id: "variant",
      // i18n: The label of a box in the media storage setup for Cloudflare Images: the Cloudflare Images variant (size) pages ask for.
      label: say({ id: "bfuu0cim", defaultMessage: "Variant" }),
      // i18n: The hint under the box for the Cloudflare Images variant (size) pages ask for, in the media storage setup for Cloudflare Images. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
      help: say({ id: "iimm0ltk", defaultMessage: "The size pages ask for. “public” exists on every account; one you made on the Delivery tab works too." }),
      placeholder: "public",
      required: false,
    },
    {
      id: "deliveryUrl",
      // i18n: The label of a box in the media storage setup for Cloudflare Images.
      label: say({ id: "sqizb3bz", defaultMessage: "Deliver from your domain" }),
      // i18n: In the media storage setup for Cloudflare Images.
      help: say({ id: "xqr9kxdf", defaultMessage: "A domain proxied by Cloudflare in the same account (https://www.example.com): pictures are served from its /cdn-cgi/imagedelivery/ path. Empty: imagedelivery.net." }),
      placeholder: "https://www.example.com",
      required: false,
    },
    {
      id: "token",
      // i18n: The label of a box in the media storage setup for Cloudflare Images: the Cloudflare API token for Images.
      label: say({ id: "eoxblmtb", defaultMessage: "API token" }),
      // i18n: The hint under the box for the Cloudflare API token for Images, in the media storage setup for Cloudflare Images. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
      help: say({ id: "pbqiax06", defaultMessage: "With Account › Cloudflare Images › Edit." }),
      required: true,
      secret: true,
    },
  ],
  // i18n: In the media storage setup for Cloudflare Images: what the key it asks for lets this app do. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them. {product} is the editor's name (Galley).
  keyGrants: say({ id: "qfzu8kkh", defaultMessage: "Cloudflare Images › Edit lets the token upload, list, read and delete pictures in Images for the account you include — nothing else: not your domains, DNS, Workers or R2. {product} only deletes pictures no page uses." }, { product: PRODUCT.name }),
  // i18n: In the media storage setup for Cloudflare Images, beside the public address: what that address is for, and that anyone with a file's address can open it.
  publicNote: say({ id: "dkxhfyvj", defaultMessage: "Each picture is public at its delivery address as soon as it is uploaded. Pages store the address with the variant, so the site needs no build step to show it." }),
  pricingUrl: "https://developers.cloudflare.com/images/pricing/",
  docsUrl: "https://developers.cloudflare.com/images/",
};

const ACCOUNT = /^[0-9a-f]{32}$/;
const HASH = /^[A-Za-z0-9_-]{8,64}$/;
const VARIANT = /^[A-Za-z0-9_-]{1,99}$/;

export function normalizeImagesConfig(config: MediaImagesConfig): MediaImagesConfig {
  const out: MediaImagesConfig = { connector: "cloudflare-images", account: config.account.trim().toLowerCase(), accountHash: config.accountHash.trim(), ...(config.scope ? { scope: config.scope } : {}) };
  const variant = config.variant?.trim();
  const delivery = config.deliveryUrl?.trim().replace(/\/+$/, "");

  if (variant && variant !== "public") out.variant = variant;
  if (delivery && delivery !== "https://imagedelivery.net") out.deliveryUrl = delivery;
  return out;
}

export function imagesSettingsProblems(config: MediaImagesConfig, options: { hosted?: boolean } = {}): SettingsProblem[] {
  const problems: SettingsProblem[] = [];

  if (!ACCOUNT.test(config.account ?? "")) problems.push({ field: "account", message: say({ id: "bdgcc8lf", defaultMessage: "The account ID is 32 letters and digits, in the dashboard's address after dash.cloudflare.com/." }) });
  if (!HASH.test(config.accountHash ?? "")) problems.push({ field: "accountHash", message: say({ id: "j3li2vn4", defaultMessage: "The account hash is one word from Hosted Images › Developer Resources: the part after imagedelivery.net/." }) });
  if (config.variant && !VARIANT.test(config.variant)) problems.push({ field: "variant", message: say({ id: "wysuwa5f", defaultMessage: "A variant's name is letters, digits, dashes and underscores, like “public”." }) });
  if (config.deliveryUrl) {
    const problem = deliveryProblem(config.deliveryUrl, Boolean(options.hosted));

    if (problem) problems.push({ field: "deliveryUrl", message: problem });
    else if (new URL(config.deliveryUrl).pathname.replace(/\/+$/, "") !== "") problems.push({ field: "deliveryUrl", message: /* i18n: {product} is the editor's name (Galley). */ say({ id: "in6quk3n", defaultMessage: "Give just the domain (https://www.example.com): {product} adds /cdn-cgi/imagedelivery/." }, { product: PRODUCT.name }) });
  }
  return problems;
}
