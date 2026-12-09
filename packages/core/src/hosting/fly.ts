/**
 * Fly.io, through the Machines REST API (https://api.machines.dev; docs read
 * 2026-11-23 at docs.fly.io/machines/api/ and docs.fly.io/api/machines/openapi.json).
 *
 * `create`, in order, recording each thing the moment it exists:
 *   1. POST /v1/apps { app_name, name, org_slug } — the docs' example says
 *      `app_name`, the OpenAPI schema says `name`; both are sent
 *   2. POST /v1/apps/:app/ip_assignments { type: "shared_v4" }, then { type: "v6" }
 *      (a new app has no public address until it has these)
 *   3. POST /v1/apps/:app/volumes — the install's disk
 *   4. POST /v1/apps/:app/machines — the image, its environment (no secret:
 *      the setup code only as its SHA-256), the disk at /data, one service on
 *      port 4400 behind 80 (to HTTPS) and 443, an http check on /healthz,
 *      restart on failure, a stop timeout, and `metadata` naming the install;
 *      then GET …/machines/:id/wait?state=started
 *   5. POST /v1/apps/:app/certificates/acme { hostname } × 3
 *   6. with a Cloudflare key that may edit the domain: three DNS-only CNAMEs
 *      to <app>.fly.dev, each with a comment naming the install; otherwise the
 *      person adds them by hand (the plan's steps) and `check` finishes later.
 * Removing deletes, newest first: the DNS records, the certificates, the
 * machine (force), the disk, the addresses, the app (force) — after checking
 * each still is what was created, and leaving the app alone when anything in
 * it was changed or added since.
 */
import { depthBelow } from "./addresses";
import { canReadDns, CLOUDFLARE_API, createRecord, deleteRecord, listZones, readRecord, recordResourceId, recordsNamed, splitRecordId, zoneFor, type CfZone } from "./cloudflare-api";
import { inspectCloudflare } from "./cloudflare";
import { HostingError } from "./errors";
import { apiRequest, describe, type ApiResponse } from "./http";
import { INSTALL_PORT } from "./recipe";
import { recordComment, TAG_KEY } from "./tag";
import type { CostEstimate, EditorAddresses, EditorHost, EditorHostContext, EditorHostGap, PlanProblem, RecordedResource, ManualStep } from "./types";
import { speak } from "../messages/language";
import { say, type Said } from "../messages/said";
import { ALREADY_GONE, NO_CLOUDFLARE_KEY, NOTE_CHANGED, POINTS_ELSEWHERE, renamed, spokenList, UNKNOWN_KIND } from "./left-alone";

export const FLY_API = "https://api.machines.dev";
const NAME = "Fly.io";
const DISK_GB = 3;
const DISK_LIMIT_GB = 10;
const WAIT_ROUNDS = 5;
const DASHBOARD = "https://fly.io/dashboard";
const ORG_TOKEN_STEPS = say({ id: "pgdp7i4i", defaultMessage: "In the Fly.io dashboard, choose the organization, open Tokens and select “Create Organization token”; paste the whole key it shows, “FlyV1” included." });

/**
 * Places the install can run. Fly.io's API has no list the docs reviewed for
 * this feature describe, so this is a fixed list of its long-standing
 * regions; prices are quoted for iad and ewr, the cheapest.
 */
export const FLY_REGION_IDS = ["iad", "ewr", "ord", "sjc", "lax", "yyz", "gru", "lhr", "ams", "fra", "cdg", "arn", "bom", "sin", "nrt", "syd", "jnb"] as const;

/** A Fly.io region's place, said where it is shown; an id this app doesn't know is shown as it is. */
export function flyRegionName(region: string): Said {
  return say(
    // i18n: A Fly.io region: the place its computers are, in the list of places the hosted editor can run and in sentences such as “A 3 GB disk in {region}”. Use the places' usual names in your language; {region} (in the last branch) is a region's code, shown as it is.
    { id: "onsuvj5r", defaultMessage: "{region, select, iad {Ashburn, Virginia (US)} ewr {Secaucus, New Jersey (US)} ord {Chicago (US)} sjc {San Jose, California (US)} lax {Los Angeles (US)} yyz {Toronto (Canada)} gru {São Paulo (Brazil)} lhr {London (UK)} ams {Amsterdam (Netherlands)} fra {Frankfurt (Germany)} cdg {Paris (France)} arn {Stockholm (Sweden)} bom {Mumbai (India)} sin {Singapore} nrt {Tokyo (Japan)} syd {Sydney (Australia)} jnb {Johannesburg (South Africa)} other {{region}}}" },
    { region },
  );
}

/** The places, in the language of the request asking. */
export function flyRegions(): Array<{ id: string; name: string }> {
  return FLY_REGION_IDS.map((id) => ({ id, name: speak(flyRegionName(id)) }));
}
export const FLY_DEFAULT_REGION = "iad";

// ─────────────────────────────────────────────────────────────── cost

/**
 * Fly.io's rates (docs.fly.io/about/pricing, read 2026-11-23), per 30 days in
 * its cheapest regions: shared-cpu-1x with 1 GB $6.70; 256 MB $2.19 plus
 * $6.00 for each further GB, so 2 GB is $2.19 + 1.75 × $6.00 = $12.69 (worked
 * out: no 2 GB price is printed); a disk $0.15 per GB; a stopped machine
 * $0.15 per GB of its image; outgoing data $0.02 per GB in North America and
 * Europe; shared IPv4 and IPv6 free; the first 10 certificates free.
 */
const RATES = { machine: { 1024: 6.7, 2048: 12.69 }, diskGb: 0.15, stoppedImageGb: 0.15, dataGb: 0.02 } as const;
const AWAKE_HOURS = 90;
const MONTH_HOURS = 720;
const ASSUMED_DATA_GB = 5;
const ASSUMED_IMAGE_GB = 1;
const cents = (value: number) => Math.round(value * 100) / 100;

/** What one install costs a month, in the language of the request asking. */
export function flyCost(memory: 1024 | 2048, sleeps: boolean): CostEstimate {
  const machine = RATES.machine[memory];
  const disk = cents(DISK_GB * RATES.diskGb);
  const data = cents(ASSUMED_DATA_GB * RATES.dataGb);
  const awake = cents(machine + disk + data);
  const asleep = cents(cents((machine * AWAKE_HOURS) / MONTH_HOURS) + cents((ASSUMED_IMAGE_GB * RATES.stoppedImageGb * (MONTH_HOURS - AWAKE_HOURS)) / MONTH_HOURS) + disk + data);
  const gigabytes = memory / 1024;
  // i18n: Part of the note under the hosted editor's cost on Fly.io. {amount} is a month's price.
  const awakeNote = say({ id: "navo5mh9", defaultMessage: "Awake all day: about {amount, number, ::currency/USD} a month." }, { amount: awake });
  const sleepNote = sleeps
    ? /* i18n: Part of the note under the hosted editor's cost on Fly.io, when it sleeps while unused. {amount} is a month's price. */ say({ id: "is1y98da", defaultMessage: "It sleeps while nobody is using it, so it usually costs much less: about {amount, number, ::currency/USD} a month when it is awake about 3 hours a day. The first visit after a sleep takes a few seconds." }, { amount: asleep })
    : /* i18n: Part of the note under the hosted editor's cost on Fly.io, when it stays awake. */ say({ id: "cylw598n", defaultMessage: "It stays awake, so it answers at once." });
  const pricesNote =
    memory === 2048
      ? /* i18n: Part of the note under the hosted editor's cost on Fly.io, with 2 GB of memory. Ashburn, Virginia is where a Fly.io region is; Fly.io prints no 2 GB price, so it is worked out. {small} is a month's price for 256 MB; {gigabyte} a month's price for each GB more. */ say({ id: "f3fv1dne", defaultMessage: "Prices for Ashburn, Virginia; other regions cost a little more. The 2 GB price is worked out from Fly.io's rates ({small, number, ::currency/USD} for 256 MB, {gigabyte, number, ::currency/USD} for each further GB)." }, { small: 2.19, gigabyte: 6 })
      : /* i18n: Part of the note under the hosted editor's cost on Fly.io, with 1 GB of memory. Ashburn, Virginia is where a Fly.io region is. */ say({ id: "fqeddnb0", defaultMessage: "Prices for Ashburn, Virginia; other regions cost a little more." });
  // i18n: Part of the note under the hosted editor's cost on Fly.io: its free plan and how its disk grows. {free} is the use a month the free plan covers, in whole dollars; {disk} a month's price for each GB more.
  const cardNote = say({ id: "xfzprto3", defaultMessage: "Fly.io needs a card on the account; it covers {free, number, ::currency/USD precision-integer} of use a month on its free plan. The disk grows by itself up to 10 GB, at {disk, number, ::currency/USD} a month for each further GB." }, { free: 5, disk: RATES.diskGb });

  return {
    monthly: awake,
    currency: "USD",
    lines: [
      { label: speak(/* i18n: A line of what the hosted editor on Fly.io costs a month; its price follows. {gigabytes} is the computer's memory in GB (1 or 2). */ say({ id: "y4xge22u", defaultMessage: "Computer: 1 shared CPU, {gigabytes} GB memory, running all day" }, { gigabytes })), amount: machine },
      { label: speak(/* i18n: A line of what the hosted editor on Fly.io costs a month. {gigabytes} is the disk's size in GB. */ say({ id: "a21sylmo", defaultMessage: "Disk: {gigabytes} GB" }, { gigabytes: DISK_GB })), amount: disk },
      { label: speak(/* i18n: A line of what the hosted editor on Fly.io costs a month: the data it sends out. {gigabytes} is how much is assumed, in GB. */ say({ id: "fqbe9l1r", defaultMessage: "Outgoing data, about {gigabytes} GB" }, { gigabytes: ASSUMED_DATA_GB })), amount: data },
      { label: speak(/* i18n: A line of what the hosted editor on Fly.io costs a month (free): the certificates for its three addresses. */ say({ id: "ofndo9ww", defaultMessage: "Three HTTPS certificates (the first 10 are free)" })), amount: 0 },
      { label: speak(/* i18n: A line of what the hosted editor on Fly.io costs a month (free). */ say({ id: "akzx2hw0", defaultMessage: "Shared IPv4 and IPv6 addresses" })), amount: 0 },
    ],
    // i18n: Under the cost of the hosted editor on Fly.io: four sentences of their own, in this order (what it costs awake, whether it sleeps, the region the prices are for, the card and the disk). Change only the spaces between them, if your language puts none between sentences.
    note: speak(say({ id: "e42p7791", defaultMessage: "{awake} {sleep} {prices} {card}" }, { awake: awakeNote, sleep: sleepNote, prices: pricesNote, card: cardNote })),
    source: "https://docs.fly.io/about/pricing/",
    checked: "2026-11-23",
  };
}

// ─────────────────────────────────────────────────────────────── the API

interface FlyError {
  error?: string;
  status?: string;
}

interface FlyMachine {
  id: string;
  name?: string;
  state?: string;
  region?: string;
  instance_id?: string;
  version?: string;
  config?: Record<string, unknown> & { image?: string; metadata?: Record<string, string>; mounts?: Array<{ volume?: string }> };
}

interface FlyVolume {
  id: string;
  name?: string;
  state?: string;
  attached_machine_id?: string | null;
}

function flyFailure(response: ApiResponse<FlyError>, method: string, path: string, doing: Said, name?: string): HostingError {
  const detail = describe(method, path, response);
  const status = response.body?.status;

  if (response.status === 401) return new HostingError("unauthorized", say({ id: "dxmvv8eo", defaultMessage: "Fly.io didn't accept the access key. It may have been deleted or have expired. Create a new one and paste it here." }), detail);
  if (response.status === 403) return new HostingError("permission", say({ id: "uejl2xdf", defaultMessage: "Fly.io didn't let the access key {doing}. It needs an organization key: {orgTokenSteps}" }, { doing, orgTokenSteps: ORG_TOKEN_STEPS }), detail);
  if (status === "name_taken") return new HostingError("taken", say({ id: "wqasvs6n", defaultMessage: "The name “{name}” is taken on Fly.io — app names there are shared by everyone. Choose another name." }, { name: name ?? "" }), detail);
  if (status === "insufficient_capacity" || status === "volume_placement_capacity") return new HostingError("capacity", say({ id: "c24dwfaq", defaultMessage: "Fly.io has no room in that region right now. Choose another region and try again." }), detail);
  if (response.status === 429) return new HostingError("rate-limited", say({ id: "jfi3vc3a", defaultMessage: "Fly.io is asking for a pause. Wait a minute, then try again." }), detail);
  const message = response.body?.error;

  // i18n: {message} is Fly.io's own explanation, in English.
  if (message) return new HostingError("host", say({ id: "m8py7hle", defaultMessage: "Fly.io couldn't {doing}: “{message}”. Try again in a moment." }, { doing, message: message.slice(0, 200) }), detail);
  return new HostingError("host", say({ id: "geshrezm", defaultMessage: "Fly.io couldn't {doing}. Try again in a moment." }, { doing }), detail);
}

function fly<T>(ctx: EditorHostContext, key: string, method: string, path: string, init: { json?: unknown; query?: Record<string, string | undefined>; timeoutMs?: number } = {}): Promise<ApiResponse<T & FlyError>> {
  return apiRequest<T & FlyError>(ctx, "fly", NAME, { method, path, key, ...init });
}

async function flyOk<T>(ctx: EditorHostContext, key: string, method: string, path: string, doing: Said, init: { json?: unknown; query?: Record<string, string | undefined>; name?: string } = {}): Promise<T> {
  const response = await fly<T>(ctx, key, method, path, init);

  if (!response.ok) throw flyFailure(response, method, path, doing, init.name);
  return (response.body ?? ({} as T)) as T;
}

/** Deletes, treating "already gone" as done. */
async function flyDelete(ctx: EditorHostContext, key: string, path: string, doing: Said, query?: Record<string, string>): Promise<void> {
  const response = await fly<unknown>(ctx, key, "DELETE", path, query ? { query } : {});

  if (response.status === 404) return;
  if (!response.ok) throw flyFailure(response, "DELETE", path, doing);
}

const app = (name: string) => `v1/apps/${encodeURIComponent(name)}`;

async function keyOf(ctx: EditorHostContext): Promise<string> {
  const key = await ctx.secret("fly");

  if (!key) throw new HostingError("no-key", say({ id: "a680gu8r", defaultMessage: "Add a Fly.io access key first. Paste it in the setup, or start the app with FLY_API_TOKEN set." }));
  return key;
}

/** Whether Fly.io knows the key (GET /v1/tokens/current). Creates nothing. */
export async function checkFlyKey(ctx: EditorHostContext, key: string): Promise<Array<{ org_slug?: string; organization?: unknown; apps?: unknown[] }>> {
  const body = await flyOk<{ tokens?: Array<{ org_slug?: string; organization?: unknown; apps?: unknown[] }> }>(ctx, key, "GET", "v1/tokens/current", /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "p4cbd1yi", defaultMessage: "check the access key" }));

  return body.tokens ?? [];
}

/** The volume's name: at most 30 lowercase letters, digits and underscores. */
export function volumeName(name: string): string {
  return `${name.replace(/-/g, "_")}_data`.slice(0, 30);
}

/** The Cloudflare domain the three names can be added to by this app, or null (they are added by hand). */
export async function cloudflareDns(ctx: EditorHostContext, addresses: EditorAddresses): Promise<{ key: string; zone: CfZone } | null> {
  const key = await ctx.secret("cloudflare");

  if (!key) return null;
  try {
    const zones = await listZones(ctx, key);
    const zone = zones ? zoneFor(zones, addresses.editor) : null;

    if (!zone || [addresses.preview, addresses.live].some((host) => depthBelow(host, zone.name) < 1)) return null;
    return (await canReadDns(ctx, key, zone.id)) ? { key, zone } : null;
  } catch (error) {
    // A Cloudflare key that doesn't work only means the names are added by hand.
    if (error instanceof HostingError && (error.reason === "unauthorized" || error.reason === "permission")) return null;
    throw error;
  }
}

function dnsSteps(addresses: EditorAddresses, appName: string): ManualStep[] {
  const names = [addresses.editor, addresses.preview, addresses.live];

  return [
    ...names.map((host) => ({
      // i18n: A step to put the hosted editor on Fly.io when its DNS names are added by hand: its title. {host} is one of its addresses (cms.example.com).
      title: speak(say({ id: "xzp4m9wk", defaultMessage: "Add the DNS name {host}" }, { host })),
      // i18n: Under the step “Add the DNS name …”. {host} is the address; {target} the Fly.io address it points to (acme-editor.fly.dev). CNAME is a kind of DNS record; “DNS only” and “the grey cloud” are Cloudflare's own words on its screens.
      detail: speak(say({ id: "eiudu4bt", defaultMessage: "At the company that holds your domain, add a CNAME record for {host} pointing to {target}. If the domain is on Cloudflare, set it to “DNS only” (the grey cloud), so Fly.io can make its certificate." }, { host, target: `${appName}.fly.dev` })),
      copy: `${host}.  CNAME  ${appName}.fly.dev.`,
    })),
    {
      // i18n: The last step to put the hosted editor on Fly.io when its DNS names are added by hand: its title. Check is a button on the Online screen.
      title: speak(say({ id: "nd66q1xt", defaultMessage: "Then choose Check" })),
      // i18n: Under the step “Then choose Check”. {editor} is the hosted editor's address (cms.example.com). “First run” is the name of its one-time setup page.
      detail: speak(say({ id: "jefde51o", defaultMessage: "Once the three names lead to Fly.io (usually minutes, sometimes an hour), {editor} answers, the site is handed over and you get the first-run link." }, { editor: addresses.editor })),
    },
  ];
}

function machineConfig(input: { image: string; environment: Record<string, string>; volume: string; memory: 1024 | 2048; sleeps: boolean; name: string }): Record<string, unknown> {
  return {
    image: input.image,
    // Half the memory for the site's own preview and build, so a runaway build ends itself instead of the whole editor.
    env: { ...input.environment, GALLEY_PREVIEW_MEMORY_MB: String(input.memory / 2) },
    guest: { cpu_kind: "shared", cpus: 1, memory_mb: input.memory },
    mounts: [{ volume: input.volume, path: "/data", extend_threshold_percent: 80, add_size_gb: 1, size_gb_limit: DISK_LIMIT_GB }],
    services: [
      {
        protocol: "tcp",
        internal_port: INSTALL_PORT,
        autostop: input.sleeps ? "stop" : "off",
        autostart: true,
        min_machines_running: 0,
        ports: [
          { port: 80, handlers: ["http"], force_https: true },
          { port: 443, handlers: ["tls", "http"] },
        ],
        checks: [{ type: "http", method: "GET", path: "/healthz", interval: "15s", timeout: "5s", grace_period: "30s" }],
      },
    ],
    restart: { policy: "on-failure", max_retries: 5 },
    stop_config: { signal: "SIGTERM", timeout: "30s" },
    metadata: { [TAG_KEY]: input.name },
  };
}

function memoryOf(options: Record<string, string> | undefined): 1024 | 2048 {
  return options?.memory === "1024" ? 1024 : 2048;
}

const sleepsOf = (options: Record<string, string> | undefined) => options?.sleep !== "off";

/** Waits for the machine to reach `started` (at the given version), a minute at a time. */
async function waitStarted(ctx: EditorHostContext, key: string, appName: string, machine: string, version?: string): Promise<void> {
  const path = `${app(appName)}/machines/${encodeURIComponent(machine)}/wait`;

  for (let round = 0; round < WAIT_ROUNDS; round += 1) {
    const response = await fly<unknown>(ctx, key, "GET", path, { query: { state: "started", timeout: "60", ...(version ? { version } : {}) }, timeoutMs: 90_000 });

    if (response.ok) return;
    // 408: still not there after the minute the call waits.
    if (response.status !== 408) throw flyFailure(response, "GET", path, /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "mtqu7prr", defaultMessage: "wait for the editor's computer to start" }));
  }
  throw new HostingError("host", say({ id: "yj0ef9rv", defaultMessage: "Fly.io made the editor's computer, but it didn't start within five minutes. Its log in the Fly.io dashboard says why; remove it here and try again, or choose another region." }));
}

/** Everything the first screen shows of Fly.io, in the language of the request asking. */
function flyInfo(): EditorHost["info"] {
  return {
    id: "fly",
    name: NAME,
    // i18n: What the host Fly.io is, in the list of places the hosted editor can run.
    summary: speak(say({ id: "vv2s9gka", defaultMessage: "Runs the editor on a small computer of its own at Fly.io, with its own disk. Everything is created on your Fly.io account; your domain gives it its three addresses." })),
    kind: "managed",
    credentials: [
      {
        secret: "fly",
        // i18n: The name of the key the hosted editor's setup asks for, for Fly.io.
        label: speak(say({ id: "hfxtj60q", defaultMessage: "Fly.io access key" })),
        // i18n: Under the field for the Fly.io access key. “Organization token” is Fly.io's own name for it.
        help: speak(say({ id: "ug6zdcxb", defaultMessage: "Fly.io calls it an organization token. It lets this app create the editor's app, disk and computer in your organization. It's kept on this computer only." })),
        docsUrl: "https://docs.fly.io/security/tokens/",
        // Fly.io's own words for the token, as its dashboard shows them.
        permissions: ["Organization token (Tokens › Create Organization token)"],
        required: true,
      },
      {
        secret: "cloudflare",
        // i18n: The name of the optional key the hosted editor's setup asks for, on Fly.io and Google Cloud (an Optional badge follows it).
        label: speak(say({ id: "pcdzy91i", defaultMessage: "Cloudflare access key" })),
        // i18n: Under the field for the optional Cloudflare access key, on Fly.io and Google Cloud.
        help: speak(say({ id: "rgk6djze", defaultMessage: "When your domain is on Cloudflare, this key lets the app add the editor's three DNS names for you. Without it, you add them by hand." })),
        docsUrl: "https://developers.cloudflare.com/fundamentals/api/get-started/create-token/",
        // Cloudflare's own names for the permissions, as its screens show them.
        permissions: ["Zone › DNS › Edit", "Zone › Zone › Read"],
        required: false,
      },
    ],
    cost: flyCost(2048, true),
    options: [
      {
        key: "memory",
        // i18n: A choice when putting the editor on Fly.io: how much memory its computer has.
        label: speak(say({ id: "gnzg7dkg", defaultMessage: "Memory" })),
        // i18n: Under the choice “Memory”. The site's preview is the site as it will look, which the editor runs.
        help: speak(say({ id: "pizhu9a7", defaultMessage: "The editor runs the site's own preview, which needs room." })),
        choices: [
          { value: "2048", label: speak(/* i18n: An answer to “Memory”: 2 GB, and its note. The site's preview is the site as it will look, which the editor runs. */ say({ id: "oy54n81s", defaultMessage: "2 GB" })), note: speak(/* i18n: The note under the answer “2 GB” to “Memory”. */ say({ id: "e0tm89fp", defaultMessage: "Recommended: a site's preview needs it" })) },
          { value: "1024", label: speak(/* i18n: An answer to “Memory”: 1 GB, and its note. */ say({ id: "jxsjebhf", defaultMessage: "1 GB" })), note: speak(/* i18n: The note under the answer “1 GB” to “Memory”. */ say({ id: "h1tkc5a4", defaultMessage: "Cheaper; a larger site's preview may run out of room" })) },
        ],
        default: "2048",
      },
      {
        key: "sleep",
        // i18n: A choice when putting the editor on Fly.io: whether its computer stops while nobody has the editor open.
        label: speak(say({ id: "pxuyu149", defaultMessage: "Sleep while nobody is using it" })),
        // i18n: Under the choice “Sleep while nobody is using it”.
        help: speak(say({ id: "by53a8zi", defaultMessage: "It stops when nobody has it open and starts again on the next visit, which then takes a few seconds. It costs much less this way." })),
        choices: [
          { value: "on", label: speak(/* i18n: An answer to “Sleep while nobody is using it”, and its note. */ say({ id: "qymriuyf", defaultMessage: "Sleep while unused" })), note: speak(/* i18n: The note under the answer “Sleep while unused”. */ say({ id: "o1kq3nlu", defaultMessage: "The first visit after a sleep takes a few seconds" })) },
          { value: "off", label: speak(/* i18n: An answer to “Sleep while nobody is using it”, and its note. */ say({ id: "klz5qcja", defaultMessage: "Stay awake" })), note: speak(/* i18n: The note under the answer “Stay awake”. */ say({ id: "rillrn10", defaultMessage: "Answers at once; costs the full month" })) },
        ],
        default: "on",
      },
    ],
    docsUrl: "https://docs.fly.io/machines/api/",
  };
}

export function createFlyHost(): EditorHost {
  return {
    id: "fly",
    name: NAME,
    apis: { fly: FLY_API, cloudflare: CLOUDFLARE_API },
    // A getter: said in the language of the request reading it.
    get info(): EditorHost["info"] {
      return flyInfo();
    },


    async inspect(ctx) {
      const key = await ctx.secret("fly");
      const gaps: EditorHostGap[] = [];
      const accounts: Array<{ id: string; name: string }> = [];

      if (!key) gaps.push({ what: speak(/* i18n: What stops the hosted editor's setup on Fly.io: no key yet. How to make one follows. */ say({ id: "vzw5r6mx", defaultMessage: "There's no Fly.io access key yet." })), where: speak(ORG_TOKEN_STEPS), url: DASHBOARD, blocking: true });
      else {
        for (const token of await checkFlyKey(ctx, key)) {
          if (!token.org_slug) continue;
          if (Array.isArray(token.apps) && token.apps.length > 0) {
            gaps.push({ what: speak(/* i18n: What stops the hosted editor's setup on Fly.io: the key is limited to some apps. How to make the right one follows. */ say({ id: "wa3l38v0", defaultMessage: "This Fly.io key may only manage particular apps, so it can't create the editor's own." })), where: speak(ORG_TOKEN_STEPS), url: DASHBOARD, blocking: true });
            continue;
          }
          const name = typeof token.organization === "string" && token.organization.trim() ? token.organization.trim() : token.org_slug;

          if (!accounts.some((account) => account.id === token.org_slug)) accounts.push({ id: token.org_slug, name });
        }
        for (const account of accounts) {
          const response = await fly<unknown>(ctx, key, "GET", "v1/apps", { query: { org_slug: account.id } });

          if (response.status === 403) gaps.push({ what: speak(/* i18n: What stops the hosted editor's setup on Fly.io. {organization} is the name of an organization on Fly.io. How to make the right key follows. */ say({ id: "ea2qj8qv", defaultMessage: "This Fly.io key can't see the apps of “{organization}”, so it can't create one there." }, { organization: account.name })), where: speak(ORG_TOKEN_STEPS), url: DASHBOARD, blocking: true });
          else if (!response.ok) throw flyFailure(response, "GET", "v1/apps", /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "p9eojuos", defaultMessage: "list the organization's apps" }));
        }
      }
      const cfKey = await ctx.secret("cloudflare");
      let domains: Array<{ id: string; name: string }> = [];

      if (cfKey) {
        try {
          const cloudflare = await inspectCloudflare(ctx, cfKey, false);

          domains = cloudflare.domains;
          gaps.push(...cloudflare.gaps.map((gap) => ({ ...gap, blocking: false })));
        } catch (error) {
          if (!(error instanceof HostingError) || (error.reason !== "unauthorized" && error.reason !== "permission")) throw error;
          gaps.push({
            // i18n: A note on the hosted editor's connect step, when the optional Cloudflare key was refused: the three addresses' DNS names are then added by hand.
            what: speak(say({ id: "bklgdxmb", defaultMessage: "Cloudflare didn't accept its key, so the three DNS names will be added by hand." })),
            // i18n: Follows “Cloudflare didn't accept its key…”. “Zone › DNS › Edit” is a permission's name on Cloudflare's screens: keep it as Cloudflare writes it.
            where: speak(say({ id: "ksde3fyk", defaultMessage: "Paste a new Cloudflare key with Zone › DNS › Edit to have them added for you." })),
            url: "https://dash.cloudflare.com/profile/api-tokens",
            blocking: false,
          });
        }
      }
      return { accounts, regions: flyRegions(), domains, gaps };
    },

    async plan(ctx, request, input) {
      const key = await keyOf(ctx);
      const problems: PlanProblem[] = [];
      const region = request.options?.region?.trim() || FLY_DEFAULT_REGION;
      const memory = memoryOf(request.options);
      const sleeps = sleepsOf(request.options);
      const place = flyRegionName(region);

      if (!request.account) problems.push({ message: /* i18n: A problem in the plan for the hosted editor on Fly.io: no organization was chosen. */ say({ id: "wo3jupqk", defaultMessage: "Choose the Fly.io organization the editor goes in." }) });
      if (!/^[a-z]{3}$/.test(region)) {
        problems.push({
          // i18n: A problem in the plan. {region} is what was sent as a Fly.io region's code.
          message: say({ id: "iq6hj31o", defaultMessage: "“{region}” isn't a Fly.io region." }, { region }),
          // i18n: How to fix “… isn't a Fly.io region.”
          fix: say({ id: "uv80f4u0", defaultMessage: "Choose one from the list." }),
        });
      }
      const existing = await fly<{ organization?: { slug?: string } }>(ctx, key, "GET", app(request.name));

      if (existing.ok) {
        problems.push({
          // i18n: A problem in the plan. {name} is the hosted editor's short name (“acme-editor”).
          message: say({ id: "njpysmjr", defaultMessage: "There's already an app called “{name}” on your Fly.io account." }, { name: request.name }),
          // i18n: How to fix a name that is already taken on the host.
          fix: say({ id: "pyz7wi71", defaultMessage: "Choose another name." }),
        });
      }
      else if (existing.status !== 404) throw flyFailure(existing, "GET", app(request.name), /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "a1h354qm", defaultMessage: "look up the name" }));
      const dns = await cloudflareDns(ctx, input.addresses);
      const names = [input.addresses.editor, input.addresses.preview, input.addresses.live];

      if (dns) {
        for (const host of names) {
          if ((await recordsNamed(ctx, dns.key, dns.zone.id, host)).length > 0) {
            problems.push({
              // i18n: A problem in the plan. {host} is one of the hosted editor's addresses (cms.example.com).
              message: say({ id: "hpsczxtb", defaultMessage: "There's already a DNS record for {host} on Cloudflare." }, { host }),
              // i18n: How to fix “There's already a DNS record for … on Cloudflare.”
              fix: say({ id: "q00i131y", defaultMessage: "Choose another address, or delete that record on Cloudflare first." }),
            });
          }
        }
      }
      const gigabytes = memory / 1024;
      const resources: RecordedResource[] = [
        { kind: "app", id: "", name: request.name, detail: /* i18n: What the plan will create on Fly.io: the app. {address} is its own Fly.io address (acme-editor.fly.dev). */ say({ id: "bz3y9brz", defaultMessage: "The editor's app, also reachable at {address}" }, { address: `${request.name}.fly.dev` }) },
        { kind: "ip", id: "", name: "shared IPv4", detail: /* i18n: What the plan will create on Fly.io: an internet address shared with other apps. */ say({ id: "os2sklcn", defaultMessage: "A shared IPv4 address (free)" }) },
        { kind: "ip", id: "", name: "IPv6", namedInDetail: true, detail: /* i18n: What the plan will create on Fly.io: an internet address of the app's own. Keep “IPv6”: the list shows no other name for it. */ say({ id: "zpc4vufk", defaultMessage: "An IPv6 address of its own (free)" }) },
        {
          kind: "volume",
          id: "",
          name: volumeName(request.name),
          // i18n: What the plan will create on Fly.io: the disk. {gigabytes} is its size in GB, {limit} the most it grows to in GB; {region} is a place (Ashburn, Virginia (US)).
          detail: say({ id: "lzyiurd1", defaultMessage: "A {gigabytes} GB disk in {region} for everything the editor keeps; it grows by itself up to {limit} GB, and Fly.io copies it daily, keeping 7 days" }, { gigabytes: DISK_GB, region: place, limit: DISK_LIMIT_GB }),
        },
        {
          kind: "machine",
          id: "",
          name: request.name,
          detail: sleeps
            ? /* i18n: What the plan will create on Fly.io: the computer, which sleeps while unused. {gigabytes} is its memory in GB (1 or 2); {region} is a place (Ashburn, Virginia (US)). */ say({ id: "w8qg7e8j", defaultMessage: "1 shared CPU, {gigabytes} GB memory, in {region}; sleeps while nobody is using it" }, { gigabytes, region: place })
            : /* i18n: What the plan will create on Fly.io: the computer, which stays awake. {gigabytes} is its memory in GB (1 or 2); {region} is a place (Ashburn, Virginia (US)). */ say({ id: "p5gfqtl8", defaultMessage: "1 shared CPU, {gigabytes} GB memory, in {region}; always awake" }, { gigabytes, region: place }),
        },
        ...names.map((host) => ({ kind: "certificate", id: "", name: host, detail: /* i18n: What the plan will create on Fly.io: a certificate. {host} is one of the hosted editor's addresses (cms.example.com). */ say({ id: "gfd740z9", defaultMessage: "HTTPS certificate for {host}" }, { host }) })),
        ...(dns
          ? names.map((host) => ({
              kind: "dns-record",
              id: "",
              name: host,
              // i18n: What the plan will create on Cloudflare: a DNS name. {host} is one of the hosted editor's addresses; {target} its Fly.io address (acme-editor.fly.dev). “DNS only” is Cloudflare's own setting.
              detail: say({ id: "ccsm8n79", defaultMessage: "{host} → {target} (DNS only), on Cloudflare" }, { host, target: `${request.name}.fly.dev` }),
            }))
          : []),
      ];

      return { resources, cost: flyCost(memory, sleeps), steps: dns ? [] : dnsSteps(input.addresses, request.name), files: [], problems };
    },

    async create(ctx, input) {
      const key = await keyOf(ctx);
      const { request, plan } = input;
      const name = request.name;
      const region = request.options?.region?.trim() || FLY_DEFAULT_REGION;
      const memory = memoryOf(request.options);
      const sleeps = sleepsOf(request.options);

      input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor is put online on Fly.io. */ say({ id: "k5ecfrfk", defaultMessage: "Creating the app on Fly.io…" })), progress: 0.05 });
      const created = await flyOk<{ id?: string }>(ctx, key, "POST", "v1/apps", /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "bm1t0wgi", defaultMessage: "create the app" }), { json: { app_name: name, name, org_slug: request.account }, name });

      await input.onResource({ kind: "app", id: created.id ?? name, name, detail: /* i18n: What was created on Fly.io, as the removal lists it later: the app. {organization} is the Fly.io organization's short name. */ say({ id: "e1ghz3h6", defaultMessage: "In the organization {organization}" }, { organization: request.account }), organization: request.account });
      input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor is put online on Fly.io: its app gets its internet addresses. */ say({ id: "kou2ziob", defaultMessage: "Giving it its public addresses…" })), progress: 0.15 });
      for (const [type, label] of [["shared_v4", "shared IPv4"], ["v6", "IPv6"]] as const) {
        const ip = await flyOk<{ ip?: string; address?: string }>(ctx, key, "POST", `${app(name)}/ip_assignments`, /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "gcct3a0w", defaultMessage: "give the app a public address" }), { json: { type } });
        const address = ip.ip ?? ip.address;

        if (!address) throw new HostingError("host", say({ id: "peww3wd8", defaultMessage: "Fly.io didn't say which address it gave the app. Remove it here and try again." }), `POST ip_assignments ${type} returned no ip`);
        await input.onResource({ kind: "ip", id: address, name: label });
      }
      input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor is put online on Fly.io. */ say({ id: "l8wdkz6a", defaultMessage: "Creating its disk…" })), progress: 0.25 });
      const volume = await flyOk<FlyVolume>(ctx, key, "POST", `${app(name)}/volumes`, /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "tb1ymue7", defaultMessage: "create the disk" }), {
        json: { name: volumeName(name), region, size_gb: DISK_GB, encrypted: true, snapshot_retention: 7, auto_backup_enabled: true },
      });

      if (!volume.id) throw new HostingError("host", say({ id: "jvdx3242", defaultMessage: "Fly.io didn't say which disk it made. Remove it here and try again." }), "POST volumes returned no id");
      await input.onResource({ kind: "volume", id: volume.id, name: volumeName(name), detail: /* i18n: What was created on Fly.io, as the removal lists it later: the disk. {gigabytes} is its size in GB; {region} is a place (Ashburn, Virginia (US)). */ say({ id: "w1o07qs2", defaultMessage: "{gigabytes} GB in {region}" }, { gigabytes: DISK_GB, region: flyRegionName(region) }) });
      input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor is put online on Fly.io. */ say({ id: "m1ldin02", defaultMessage: "Starting the editor's computer…" })), progress: 0.4 });
      const machine = await flyOk<FlyMachine>(ctx, key, "POST", `${app(name)}/machines`, /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "pukn00tq", defaultMessage: "start the editor's computer" }), {
        json: { name, region, config: machineConfig({ image: plan.image, environment: input.environment, volume: volume.id, memory, sleeps, name }) },
      });

      if (!machine.id) throw new HostingError("host", say({ id: "fytn6215", defaultMessage: "Fly.io didn't say which computer it made. Remove it here and try again." }), "POST machines returned no id");
      await input.onResource({ kind: "machine", id: machine.id, name, detail: /* i18n: What was created on Fly.io, as the removal lists it later: the computer. {gigabytes} is its memory in GB (1 or 2); {region} is a place (Ashburn, Virginia (US)). */ say({ id: "vvlhu5wr", defaultMessage: "{gigabytes} GB in {region}" }, { gigabytes: memory / 1024, region: flyRegionName(region) }) });
      await waitStarted(ctx, key, name, machine.id);
      const names = [plan.addresses.editor, plan.addresses.preview, plan.addresses.live];

      for (const [index, host] of names.entries()) {
        input.onProgress({ detail: speak(/* i18n: A job's progress line. {host} is one of the hosted editor's addresses (cms.example.com). */ say({ id: "e085zl7s", defaultMessage: "Asking for the HTTPS certificate for {host}…" }, { host })), progress: 0.6 + index * 0.05 });
        await flyOk(ctx, key, "POST", `${app(name)}/certificates/acme`, /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. {host} is a web address's host name. */ say({ id: "eh6atcfn", defaultMessage: "ask for the certificate for {host}" }, { host }), { json: { hostname: host } });
        await input.onResource({ kind: "certificate", id: host, name: host });
      }
      if (plan.resources.some((resource) => resource.kind === "dns-record")) {
        const dns = await cloudflareDns(ctx, plan.addresses);

        if (!dns) throw new HostingError("permission", say({ id: "gy7mm9yl", defaultMessage: "The Cloudflare key can no longer add the DNS names. Add them by hand (see the steps), or paste a key with Zone › DNS › Edit and remove and create again." }));
        for (const [index, host] of names.entries()) {
          input.onProgress({ detail: speak(/* i18n: A job's progress line. {host} is one of the hosted editor's addresses (cms.example.com). */ say({ id: "kf7dfozp", defaultMessage: "Adding the DNS name {host} on Cloudflare…" }, { host })), progress: 0.8 + index * 0.05 });
          const record = await createRecord(ctx, dns.key, dns.zone, { name: host, content: `${name}.fly.dev`, proxied: false, comment: recordComment(name) });

          await input.onResource({ kind: "dns-record", id: recordResourceId(dns.zone.id, record.id), name: host, detail: /* i18n: What was created on Cloudflare, as the removal lists it later. {host} is one of the hosted editor's addresses; {target} its Fly.io address (acme-editor.fly.dev); {zone} the domain (example.com). */ say({ id: "zpq51ukc", defaultMessage: "{host} → {target}, on {zone}" }, { host, target: `${name}.fly.dev`, zone: dns.zone.name }) });
        }
      }
      input.onProgress({ detail: speak(/* i18n: A job's progress line once everything for the hosted editor exists on Fly.io. */ say({ id: "zitb670l", defaultMessage: "Everything is created on Fly.io." })), progress: 1 });
    },

    async pending(_ctx, record) {
      const steps = record.resources.some((resource) => resource.kind === "dns-record") ? [] : dnsSteps(record.addresses, record.name);

      return { steps, files: [] };
    },

    async upgrade(ctx, record, input) {
      const key = await keyOf(ctx);
      const machineId = record.resources.find((resource) => resource.kind === "machine")?.id;

      if (!machineId) throw new HostingError("not-found", say({ id: "fe5twr1o", defaultMessage: "The editor's computer isn't in this computer's record, so it can't be upgraded from here." }));
      const path = `${app(record.name)}/machines/${encodeURIComponent(machineId)}`;

      input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor on Fly.io is upgraded. */ say({ id: "z49vhpm2", defaultMessage: "Reading the editor's settings on Fly.io…" })), progress: 0.1 });
      const current = await flyOk<FlyMachine>(ctx, key, "GET", path, /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "cakbaq12", defaultMessage: "read the editor's computer" }));
      const version = current.version ?? current.instance_id;

      if (!current.config) throw new HostingError("host", say({ id: "nltlqmt3", defaultMessage: "Fly.io didn't send the editor's settings, so nothing was changed. Try again." }), "GET machine returned no config");
      input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor is upgraded. {image} is the name and version of what it will run (ghcr.io/…:0.5.1). */ say({ id: "koyhzgx7", defaultMessage: "Moving it to {image}…" }, { image: input.image })), progress: 0.3 });
      // The config is replaced whole: everything as it is, with the new image. `current_version` refuses if it changed meanwhile.
      const updated = await flyOk<FlyMachine>(ctx, key, "POST", path, /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "jm6ogry3", defaultMessage: "move the editor to the new version" }), { json: { config: { ...current.config, image: input.image }, ...(version ? { current_version: version } : {}) } });

      input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor is upgraded: its computer restarts. */ say({ id: "uygrfrag", defaultMessage: "Waiting for it to start again…" })), progress: 0.6 });
      await waitStarted(ctx, key, record.name, machineId, updated.version ?? updated.instance_id);
    },

    async backup(ctx, record) {
      const key = await keyOf(ctx);
      const volume = record.resources.find((resource) => resource.kind === "volume");

      if (!volume) throw new HostingError("not-found", say({ id: "jsqwwth4", defaultMessage: "The editor's disk isn't in this computer's record, so it can't be copied from here." }));
      const snapshot = await flyOk<{ id?: string; snapshot_id?: string }>(ctx, key, "POST", `${app(record.name)}/volumes/${encodeURIComponent(volume.id)}/snapshots`, /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "l2kuogrn", defaultMessage: "copy the editor's disk" }), { json: {} });

      return {
        kind: "snapshot",
        snapshot: snapshot.id ?? snapshot.snapshot_id ?? "",
        // i18n: After Back up, for the hosted editor on Fly.io. “Install” is the name of a page in that editor.
        message: speak(say({ id: "opkzjijc", defaultMessage: "Fly.io is copying the editor's disk now. It keeps the copy for 7 days, next to its daily ones; a copy is put back on Fly.io. To keep one of your own, download a backup from the editor's Install page." })),
      };
    },

    async removal(ctx, record) {
      const key = await keyOf(ctx);
      const resources: RecordedResource[] = [];
      const skipped: Array<{ resource: RecordedResource; reason: string }> = [];
      const ours = { machines: new Set<string>(), volumes: new Set<string>() };
      const changedInside: string[] = [];
      /** Machines that will go (or are gone): a disk attached to any other one must stay. */
      const leaving = new Set<string>();
      let appResource: RecordedResource | null = null;
      const appGone = { value: false };

      for (const resource of record.resources) {
        if (resource.kind === "machine") ours.machines.add(resource.id);
        if (resource.kind === "volume") ours.volumes.add(resource.id);
      }
      const appInfo = await fly<{ id?: string; name?: string; organization?: { slug?: string } }>(ctx, key, "GET", app(record.name));

      if (appInfo.status === 404) appGone.value = true;
      else if (!appInfo.ok) throw flyFailure(appInfo, "GET", app(record.name), /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "rmh4w09l", defaultMessage: "look up the app" }));
      // Machines first: whether a disk can go depends on the machine using it.
      const checkOrder = [...record.resources].sort((a, b) => Number(b.kind === "machine") - Number(a.kind === "machine"));

      for (const resource of checkOrder) {
        const gone = (reason: Said = ALREADY_GONE) => skipped.push({ resource, reason: speak(reason) });

        if (resource.kind === "app") {
          appResource = resource;
          continue;
        }
        if (resource.kind === "dns-record") {
          const ids = splitRecordId(resource.id);
          const cfKey = await ctx.secret("cloudflare");

          if (!ids || !cfKey) {
            skipped.push({ resource, reason: speak(NO_CLOUDFLARE_KEY) });
            continue;
          }
          const found = await readRecord(ctx, cfKey, ids.zoneId, ids.recordId);

          if (!found) gone();
          else if (found.comment !== recordComment(record.name)) skipped.push({ resource, reason: speak(NOTE_CHANGED) });
          else if (found.content !== `${record.name}.fly.dev` || found.name !== resource.name) skipped.push({ resource, reason: speak(POINTS_ELSEWHERE) });
          else resources.push(resource);
          continue;
        }
        if (appGone.value) {
          gone(/* i18n: Why removing the hosted editor on Fly.io leaves something alone: the app holding it was deleted already. */ say({ id: "ug6cgyfj", defaultMessage: "It went with the app, which is already gone." }));
          continue;
        }
        if (resource.kind === "machine") {
          const response = await fly<FlyMachine>(ctx, key, "GET", `${app(record.name)}/machines/${encodeURIComponent(resource.id)}`);

          if (response.status === 404 || response.body?.state === "destroyed") {
            leaving.add(resource.id);
            gone();
          } else if (!response.ok) throw flyFailure(response, "GET", "machines/:id", /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "cakbaq12", defaultMessage: "read the editor's computer" }));
          else if (response.body?.config?.metadata?.[TAG_KEY] !== record.name) {
            skipped.push({ resource, reason: speak(/* i18n: Why removing the hosted editor on Fly.io leaves its computer alone: the label this app put on it was edited. */ say({ id: "cvtljcga", defaultMessage: "Its label on Fly.io was changed, so it may belong to something else now." })) });
            changedInside.push(resource.kind);
          } else {
            leaving.add(resource.id);
            resources.push(resource);
          }
        } else if (resource.kind === "volume") {
          const response = await fly<FlyVolume>(ctx, key, "GET", `${app(record.name)}/volumes/${encodeURIComponent(resource.id)}`);

          if (response.status === 404 || response.body?.state === "destroyed" || response.body?.state === "pending_destroy") gone();
          else if (!response.ok) throw flyFailure(response, "GET", "volumes/:id", /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "euf5sqn6", defaultMessage: "read the editor's disk" }));
          else if (response.body?.name !== resource.name) {
            skipped.push({ resource, reason: speak(renamed(response.body?.name ?? "")) });
            changedInside.push(resource.kind);
          } else if (response.body?.attached_machine_id && !leaving.has(response.body.attached_machine_id)) {
            skipped.push({
              resource,
              reason: ours.machines.has(response.body.attached_machine_id)
                ? speak(/* i18n: Why removing the hosted editor on Fly.io leaves its disk alone. */ say({ id: "ejw3ngc5", defaultMessage: "The editor's computer that uses it was left alone, so its disk is too." }))
                : speak(/* i18n: Why removing the hosted editor on Fly.io leaves its disk alone. */ say({ id: "lalw2ryf", defaultMessage: "Another computer uses it now." })),
            });
            changedInside.push(resource.kind);
          } else resources.push(resource);
        } else if (resource.kind === "ip") {
          const response = await fly<{ ips?: Array<{ ip?: string }> }>(ctx, key, "GET", `${app(record.name)}/ip_assignments`);

          if (!response.ok) throw flyFailure(response, "GET", "ip_assignments", /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "i58iak69", defaultMessage: "list the app's addresses" }));
          if ((response.body?.ips ?? []).some((entry) => entry.ip === resource.id)) resources.push(resource);
          else gone();
        } else if (resource.kind === "certificate") {
          const response = await fly<unknown>(ctx, key, "GET", `${app(record.name)}/certificates/${encodeURIComponent(resource.id)}`);

          if (response.status === 404) gone();
          else if (!response.ok) throw flyFailure(response, "GET", "certificates/:hostname", /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "u9pdst5w", defaultMessage: "read a certificate" }));
          else resources.push(resource);
        } else {
          skipped.push({ resource, reason: speak(UNKNOWN_KIND) });
        }
      }
      if (appResource) {
        if (appGone.value) skipped.push({ resource: appResource, reason: speak(ALREADY_GONE) });
        else {
          // Deleting the app deletes everything in it: only when it holds nothing but what was created here.
          const [machines, volumes] = await Promise.all([
            fly<FlyMachine[]>(ctx, key, "GET", `${app(record.name)}/machines`),
            fly<FlyVolume[]>(ctx, key, "GET", `${app(record.name)}/volumes`),
          ]);

          if (!machines.ok) throw flyFailure(machines as ApiResponse<FlyError>, "GET", "machines", /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "iu4tjvrh", defaultMessage: "list the app's computers" }));
          if (!volumes.ok) throw flyFailure(volumes as ApiResponse<FlyError>, "GET", "volumes", /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "hxnab201", defaultMessage: "list the app's disks" }));
          const foreign = [
            ...((Array.isArray(machines.body) ? machines.body : []) as FlyMachine[])
              .filter((machine) => machine.state !== "destroyed" && !ours.machines.has(machine.id))
              .map((machine) => /* i18n: One thing in a Fly.io app that this app didn't create, in a list of them. {name} is its name on Fly.io. */ say({ id: "tl3ggzqd", defaultMessage: "a computer ({name})" }, { name: machine.name ?? machine.id })),
            ...((Array.isArray(volumes.body) ? volumes.body : []) as FlyVolume[])
              .filter((volume) => volume.state !== "destroyed" && volume.state !== "pending_destroy" && !ours.volumes.has(volume.id))
              .map((volume) => /* i18n: One thing in a Fly.io app that this app didn't create, in a list of them. {name} is its name on Fly.io. */ say({ id: "f7iyyul1", defaultMessage: "a disk ({name})" }, { name: volume.name ?? volume.id })),
          ];

          if (appInfo.body?.organization?.slug && appInfo.body.organization.slug !== record.account) skipped.push({ resource: appResource, reason: speak(/* i18n: Why removing the hosted editor on Fly.io leaves its app alone. */ say({ id: "jsu69fy2", defaultMessage: "It's in another organization now." })) });
          else if (appInfo.body?.id && appResource.id !== appResource.name && appInfo.body.id !== appResource.id) skipped.push({ resource: appResource, reason: speak(/* i18n: Why removing the hosted editor on Fly.io leaves its app alone: another app now has the name. */ say({ id: "r1xno8v0", defaultMessage: "An app with that name exists, but it isn't the one created here." })) });
          else if (foreign.length > 0) {
            skipped.push({
              resource: appResource,
              // i18n: Why removing the hosted editor on Fly.io leaves its app alone. {things} lists what this app didn't create (“a computer (web-1) and a disk (data)”); {count} is how many there are.
              reason: speak(say({ id: "rh99twth", defaultMessage: "{count, plural, =1 {It now also holds {things}, which wasn't created here; deleting the app would delete it too.} other {It now also holds {things}, which weren't created here; deleting the app would delete them too.}}" }, { count: foreign.length, things: spokenList(foreign) })),
            });
          } else if (changedInside.length > 0) skipped.push({ resource: appResource, reason: speak(/* i18n: Why removing the hosted editor on Fly.io leaves its app alone. */ say({ id: "tm6tt615", defaultMessage: "Something in it was changed since it was created; deleting the app would delete that too." })) });
          else resources.unshift(appResource);
        }
      }
      // Keep the record's order (oldest first), so removing can go newest first.
      const order = new Map(record.resources.map((resource, index) => [resource, index]));

      return { resources: resources.sort((a, b) => order.get(a)! - order.get(b)!), skipped };
    },

    async remove(ctx, record, input) {
      const key = await keyOf(ctx);
      const appName = record.name;

      for (const resource of [...record.resources].reverse()) {
        if (resource.kind === "dns-record") {
          const ids = splitRecordId(resource.id);
          const cfKey = await ctx.secret("cloudflare");

          input.onProgress({ detail: speak(/* i18n: A job's progress line while removing the hosted editor. {host} is one of its addresses (cms.example.com). */ say({ id: "m9x8d0hp", defaultMessage: "Deleting the DNS name {host} on Cloudflare…" }, { host: resource.name })) });
          if (ids && cfKey) await deleteRecord(ctx, cfKey, ids.zoneId, ids.recordId, resource.name);
        } else if (resource.kind === "certificate") {
          input.onProgress({ detail: speak(/* i18n: A job's progress line while removing the hosted editor. {host} is one of its addresses (cms.example.com). */ say({ id: "u4xsj025", defaultMessage: "Deleting the certificate for {host}…" }, { host: resource.name })) });
          await flyDelete(ctx, key, `${app(appName)}/certificates/${encodeURIComponent(resource.id)}`, /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. {host} is a web address's host name. */ say({ id: "v7gsb1to", defaultMessage: "delete the certificate for {host}" }, { host: resource.name }));
        } else if (resource.kind === "machine") {
          input.onProgress({ detail: speak(/* i18n: A job's progress line while removing the hosted editor on Fly.io. */ say({ id: "dublq52k", defaultMessage: "Stopping and deleting the editor's computer…" })) });
          await flyDelete(ctx, key, `${app(appName)}/machines/${encodeURIComponent(resource.id)}`, /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "g9fpghdj", defaultMessage: "delete the editor's computer" }), { force: "true" });
        } else if (resource.kind === "volume") {
          input.onProgress({ detail: speak(/* i18n: A job's progress line while removing the hosted editor. */ say({ id: "gplsee4z", defaultMessage: "Deleting the editor's disk…" })) });
          await flyDelete(ctx, key, `${app(appName)}/volumes/${encodeURIComponent(resource.id)}`, /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "oir65ziy", defaultMessage: "delete the editor's disk" }));
        } else if (resource.kind === "ip") {
          const which: "v4" | "v6" | "other" = resource.name === "shared IPv4" ? "v4" : resource.name === "IPv6" ? "v6" : "other";

          input.onProgress({ detail: speak(/* i18n: A job's progress line while removing the hosted editor on Fly.io: one of its internet addresses goes back to Fly.io. {name} is that address's name on the record. */ say({ id: "iybmzb2o", defaultMessage: "{which, select, v4 {Giving back the shared IPv4 address…} v6 {Giving back the IPv6 address…} other {Giving back the {name} address…}}" }, { which, name: resource.name })) });
          await flyDelete(ctx, key, `${app(appName)}/ip_assignments/${encodeURIComponent(resource.id)}`, /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "vhn42rc9", defaultMessage: "give back an address" }));
        } else if (resource.kind === "app") {
          input.onProgress({ detail: speak(/* i18n: A job's progress line while removing the hosted editor on Fly.io. */ say({ id: "rmwtfant", defaultMessage: "Deleting the app…" })) });
          await flyDelete(ctx, key, app(appName), /* i18n: A step, after “Fly.io couldn't”: lower case, in the infinitive. */ say({ id: "z49i3tg9", defaultMessage: "delete the app" }), { force: "true" });
        } else continue;
        await input.onRemoved(resource);
      }
    },
  };
}
