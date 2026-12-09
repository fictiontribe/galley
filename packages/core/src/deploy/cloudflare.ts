/**
 * Cloudflare, through Workers static assets — what Cloudflare's docs now
 * recommend for new projects ("Start new projects with Workers"), and the one
 * Cloudflare static host with a documented REST upload that needs no git and
 * no wrangler. Plain `fetch`, no SDK.
 *
 * Protocol (developers.cloudflare.com/workers/static-assets/direct-upload/,
 * read 2026-11-23):
 *   1. POST /accounts/:a/workers/scripts/:name/assets-upload-session
 *      { manifest: { "/path": { hash, size } } } → { jwt, buckets }
 *      Every path the version needs, unchanged ones included. `hash` is 32 hex
 *      characters; we compute it the way the guide's sample does.
 *   2. Per bucket: POST /accounts/:a/workers/assets/upload?base64=true,
 *      `Authorization: Bearer <session jwt>` (not the account key),
 *      multipart/form-data with one part per hash holding the base64 bytes and
 *      the type the file is served with. The last upload answers 201 with the
 *      completion jwt; with no buckets the session jwt is the completion jwt.
 *   3. Production: PUT /accounts/:a/workers/scripts/:name (creates and
 *      deploys). Preview: POST …/scripts/:name/versions (uploads a version
 *      without deploying it; its preview address is
 *      <first 8 of version id>-<name>.<subdomain>.workers.dev). Both are
 *      multipart with a `metadata` part — `main_module` is required — whose
 *      `assets.jwt` is the completion jwt, plus the module itself.
 *      `_redirects` and `_headers` at the root of the output are left out of
 *      the manifest and sent as text in `assets.config` (see routing.ts).
 *
 * A Worker is created with the Workers API (POST /accounts/:a/workers/workers,
 * workers.dev and preview addresses on) once the site has built and there is
 * something to upload — so a failed build leaves nothing behind, and a
 * preview can still be the very first thing shared. It is looked up through
 * the same API (GET …/workers/workers/:name); an existing one is used only
 * when it is empty or is the one this site's settings name. Addresses come from
 * GET /accounts/:a/workers/subdomain.
 */
import { readFile } from "node:fs/promises";
import { DeployError } from "./errors";
import { eachLimited, type DeployFile } from "./files";
import { describeResponse, DOING, hostRequest, type HostResponse, type RequestBody } from "./http";
import { CLOUDFLARE_CREDENTIALS, CLOUDFLARE_INFO, credentialsIn, hostInfoIn, projectNameProblem } from "./info";
import { apexOf } from "./domains";
import { checkCloudflareHeaders, checkCloudflareRedirects, hasMarkdown, withCloudflareMarkdownHeader } from "./routing";
import type { Deployment, DomainPlan } from "../types";
import type { DeployContext, DomainInput, DeployTarget } from "./types";
import { say, type Said } from "../messages/said";
import { speak } from "../messages/language";

export const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";
const NAME = "Cloudflare";
/** The Worker module: everything is a static file, so it only hands misses to the asset handler (which serves 404.html). */
export const CLOUDFLARE_MODULE_NAME = "site.mjs";
export const CLOUDFLARE_MODULE = `// Serves the site's files. Requests for files are answered before this runs;
// anything else goes to the asset handler, which serves the site's 404 page.
export default {
  fetch(request, env) {
    return env.ASSETS.fetch(request);
  },
};
`;
/** A fixed, past date: the runtime behaviour the module was written against. */
export const CLOUDFLARE_COMPATIBILITY_DATE = "2025-09-01";
const UPLOAD_PARALLEL = 3;
/** Files per upload request when the host's bucket is large: keeps each request well under body limits. */
const UPLOAD_CHUNK = 50;

interface CfEnvelope<T> {
  success?: boolean;
  errors?: Array<{ code?: number; message?: string }>;
  result?: T;
}

const PERMISSION = say({ id: "moe69hd5", defaultMessage: "Edit the key on Cloudflare (My Profile › API Tokens): under Permissions add Account › Workers Scripts › Edit, and under Account Resources include this account. Then try again." });

function failure(response: HostResponse<CfEnvelope<unknown>>, method: string, path: string, doing: Said): DeployError {
  const detail = describeResponse(method, path, response);
  const codes = (response.body?.errors ?? []).map((error) => error.code);

  // 403 (code 10000, "Authentication error") is a working key without this permission;
  // 401, or 9109/6003 ("Invalid access token"), is a key Cloudflare doesn't know.
  if (response.status === 401 || codes.includes(9109) || codes.includes(6003)) {
    return new DeployError("unauthorized", say({ id: "ftt0h1ls", defaultMessage: "Cloudflare didn't accept the access key. It may have been deleted or have expired. Create a new one and paste it here." }), detail);
  }
  // i18n: {doing} is an action, such as “list your accounts” (its own message). {permission} says which permission to add.
  if (response.status === 403 || codes.includes(10000)) return new DeployError("permission", say({ id: "b7o5i771", defaultMessage: "Cloudflare didn't let the access key {doing}. {permission}" }, { doing, permission: PERMISSION }), detail);
  if (response.status === 429) return new DeployError("rate-limited", say({ id: "afc18vv5", defaultMessage: "Cloudflare is asking for a pause. Wait a minute, then try again. Nothing on the live site changed." }), detail);
  const reply = response.body?.errors?.[0]?.message;

  // i18n: {doing} is an action, such as “list your accounts” (its own message). {reply} is the host's own words, in its language.
  if (reply) return new DeployError("host", say({ id: "eaq21cml", defaultMessage: "Cloudflare couldn't {doing}: “{reply}”. Nothing on the live site changed. Try again in a moment." }, { doing, reply: reply.slice(0, 200) }), detail);
  // i18n: {doing} is an action, such as “list your accounts” (its own message).
  return new DeployError("host", say({ id: "zvf4twhg", defaultMessage: "Cloudflare couldn't {doing}. Nothing on the live site changed. Try again in a moment." }, { doing }), detail);
}

async function cf<T>(ctx: DeployContext, method: string, path: string, doing: Said, init: { body?: RequestBody; json?: unknown; bearer?: string; query?: Record<string, string>; accept?: number[] } = {}): Promise<T> {
  const response = await hostRequest<CfEnvelope<T>>(ctx, NAME, {
    method,
    path,
    ...(init.query ? { query: init.query } : {}),
    ...(init.bearer ? { bearer: init.bearer } : {}),
    ...(init.json !== undefined ? { body: JSON.stringify(init.json), headers: { "content-type": "application/json" } } : init.body !== undefined ? { body: init.body } : {}),
  });

  if (!response.ok || response.body?.success === false) throw failure(response, method, path, doing);
  return (response.body?.result ?? (null as T)) as T;
}

async function cfStatus(ctx: DeployContext, method: string, path: string, init: { json?: unknown } = {}): Promise<HostResponse<CfEnvelope<unknown>>> {
  return hostRequest<CfEnvelope<unknown>>(ctx, NAME, {
    method,
    path,
    ...(init.json !== undefined ? { body: JSON.stringify(init.json), headers: { "content-type": "application/json" } } : {}),
  });
}

const scriptPath = (account: string, name: string) => `accounts/${encodeURIComponent(account)}/workers/scripts/${encodeURIComponent(name)}`;

async function accountSubdomain(ctx: DeployContext, account: string): Promise<string> {
  const path = `accounts/${encodeURIComponent(account)}/workers/subdomain`;
  const response = await cfStatus(ctx, "GET", path);
  const subdomain = (response.body?.result as { subdomain?: string } | undefined)?.subdomain;

  if (response.ok && subdomain) return subdomain;
  if (response.ok || response.status === 404) {
    throw new DeployError(
      "account-setup",
      say({ id: "zi2wde10", defaultMessage: "This Cloudflare account doesn't have a workers.dev address yet. Open Workers & Pages in the Cloudflare dashboard once — it asks you to choose one — then try again." }),
      describeResponse("GET", path, response)
    );
  }
  throw failure(response, "GET", path, DOING.workersDevAddress);
}

/**
 * A Worker of that name, looked up through the Workers API it is created
 * with (GET /accounts/:a/workers/workers/:name, which takes a name or an id):
 * the scripts list leaves out a Worker that has no version yet, so checking
 * there and creating here would disagree. `versions` counts at most one —
 * enough to tell an empty Worker from one serving something.
 */
async function workerState(ctx: DeployContext, account: string, name: string): Promise<{ exists: boolean; hasVersions: boolean }> {
  const path = `accounts/${encodeURIComponent(account)}/workers/workers/${encodeURIComponent(name)}`;
  const found = await cfStatus(ctx, "GET", path);

  if (found.status === 404) return { exists: false, hasVersions: false };
  if (!found.ok || found.body?.success === false) throw failure(found, "GET", path, DOING.lookUpWorker);
  const versions = await cf<unknown[]>(ctx, "GET", `${path}/versions`, DOING.workerVersions, { query: { per_page: "1" } });

  return { exists: true, hasVersions: Array.isArray(versions) && versions.length > 0 };
}

/** The refusal for a Worker that serves something this site didn't put there. Nothing is ever deleted or replaced. */
function nameInUse(name: string): Said {
  // i18n: A Worker is Cloudflare's name for the site's program there. {name} is its name.
  return say({ id: "df8pt6zx", defaultMessage: "There's already a Worker called “{name}” in this account, and it has a site on it. Choose another name." }, { name });
}

/** What using `hostname` would do on Cloudflare, said. */
async function planFor(ctx: DeployContext, { account, project, hostname }: DomainInput): Promise<DomainPlan & { said: Said }> {
  const apex = apexOf(hostname);
  const worker = await workerState(ctx, account, project);

  if (!worker.exists || !worker.hasVersions) {
    return domainPlan(hostname, "not-online", say({ id: "f9mcuba7", defaultMessage: "Put the site online first; then it can answer on your own address." }));
  }
  const existing = await domainsFor(ctx, account, hostname);

  if (existing.some((domain) => domain.service === project)) {
    // i18n: {hostname} is a web address, such as www.example.com.
    return domainPlan(hostname, "already", say({ id: "gmwr60hi", defaultMessage: "{hostname} already shows this site." }, { hostname }));
  }
  if (existing.length > 0) {
    const other = existing[0]!.service;
    // i18n: {hostname} is a web address. A Worker is Cloudflare's name for a site's program there; {worker} is its name.
    if (typeof other === "string") return domainPlan(hostname, "taken", say({ id: "vzrlgb3z", defaultMessage: "{hostname} already shows another Worker in this account (“{worker}”). Choose another address, or free that one on Cloudflare first. Nothing was changed." }, { hostname, worker: other }));
    // i18n: {hostname} is a web address. A Worker is Cloudflare's name for a site's program there; this one has no name.
    return domainPlan(hostname, "taken", say({ id: "jufsry0e", defaultMessage: "{hostname} already shows another Worker in this account (“unnamed”). Choose another address, or free that one on Cloudflare first. Nothing was changed." }, { hostname }));
  }
  const changeset = await changesetFor(ctx, account, project, hostname);

  if (!changeset) {
    return domainPlan(
      hostname,
      "not-in-account",
      // i18n: {apex} is a domain, such as example.com; {hostname} a web address on it, such as www.example.com.
      say(
        { id: "aaxv99ov", defaultMessage: "{apex} isn't a domain in this Cloudflare account, so Cloudflare can't answer {hostname} with this site — no DNS record elsewhere can do it. Add {apex} to this Cloudflare account first (it moves the domain's DNS to Cloudflare), or use an address on a domain that is already there." },
        { apex, hostname }
      ),
      { helpUrl: ADD_DOMAIN_HELP }
    );
  }
  if ((changeset.conflicting ?? []).some((domain) => domain.hostname === hostname)) {
    return domainPlan(
      hostname,
      "dns-conflict",
      // i18n: {apex} is a domain, such as example.com; {hostname} a web address on it. “DNS › Records” is Cloudflare's own screen.
      say(
        { id: "aazactg0", defaultMessage: "{apex} already has a DNS record for {hostname}. This app never replaces DNS records: remove or rename that record on Cloudflare (DNS › Records), then check again. Nothing was changed." },
        { apex, hostname }
      ),
      { helpUrl: "https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/" }
    );
  }
  const zone = (changeset.added ?? []).find((domain) => domain.hostname === hostname)?.zone_name ?? apex;

  // i18n: {hostname} is a web address; {zone} the domain it is on, such as example.com.
  return domainPlan(hostname, "ready", say({ id: "e3k30nj1", defaultMessage: "Cloudflare will answer {hostname} with this site and set up its certificate. Nothing else on {zone} changes." }, { hostname, zone }));
}

function productionAddress(name: string, subdomain: string): string {
  return `https://${name}.${subdomain}.workers.dev`;
}

function workerForm(metadata: Record<string, unknown>): FormData {
  const form = new FormData();

  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }), "metadata.json");
  form.append(CLOUDFLARE_MODULE_NAME, new Blob([CLOUDFLARE_MODULE], { type: "application/javascript+module" }), CLOUDFLARE_MODULE_NAME);
  return form;
}

// ─────────────────────────────────────────────────────────────── own domain

interface CfDomain {
  id?: string;
  hostname?: string;
  service?: string;
  zone_id?: string;
  zone_name?: string;
}

interface CfChangeset {
  added?: CfDomain[];
  updated?: CfDomain[];
  conflicting?: CfDomain[];
}

const ADD_DOMAIN_HELP = "https://developers.cloudflare.com/fundamentals/manage-domains/add-site/";

/** Worker Custom Domains on `hostname` in this account (documented: GET /accounts/:a/workers/domains?hostname=). */
async function domainsFor(ctx: DeployContext, account: string, hostname: string): Promise<CfDomain[]> {
  const list = await cf<CfDomain[]>(ctx, "GET", `accounts/${encodeURIComponent(account)}/workers/domains`, DOING.workerDomains, { query: { hostname } });

  return (list ?? []).filter((domain) => domain.hostname === hostname);
}

/**
 * Cloudflare's own read-only preview of attaching `hostname` to the Worker —
 * the call Wrangler makes before it asks anything
 * (POST …/workers/scripts/:name/domains/changeset; workers-sdk
 * packages/deploy-helpers/src/triggers/publish-routes.ts). It resolves the
 * zone in this account and names a DNS record already on that hostname
 * (`conflicting`), which the access key couldn't read otherwise (it has no
 * DNS permission). null: the zone isn't in this account.
 */
async function changesetFor(ctx: DeployContext, account: string, project: string, hostname: string): Promise<CfChangeset | null> {
  const path = `${scriptPath(account, project)}/domains/changeset`;
  const response = await hostRequest<CfEnvelope<CfChangeset>>(ctx, NAME, {
    method: "POST",
    path,
    query: { replace_state: "true" },
    headers: { "content-type": "application/json" },
    body: JSON.stringify([{ hostname }]),
    retry: true,
  });

  if (response.ok && response.body?.success !== false) return response.body?.result ?? {};
  const message = (response.body?.errors ?? []).map((error) => error.message ?? "").join(" ");

  if (response.status !== 401 && response.status !== 403 && /zone/i.test(message)) return null;
  throw failure(response, "POST", path, DOING.checkAddress);
}

/** A plan for using `hostname`, and its summary as a sentence (said into the plan in the language of whoever asked). */
function domainPlan(hostname: string, status: DomainPlan["status"], summary: Said, extra: Partial<DomainPlan> = {}): DomainPlan & { said: Said } {
  return { hostname, status, summary: speak(summary), canAttach: status === "ready", ...extra, said: summary };
}

/** The plan without its Said, as it is answered. */
function answered({ said: _said, ...plan }: DomainPlan & { said: Said }): DomainPlan {
  return plan;
}

export function createCloudflareTarget(): DeployTarget {
  return {
    id: "cloudflare",
    name: NAME,
    apiBase: CLOUDFLARE_API,
    // Said in the language of whoever asks: read once per answer.
    get credentials() {
      return credentialsIn(CLOUDFLARE_CREDENTIALS, speak);
    },
    get info() {
      return hostInfoIn(CLOUDFLARE_INFO, speak);
    },

    async connect(ctx) {
      const response = await hostRequest<CfEnvelope<Array<{ id?: string; name?: string }>>>(ctx, NAME, { path: "accounts", query: { per_page: "50" } });

      // 403: a working key without Account Settings › Read. It can still deploy;
      // the account ID is typed instead of picked (checkProject proves the key then).
      if (response.status === 403) return { accounts: [] };
      if (!response.ok || response.body?.success === false) throw failure(response, "GET", "accounts", DOING.listAccounts);
      return { accounts: (response.body?.result ?? []).filter((account) => account.id).map((account) => ({ id: account.id!, name: account.name?.trim() || account.id! })) };
    },

    async checkProject(ctx, { account, name, ours }) {
      const problem = projectNameProblem(name);

      if (problem) return { name, available: false, existing: false, message: speak(problem) };
      const [state, subdomain] = await Promise.all([workerState(ctx, account, name), accountSubdomain(ctx, account)]);
      // Usable when it is new, empty (a Worker an earlier attempt created), or the one this site already uses.
      const available = !state.exists || !state.hasVersions || Boolean(ours);

      // i18n: A Worker is Cloudflare's name for the site's program there. {name} is its name.
      const itsOwn = say({ id: "fexqt94l", defaultMessage: "“{name}” is this site's Worker. Putting the site online replaces what it serves." }, { name });
      const message = !available ? nameInUse(name) : state.exists && state.hasVersions ? itsOwn : null;

      return { name, available, existing: state.exists, productionUrl: productionAddress(name, subdomain), ...(message ? { message: speak(message) } : {}) };
    },

    async ensureProject(ctx, { account, name, ours }) {
      const problem = projectNameProblem(name);

      if (problem) throw new DeployError("taken", problem, name);
      const [state, subdomain] = await Promise.all([workerState(ctx, account, name), accountSubdomain(ctx, account)]);

      if (state.exists && state.hasVersions && !ours) throw new DeployError("taken", nameInUse(name), name);
      if (!state.exists) {
        // Created empty, with its workers.dev and preview addresses on, so a
        // preview can be uploaded before anything is live.
        await cf(ctx, "POST", `accounts/${encodeURIComponent(account)}/workers/workers`, DOING.createWorker, {
          json: { name, subdomain: { enabled: true, previews_enabled: true } },
        });
      }
      return { project: name, productionUrl: productionAddress(name, subdomain) };
    },

    async planDomain(ctx, input) {
      return answered(await planFor(ctx, input));
    },

    async attachDomain(ctx, input) {
      const plan = await planFor(ctx, input);

      if (plan.status === "already") return {};
      if (plan.status !== "ready") throw new DeployError("domain", plan.said, plan.status);
      const changeset = await changesetFor(ctx, input.account, input.project, input.hostname);
      const zone = (changeset?.added ?? []).find((domain) => domain.hostname === input.hostname);

      // Documented: PUT /accounts/:a/workers/domains { hostname, service, zone_id }. No override flag exists here: a DNS record in the way is refused.
      await cf(ctx, "PUT", `accounts/${encodeURIComponent(input.account)}/workers/domains`, DOING.attachAddress, {
        json: { hostname: input.hostname, service: input.project, ...(zone?.zone_id ? { zone_id: zone.zone_id } : {}) },
      });
      return {};
    },

    async domainStatus(ctx, { account, project, hostname }) {
      return { ready: (await domainsFor(ctx, account, hostname)).some((domain) => domain.service === project) };
    },

    async detachDomain(ctx, { account, project, hostname }) {
      // Only this Worker's attachment of exactly this address; anything else is left alone.
      for (const domain of await domainsFor(ctx, account, hostname)) {
        if (domain.service !== project || !domain.id) continue;
        await cf(ctx, "DELETE", `accounts/${encodeURIComponent(account)}/workers/domains/${encodeURIComponent(domain.id)}`, DOING.stopAddress);
      }
    },

    async deploy(ctx, input) {
      const { account, project, kind } = input;
      // `_redirects` and `_headers` at the root are rules, not pages: they go in the metadata, never in the manifest.
      const routing: { _redirects?: string; _headers?: string } = {};

      for (const file of input.files) {
        if (file.path !== "_redirects" && file.path !== "_headers") continue;
        const text = Buffer.from(file.bytes ?? (await readFile(file.absolute))).toString("utf8");

        if (file.path === "_redirects") checkCloudflareRedirects(text);
        else checkCloudflareHeaders(text);
        routing[file.path] = text;
      }
      const files = input.files.filter((file) => file.path !== "_redirects" && file.path !== "_headers");

      // Markdown copies of pages are served as text, unless the site's own _headers says otherwise.
      if (hasMarkdown(files.map((file) => file.path))) {
        const headers = withCloudflareMarkdownHeader(routing._headers);

        if (headers !== undefined) routing._headers = headers;
      }
      const subdomain = await accountSubdomain(ctx, account);
      const byHash = new Map<string, DeployFile>();
      const manifest: Record<string, { hash: string; size: number }> = {};

      for (const file of files) {
        manifest[`/${file.path}`] = { hash: file.cfHash, size: file.size };
        if (!byHash.has(file.cfHash)) byHash.set(file.cfHash, file);
      }
      input.onProgress({ detail: speak(say({ id: "ethikbh5", defaultMessage: "Checking which of {count, plural, one {# file} other {# files}} Cloudflare already has…" }, { count: files.length })), progress: 0 });
      const session = await cf<{ jwt?: string; buckets?: string[][] }>(ctx, "POST", `${scriptPath(account, project)}/assets-upload-session`, DOING.startUpload, { json: { manifest } });

      if (!session?.jwt) throw new DeployError("host", say({ id: "ujyszk9b", defaultMessage: "Cloudflare didn't start the upload. Nothing on the live site changed. Try again." }), "assets-upload-session returned no jwt");
      const buckets = (session.buckets ?? []).flatMap((bucket) => {
        const chunks: string[][] = [];

        for (let at = 0; at < bucket.length; at += UPLOAD_CHUNK) chunks.push(bucket.slice(at, at + UPLOAD_CHUNK));
        return chunks;
      });
      const needed = buckets.reduce((sum, bucket) => sum + bucket.length, 0);
      let completion = needed === 0 ? session.jwt : "";
      let sent = 0;

      if (needed > 0) input.onProgress({ detail: speak(say({ id: "litl5l0t", defaultMessage: "Uploading {count, plural, one {# file} other {# files}}…" }, { count: needed })), progress: 0 });
      await eachLimited(buckets, UPLOAD_PARALLEL, async (bucket) => {
        const form = new FormData();

        for (const hash of bucket) {
          const file = byHash.get(hash);

          if (!file) throw new DeployError("host", say({ id: "mev0ve0p", defaultMessage: "Cloudflare asked for a file that isn't in the site. Nothing on the live site changed. Try again." }), `unknown hash ${hash}`);
          form.append(hash, new Blob([(await readFile(file.absolute)).toString("base64")], { type: file.type }), hash);
        }
        const response = await hostRequest<CfEnvelope<{ jwt?: string }>>(ctx, NAME, {
          method: "POST",
          path: `accounts/${encodeURIComponent(account)}/workers/assets/upload`,
          query: { base64: "true" },
          bearer: session.jwt!,
          body: form,
          retry: true,
        });

        if (!response.ok || response.body?.success === false) throw failure(response, "POST", "workers/assets/upload", DOING.takeFiles);
        if (response.body?.result?.jwt) completion = response.body.result.jwt;
        sent += bucket.length;
        input.onProgress({ detail: speak(say({ id: "k6xz2vfl", defaultMessage: "Uploading {sent, number} of {count, plural, one {# file} other {# files}}…" }, { sent, count: needed })), progress: sent / needed });
      });
      if (!completion) throw new DeployError("host", say({ id: "ner2ledh", defaultMessage: "Cloudflare didn't confirm it received every file. Nothing on the live site changed. Try again." }), "no completion jwt after uploads");
      input.onProgress({ detail: speak(kind === "production" ? say({ id: "iw9smt2q", defaultMessage: "Cloudflare is putting it live…" }) : say({ id: "tcq6h17h", defaultMessage: "Cloudflare is preparing the preview…" })), progress: 1 });
      const message = (input.label ?? (kind === "production" ? "Published version" : "Preview")).slice(0, 900);
      const metadata = {
        main_module: CLOUDFLARE_MODULE_NAME,
        compatibility_date: CLOUDFLARE_COMPATIBILITY_DATE,
        bindings: [{ type: "assets", name: "ASSETS" }],
        assets: { jwt: completion, config: { html_handling: "auto-trailing-slash", not_found_handling: "404-page", ...routing } },
        annotations: { "workers/message": message, ...(input.commit ? { "workers/tag": input.commit.slice(0, 12) } : {}) },
      };
      const createdAt = new Date().toISOString();

      if (kind === "production") {
        const result = await cf<{ id?: string; etag?: string; deployment_id?: string }>(ctx, "PUT", scriptPath(account, project), DOING.putLive, { body: workerForm(metadata) });
        const url = productionAddress(project, subdomain);

        return { id: result?.deployment_id ?? result?.etag ?? result?.id ?? createdAt, url, kind, createdAt, productionUrl: url };
      }
      const version = await cf<{ id?: string }>(ctx, "POST", `${scriptPath(account, project)}/versions`, DOING.makePreview, { body: workerForm(metadata) });

      if (!version?.id) throw new DeployError("host", say({ id: "o6y4zfdo", defaultMessage: "Cloudflare didn't say where the preview is. Try again." }), "versions upload returned no id");
      return { id: version.id, url: `https://${version.id.slice(0, 8)}-${project}.${subdomain}.workers.dev`, kind, createdAt };
    },

    async list(ctx, { account, project }) {
      const [subdomain, versionsRes, deploymentsRes] = await Promise.all([
        accountSubdomain(ctx, account),
        cf<{ items?: Array<{ id?: string; created_on?: string; annotations?: Record<string, string> }> } | Array<{ id?: string; created_on?: string; annotations?: Record<string, string> }>>(
          ctx,
          "GET",
          `${scriptPath(account, project)}/versions`,
          DOING.listWorkerVersions,
          { query: { per_page: "20" } }
        ),
        cf<{ deployments?: Array<{ id?: string; created_on?: string; versions?: Array<{ version_id?: string; percentage?: number }> }> }>(
          ctx,
          "GET",
          `${scriptPath(account, project)}/deployments`,
          DOING.listWorkerDeployments
        ).catch(() => null),
      ]);
      const items = Array.isArray(versionsRes) ? versionsRes : (versionsRes?.items ?? []);
      const activeVersionId = deploymentsRes?.deployments?.[0]?.versions?.find((entry) => (entry.percentage ?? 0) > 0)?.version_id ?? null;
      const prodUrl = productionAddress(project, subdomain);

      return items
        .filter((version): version is { id: string; created_on?: string; annotations?: Record<string, string> } => typeof version?.id === "string" && version.id.length > 0)
        .map((version): Deployment => {
          const isLive = activeVersionId ? version.id === activeVersionId : false;

          return {
            id: version.id,
            kind: isLive ? "production" : "preview",
            target: "cloudflare",
            project,
            url: isLive ? prodUrl : `https://${version.id.slice(0, 8)}-${project}.${subdomain}.workers.dev`,
            commit: version.annotations?.["workers/tag"] ?? null,
            createdAt: version.created_on ?? new Date(0).toISOString(),
            ...(version.annotations?.["workers/message"] ? { label: version.annotations["workers/message"] } : {}),
            files: 0,
            bytes: 0,
          };
        });
    },

    async promote(ctx, { account, project, id }) {
      const subdomain = await accountSubdomain(ctx, account);

      await cf(ctx, "POST", `${scriptPath(account, project)}/deployments`, DOING.makeVersionLive, {
        json: { strategy: "percentage", versions: [{ version_id: id, percentage: 100 }] },
      });
      const url = productionAddress(project, subdomain);

      return { id, url, kind: "production", createdAt: new Date().toISOString(), productionUrl: url };
    },
  };
}
