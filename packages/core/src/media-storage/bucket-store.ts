/**
 * A bucket as a media store: Cloudflare R2, Amazon S3 and S3-compatible
 * stores, all over the small S3 client (s3.ts). The site's files are kept
 * under its folder (`prefix`), named by Galley, served at the public address
 * plus the key, and never overwritten: every write asks the bucket to refuse
 * an existing name (If-None-Match: *), after a HEAD that catches the stores
 * which ignore that header.
 */
import type { MediaStorageConfig } from "../types";
import type { MediaCheckStepId } from "./contract";
import { endpointFor, normalizePrefix, pathStyleFor, publicUrlOf, regionFor } from "./info";
import { createS3Client, S3Error, S3NetworkError, type S3Client } from "./s3";
import type { Credentials } from "./sigv4";
import { ADDRESS_TAIL, cleanKey, escapePattern, StoreError, StoreNameTaken, storeNameValues, type MediaStore, type StoredItem, type StoreName } from "./store";
import { PRODUCT } from "../brand";
import { OFFICE_TYPES } from "../office-files";
import { english, say, type Said } from "../messages/said";

/** The service a bucket is on, as sentences name it. */
export function bucketStoreName(connector: string): StoreName {
  if (connector === "r2") return { service: "named", name: "Cloudflare R2" };
  if (connector === "s3") return { service: "named", name: "Amazon S3" };
  return { service: connector === "s3-compatible" ? "compatible" : "unknown" };
}

/** What the library takes; a bucket takes all of it. */
export const BUCKET_MAX_BYTES = 25 * 1024 * 1024;

/** Names never change once written, so visitors' browsers may keep them for a year. */
export const IMMUTABLE = "public, max-age=31536000, immutable";

const EXTENSION_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  mp4: "video/mp4",
  ...OFFICE_TYPES,
};

/** An SVG can carry script, and an Office file is a download: opened on its own at the bucket's address, each is saved, not shown. In an <img> an SVG shows as usual. */
const SAVED_TYPES = new Set(["image/svg+xml", ...Object.values(OFFICE_TYPES)]);

export function typeOfKey(key: string): string | null {
  const dot = key.lastIndexOf(".");
  const ext = key.slice(dot + 1).toLowerCase();

  return dot > 0 && Object.hasOwn(EXTENSION_TYPES, ext) ? (EXTENSION_TYPES[ext] ?? null) : null;
}

export interface BucketStoreOptions {
  config: MediaStorageConfig;
  credentials: Credentials;
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
}

export function createBucketStore(options: BucketStoreOptions): MediaStore & { client: S3Client } {
  const { config } = options;
  const name = bucketStoreName(config.connector);
  const named = storeNameValues(name);
  const prefix = normalizePrefix(config.prefix);
  const publicBase = config.publicUrl.replace(/\/+$/, "");
  const client = createS3Client({
    endpoint: endpointFor(config),
    region: regionFor(config),
    bucket: config.bucket,
    credentials: options.credentials,
    pathStyle: pathStyleFor(config),
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
  });
  const now = options.now ?? Date.now;

  /** Where a bucket was looked for, as `NoSuchBucket` says it. */
  const place = config.connector === "s3" ? (config.region ? "region" : "unknown-region") : config.connector === "r2" ? "r2" : "address";
  /** The site's folder in the bucket, or "none" (a prefix always ends in "/", so it is never that). */
  const folder = prefix || "none";
  // i18n: “Object Read & Write” is Cloudflare's own permission name.
  const r2Fix = say({ id: "yao2bxwt", defaultMessage: "On Cloudflare, give the key “Object Read & Write” on this bucket." });
  // i18n: {product} is the editor's name (Galley).
  const s3Fix = say({ id: "bjiij1g9", defaultMessage: "Check the user's inline policy is the one {product} shows, with this bucket's name and folder." }, { product: PRODUCT.name });
  const permissionFix: Said =
    config.connector === "r2" ? r2Fix : config.connector === "s3" ? s3Fix : say({ id: "aro4nq7h", defaultMessage: "Give the key permission to list, add, read and delete files in the bucket." });

  function explain(error: unknown, step: MediaCheckStepId): StoreError {
    if (error instanceof StoreError) return error;
    if (error instanceof S3NetworkError) {
      const host = (() => {
        try {
          return new URL(endpointFor(config)).host;
        } catch {
          return endpointFor(config);
        }
      })();

      // i18n: {host} is the storage service's address, such as s3.eu-west-1.amazonaws.com.
      const unreachable = say({ id: "dzszo3uf", defaultMessage: "{connector, select, r2 {Couldn't reach {host}. Check the Account ID (32 letters and digits, from R2's Overview page).} s3 {Couldn't reach {host}. Check the Region code.} other {Couldn't reach {host}. Check the S3 address.}}" }, { connector: config.connector, host });

      // i18n: {host} is the storage service's address, such as s3.eu-west-1.amazonaws.com.
      const slow = say({ id: "pz2fwpb4", defaultMessage: "{host} didn't answer within a minute. Try again; if it keeps happening, check this computer's internet connection." }, { host });

      return new StoreError(
        error.timedOut ? slow : unreachable,
        { step, field: config.connector === "r2" ? (config.endpoint ? "endpoint" : "account") : config.connector === "s3" ? "region" : "endpoint", detail: error.message, transient: true }
      );
    }
    // i18n: {service} is compatible for any store that speaks the S3 API, unknown for a service this version doesn't know; otherwise {name} is the storage service's product name, such as Amazon S3. {reason} is the technical reason, in English.
    if (!(error instanceof S3Error)) return new StoreError(say({ id: "ihsiydi8", defaultMessage: "{service, select, compatible {S3-compatible storage couldn't be used: {reason}} unknown {The storage service couldn't be used: {reason}} other {{name} couldn't be used: {reason}}}" }, { ...named, reason: english(error instanceof Error ? error.message : String(error)) }), { step });
    const detail = `${error.code}${error.message && error.message !== error.code ? `: ${error.message}` : ""}${error.requestId ? ` (request ${error.requestId})` : ""}`;

    switch (error.code) {
      case "InvalidAccessKeyId":
        // i18n: {service} is compatible for any store that speaks the S3 API, unknown for a service this version doesn't know; otherwise {name} is the storage service's product name, such as Amazon S3.
        return new StoreError(say({ id: "txdw7jhg", defaultMessage: "{service, select, compatible {S3-compatible storage doesn't know that Access Key ID. Copy it again from where the key was made, or make a new key.} unknown {The storage service doesn't know that Access Key ID. Copy it again from where the key was made, or make a new key.} other {{name} doesn't know that Access Key ID. Copy it again from where the key was made, or make a new key.}}" }, named), { step, field: "accessKeyId", detail });
      case "SignatureDoesNotMatch":
        return new StoreError(say({ id: "hf37qp5n", defaultMessage: "The Secret Access Key doesn't go with that Access Key ID. Paste the secret again: it is the longer of the two." }), { step, field: "secretAccessKey", detail });
      case "RequestTimeTooSkewed":
        // i18n: {service} is compatible for any store that speaks the S3 API, unknown for a service this version doesn't know; otherwise {name} is the storage service's product name, such as Amazon S3.
        return new StoreError(say({ id: "ysn7du0w", defaultMessage: "{service, select, compatible {This computer's clock is too far off, so S3-compatible storage refuses its requests. Set the clock to update automatically and try again.} unknown {This computer's clock is too far off, so the storage service refuses its requests. Set the clock to update automatically and try again.} other {This computer's clock is too far off, so {name} refuses its requests. Set the clock to update automatically and try again.}}" }, named), { step, detail });
      case "NoSuchBucket":
        // i18n: {bucket} is the bucket's name; {region} a storage region's code, such as eu-west-1.
        return new StoreError(
          say(
            {
              id: "igbnbfzo",
              defaultMessage:
                "{place, select, region {There's no bucket called “{bucket}” in {region}. Check the name: it has to match exactly.} r2 {There's no bucket called “{bucket}” in that Cloudflare account. Check the name: it has to match exactly.} address {There's no bucket called “{bucket}” at that address. Check the name: it has to match exactly.} other {There's no bucket called “{bucket}” in that Region. Check the name: it has to match exactly.}}",
            },
            { place, bucket: config.bucket, region: config.region ?? "" }
          ),
          { step, field: "bucket", detail }
        );
      case "PermanentRedirect":
      case "AuthorizationHeaderMalformed":
      case "IllegalLocationConstraintException":
        if (error.region && error.region !== regionFor(config) && config.connector !== "r2") {
          // i18n: {region} and {expected} are storage regions' codes, such as eu-west-1.
          return new StoreError(say({ id: "ky1gdgeu", defaultMessage: "The bucket is in {region}, not {expected}. Change the Region to {region}." }, { region: error.region, expected: regionFor(config) }), { step, field: "region", detail });
        }
        break;
      case "AccessDenied":
      case "AllAccessDisabled": {
        const what: Partial<Record<MediaCheckStepId, Said>> = {
          // i18n: {folder} is the site's folder in the bucket, or “none” when the site keeps its files at the bucket's top.
          reach: say({ id: "rrqnkb67", defaultMessage: "{folder, select, none {The key isn't allowed to look in the bucket.} other {The key isn't allowed to look in the bucket's “{folder}” folder.}}" }, { folder }),
          // i18n: {folder} is the site's folder in the bucket, or “none” when the site keeps its files at the bucket's top.
          list: say({ id: "o8r3b4bc", defaultMessage: "{folder, select, none {The key isn't allowed to list the bucket.} other {The key isn't allowed to list the bucket's “{folder}” folder.}}" }, { folder }),
          // i18n: {folder} is the site's folder in the bucket, or “none” when the site keeps its files at the bucket's top.
          write: say({ id: "dfp4on26", defaultMessage: "{folder, select, none {The key can look in the bucket but isn't allowed to add files.} other {The key can look in the bucket's “{folder}” folder but isn't allowed to add files.}}" }, { folder }),
          read: say({ id: "d494zowd", defaultMessage: "The key can add files but isn't allowed to read them back." }),
          // i18n: {product} is the editor's name (Galley).
          delete: say({ id: "h0t0cvmw", defaultMessage: "The key isn't allowed to delete files. {product} needs that to remove its test file, and files nobody uses when you ask it to." }, { product: PRODUCT.name }),
        };
        const problem = what[step] ?? say({ id: "ztytcbfi", defaultMessage: "The key isn't allowed to do that." });

        // i18n: Two sentences in a row: {problem} what the key may not do, {permissionFix} how to allow it.
        return new StoreError(say({ id: "jf2wwtd1", defaultMessage: "{problem} {permissionFix}" }, { problem, permissionFix }), { step, field: "accessKeyId", detail });
      }
      case "SlowDown":
      case "ServiceUnavailable":
      case "InternalError":
        // i18n: {service} is compatible for any store that speaks the S3 API, unknown for a service this version doesn't know; otherwise {name} is the storage service's product name, such as Amazon S3.
        return new StoreError(say({ id: "g9455sen", defaultMessage: "{service, select, compatible {S3-compatible storage is busy or had a problem on its side. Try again in a minute.} unknown {The storage service is busy or had a problem on its side. Try again in a minute.} other {{name} is busy or had a problem on its side. Try again in a minute.}}" }, named), { step, detail, transient: true });
      default:
        break;
    }
    // i18n: {service} is compatible for any store that speaks the S3 API, unknown for a service this version doesn't know; otherwise {name} is the storage service's product name, such as Amazon S3.
    if (error.status >= 500) return new StoreError(say({ id: "nijg85hy", defaultMessage: "{service, select, compatible {S3-compatible storage had a problem on its side. Try again in a minute.} unknown {The storage service had a problem on its side. Try again in a minute.} other {{name} had a problem on its side. Try again in a minute.}}" }, named), { step, detail, transient: true });
    // i18n: {service} is compatible for any store that speaks the S3 API, unknown for a service this version doesn't know; otherwise {name} is the storage service's product name, such as Amazon S3. {code} is the service's own error code, such as AccessDenied.
    return new StoreError(say({ id: "ext873sj", defaultMessage: "{service, select, compatible {S3-compatible storage refused ({code}).} unknown {The storage service refused ({code}).} other {{name} refused ({code}).}}" }, { ...named, code: error.code }), { step, detail });
  }

  async function attempt<T>(step: MediaCheckStepId, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      throw explain(error, step);
    }
  }

  const store: MediaStore & { client: S3Client; explain: typeof explain } = {
    location: "bucket",
    connector: config.connector,
    name,
    client,
    explain,
    abilities: {
      accepts: { types: "any", maxBytes: BUCKET_MAX_BYTES },
      naming: "galley",
      address: "key",
      canList: true,
      knowsDimensions: false,
    },

    async reach() {
      // A one-item listing of the site's folder rather than HeadBucket: the
      // S3 policy limits listing to that folder, and HeadBucket needs more.
      await attempt("reach", () => client.listPage({ prefix, maxKeys: 1 }));
    },

    async put(input) {
      const key = input.name;

      // i18n: {folder} is the site's folder in the bucket.
      if (prefix && !key.startsWith(prefix)) throw new StoreError(say({ id: "es3g2h3u", defaultMessage: "Files go in the bucket's “{folder}” folder." }, { folder: prefix }), { step: "write" });
      const existing = await attempt("write", () => client.headObject(key));

      if (existing) throw new StoreNameTaken(key);
      const metadata: Record<string, string> = {};

      if (input.width && input.height) {
        metadata.width = String(input.width);
        metadata.height = String(input.height);
      }
      try {
        await client.putObject(key, input.data, { contentType: input.type, cacheControl: IMMUTABLE, metadata, ifAbsent: true, ...(SAVED_TYPES.has(input.type) ? { contentDisposition: "attachment" } : {}) });
      } catch (error) {
        if (error instanceof S3Error && (error.code === "PreconditionFailed" || error.status === 412)) throw new StoreNameTaken(key);
        throw explain(error, "write");
      }
      return {
        key,
        url: publicUrlOf(publicBase, key),
        size: input.data.byteLength,
        type: input.type,
        ...(input.width && input.height ? { width: input.width, height: input.height } : {}),
        uploadedAt: now(),
      };
    },

    async head(key) {
      const head = await attempt("read", () => client.headObject(key));

      if (!head) return null;
      const width = Number(head.metadata.width);
      const height = Number(head.metadata.height);

      return {
        key,
        url: publicUrlOf(publicBase, key),
        size: head.size,
        type: head.contentType ?? typeOfKey(key),
        ...(width > 0 && height > 0 ? { width, height } : {}),
        uploadedAt: head.lastModified,
        ...(head.etag ? { etag: head.etag } : {}),
      };
    },

    async get(key) {
      const object = await attempt("read", () => client.getObject(key));

      return object ? object.body : null;
    },

    async delete(key) {
      await attempt("delete", () => client.deleteObject(key));
    },

    async list(cursor) {
      const page = await attempt("list", () => client.listPage({ prefix, ...(cursor ? { cursor } : {}) }));
      const items: StoredItem[] = page.objects
        .filter((object) => !object.key.endsWith("/") && typeOfKey(object.key) !== null)
        .map((object) => ({ key: object.key, url: publicUrlOf(publicBase, object.key), size: object.size, type: typeOfKey(object.key), uploadedAt: object.lastModified }));

      return { items, next: page.next };
    },

    urlOf(key) {
      return publicUrlOf(publicBase, key);
    },

    ownsKey(key) {
      return cleanKey(key) && (!prefix || key.startsWith(prefix));
    },

    keyFor(relative) {
      return `${prefix}${relative.replace(/^\/+/, "")}`;
    },

    otherBases() {
      // The bucket's own S3 address, as the client reaches it ("https://<account>.r2.cloudflarestorage.com/<bucket>").
      return [client.objectUrl("x").toString().replace(/\/x$/, "")];
    },

    addressPattern() {
      return `${escapePattern(publicBase)}/${ADDRESS_TAIL}`;
    },

    keyOf(url) {
      return keyUnder(publicBase, prefix, url);
    },

    rebase(url, publicUrl) {
      const key = keyUnder(publicBase, prefix, url);

      return key === null ? null : publicUrlOf(publicUrl, key);
    },

    publicProblem(kind, url) {
      const host = (() => {
        try {
          return new URL(url).host;
        } catch {
          return publicBase;
        }
      })();

      const r2 = config.connector === "r2";

      switch (kind) {
        case "unreachable":
          // i18n: {host} is the public address's host, such as media.example.com. “Active” is R2's own word.
          if (r2) return say({ id: "pnf4ptaz", defaultMessage: "{host} doesn't answer. If you just connected it as a custom domain, wait until R2 shows it as “Active” and check again." }, { host });
          return say({ id: "fei7cftx", defaultMessage: "{host} doesn't answer. Check the public address." }, { host });
        case "missing":
          if (r2) return say({ id: "spwiswjm", defaultMessage: "{host} answers, but not with this bucket's files. Check it is the custom domain (or r2.dev address) shown in this bucket's Settings." }, { host });
          // i18n: {host} is the public address's hostname; {product} is the editor's name (Galley).
          if (prefix) return say({ id: "ekhn8fqw", defaultMessage: "{host} answers, but not with this bucket's files. Check the public address points at this bucket (without the folder: {product} adds it)." }, { host, product: PRODUCT.name });
          return say({ id: "jyz5bfpu", defaultMessage: "{host} answers, but not with this bucket's files. Check the public address points at this bucket." }, { host });
        case "refused":
          // i18n: “Block all public access” is the S3 console's own label. {product} is the editor's name (Galley).
          if (config.connector === "s3") return say({ id: "emjo6xpw", defaultMessage: "The bucket turns visitors away. In the S3 console, turn off “Block all public access” for the bucket (and for the account if AWS says so), then add the bucket policy {product} shows." }, { product: PRODUCT.name });
          // i18n: “Active” and “Allowed” are R2's own words.
          if (r2) return say({ id: "pbpkhff4", defaultMessage: "The address turns visitors away. Check the custom domain is connected to this bucket and “Active”, or that the r2.dev address shows “Allowed”." });
          return say({ id: "lp8wpi08", defaultMessage: "The address turns visitors away. Make the bucket's files readable by anyone." });
        case "different":
          // i18n: {host} is the public address's hostname; {product} is the editor's name (Galley).
          return say({ id: "bm4a58hk", defaultMessage: "{host} serves something other than the file {product} just stored. Check the public address belongs to this bucket." }, { host, product: PRODUCT.name });
      }
    },
  };
  return store;
}

/** The key behind an address under `publicBase` and inside the site's folder; null otherwise. Ignores ?query and #hash. */
export function keyUnder(publicBase: string, prefix: string, url: string): string | null {
  const base = publicBase.replace(/\/+$/, "");
  const bare = url.split(/[?#]/)[0] ?? "";

  if (!bare.startsWith(`${base}/`)) return null;
  let key: string;

  try {
    key = bare
      .slice(base.length + 1)
      .split("/")
      .map((part) => decodeURIComponent(part))
      .join("/");
  } catch {
    return null;
  }
  if (!key || key.endsWith("/") || key.split("/").includes("..")) return null;
  if (prefix && !key.startsWith(prefix)) return null;
  return key;
}
