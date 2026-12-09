/**
 * What each built-in bucket connector tells the person setting it up — the
 * steps on the provider's side with the provider's own button and permission
 * names, the fields to fill in, what the key allows — plus the two policies
 * the S3 steps ask them to paste, and the settings checks. Data and pure
 * functions only, with type-only imports besides messages/said (no catalogs), so the web app's fixture backend
 * can load this file on its own.
 *
 * Read from the providers' docs on 24 November 2026 (docs/media-storage.md
 * lists the pages).
 */
// Through the package name: the web's dev server loads this file with Node's own loader, which follows only the package's exports.
import { PRODUCT } from "@galley/core/brand";
import { say, type Said } from "@galley/core/messages/said";
import type { MediaStorageConfig } from "../types";
import type { MediaStoreField, MediaStoreFieldId, MediaStoreInfo, MediaStoreStep } from "./contract";

// ─────────────────────────────────────────────────────────────── words

/** A built-in connector's field as written here: its label and help are messages. */
export interface BuiltInField extends Omit<MediaStoreField, "label" | "help"> {
  label: Said;
  help: Said;
}

/** A built-in connector's step as written here. */
export interface BuiltInStep extends Omit<MediaStoreStep, "title" | "text" | "linkLabel"> {
  title: Said;
  text: Said[];
  linkLabel?: Said;
}

/**
 * A built-in connector as written here: its words are messages, said in one
 * language by `storeInfoIn` where the answer is made (the server: the
 * request's language; the web's mock: English). A product's name stays
 * text. Ids, URLs and flags are data.
 */
export interface BuiltInStore extends Omit<MediaStoreInfo, "name" | "blurb" | "why" | "steps" | "fields" | "keyGrants" | "publicNote"> {
  name: string | Said;
  blurb: Said;
  why?: Said;
  steps: BuiltInStep[];
  fields: BuiltInField[];
  keyGrants: Said;
  publicNote: Said;
}

/** `store` with its words said by `put`. */
export function storeInfoIn(store: BuiltInStore, put: (said: Said) => string): MediaStoreInfo {
  const { name, blurb, why, steps, fields, keyGrants, publicNote, ...data } = store;

  return {
    ...data,
    name: typeof name === "string" ? name : put(name),
    blurb: put(blurb),
    ...(why ? { why: put(why) } : {}),
    steps: steps.map(({ title, text, linkLabel, ...step }) => ({ ...step, title: put(title), text: text.map(put), ...(linkLabel ? { linkLabel: put(linkLabel) } : {}) })),
    fields: fields.map(({ label, help, ...field }) => ({ ...field, label: put(label), help: put(help) })),
    keyGrants: put(keyGrants),
    publicNote: put(publicNote),
  };
}

// ─────────────────────────────────────────────────────────────── fields

const FIELD = {
  account: {
    id: "account",
    // i18n: The label of a box in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store): the Cloudflare account's ID.
    label: say({ id: "wp3bljpb", defaultMessage: "Account ID" }),
    // i18n: The hint under the box for the Cloudflare account's ID, in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store). Names in quotes are the provider's own: keep them as it shows them.
    help: say({ id: "ls87y4ed", defaultMessage: "On Cloudflare's R2 Overview page, under “Account Details”. 32 letters and digits." }),
    placeholder: "4f0c…",
    required: true,
  },
  bucketR2: {
    id: "bucket",
    // i18n: The label of a box in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store): the bucket's name.
    label: say({ id: "ghtu63n3", defaultMessage: "Bucket name" }),
    // i18n: The hint under the box for the bucket's name, in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store). Names in quotes are the provider's own: keep them as it shows them.
    help: say({ id: "lh2c13wb", defaultMessage: "The name you gave the bucket on Cloudflare." }),
    placeholder: "lowfield-media",
    required: true,
  },
  bucketS3: {
    id: "bucket",
    // i18n: The label of a box in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store): the bucket's name.
    label: say({ id: "qlxr8bxc", defaultMessage: "Bucket name" }),
    // i18n: The hint under the box for the bucket's name, in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store). Names in quotes are the provider's own: keep them as it shows them.
    help: say({ id: "leun0drd", defaultMessage: "The name you gave the bucket in the S3 console." }),
    placeholder: "lowfield-media",
    required: true,
  },
  region: {
    id: "region",
    // i18n: The label of a box in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store): the bucket's region.
    label: say({ id: "gb406gtz", defaultMessage: "Region" }),
    // i18n: The hint under the box for the bucket's region, in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store). Names in quotes are the provider's own: keep them as it shows them.
    help: say({ id: "c4mpvaui", defaultMessage: "The bucket's AWS Region code, shown next to it in the S3 console's list of buckets (“eu-west-1”, not “Europe (Ireland)”)." }),
    placeholder: "eu-west-1",
    required: true,
  },
  endpointR2: {
    id: "endpoint",
    // i18n: The label of a box in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store): the S3 address of an R2 bucket made in a jurisdiction (such as the EU).
    label: say({ id: "ramyqczl", defaultMessage: "S3 address of a jurisdiction bucket" }),
    // i18n: The hint under the box for the S3 address of an R2 bucket made in a jurisdiction (such as the EU), in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store). Names in quotes are the provider's own: keep them as it shows them.
    help: say({ id: "hlb6ee8l", defaultMessage: "Leave empty unless the bucket was made in a jurisdiction such as the EU: then copy its S3 API address from the bucket's Settings." }),
    placeholder: "https://<account>.eu.r2.cloudflarestorage.com",
    required: false,
  },
  prefix: {
    id: "prefix",
    // i18n: The label of a box in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store): the folder in the bucket this site's files go in.
    label: say({ id: "h4fi1d2u", defaultMessage: "Folder in the bucket" }),
    // i18n: The hint under the box for the folder in the bucket this site's files go in, in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store). Names in quotes are the provider's own: keep them as it shows them.
    help: say({ id: "cfhb6yi9", defaultMessage: "Keeps this site's files together when several sites share a bucket. Letters, digits and dashes; {product} adds the slash." }, { product: PRODUCT.name }),
    placeholder: "lowfield",
    required: false,
  },
  publicUrlR2: {
    id: "publicUrl",
    // i18n: The label of a box in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store): the address visitors load the files from.
    label: say({ id: "u9539mzi", defaultMessage: "Public address" }),
    // i18n: The hint under the box for the address visitors load the files from, in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store). Names in quotes are the provider's own: keep them as it shows them.
    help: say({ id: "ffing9wt", defaultMessage: "The custom domain you connected to the bucket (https://media.example.com), or its r2.dev address for trying it out." }),
    placeholder: "https://media.example.com",
    required: true,
  },
  publicUrlS3: {
    id: "publicUrl",
    // i18n: The label of a box in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store): the address visitors load the files from.
    label: say({ id: "rjevmxa3", defaultMessage: "Public address" }),
    // i18n: The hint under the box for the address visitors load the files from, in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store). Names in quotes are the provider's own: keep them as it shows them.
    help: say({ id: "qqrks3ct", defaultMessage: "Where visitors load the files from: your CloudFront or custom address, or the bucket's own (https://'<'bucket>.s3.'<'region>.amazonaws.com)." }),
    placeholder: "https://lowfield-media.s3.eu-west-1.amazonaws.com",
    required: true,
  },
  accessKeyId: {
    id: "accessKeyId",
    // i18n: The label of a box in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store): the access key's ID.
    label: say({ id: "auh92rvb", defaultMessage: "Access Key ID" }),
    // i18n: The hint under the box for the access key's ID, in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store). Names in quotes are the provider's own: keep them as it shows them.
    help: say({ id: "rtlehed1", defaultMessage: "Shown when the key is made. It isn't secret on its own." }),
    required: true,
  },
  secretAccessKey: {
    id: "secretAccessKey",
    // i18n: The label of a box in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store): the access key's secret.
    label: say({ id: "edof52o5", defaultMessage: "Secret Access Key" }),
    // i18n: The hint under the box for the access key's secret, in the media storage setup (a bucket on Cloudflare R2, Amazon S3 or another S3-compatible store). Names in quotes are the provider's own: keep them as it shows them.
    help: say({ id: "r90315zk", defaultMessage: "Shown once, when the key is made." }),
    required: true,
    secret: true,
  },
} satisfies Record<string, BuiltInField>;

// ─────────────────────────────────────────────────────────────── connectors

export const R2_INFO: BuiltInStore = {
  id: "r2",
  name: "Cloudflare R2",
  // i18n: One line under Cloudflare R2's name where a person picks where to keep the site's media.
  blurb: say({ id: "svvciy81", defaultMessage: "Files of any kind, served from your own address. No charge for visitors downloading them." }),
  // i18n: Why Cloudflare R2 is recommended, where a person picks where to keep the site's media.
  why: say({ id: "kc2ye8hh", defaultMessage: "R2 charges for what you store, not for visitors loading it, and it has a free monthly allowance — the cheapest place for a site's pictures, PDFs and video." }),
  recommended: true,
  steps: [
    {
      // i18n: The heading of step 1 of setting up Cloudflare R2 for media storage: what to do on Cloudflare's side.
      title: say({ id: "n6pku9wp", defaultMessage: "Make the bucket" }),
      text: [
        // i18n: Sentence 1 of step 1 of setting up Cloudflare R2 for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "ez200uh4", defaultMessage: "In the Cloudflare dashboard, open Storage & databases › R2 › Overview. If Cloudflare asks, finish its checkout to add R2 to the account (it has a free monthly allowance)." }),
        // i18n: Sentence 2 of step 1 of setting up Cloudflare R2 for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "ls41nb2m", defaultMessage: "Select “Create bucket”. Name it with lowercase letters, digits and dashes (3 to 63 characters, not starting or ending with a dash), then create it." }),
      ],
      url: "https://dash.cloudflare.com/?to=/:account/r2/overview",
      // i18n: A link under step 1 of setting up Cloudflare R2 for media storage, to the page on Cloudflare's side where it is done.
      linkLabel: say({ id: "hb6erj8o", defaultMessage: "Open R2 on Cloudflare" }),
    },
    {
      // i18n: The heading of step 2 of setting up Cloudflare R2 for media storage: what to do on Cloudflare's side.
      title: say({ id: "kq516qzb", defaultMessage: "Give it a public address" }),
      text: [
        // i18n: Sentence 1 of step 2 of setting up Cloudflare R2 for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "n7gz1jub", defaultMessage: "Open the bucket and select “Settings”. Under “Custom Domains”, select “Add”, type an address on a domain that is already in this Cloudflare account (media.example.com), select “Continue”, then “Connect Domain”." }),
        // i18n: Sentence 2 of step 2 of setting up Cloudflare R2 for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "u2ae9ba1", defaultMessage: "It changes from “Initializing” to “Active” within a few minutes. That address is what you paste below as the public address." }),
        // i18n: Sentence 3 of step 2 of setting up Cloudflare R2 for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "nnsisdzj", defaultMessage: "Only trying it out? Under “Public Development URL” select “Enable”, type allow and select “Allow”. That r2.dev address is rate-limited and meant for development, so move to a custom domain before the site goes live." }),
      ],
    },
    {
      // i18n: The heading of step 3 of setting up Cloudflare R2 for media storage: what to do on Cloudflare's side.
      title: say({ id: "s9rh4wkj", defaultMessage: "Make a key for this site only" }),
      text: [
        // i18n: Sentence 1 of step 3 of setting up Cloudflare R2 for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "xhj6f6q7", defaultMessage: "Back on R2's Overview page, under “Account Details”, select “Manage” next to “API Tokens”, then “Create Account API token”." }),
        // i18n: Sentence 2 of step 3 of setting up Cloudflare R2 for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "hp13wkor", defaultMessage: "Under “Permissions”, choose “Object Read & Write”, and limit it to this one bucket rather than every bucket in the account." }),
        // i18n: Sentence 3 of step 3 of setting up Cloudflare R2 for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "j30ay8wb", defaultMessage: "Select “Create Account API token”. Cloudflare shows an Access Key ID and a Secret Access Key: copy both now, the secret is shown only once." }),
        // i18n: Sentence 4 of step 3 of setting up Cloudflare R2 for media storage, done on Cloudflare's side. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them.
        say({ id: "z4ahor9z", defaultMessage: "The Account ID is on the same Overview page, under “Account Details”." }),
      ],
    },
  ],
  fields: [FIELD.account, FIELD.bucketR2, FIELD.publicUrlR2, FIELD.prefix, FIELD.endpointR2, FIELD.accessKeyId, FIELD.secretAccessKey],
  // i18n: In the media storage setup for Cloudflare R2: what the key it asks for lets this app do. Names in quotes and paths with › are Cloudflare's own: keep them as it shows them. {product} is the editor's name (Galley).
  keyGrants: say({ id: "rrpddqhf", defaultMessage: "With “Object Read & Write” on one bucket, the key can add, read, list and delete files in that bucket and nothing else: not your other buckets, domains, DNS or billing. {product} only ever writes new names and only deletes files nobody uses." }, { product: PRODUCT.name }),
  // i18n: In the media storage setup for Cloudflare R2, beside the public address: what that address is for, and that anyone with a file's address can open it.
  publicNote: say({ id: "sy289e4t", defaultMessage: "Visitors load the files from this address, so it goes into your pages as it is. Anyone with an address can open that file: keep private documents out of the bucket." }),
  pricingUrl: "https://developers.cloudflare.com/r2/pricing/",
  docsUrl: "https://developers.cloudflare.com/r2/",
};

export const S3_INFO: BuiltInStore = {
  id: "s3",
  name: "Amazon S3",
  // i18n: One line under Amazon S3's name where a person picks where to keep the site's media.
  blurb: say({ id: "xckllci8", defaultMessage: "For sites already on AWS. Files of any kind; AWS charges for storage and for what visitors download." }),
  recommended: false,
  steps: [
    {
      // i18n: The heading of step 1 of setting up Amazon S3 for media storage: what to do on AWS's side.
      title: say({ id: "aiyolklq", defaultMessage: "Make the bucket" }),
      text: [
        // i18n: Sentence 1 of step 1 of setting up Amazon S3 for media storage, done on AWS's side. Names in quotes and paths with › are AWS's own: keep them as it shows them.
        say({ id: "jslhe6p6", defaultMessage: "In the S3 console, select “Create bucket”. Pick its AWS Region and a name of lowercase letters, digits and dashes (3 to 63 characters). Avoid dots in the name: a bucket with dots can't be reached over https at its own address." }),
        // i18n: Sentence 2 of step 1 of setting up Amazon S3 for media storage, done on AWS's side. Names in quotes and paths with › are AWS's own: keep them as it shows them.
        say({ id: "sxc609fd", defaultMessage: "Leave “Object Ownership” as “Bucket owner enforced” (ACLs off), and create the bucket." }),
      ],
      url: "https://console.aws.amazon.com/s3/",
      // i18n: A link under step 1 of setting up Amazon S3 for media storage, to the page on AWS's side where it is done.
      linkLabel: say({ id: "mh415vmi", defaultMessage: "Open the S3 console" }),
    },
    {
      // i18n: The heading of step 2 of setting up Amazon S3 for media storage: what to do on AWS's side.
      title: say({ id: "rwyznlpd", defaultMessage: "Let visitors read the files" }),
      text: [
        // i18n: Sentence 1 of step 2 of setting up Amazon S3 for media storage, done on AWS's side. Names in quotes and paths with › are AWS's own: keep them as it shows them.
        say({ id: "q8t75vbi", defaultMessage: "Skip this if you put CloudFront in front of the bucket: use the CloudFront address as the public address instead." }),
        // i18n: Sentence 2 of step 2 of setting up Amazon S3 for media storage, done on AWS's side. Names in quotes and paths with › are AWS's own: keep them as it shows them.
        say({ id: "g0xdvqxf", defaultMessage: "Open the bucket, choose “Permissions”. Under “Block public access (bucket settings)”, choose “Edit”, clear “Block all public access”, and choose “Save changes”. If the account's own Block Public Access settings are on, AWS says so there, and they need the same change." }),
        // i18n: Sentence 3 of step 2 of setting up Amazon S3 for media storage, done on AWS's side. Names in quotes and paths with › are AWS's own: keep them as it shows them.
        say({ id: "hws586t3", defaultMessage: "Still under “Permissions”, under “Bucket policy”, choose “Edit”, paste the policy below and choose “Save changes”. It lets anyone read files in this site's folder, and nothing else." }),
      ],
      copy: "public-policy",
    },
    {
      // i18n: The heading of step 3 of setting up Amazon S3 for media storage: what to do on AWS's side.
      title: say({ id: "elifvpmc", defaultMessage: "Make a user for this site" }),
      text: [
        // i18n: Sentence 1 of step 3 of setting up Amazon S3 for media storage, done on AWS's side. Names in quotes and paths with › are AWS's own: keep them as it shows them.
        say({ id: "nxj8hin6", defaultMessage: "In the IAM console, choose “Users”, then “Create user”. Name it after the site (“lowfield-media”), leave console access off, choose “Next”, skip the permissions page with “Next”, then “Create user”." }),
        // i18n: Sentence 2 of step 3 of setting up Amazon S3 for media storage, done on AWS's side. Names in quotes and paths with › are AWS's own: keep them as it shows them.
        say({ id: "on0qyjgk", defaultMessage: "Open the new user. On the “Permissions” tab choose “Add permissions”, then “Create inline policy”. Choose “JSON”, replace what is there with the policy below, choose “Next”, give it a name and choose “Create policy”." }),
      ],
      url: "https://console.aws.amazon.com/iam/home#/users",
      // i18n: A link under step 3 of setting up Amazon S3 for media storage, to the page on AWS's side where it is done.
      linkLabel: say({ id: "d8ikqnw2", defaultMessage: "Open IAM users" }),
      copy: "key-policy",
    },
    {
      // i18n: The heading of step 4 of setting up Amazon S3 for media storage: what to do on AWS's side.
      title: say({ id: "nli9l0qv", defaultMessage: "Make its access key" }),
      text: [
        // i18n: Sentence 1 of step 4 of setting up Amazon S3 for media storage, done on AWS's side. Names in quotes and paths with › are AWS's own: keep them as it shows them.
        say({ id: "tys6i3i2", defaultMessage: "On the user's “Security credentials” tab, under “Access keys”, choose “Create access key”." }),
        // i18n: Sentence 2 of step 4 of setting up Amazon S3 for media storage, done on AWS's side. Names in quotes and paths with › are AWS's own: keep them as it shows them.
        say({ id: "w57uds85", defaultMessage: "AWS asks what it is for: choose “Other”, then “Next”, then “Create access key”." }),
        // i18n: Sentence 3 of step 4 of setting up Amazon S3 for media storage, done on AWS's side. Names in quotes and paths with › are AWS's own: keep them as it shows them.
        say({ id: "m3mvig0m", defaultMessage: "Choose “Show” and copy the Access key and the Secret access key now (or “Download .csv file”): the secret is shown only once." }),
      ],
    },
  ],
  fields: [FIELD.bucketS3, FIELD.region, FIELD.publicUrlS3, FIELD.prefix, FIELD.accessKeyId, FIELD.secretAccessKey],
  // i18n: In the media storage setup for Amazon S3: what the key it asks for lets this app do. Names in quotes and paths with › are AWS's own: keep them as it shows them. {product} is the editor's name (Galley).
  keyGrants: say({ id: "u6k448hd", defaultMessage: "The policy lets the key list, add, read and delete files in this site's folder of this one bucket, and nothing else in your AWS account. {product} only ever writes new names and only deletes files nobody uses." }, { product: PRODUCT.name }),
  // i18n: In the media storage setup for Amazon S3, beside the public address: what that address is for, and that anyone with a file's address can open it.
  publicNote: say({ id: "hxh43blz", defaultMessage: "Visitors load the files from this address, so it goes into your pages as it is. Anyone with an address can open that file: keep private documents out of the bucket." }),
  pricingUrl: "https://aws.amazon.com/s3/pricing/",
  docsUrl: "https://docs.aws.amazon.com/AmazonS3/latest/userguide/",
};

export const S3_COMPATIBLE_INFO: BuiltInStore = {
  id: "s3-compatible",
  // i18n: The name of the media storage choice for any store that speaks the S3 API (Backblaze B2, Wasabi, MinIO…), where a person picks where to keep the site's media.
  name: say({ id: "luocsnzj", defaultMessage: "Another S3-compatible store" }),
  // i18n: One line under an S3-compatible store's name where a person picks where to keep the site's media.
  blurb: say({ id: "bhirbovq", defaultMessage: "Backblaze B2, DigitalOcean Spaces, Wasabi, MinIO or any store that speaks the S3 API." }),
  recommended: false,
  steps: [
    {
      // i18n: The heading of step 1 of setting up an S3-compatible store for media storage: what to do on the store's side.
      title: say({ id: "f51knw8h", defaultMessage: "Make the bucket" }),
      text: [
        // i18n: Sentence 1 of step 1 of setting up an S3-compatible store for media storage, done on the store's side. Names in quotes and paths with › are the store's own: keep them as it shows them.
        say({ id: "lrf2xjs3", defaultMessage: "In the store's console, make a bucket for the site. Note its exact name, the store's S3 address (its “endpoint”, starting with https://) and its region name, as the store shows them." }),
      ],
    },
    {
      // i18n: The heading of step 2 of setting up an S3-compatible store for media storage: what to do on the store's side.
      title: say({ id: "s3d58r8e", defaultMessage: "Let visitors read the files" }),
      text: [
        // i18n: Sentence 1 of step 2 of setting up an S3-compatible store for media storage, done on the store's side. Names in quotes and paths with › are the store's own: keep them as it shows them.
        say({ id: "a17iedsh", defaultMessage: "Make the bucket (or the site's folder in it) readable by anyone, or put a CDN in front of it. The address visitors load files from is the public address below." }),
      ],
    },
    {
      // i18n: The heading of step 3 of setting up an S3-compatible store for media storage: what to do on the store's side.
      title: say({ id: "w72w27lr", defaultMessage: "Make a key for this site only" }),
      text: [
        // i18n: Sentence 1 of step 3 of setting up an S3-compatible store for media storage, done on the store's side. Names in quotes and paths with › are the store's own: keep them as it shows them.
        say({ id: "zwsbdqwy", defaultMessage: "Make an access key that can list, add, read and delete files in this one bucket, and nothing else. Copy its key ID and its secret: stores show the secret only once." }),
      ],
    },
  ],
  fields: [
    {
      id: "endpoint",
      // i18n: The label of a box in the media storage setup for an S3-compatible store: the store's S3 address.
      label: say({ id: "o3sxvbes", defaultMessage: "S3 address" }),
      // i18n: The hint under the box for the store's S3 address, in the media storage setup for an S3-compatible store. Names in quotes and paths with › are the store's own: keep them as it shows them.
      help: say({ id: "y2vkbj1x", defaultMessage: "The store's S3 API address for this bucket's region, starting with https:// (“https://s3.eu-central-003.backblazeb2.com”)." }),
      placeholder: "https://s3.eu-central-003.backblazeb2.com",
      required: true,
    },
    {
      id: "region",
      // i18n: The label of a box in the media storage setup for an S3-compatible store: the bucket's region.
      label: say({ id: "o3eol4uk", defaultMessage: "Region" }),
      // i18n: The hint under the box for the bucket's region, in the media storage setup for an S3-compatible store. Names in quotes and paths with › are the store's own: keep them as it shows them.
      help: say({ id: "no14yquc", defaultMessage: "The region name the store gives with the address (“eu-central-003”, “nyc3”). If it gives none, “us-east-1” usually works." }),
      placeholder: "us-east-1",
      required: true,
    },
    {
      id: "bucket",
      // i18n: The label of a box in the media storage setup for an S3-compatible store: the bucket's name.
      label: say({ id: "opkn65ht", defaultMessage: "Bucket name" }),
      // i18n: The hint under the box for the bucket's name, in the media storage setup for an S3-compatible store. Names in quotes and paths with › are the store's own: keep them as it shows them.
      help: say({ id: "aqldjbaq", defaultMessage: "The bucket's exact name." }),
      placeholder: "lowfield-media",
      required: true,
    },
    {
      id: "publicUrl",
      // i18n: The label of a box in the media storage setup for an S3-compatible store: the address visitors load the files from.
      label: say({ id: "di3mtog7", defaultMessage: "Public address" }),
      // i18n: The hint under the box for the address visitors load the files from, in the media storage setup for an S3-compatible store. Names in quotes and paths with › are the store's own: keep them as it shows them.
      help: say({ id: "xuiwa6s8", defaultMessage: "Where visitors load the files from: the bucket's public address, or the CDN in front of it." }),
      placeholder: "https://media.example.com",
      required: true,
    },
    FIELD.prefix,
    FIELD.accessKeyId,
    FIELD.secretAccessKey,
  ],
  // i18n: In the media storage setup for an S3-compatible store: what the key it asks for lets this app do. Names in quotes and paths with › are the store's own: keep them as it shows them. {product} is the editor's name (Galley).
  keyGrants: say({ id: "apmcdi7w", defaultMessage: "Give the key only this bucket, and only listing, adding, reading and deleting files. {product} only ever writes new names and only deletes files nobody uses." }, { product: PRODUCT.name }),
  // i18n: In the media storage setup for an S3-compatible store, beside the public address: what that address is for, and that anyone with a file's address can open it.
  publicNote: say({ id: "o2pg97we", defaultMessage: "Visitors load the files from this address, so it goes into your pages as it is. Anyone with an address can open that file: keep private documents out of the bucket." }),
};

export const BUCKET_CONNECTORS: BuiltInStore[] = [R2_INFO, S3_INFO, S3_COMPATIBLE_INFO];

export function connectorInfo(id: string): BuiltInStore | null {
  return BUCKET_CONNECTORS.find((info) => info.id === id) ?? null;
}

// ─────────────────────────────────────────────────────────────── addresses

/** "lowfield", "/lowfield/", "lowfield/" → "lowfield/"; "" → "". */
export function normalizePrefix(prefix: string | undefined): string {
  const trimmed = (prefix ?? "").trim().replace(/^\/+|\/+$/g, "");

  return trimmed ? `${trimmed}/` : "";
}

/** The S3 API address the connector talks to. */
export function endpointFor(config: MediaStorageConfig): string {
  if (config.endpoint) return config.endpoint.replace(/\/+$/, "");
  if (config.connector === "r2") return `https://${config.account ?? ""}.r2.cloudflarestorage.com`;
  if (config.connector === "s3") return `https://s3.${config.region ?? "us-east-1"}.amazonaws.com`;
  return "";
}

export function regionFor(config: MediaStorageConfig): string {
  if (config.connector === "r2") return "auto";
  return config.region || "us-east-1";
}

/** R2 and S3-compatible stores: endpoint/bucket/key unless the settings say otherwise. Amazon S3: bucket.s3.region…/key. */
export function pathStyleFor(config: MediaStorageConfig): boolean {
  if (config.pathStyle !== undefined) return config.pathStyle;
  return config.connector !== "s3";
}

/** The public address of a key: the public address, then the key with each segment encoded. */
export function publicUrlOf(publicUrl: string, key: string): string {
  return `${publicUrl.replace(/\/+$/, "")}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

// ─────────────────────────────────────────────────────────────── policies

/**
 * The S3 key's inline policy. Listing carries a prefix condition, so even
 * listing is limited to the site's folder — which is why Galley's reach check
 * is a one-item listing of that folder, not HeadBucket (HeadBucket needs
 * s3:ListBucket with no condition). With no folder, the key covers the bucket.
 */
export function keyPolicy(config: Pick<MediaStorageConfig, "bucket" | "prefix">): string {
  const prefix = normalizePrefix(config.prefix);
  const list: Record<string, unknown> = {
    Sid: "ListTheSiteFolder",
    Effect: "Allow",
    Action: "s3:ListBucket",
    Resource: `arn:aws:s3:::${config.bucket}`,
  };

  if (prefix) list.Condition = { StringLike: { "s3:prefix": [`${prefix}*`] } };
  return JSON.stringify(
    {
      Version: "2012-10-17",
      Statement: [
        list,
        {
          Sid: "ReadWriteTheSiteFolder",
          Effect: "Allow",
          Action: ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
          Resource: `arn:aws:s3:::${config.bucket}/${prefix}*`,
        },
      ],
    },
    null,
    2
  );
}

/** The bucket policy that lets anyone read the site's folder (AWS's "PublicReadGetObject", narrowed to the folder). */
export function publicPolicy(config: Pick<MediaStorageConfig, "bucket" | "prefix">): string {
  const prefix = normalizePrefix(config.prefix);

  return JSON.stringify(
    {
      Version: "2012-10-17",
      Statement: [
        {
          Sid: "PublicReadGetObject",
          Effect: "Allow",
          Principal: "*",
          Action: ["s3:GetObject"],
          Resource: [`arn:aws:s3:::${config.bucket}/${prefix}*`],
        },
      ],
    },
    null,
    2
  );
}

// ─────────────────────────────────────────────────────────────── checks

/** A setting that can't be used, and why: said where it is answered (the server speaks it; the web's mock reads its English). */
export interface SettingsProblem {
  field: MediaStoreFieldId;
  message: Said;
}

/** Which address `addressProblem` is about, as its sentences name it. */
export type AddressKind = "endpoint" | "public" | "new-public";

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** https:// only; http:// only for this computer (tests and the stand-ins). Null when fine. */
export function addressProblem(value: string, what: AddressKind, hosted = false): Said | null {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    // i18n: {what} says which address: the store's S3 address, the public address, or the new public address.
    return say({ id: "u3bv9n5k", defaultMessage: "{what, select, endpoint {The S3 address should be a full address starting with https://.} public {The public address should be a full address starting with https://.} other {The new public address should be a full address starting with https://.}}" }, { what });
  }
  // i18n: {what} says which address: the store's S3 address, the public address, or the new public address.
  if (url.protocol === "http:" && (hosted || !LOOPBACK.has(url.hostname))) return say({ id: "t5ohaogh", defaultMessage: "{what, select, endpoint {The S3 address has to start with https://, so visitors' browsers load it.} public {The public address has to start with https://, so visitors' browsers load it.} other {The new public address has to start with https://, so visitors' browsers load it.}}" }, { what });
  // i18n: {what} says which address: the store's S3 address, the public address, or the new public address.
  if (url.protocol !== "https:" && url.protocol !== "http:") return say({ id: "ctzme9um", defaultMessage: "{what, select, endpoint {The S3 address has to start with https://.} public {The public address has to start with https://.} other {The new public address has to start with https://.}}" }, { what });
  // i18n: {what} says which address: the store's S3 address, the public address, or the new public address.
  if (url.username || url.password) return say({ id: "p6ufek8m", defaultMessage: "{what, select, endpoint {The S3 address can't carry a name or password.} public {The public address can't carry a name or password.} other {The new public address can't carry a name or password.}}" }, { what });
  // i18n: {what} says which address: the store's S3 address, the public address, or the new public address.
  if (url.search || url.hash) return say({ id: "sy7ehs21", defaultMessage: "{what, select, endpoint {The S3 address can't have a ? or # part.} public {The public address can't have a ? or # part.} other {The new public address can't have a ? or # part.}}" }, { what });
  return null;
}

const R2_BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const S3_BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const REGION = /^[a-z]{2}(?:-[a-z]+)+-\d{1,2}$/;
const ACCOUNT = /^[0-9a-f]{32}$/;
const PREFIX = /^[A-Za-z0-9!_.*'()-]+(?:\/[A-Za-z0-9!_.*'()-]+)*\/$/;

/**
 * Everything that can be said about the settings without asking the
 * provider. Empty when they are fine.
 */
export function settingsProblems(config: MediaStorageConfig, options: { hosted?: boolean } = {}): SettingsProblem[] {
  const hosted = Boolean(options.hosted);
  const problems: SettingsProblem[] = [];
  const bucket = config.bucket ?? "";

  if (config.connector === "r2") {
    if (!ACCOUNT.test(config.account ?? "")) problems.push({ field: "account", message: say({ id: "hhemg4ak", defaultMessage: "The Account ID is 32 letters and digits, on R2's Overview page under “Account Details”." }) });
    if (!R2_BUCKET.test(bucket)) problems.push({ field: "bucket", message: say({ id: "okkt5l12", defaultMessage: "R2 bucket names are 3 to 63 lowercase letters, digits and dashes, not starting or ending with a dash." }) });
  } else if (config.connector === "s3") {
    if (!REGION.test(config.region ?? "")) problems.push({ field: "region", message: say({ id: "h47vg5zc", defaultMessage: "Use the Region's code, like “eu-west-1”, as the S3 console shows it next to the bucket." }) });
    if (!S3_BUCKET.test(bucket) || bucket.includes("..") || /^\d+\.\d+\.\d+\.\d+$/.test(bucket)) {
      problems.push({ field: "bucket", message: say({ id: "jdnz8q94", defaultMessage: "S3 bucket names are 3 to 63 lowercase letters, digits, dots and dashes, starting and ending with a letter or digit." }) });
    } else if (bucket.includes(".") && !config.endpoint) {
      problems.push({ field: "bucket", message: say({ id: "mpfyftuh", defaultMessage: "A bucket name with dots can't be reached over https at its own address. Make a bucket without dots." }) });
    }
  } else {
    if (!config.endpoint) problems.push({ field: "endpoint", message: say({ id: "x26p3cn8", defaultMessage: "Give the store's S3 address." }) });
    if (!config.region?.trim()) problems.push({ field: "region", message: say({ id: "gl4h6y6t", defaultMessage: "Give the store's region name (“us-east-1” if it gives none)." }) });
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) problems.push({ field: "bucket", message: say({ id: "cooajl0n", defaultMessage: "Bucket names are 3 to 63 lowercase letters, digits, dots and dashes." }) });
  }
  if (config.endpoint) {
    const problem = addressProblem(config.endpoint, "endpoint", hosted);

    if (problem) problems.push({ field: "endpoint", message: problem });
  }
  const prefix = normalizePrefix(config.prefix);

  if (prefix && (!PREFIX.test(prefix) || prefix.split("/").some((part) => part === "." || part === ".."))) {
    problems.push({ field: "prefix", message: say({ id: "ak9rbp8q", defaultMessage: "Use letters, digits and dashes for the folder (slashes between parts are fine)." }) });
  }
  if (!config.publicUrl) problems.push({ field: "publicUrl", message: say({ id: "ql8pd9cs", defaultMessage: "Give the public address visitors load the files from." }) });
  else {
    const problem = addressProblem(config.publicUrl, "public", hosted);

    if (problem) problems.push({ field: "publicUrl", message: problem });
  }
  return problems;
}

/** The settings as they are saved: folder normalised, address without a trailing slash, empty optionals dropped. */
export function normalizeStorageConfig(config: MediaStorageConfig): MediaStorageConfig {
  const out: MediaStorageConfig = {
    connector: config.connector.trim(),
    bucket: config.bucket.trim(),
    publicUrl: config.publicUrl.trim().replace(/\/+$/, ""),
  };
  const prefix = normalizePrefix(config.prefix);

  if (config.account?.trim()) out.account = config.account.trim().toLowerCase();
  if (config.region?.trim()) out.region = config.region.trim();
  if (config.endpoint?.trim()) out.endpoint = config.endpoint.trim().replace(/\/+$/, "");
  if (config.pathStyle !== undefined) out.pathStyle = config.pathStyle;
  if (prefix) out.prefix = prefix;
  return out;
}

/** An r2.dev address: rate-limited, for trying out only. */
export function isTrialAddress(publicUrl: string): boolean {
  try {
    return new URL(publicUrl).hostname.endsWith(".r2.dev");
  } catch {
    return false;
  }
}
