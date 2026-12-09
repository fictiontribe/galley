/**
 * Google Cloud: a Compute Engine virtual machine with its own disk, on the
 * person's own project, running the same hardened compose recipe "Any server
 * with Docker" writes (the editor and Caddy for HTTPS) — made through
 * Google's API with a service account's JSON key (gcp-api.ts). The facts
 * this relies on, and the pages they come from, are in docs/cloud-install.md.
 *
 * `create`, in order, each thing recorded the moment Google accepts it:
 *   1. POST global/networks            a network of its own (custom subnets)
 *   2. POST regions/:r/subnetworks     its one subnet
 *   3. POST global/firewalls           ports 80 and 443 (tcp; udp 443) to the
 *                                      machine's network tag; no SSH rule
 *   4. POST regions/:r/addresses       a fixed address (then setLabels: Google
 *                                      documents labels on addresses as set
 *                                      only that way)
 *   5. POST zones/:z/instances         Ubuntu 24.04, a balanced boot disk,
 *                                      the fixed address, the tag, labels, no
 *                                      service account, Shielded VM, and a
 *                                      `startup-script` that installs Docker,
 *                                      writes the recipe's `caddy` files and
 *                                      starts them — on every boot, holding
 *                                      no secret; then wait until RUNNING
 *   6. with a Cloudflare key that may edit the domain: three DNS-only A
 *      records to the fixed address, each with a comment naming the install;
 *      otherwise the person adds them (the plan's steps) and `check` finishes.
 * Every operation is waited on until DONE before the next step.
 *
 * Networks, subnets and firewall rules can't carry labels: their name and a
 * description naming the install tag them. Everything else is labelled
 * `<slug>-install=<name>`. Removing deletes, newest first in an order Google
 * accepts: the DNS records, the machine (its disk goes with it), the disk if
 * it stayed, the address, the firewall rule, the subnet, the network — each
 * only after checking it still is what was created; snapshots made by Back up
 * are kept.
 */
import { PRODUCT } from "../brand";
import { CLOUDFLARE_API, createRecord, deleteRecord, readRecord, recordResourceId, recordsNamed, splitRecordId } from "./cloudflare-api";
import { inspectCloudflare } from "./cloudflare";
import { scrubHostingError, HostingError } from "./errors";
import { cloudflareDns } from "./fly";
import {
  checkGcpKey,
  disabledApi,
  GCP_APIS,
  GCP_PERMISSIONS,
  GCP_ROLES,
  gcpClient,
  gcpFailure,
  gcpSecrets,
  grantSteps,
  iamPage,
  lastPart,
  waitOperation,
  type GcpClient,
  type GcpThing,
  type GcpOperation,
  type GoogleError,
} from "./gcp-api";
import type { ApiResponse } from "./http";
import { recipeFiles } from "./recipe";
import { recordComment } from "./tag";
import type { CostEstimate, EditorAddresses, EditorHost, EditorHostContext, EditorHostGap, HostedEditorRecord, PlanProblem, RecordedResource, ManualStep, RecipeFile } from "./types";
import { speak } from "../messages/language";
import { englishOf, message, say, type Said } from "../messages/said";
import { ALREADY_GONE, NO_CLOUDFLARE_KEY, NOTE_CHANGED, POINTS_ELSEWHERE, renamed, spokenList, UNKNOWN_KIND } from "./left-alone";

// i18n: Why removing the hosted editor on Google Cloud leaves something alone: the label this app put on it was edited.
const LABEL_CHANGED = say({ id: "ub20hgil", defaultMessage: "Its label in Google Cloud was changed, so it may belong to something else now." });
// i18n: Why removing the hosted editor on Google Cloud leaves something alone: the description this app wrote on it was edited.
const DESCRIPTION_CHANGED = say({ id: "t65w9227", defaultMessage: "Its description in Google Cloud was changed, so it may belong to something else now." });

export { checkGcpKey };

const NAME = "Google Cloud";
/** The label every labelled resource carries: `<slug>-install=<name>`. */
export const GCP_LABEL = `${PRODUCT.slug}-install`;
export const GCP_DEFAULT_REGION = "us-central1";
export const GCP_DISK_GB = 20;
const SUBNET_RANGE = "10.20.0.0/24";
/** Ubuntu 24.04 LTS, the family the owner's hand-made VM ran the recipe on (compute/docs/images/os-details, read 2026-11-24). */
export const GCP_IMAGE = "projects/ubuntu-os-cloud/global/images/family/ubuntu-2404-lts-amd64";
/** Where the startup script writes the recipe's files on the machine. */
export const GCP_FOLDER = `/opt/${PRODUCT.slug}`;
const CONSOLE = "https://console.cloud.google.com";
const KEY_DOCS = "https://docs.cloud.google.com/iam/docs/keys-create-delete";
const MACHINE_PATIENCE_MS = 10 * 60_000;
const IPV4 = /\b(\d{1,3}(?:\.\d{1,3}){3})\b/;

export type GcpSize = "e2-small" | "e2-medium";

/**
 * The two sizes, with Google's on-demand hourly price in Iowa (us-central1)
 * (cloud.google.com/products/compute/pricing/general-purpose, read
 * 2026-11-24) and the editor's own memory limit inside the machine — less
 * than the machine has, so the system and Caddy keep room.
 */
export const GCP_SIZES: Record<GcpSize, { gigabytes: number; hourly: number; container: string }> = {
  "e2-small": { gigabytes: 2, hourly: 0.016752855, container: "1536m" },
  "e2-medium": { gigabytes: 4, hourly: 0.03350571, container: "3g" },
};

/** Balanced persistent disk, per GiB-hour, Iowa (cloud.google.com/compute/disks-image-pricing, read 2026-11-24). */
const DISK_GB_HOUR = 0.000136986;
/** An external IPv4 address in use on a standard VM, per hour (cloud.google.com/vpc/network-pricing, read 2026-11-24). */
const ADDRESS_HOUR = 0.005;
const MONTH_HOURS = 730;
const cents = (value: number) => Math.round(value * 100) / 100;

/** What one install costs a month, in the language of the request asking. */
export function gcpCost(size: GcpSize): CostEstimate {
  const machine = cents(GCP_SIZES[size].hourly * MONTH_HOURS);
  const disk = cents(DISK_GB_HOUR * MONTH_HOURS * GCP_DISK_GB);
  const address = cents(ADDRESS_HOUR * MONTH_HOURS);

  return {
    monthly: cents(machine + disk + address),
    currency: "USD",
    lines: [
      { label: speak(/* i18n: A line of what the hosted editor on Google Cloud costs a month; its price follows. {size} is Google's name for the machine's size (e2-small); {gigabytes} its memory in GB. */ say({ id: "bvaemhjf", defaultMessage: "Virtual machine: {size}, {gigabytes} GB memory, running all day" }, { size, gigabytes: GCP_SIZES[size].gigabytes })), amount: machine },
      { label: speak(/* i18n: A line of what the hosted editor on Google Cloud costs a month. {gigabytes} is the disk's size in GB; “balanced” is the kind of disk, as Google names it. */ say({ id: "xegm3jb6", defaultMessage: "Disk: {gigabytes} GB (balanced)" }, { gigabytes: GCP_DISK_GB })), amount: disk },
      { label: speak(/* i18n: A line of what the hosted editor on Google Cloud costs a month: an internet address that stays the same. */ say({ id: "xl3tkzpx", defaultMessage: "A fixed address (an external IPv4 address in use)" })), amount: address },
      { label: speak(/* i18n: A line of what the hosted editor on Google Cloud costs a month (free). */ say({ id: "dxh6gnih", defaultMessage: "Its network, subnet and firewall rule" })), amount: 0 },
      { label: speak(/* i18n: A line of what a hosted editor costs a month (free). Caddy is a program; Let's Encrypt is the free service that issues the certificates. */ say({ id: "qq7z09oe", defaultMessage: "HTTPS certificates (Caddy gets them from Let's Encrypt)" })), amount: 0 },
    ],
    // i18n: Under the cost of the hosted editor on Google Cloud. Iowa (us-central1) is a Google Cloud region; {hours} is a number of hours, {diskRate} and {addressRate} prices per hour. Back up is a button on the Online screen.
    note: speak(
      say(
        { id: "btuwjhqv", defaultMessage: "On-demand prices for Iowa (us-central1); other regions cost a little more or less. Worked out at {hours} hours a month from Google's hourly prices (the machine, the disk at {diskRate, number, ::currency/USD .000000000} per GB an hour, the address at {addressRate, number, ::currency/USD .000} an hour): an estimate to check on Google's pricing pages, not a quote. Outgoing data and copies made with Back up are charged by size and aren't included." },
        { hours: MONTH_HOURS, diskRate: DISK_GB_HOUR, addressRate: ADDRESS_HOUR },
      ),
    ),
    source: "https://cloud.google.com/products/compute/pricing/general-purpose",
    checked: "2026-11-24",
  };
}

/**
 * Google's regions with a plain name on its pricing pages (read 2026-11-24): a region's id, with "_" for "-" (an ICU
 * select key can't hold a dash). Any other is shown by its id. `code` is what the brackets show: the region's id, or a
 * zone's in it ("Iowa (us-central1-a)").
 */
export function gcpRegionName(region: string, code = region): Said {
  return say(
    // i18n: A Google Cloud region: the place its computers are, then its code in brackets, in the list of places the hosted editor can run and in sentences such as “A fixed address in {region}”. Use the places' usual names in your language; {region} is the region's code (us-central1), or the code of a zone in it (us-central1-a) where the sentence is about the zone, shown as it is.
    { id: "dqn0cyry", defaultMessage: "{key, select, us_central1 {Iowa ({region})} us_east1 {South Carolina ({region})} us_east4 {Northern Virginia ({region})} us_east5 {Columbus ({region})} us_south1 {Dallas ({region})} us_west1 {Oregon ({region})} us_west2 {Los Angeles ({region})} us_west3 {Salt Lake City ({region})} us_west4 {Las Vegas ({region})} northamerica_northeast1 {Montréal ({region})} northamerica_northeast2 {Toronto ({region})} southamerica_east1 {São Paulo ({region})} europe_west1 {Belgium ({region})} europe_west2 {London ({region})} europe_west3 {Frankfurt ({region})} europe_west4 {Netherlands ({region})} europe_west6 {Zurich ({region})} europe_west8 {Milan ({region})} europe_west9 {Paris ({region})} europe_north1 {Finland ({region})} europe_central2 {Warsaw ({region})} europe_southwest1 {Madrid ({region})} asia_east1 {Taiwan ({region})} asia_east2 {Hong Kong ({region})} asia_northeast1 {Tokyo ({region})} asia_northeast3 {Seoul ({region})} asia_south1 {Mumbai ({region})} asia_southeast1 {Singapore ({region})} australia_southeast1 {Sydney ({region})} me_west1 {Tel Aviv ({region})} africa_south1 {Johannesburg ({region})} other {{region}}}" },
    { key: region.replace(/-/g, "_"), region: code },
  );
}

/** The names everything gets, from the install's short name (at most 25 characters, so each fits Google's 63). */
export function gcpNames(name: string) {
  return { network: `${name}-net`, subnet: `${name}-subnet`, firewall: `${name}-web`, address: `${name}-ip`, machine: name, disk: name, tag: name };
}

function sizeOf(options: Record<string, string> | undefined): GcpSize {
  return options?.size === "e2-medium" ? "e2-medium" : "e2-small";
}

// ─────────────────────────────────────────────────────────────── the startup script

/** Ends each file written by the startup script. Checked against the files, so a file can never end the heredoc early. */
const END_OF_FILE = `${PRODUCT.slug.toUpperCase()}-END-OF-FILE`;

/** The recipe's `caddy` files for this install, exactly as "Any server with Docker" writes them. */
export function gcpRecipeFiles(input: { name: string; addresses: EditorAddresses; image: string; environment?: Record<string, string>; size: GcpSize }): RecipeFile[] {
  const hash = input.environment?.GALLEY_SETUP_TOKEN_SHA256;

  return recipeFiles({ name: input.name, addresses: input.addresses, image: input.image, proxy: "caddy", memory: GCP_SIZES[input.size].container, ...(hash ? { setupTokenSha256: hash } : {}) });
}

/**
 * The machine's `startup-script`: it runs as root on every boot, so every
 * step is safe to repeat — Docker installed only when missing, the swap file
 * made once, the files written whole each time (an upgrade changes the image
 * in them), then `docker compose up -d`, which leaves a running editor alone
 * unless its files changed. It holds nothing secret: the setup code is only
 * its SHA-256, in the .env the recipe writes.
 */
export function gcpStartupScript(input: { name: string; addresses: EditorAddresses; image: string; environment?: Record<string, string>; size: GcpSize }): string {
  const files = gcpRecipeFiles(input);

  for (const file of files) {
    if (file.sensitive || file.content.split("\n").includes(END_OF_FILE)) throw new HostingError("invalid", say({ id: "f52opga8", defaultMessage: "The editor's files can't be put in the virtual machine's startup script." }), file.name);
  }
  return [
    "#!/bin/bash",
    `# ${PRODUCT.name}: the editor “${input.name}” at https://${input.addresses.editor}.`,
    `# Runs on every start of this virtual machine: installs Docker when it is missing, writes the editor's files`,
    `# to ${GCP_FOLDER} and starts them. Nothing here is secret: the setup code is only its SHA-256.`,
    "set -euo pipefail",
    "export DEBIAN_FRONTEND=noninteractive",
    "if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then",
    "  for attempt in 1 2 3 4 5; do",
    "    if apt-get update -y && apt-get install -y --no-install-recommends docker.io docker-compose-v2 ca-certificates; then break; fi",
    "    sleep 15",
    "  done",
    "fi",
    "systemctl enable --now docker",
    "# Room for the site's own package install beside the editor.",
    "if [ ! -f /swapfile ]; then",
    "  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null",
    '  echo "/swapfile none swap sw 0 0" >> /etc/fstab',
    "fi",
    "swapon /swapfile 2>/dev/null || true",
    `install -d -m 0755 ${GCP_FOLDER}`,
    `cd ${GCP_FOLDER}`,
    ...files.flatMap((file) => [`cat > ${file.name}.new <<'${END_OF_FILE}'`, `${file.content}${END_OF_FILE}`, `mv ${file.name}.new ${file.name}`]),
    "docker compose up -d --remove-orphans",
    "",
  ].join("\n");
}

// ─────────────────────────────────────────────────────────────── calls

interface GcpInstance {
  name?: string;
  status?: string;
  labels?: Record<string, string>;
  description?: string;
  metadata?: { fingerprint?: string; items?: Array<{ key: string; value: string }> };
  disks?: Array<{ source?: string; boot?: boolean; autoDelete?: boolean }>;
  networkInterfaces?: Array<{ subnetwork?: string; network?: string; accessConfigs?: Array<{ natIP?: string }> }>;
}

interface GcpNamed {
  name?: string;
  description?: string;
  labels?: Record<string, string>;
  labelFingerprint?: string;
  network?: string;
  address?: string;
  status?: string;
  users?: string[];
  subnetworks?: string[];
  zones?: string[];
}

const project = (client: GcpClient, id: string) => `projects/${encodeURIComponent(client.project)}/${id}`;

/** One call that must succeed. */
async function ok<T>(client: GcpClient, method: string, id: string, doing: Said, init: { json?: unknown; query?: Record<string, string | undefined>; name?: string; what?: GcpThing } = {}): Promise<T> {
  const path = project(client, id);
  const response = await client.call<T>("gcp-compute", method, path, { ...(init.json !== undefined ? { json: init.json } : {}), ...(init.query ? { query: init.query } : {}) });

  if (!response.ok) throw gcpFailure(response, method, path, doing, { project: client.project, email: client.key.client_email, ...(init.name ? { name: init.name } : {}), ...(init.what ? { what: init.what } : {}) });
  return (response.body ?? {}) as T;
}

/** A read where "not there" is an answer: null. */
async function find<T>(client: GcpClient, id: string, doing: Said): Promise<T | null> {
  const path = project(client, id);
  const response = await client.call<T>("gcp-compute", "GET", path);

  if (response.status === 404) return null;
  if (!response.ok) throw gcpFailure(response, "GET", path, doing, { project: client.project, email: client.key.client_email });
  return (response.body ?? {}) as T;
}

/** A change, waited on until Google says it is done. */
async function change(ctx: EditorHostContext, client: GcpClient, method: string, id: string, doing: Said, init: { json?: unknown; name?: string; what?: GcpThing; onAccepted?: () => Promise<void> } = {}): Promise<GcpOperation> {
  const operation = await ok<GcpOperation>(client, method, id, doing, init);

  await init.onAccepted?.();
  return waitOperation(ctx, client, operation, doing, { ...(init.name ? { name: init.name } : {}), ...(init.what ? { what: init.what } : {}) });
}

/** Deletes, treating "already gone" as done. */
async function remove(ctx: EditorHostContext, client: GcpClient, id: string, doing: Said): Promise<void> {
  const path = project(client, id);
  const response = await client.call<GcpOperation>("gcp-compute", "DELETE", path);

  if (response.status === 404) return;
  if (!response.ok) throw gcpFailure(response, "DELETE", path, doing, { project: client.project, email: client.key.client_email });
  await waitOperation(ctx, client, response.body ?? {}, doing, {});
}

/** The region's first zone, by name: where the machine and its disk go. */
function zoneOf(region: GcpNamed, regionId: string): string {
  const zones = (region.zones ?? []).map(lastPart).filter((zone) => zone.startsWith(`${regionId}-`)).sort();

  // i18n: {region} is a Google Cloud region's name, such as "Iowa (us-central1)".
  if (!zones[0]) throw new HostingError("host", say({ id: "jm4kuyql", defaultMessage: "Google Cloud didn't list any zone in {region}. Choose another region." }, { region: gcpRegionName(regionId) }));
  return zones[0];
}

async function regionsOf(client: GcpClient): Promise<{ regions: Array<{ id: string; name: string }>; off: string | null }> {
  const found: Array<{ id: string; name: string }> = [];
  let pageToken: string | undefined;

  do {
    const path = project(client, "regions");
    const response = await client.call<{ items?: Array<{ name?: string; status?: string }>; nextPageToken?: string }>("gcp-compute", "GET", path, { query: { pageToken } });
    const off = disabledApi(response as ApiResponse<GoogleError>, "compute.googleapis.com", client.project);

    if (off) return { regions: [], off };
    if (!response.ok) throw gcpFailure(response, "GET", path, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "a1pv2aj7", defaultMessage: "list the regions" }), { project: client.project, email: client.key.client_email });
    for (const region of response.body?.items ?? []) if (region.name && region.status === "UP") found.push({ id: region.name, name: speak(gcpRegionName(region.name)) });
    pageToken = response.body?.nextPageToken || undefined;
  } while (pageToken);
  // The priced region first: it's the default.
  found.sort((a, b) => Number(b.id === GCP_DEFAULT_REGION) - Number(a.id === GCP_DEFAULT_REGION) || a.id.localeCompare(b.id));
  return { regions: found, off: null };
}

/** What the key may not do, grouped by the role that would allow it. Null when the check itself couldn't be made. */
async function missingRoles(client: GcpClient): Promise<{ roles: Array<{ role: string; does: Said[] }> } | { off: string }> {
  const path = `projects/${encodeURIComponent(client.project)}:testIamPermissions`;
  const response = await client.call<{ permissions?: string[] }>("gcp-resource-manager", "POST", path, { json: { permissions: GCP_PERMISSIONS.map((entry) => entry.permission) } });
  const off = disabledApi(response as ApiResponse<GoogleError>, "cloudresourcemanager.googleapis.com", client.project);

  if (off) return { off };
  if (!response.ok) throw gcpFailure(response, "POST", path, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "yukm4py4", defaultMessage: "check what the key may do" }), { project: client.project, email: client.key.client_email });
  const allowed = new Set(response.body?.permissions ?? []);
  const roles: Array<{ role: string; does: Said[] }> = [];

  for (const entry of GCP_PERMISSIONS) {
    if (allowed.has(entry.permission)) continue;
    const role = GCP_ROLES[entry.role];
    let group = roles.find((candidate) => candidate.role === role);

    if (!group) roles.push((group = { role, does: [] }));
    if (!group.does.includes(entry.does)) group.does.push(entry.does);
  }
  return { roles };
}

function roleGap(client: GcpClient, missing: { role: string; does: Said[] }): EditorHostGap {
  return {
    // i18n: What stops the hosted editor's setup on Google Cloud. {doing} lists what the key can't do, joined with “or” (“make the virtual machine or remove the virtual machine”); {role} is a Google Cloud role's name as its console shows it.
    what: speak(say({ id: "g3yh4rlp", defaultMessage: "The key can't {doing}: its service account needs the role “{role}”." }, { doing: spokenList(missing.does, "or", { clauses: true }), role: missing.role })),
    where: speak(grantSteps(client.project, client.key.client_email, missing.role)),
    url: iamPage(client.project),
    blocking: true,
  };
}

function computeOffGap(projectId: string, url: string): EditorHostGap {
  return {
    // i18n: What stops the hosted editor's setup on Google Cloud. {project} is the Google Cloud project's id; Compute Engine is Google's product's name.
    what: speak(say({ id: "hewoo1vz", defaultMessage: "The Compute Engine API is off in the project “{project}”, so nothing can be created there yet." }, { project: projectId })),
    // i18n: Follows “The Compute Engine API is off…”: the page is Google's, linked beside it. Enable is the button's name on that page.
    where: speak(say({ id: "gr3btqut", defaultMessage: "Open the page, choose Enable (it can take a minute), then check again. Turning it on may ask for a billing account on the project." })),
    url,
    blocking: true,
  };
}

function dnsSteps(addresses: EditorAddresses, ip: string | null): ManualStep[] {
  const names = [addresses.editor, addresses.preview, addresses.live];
  // Text to copy as it is: a DNS record line, its placeholder in English like the record's own words.
  const target = ip ?? "<the editor's fixed address, shown once it exists>";

  return [
    ...names.map((host) => ({
      // i18n: A step to put the hosted editor on Google Cloud when its DNS names are added by hand: its title. {host} is one of its addresses (cms.example.com).
      title: speak(say({ id: "fiz2l1ru", defaultMessage: "Add the DNS name {host}" }, { host })),
      detail: ip
        ? speak(/* i18n: Under the step “Add the DNS name …”. {host} is the address; {ip} the virtual machine's fixed internet address. A is a kind of DNS record; “DNS only” and “the grey cloud” are Cloudflare's own words on its screens; Caddy is a program. */ say({ id: "cat1sa3l", defaultMessage: "At the company that holds your domain, add an A record for {host} with the editor's fixed address, {ip}. If the domain is on Cloudflare, set it to “DNS only” (the grey cloud): Caddy on the virtual machine makes the certificate itself." }, { host, ip }))
        : speak(/* i18n: Under the step “Add the DNS name …”, before the fixed address exists. {host} is the address. A is a kind of DNS record; “DNS only” and “the grey cloud” are Cloudflare's own words on its screens; Caddy is a program. */ say({ id: "dt0iewgb", defaultMessage: "At the company that holds your domain, add an A record for {host} with the editor's fixed address (this app shows it once it exists). If the domain is on Cloudflare, set it to “DNS only” (the grey cloud): Caddy on the virtual machine makes the certificate itself." }, { host })),
      copy: `${host}.  A  ${target}`,
    })),
    {
      // i18n: The last step to put the hosted editor on Google Cloud when its DNS names are added by hand: its title. Check is a button on the Online screen.
      title: speak(say({ id: "vadmsndn", defaultMessage: "Then choose Check" })),
      // i18n: Under the step “Then choose Check”. {editor} is the hosted editor's address (cms.example.com). “First run” is the name of its one-time setup page.
      detail: speak(say({ id: "zo1b31nw", defaultMessage: "Once the three names lead to the virtual machine (usually minutes, sometimes an hour), {editor} answers, the site is handed over and you get the first-run link." }, { editor: addresses.editor })),
    },
  ];
}

/** The fixed address, as the machine's record says it: the number in its detail, which every language's sentence keeps as a value. */
function addressOf(record: Pick<HostedEditorRecord, "resources">): string | null {
  for (const resource of record.resources) {
    const detail = typeof resource.detail === "object" ? englishOf(resource.detail) : (resource.detail ?? "");
    const found = (resource.kind === "address" || resource.kind === "machine") && IPV4.exec(detail)?.[1];

    if (found) return found;
  }
  return null;
}

const labelled = (labels: Record<string, string> | undefined, name: string) => labels?.[GCP_LABEL] === name;

/** Runs a host call with the key, its private key and any access token cut out of whatever it throws. */
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw scrubHostingError(error, gcpSecrets(), say({ id: "nm9gvde8", defaultMessage: "Google Cloud stopped unexpectedly. Try again." }));
  }
}

/** Waits until the machine says RUNNING. */
async function waitRunning(ctx: EditorHostContext, client: GcpClient, id: string): Promise<void> {
  const started = Date.now();
  let delay = 50;

  for (;;) {
    const machine = await ok<GcpInstance>(client, "GET", id, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "hhr1n6w0", defaultMessage: "read the virtual machine" }));

    if (machine.status === "RUNNING") return;
    // i18n: {status} is Google Cloud's own word for the machine's state, as it gives it: "terminated" or "suspended".
    if (machine.status === "TERMINATED" || machine.status === "SUSPENDED") throw new HostingError("host", say({ id: "d4wtxlyw", defaultMessage: "The virtual machine stopped ({status}) instead of starting. Its serial port log in the Google Cloud console says why; remove it here and try again." }, { status: machine.status.toLowerCase() }));
    if (Date.now() - started > MACHINE_PATIENCE_MS) throw new HostingError("host", say({ id: "trxgbk27", defaultMessage: "The virtual machine didn't start within ten minutes. Look at it in the Google Cloud console; remove it here and try again, or choose another region." }));
    await new Promise((resolve) => setTimeout(resolve, delay));
    delay = Math.min(delay * 2, 5000);
  }
}

// ─────────────────────────────────────────────────────────────── the host

/** Everything the first screen shows of Google Cloud, in the language of the request asking. */
function gcpInfo(): EditorHost["info"] {
  return {
    id: "gcp",
    name: NAME,
    // i18n: What the host Google Cloud is, in the list of places the hosted editor can run.
    summary: speak(say({ id: "r4gakby6", defaultMessage: "Runs the editor on a virtual machine of its own in your Google Cloud project, with its own disk, a network of its own and a fixed address. Everything is created in your project; your domain gives it its three addresses." })),
    kind: "managed",
    credentials: [
      {
        secret: "gcp",
        // i18n: The name of the key the hosted editor's setup asks for, for Google Cloud.
        label: speak(say({ id: "q4vmk1zz", defaultMessage: "Google Cloud key file" })),
        // i18n: Under the field for the Google Cloud key file. A service account and its JSON key are Google Cloud's own terms.
        help: speak(say({ id: "c8t80f6y", defaultMessage: "A key file from Google Cloud (a service account's JSON key): paste the whole file. It lets this app create the editor's virtual machine, network and fixed address in the key's project. It's kept on this computer only." })),
        docsUrl: KEY_DOCS,
        permissions: [
          // i18n: One of the steps to make a Google Cloud key file, in order. The words in brackets are Google Cloud console's own menu and button names: keep them as the console shows them.
          speak(say({ id: "ogqx4o4l", defaultMessage: "Turn on the Compute Engine API in the project (APIs & Services › Library › Compute Engine API › Enable)" })),
          // i18n: One of the steps to make a Google Cloud key file, in order. The words in brackets are Google Cloud console's own menu and button names.
          speak(say({ id: "djabhags", defaultMessage: "Create a service account (IAM & Admin › Service accounts › Create service account)" })),
          // i18n: One of the steps to make a Google Cloud key file, in order. {instance}, {network} and {security} are Google Cloud roles' names as its console shows them.
          speak(say({ id: "a4zwq6vr", defaultMessage: "Give it the roles “{instance}”, “{network}” and “{security}”" }, { ...GCP_ROLES })),
          // i18n: The last step to make a Google Cloud key file. The words after the colon are Google Cloud console's own menu and button names.
          speak(say({ id: "zbo5dzv1", defaultMessage: "Create its key: Keys › Add key › Create new key › JSON" })),
        ],
        required: true,
      },
      {
        secret: "cloudflare",
        // i18n: The name of the optional key the hosted editor's setup asks for, on Fly.io and Google Cloud (an Optional badge follows it).
        label: speak(say({ id: "j52tl5ii", defaultMessage: "Cloudflare access key" })),
        // i18n: Under the field for the optional Cloudflare access key, on Fly.io and Google Cloud.
        help: speak(say({ id: "kgqkut58", defaultMessage: "When your domain is on Cloudflare, this key lets the app add the editor's three DNS names for you. Without it, you add them by hand." })),
        docsUrl: "https://developers.cloudflare.com/fundamentals/api/get-started/create-token/",
        // Cloudflare's own names for the permissions, as its screens show them.
        permissions: ["Zone › DNS › Edit", "Zone › Zone › Read"],
        required: false,
      },
    ],
    cost: gcpCost("e2-small"),
    options: [
      {
        key: "size",
        // i18n: A choice when putting the editor on Google Cloud: how much memory its virtual machine has.
        label: speak(say({ id: "ugizyma0", defaultMessage: "Memory" })),
        // i18n: Under the choice “Memory”. The site's preview is the site as it will look, which the editor runs.
        help: speak(say({ id: "sce78gzg", defaultMessage: "The editor runs the site's own preview, which needs room." })),
        choices: [
          { value: "e2-small", label: speak(/* i18n: An answer to “Memory” on Google Cloud, and its note. e2-small is Google's name for the machine's size. */ say({ id: "g5gzxbxq", defaultMessage: "2 GB (e2-small)" })), note: speak(/* i18n: The note under the answer “2 GB (e2-small)”. */ say({ id: "ws2d8wkz", defaultMessage: "Recommended for most sites" })) },
          { value: "e2-medium", label: speak(/* i18n: An answer to “Memory” on Google Cloud, and its note. e2-medium is Google's name for the machine's size. */ say({ id: "w4vgfeg2", defaultMessage: "4 GB (e2-medium)" })), note: speak(/* i18n: The note under the answer “4 GB (e2-medium)”. The package install is where the site's own code libraries are fetched. */ say({ id: "qt3ubhly", defaultMessage: "For a site whose repository holds much more than the site itself: its preview and package install need the room" })) },
        ],
        default: "e2-small",
      },
    ],
    docsUrl: "https://docs.cloud.google.com/compute/docs/instances/create-start-instance",
  };
}

export function createGcpHost(): EditorHost {
  return {
    id: "gcp",
    name: NAME,
    apis: { ...GCP_APIS, cloudflare: CLOUDFLARE_API },
    // A getter: said in the language of the request reading it.
    get info(): EditorHost["info"] {
      return gcpInfo();
    },

    inspect(ctx) {
      return guarded(async () => {
        const gaps: EditorHostGap[] = [];
        const raw = await ctx.secret("gcp");
        let accounts: Array<{ id: string; name: string }> = [];
        let regions: Array<{ id: string; name: string }> = [];

        if (!raw) {
          gaps.push({
            // i18n: What stops the hosted editor's setup on Google Cloud: no key file yet. A service account and its JSON key are Google Cloud's own terms.
            what: speak(say({ id: "pp3bb7ih", defaultMessage: "There's no key file from Google Cloud (a service account's JSON key) yet." })),
            // i18n: How to make the Google Cloud key file. The words joined by › are Google Cloud console's own menu and button names.
            where: speak(say({ id: "vr95ctgv", defaultMessage: "In the Google Cloud console, open IAM & Admin › Service accounts, create one with the roles listed here, then Keys › Add key › Create new key › JSON." })),
            url: `${CONSOLE}/iam-admin/serviceaccounts`,
            blocking: true,
          });
        } else {
          const client = await gcpClient(ctx, raw);

          accounts = [{ id: client.project, name: client.project }];
          const listed = await regionsOf(client);

          if (listed.off) gaps.push(computeOffGap(client.project, listed.off));
          regions = listed.regions;
          const missing = await missingRoles(client);

          if ("off" in missing) {
            gaps.push({
              // i18n: A note on the hosted editor's connect step for Google Cloud. {project} is the Google Cloud project's id; Cloud Resource Manager is Google's product's name.
              what: speak(say({ id: "ziw7bscj", defaultMessage: "This app couldn't check what the key may do: the Cloud Resource Manager API is off in the project “{project}”." }, { project: client.project })),
              // i18n: Follows “This app couldn't check what the key may do…”: the page is Google's, linked beside it.
              where: speak(say({ id: "pc818cy0", defaultMessage: "Turn it on at the page so the app can check before anything is made; otherwise a missing role is said when Google refuses a step." })),
              url: missing.off,
              blocking: false,
            });
          } else gaps.push(...missing.roles.map((entry) => roleGap(client, entry)));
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
              what: speak(say({ id: "xxn4avlw", defaultMessage: "Cloudflare didn't accept its key, so the three DNS names will be added by hand." })),
              // i18n: Follows “Cloudflare didn't accept its key…”. “Zone › DNS › Edit” is a permission's name on Cloudflare's screens: keep it as Cloudflare writes it.
              where: speak(say({ id: "waakwg40", defaultMessage: "Paste a new Cloudflare key with Zone › DNS › Edit to have them added for you." })),
              url: "https://dash.cloudflare.com/profile/api-tokens",
              blocking: false,
            });
          }
        }
        return { accounts, regions, domains, gaps };
      });
    },

    plan(ctx, request, input) {
      return guarded(async () => {
        const client = await gcpClient(ctx);
        const problems: PlanProblem[] = [];
        const region = request.options?.region?.trim() || GCP_DEFAULT_REGION;
        const size = sizeOf(request.options);
        const names = gcpNames(request.name);
        const hosts = [input.addresses.editor, input.addresses.preview, input.addresses.live];
        const place = gcpRegionName(region);

        if (request.account && request.account !== client.project) {
          problems.push({
            // i18n: A problem in the plan for the hosted editor on Google Cloud. {project} is the key's project's id; {chosen} the project chosen.
            message: say({ id: "h9q1lfo2", defaultMessage: "The key belongs to the project “{project}”, not “{chosen}”." }, { project: client.project, chosen: request.account }),
            // i18n: How to fix “The key belongs to the project …, not ….”
            fix: say({ id: "mhwuwat8", defaultMessage: "Choose that project, or paste a key from the other one." }),
          });
        }
        if (!request.account) problems.push({ message: /* i18n: A problem in the plan for the hosted editor on Google Cloud: no project was chosen. */ say({ id: "qhtqmzr3", defaultMessage: "Choose the Google Cloud project the editor goes in." }) });
        for (const host of hosts) {
          if (host === "localhost" || host.endsWith(".localhost")) {
            problems.push({
              // i18n: A problem in the plan. {host} is one of the hosted editor's addresses, a name such as cms.localhost that only this computer knows.
              message: say({ id: "fgsvcre1", defaultMessage: "{host} is a name only this computer knows, so the editor's virtual machine can't get a certificate for it." }, { host }),
              // i18n: How to fix “… is a name only this computer knows…”.
              fix: say({ id: "w5d3g1w7", defaultMessage: "Use names on a domain that's yours, like cms.example.com." }),
            });
          }
        }
        let zone: string | null = null;
        const regionPath = project(client, `regions/${encodeURIComponent(region)}`);
        const regionAnswer = await client.call<GcpNamed>("gcp-compute", "GET", regionPath);
        const off = disabledApi(regionAnswer as ApiResponse<GoogleError>, "compute.googleapis.com", client.project);

        if (off) {
          problems.push({
            // i18n: A problem in the plan. {project} is the Google Cloud project's id; Compute Engine is Google's product's name.
            message: say({ id: "rg70q3qv", defaultMessage: "The Compute Engine API is off in the project “{project}”." }, { project: client.project }),
            // i18n: How to fix “The Compute Engine API is off…”. {url} is the Google Cloud page where it is turned on.
            fix: say({ id: "obepiuh4", defaultMessage: "Turn it on at {url}, wait a minute, then make the plan again." }, { url: off }),
          });
        } else if (regionAnswer.status === 404 || regionAnswer.status === 400) {
          problems.push({
            // i18n: A problem in the plan. {region} is what was sent as a Google Cloud region's code.
            message: say({ id: "hnkgocaf", defaultMessage: "“{region}” isn't a Google Cloud region." }, { region }),
            // i18n: How to fix “… isn't a Google Cloud region.”
            fix: say({ id: "rnnltczn", defaultMessage: "Choose one from the list." }),
          });
        }
        else if (!regionAnswer.ok) throw gcpFailure(regionAnswer, "GET", regionPath, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "dalu77k6", defaultMessage: "look up the region" }), { project: client.project, email: client.key.client_email });
        else if (regionAnswer.body?.status !== "UP") {
          problems.push({
            // i18n: A problem in the plan. {region} is a Google Cloud region's name, such as “Iowa (us-central1)”.
            message: say({ id: "fnv7yyjk", defaultMessage: "Google Cloud says {region} is down right now." }, { region: place }),
            // i18n: How to fix “Google Cloud says … is down right now.”
            fix: say({ id: "fxb7mkfc", defaultMessage: "Choose another region." }),
          });
        }
        else zone = zoneOf(regionAnswer.body, region);
        // The names are looked up only in a region that can be used: elsewhere there is nothing to compare with.
        if (zone) {
          const taken: Array<[GcpThing | "disk", string, string]> = [
            ["network", names.network, "global/networks"],
            ["subnet", names.subnet, `regions/${region}/subnetworks`],
            ["firewall", names.firewall, "global/firewalls"],
            ["address", names.address, `regions/${region}/addresses`],
            ["machine", names.machine, `zones/${zone}/instances`],
            ["disk", names.disk, `zones/${zone}/disks`],
          ];

          for (const [what, name, collection] of taken) {
            if (await find(client, `${collection}/${encodeURIComponent(name)}`, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "v70msgc6", defaultMessage: "look up the name {name}" }, { name }))) {
              problems.push({
                // i18n: A problem in the plan. {name} is the name this app would give it; {project} the Google Cloud project's id.
                message: say({ id: "l2uuz9vc", defaultMessage: "{what, select, network {There's already a network called “{name}” in the project “{project}”.} subnet {There's already a subnet called “{name}” in the project “{project}”.} firewall {There's already a firewall rule called “{name}” in the project “{project}”.} address {There's already a fixed address called “{name}” in the project “{project}”.} machine {There's already a virtual machine called “{name}” in the project “{project}”.} other {There's already a disk called “{name}” in the project “{project}”.}}" }, { what, name, project: client.project }),
                // i18n: How to fix a name that is already taken in the Google Cloud project: the short name is the one everything created carries (“acme-editor”).
                fix: say({ id: "pt94gzo3", defaultMessage: "Choose another short name." }),
              });
            }
          }
        }
        const dns = await cloudflareDns(ctx, input.addresses);

        if (dns) {
          for (const host of hosts) {
            if ((await recordsNamed(ctx, dns.key, dns.zone.id, host)).length > 0) {
              problems.push({
                // i18n: A problem in the plan. {host} is one of the hosted editor's addresses (cms.example.com).
                message: say({ id: "dnou8iws", defaultMessage: "There's already a DNS record for {host} on Cloudflare." }, { host }),
                // i18n: How to fix “There's already a DNS record for … on Cloudflare.”
                fix: say({ id: "o1fy7f3h", defaultMessage: "Choose another address, or delete that record on Cloudflare first." }),
              });
            }
          }
        }
        const resources: RecordedResource[] = [
          { kind: "network", id: "", name: names.network, detail: /* i18n: What the plan will create on Google Cloud: the network. */ say({ id: "zs057i50", defaultMessage: "A network of its own for the editor, apart from anything else in the project" }) },
          { kind: "subnet", id: "", name: names.subnet, detail: /* i18n: What the plan will create on Google Cloud: the subnet. {range} is its address range (10.20.0.0/24); {region} a Google Cloud region's name, such as “Iowa (us-central1)”. */ say({ id: "zkfgo69f", defaultMessage: "Its one subnet ({range}), in {region}" }, { range: SUBNET_RANGE, region: place }) },
          { kind: "firewall-rule", id: "", name: names.firewall, detail: /* i18n: What the plan will create on Google Cloud: the firewall rule. SSH is the remote-login service. */ say({ id: "hh7jnjcq", defaultMessage: "Lets the web in on ports 80 and 443, to the editor's virtual machine only — no other port, no SSH" }) },
          { kind: "address", id: "", name: names.address, detail: /* i18n: What the plan will create on Google Cloud: the fixed address. {region} is a Google Cloud region's name, such as “Iowa (us-central1)”. */ say({ id: "k2gcoabg", defaultMessage: "A fixed address in {region}, so the three names keep pointing at the editor" }, { region: place }) },
          {
            kind: "machine",
            id: "",
            name: names.machine,
            // i18n: What the plan will create on Google Cloud: the virtual machine. {gigabytes} is its memory in GB; {size} Google's name for its size (e2-small); {region} a region's name, such as “Iowa (us-central1)”. Ubuntu is an operating system; Docker and Caddy are programs.
            detail: say({ id: "ki4auotn", defaultMessage: "A virtual machine with {gigabytes} GB of memory ({size}), Ubuntu 24.04, in {region}; it installs Docker and starts the editor with Caddy for HTTPS by itself" }, { gigabytes: GCP_SIZES[size].gigabytes, size, region: place }),
          },
          { kind: "disk", id: "", name: names.disk, detail: /* i18n: What the plan will create on Google Cloud: the disk. {gigabytes} is its size in GB. */ say({ id: "t4tq42j8", defaultMessage: "A {gigabytes} GB disk for everything the editor keeps; it goes with the virtual machine" }, { gigabytes: GCP_DISK_GB }) },
          ...(dns
            ? hosts.map((host) => ({
                kind: "dns-record",
                id: "",
                name: host,
                // i18n: What the plan will create on Cloudflare: a DNS name. {host} is one of the hosted editor's addresses. “DNS only” is Cloudflare's own setting.
                detail: say({ id: "if18wk4x", defaultMessage: "{host} → the editor's fixed address (DNS only), on Cloudflare" }, { host }),
              }))
            : []),
        ];

        return { resources, cost: gcpCost(size), steps: dns ? [] : dnsSteps(input.addresses, null), files: [], problems };
      });
    },

    create(ctx, input) {
      return guarded(async () => {
        const client = await gcpClient(ctx);
        const { request, plan } = input;
        const region = request.options?.region?.trim() || GCP_DEFAULT_REGION;
        const size = sizeOf(request.options);
        const names = gcpNames(request.name);
        const description = recordComment(request.name);
        const labels = { [GCP_LABEL]: request.name };
        const place = gcpRegionName(region);
        const networkId = `global/networks/${names.network}`;
        const subnetId = `regions/${region}/subnetworks/${names.subnet}`;

        input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor is put online on Google Cloud. */ say({ id: "fluzvaka", defaultMessage: "Looking up the region on Google Cloud…" })), progress: 0.02 });
        const zone = zoneOf(await ok<GcpNamed>(client, "GET", `regions/${encodeURIComponent(region)}`, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "dalu77k6", defaultMessage: "look up the region" })), region);

        input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor is put online on Google Cloud. */ say({ id: "ho9f07fg", defaultMessage: "Making the editor's network…" })), progress: 0.05 });
        await change(ctx, client, "POST", "global/networks", /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "rczwd2rc", defaultMessage: "make the editor's network" }), {
          json: { name: names.network, description, autoCreateSubnetworks: false },
          name: names.network,
          what: "network",
          onAccepted: () => input.onResource({ kind: "network", id: networkId, name: names.network, detail: /* i18n: What was created on Google Cloud, as the removal lists it later: the network. */ say({ id: "el81wael", defaultMessage: "A network of its own" }) }),
        });
        input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor is put online on Google Cloud. */ say({ id: "d0ueew10", defaultMessage: "Making its subnet…" })), progress: 0.15 });
        await change(ctx, client, "POST", `regions/${encodeURIComponent(region)}/subnetworks`, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "ry3qu5lj", defaultMessage: "make the editor's subnet" }), {
          json: { name: names.subnet, description, network: project(client, networkId), ipCidrRange: SUBNET_RANGE },
          name: names.subnet,
          what: "subnet",
          onAccepted: () => input.onResource({ kind: "subnet", id: subnetId, name: names.subnet, detail: /* i18n: What was created on Google Cloud, as the removal lists it later: the subnet. {range} is its address range (10.20.0.0/24); {region} is a region's name, such as “Iowa (us-central1)”. */ say({ id: "vmej995r", defaultMessage: "{range} in {region}" }, { range: SUBNET_RANGE, region: place }) }),
        });
        input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor is put online on Google Cloud: the firewall rule is made. */ say({ id: "x0u7mvvv", defaultMessage: "Opening the web ports to it…" })), progress: 0.25 });
        await change(ctx, client, "POST", "global/firewalls", /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "dsyf64cb", defaultMessage: "open the web ports to the editor" }), {
          json: {
            name: names.firewall,
            description,
            network: project(client, networkId),
            direction: "INGRESS",
            priority: 1000,
            sourceRanges: ["0.0.0.0/0"],
            targetTags: [names.tag],
            allowed: [
              { IPProtocol: "tcp", ports: ["80", "443"] },
              { IPProtocol: "udp", ports: ["443"] },
            ],
          },
          name: names.firewall,
          what: "firewall",
          onAccepted: () => input.onResource({ kind: "firewall-rule", id: `global/firewalls/${names.firewall}`, name: names.firewall, detail: /* i18n: What was created on Google Cloud, as the removal lists it later: the firewall rule. */ say({ id: "zh4zlig5", defaultMessage: "Ports 80 and 443, to the editor only" }) }),
        });
        input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor is put online on Google Cloud. */ say({ id: "f717i5f0", defaultMessage: "Reserving its fixed address…" })), progress: 0.35 });
        const addressId = `regions/${region}/addresses/${names.address}`;

        await change(ctx, client, "POST", `regions/${encodeURIComponent(region)}/addresses`, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "tcocp1tk", defaultMessage: "reserve the editor's fixed address" }), {
          json: { name: names.address, description, addressType: "EXTERNAL", networkTier: "PREMIUM", labels },
          name: names.address,
          what: "address",
          onAccepted: () => input.onResource({ kind: "address", id: addressId, name: names.address, detail: /* i18n: What was created on Google Cloud, as the removal lists it later: the fixed address. {region} is a region's name, such as “Iowa (us-central1)”. */ say({ id: "z6s6txxp", defaultMessage: "Reserved in {region}" }, { region: place }) }),
        });
        let reserved = await ok<GcpNamed>(client, "GET", addressId, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "gel6heyk", defaultMessage: "read the editor's fixed address" }));

        // Google documents labels on an address as set with setLabels only: set them so when insert didn't.
        if (!labelled(reserved.labels, request.name)) {
          await change(ctx, client, "POST", `${addressId}/setLabels`, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "hpe5jggk", defaultMessage: "label the editor's fixed address" }), { json: { labels: { ...(reserved.labels ?? {}), ...labels }, labelFingerprint: reserved.labelFingerprint } });
          reserved = await ok<GcpNamed>(client, "GET", addressId, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "gel6heyk", defaultMessage: "read the editor's fixed address" }));
        }
        const ip = reserved.address;

        if (!ip || !IPV4.test(ip)) throw new HostingError("host", say({ id: "hinwbj4a", defaultMessage: "Google Cloud didn't say which address it reserved. Remove what was made here and try again." }), "GET address returned no address");
        input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor is put online on Google Cloud. */ say({ id: "ua8zfdie", defaultMessage: "Making the virtual machine…" })), progress: 0.45 });
        const machineId = `zones/${zone}/instances/${names.machine}`;
        const script = gcpStartupScript({ name: request.name, addresses: plan.addresses, image: plan.image, environment: input.environment, size });

        await change(ctx, client, "POST", `zones/${encodeURIComponent(zone)}/instances`, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "aiu0gibl", defaultMessage: "make the virtual machine" }), {
          json: {
            name: names.machine,
            description,
            machineType: `zones/${zone}/machineTypes/${size}`,
            labels,
            tags: { items: [names.tag] },
            disks: [
              {
                boot: true,
                autoDelete: true,
                initializeParams: { diskName: names.disk, sourceImage: GCP_IMAGE, diskSizeGb: String(GCP_DISK_GB), diskType: `zones/${zone}/diskTypes/pd-balanced`, labels },
              },
            ],
            networkInterfaces: [{ subnetwork: project(client, subnetId), accessConfigs: [{ type: "ONE_TO_ONE_NAT", name: "External NAT", natIP: ip, networkTier: "PREMIUM" }] }],
            metadata: { items: [{ key: "startup-script", value: script }] },
            // No service account: nothing on the machine may act on the project.
            serviceAccounts: [],
            shieldedInstanceConfig: { enableSecureBoot: true, enableVtpm: true, enableIntegrityMonitoring: true },
          },
          name: names.machine,
          what: "machine",
          onAccepted: async () => {
            await input.onResource({ kind: "machine", id: machineId, name: names.machine, detail: /* i18n: What was created on Google Cloud, as the removal lists it later: the virtual machine. {size} is Google's name for its size (e2-small); {zone} where it runs: its region's name with the zone's code, such as “Iowa (us-central1-a)”; {ip} its fixed internet address. Keep {ip}: the app reads the address from this line. */ say({ id: "dt33zmk6", defaultMessage: "{size} in {zone}, at {ip}" }, { size, zone: gcpRegionName(region, zone), ip }) });
            await input.onResource({ kind: "disk", id: `zones/${zone}/disks/${names.disk}`, name: names.disk, detail: /* i18n: What was created on Google Cloud, as the removal lists it later: the disk. {gigabytes} is its size in GB; {zone} where it is: its region's name with the zone's code, such as “Iowa (us-central1-a)”. */ say({ id: "gi3drw87", defaultMessage: "{gigabytes} GB in {zone}" }, { gigabytes: GCP_DISK_GB, zone: gcpRegionName(region, zone) }) });
          },
        });
        input.onProgress({ detail: speak(/* i18n: A job's progress line. {region} is a Google Cloud region's name, such as “Iowa (us-central1)”. */ say({ id: "kjj9qrb6", defaultMessage: "Waiting for the virtual machine to start in {region}…" }, { region: place })), progress: 0.7 });
        await waitRunning(ctx, client, machineId);
        if (plan.resources.some((resource) => resource.kind === "dns-record")) {
          const dns = await cloudflareDns(ctx, plan.addresses);

          if (!dns) throw new HostingError("permission", say({ id: "gy7mm9yl", defaultMessage: "The Cloudflare key can no longer add the DNS names. Add them by hand (see the steps), or paste a key with Zone › DNS › Edit and remove and create again." }));
          for (const [index, host] of [plan.addresses.editor, plan.addresses.preview, plan.addresses.live].entries()) {
            input.onProgress({ detail: speak(/* i18n: A job's progress line. {host} is one of the hosted editor's addresses (cms.example.com). */ say({ id: "xf8gz5xs", defaultMessage: "Adding the DNS name {host} on Cloudflare…" }, { host })), progress: 0.8 + index * 0.05 });
            const record = await createRecord(ctx, dns.key, dns.zone, { type: "A", name: host, content: ip, proxied: false, comment: recordComment(request.name) });

            await input.onResource({ kind: "dns-record", id: recordResourceId(dns.zone.id, record.id), name: host, detail: /* i18n: What was created on Cloudflare, as the removal lists it later. {host} is one of the hosted editor's addresses; {target} the fixed internet address it points to; {zone} the domain (example.com). */ say({ id: "ihm6cq84", defaultMessage: "{host} → {target}, on {zone}" }, { host, target: ip, zone: dns.zone.name }) });
          }
        }
        input.onProgress({ detail: speak(/* i18n: A job's progress line once everything for the hosted editor exists on Google Cloud. Docker is a program. */ say({ id: "l7bv7sxk", defaultMessage: "Everything is created on Google Cloud. The virtual machine is installing Docker and starting the editor (a few minutes)." })), progress: 1 });
      });
    },

    async pending(_ctx, record) {
      return { steps: record.resources.some((resource) => resource.kind === "dns-record") ? [] : dnsSteps(record.addresses, addressOf(record)), files: [] };
    },

    upgrade(ctx, record, input) {
      return guarded(async () => {
        const client = await gcpClient(ctx);
        const machine = record.resources.find((resource) => resource.kind === "machine");

        if (!machine) throw new HostingError("not-found", say({ id: "sbeppsxy", defaultMessage: "The editor's virtual machine isn't in this computer's record, so it can't be upgraded from here." }));
        const script = gcpStartupScript({ name: record.name, addresses: record.addresses, image: input.image, ...(record.environment ? { environment: record.environment } : {}), size: sizeOf(record.options) });

        input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor on Google Cloud is upgraded. {image} is the name and version of what it will run (ghcr.io/…:0.5.1). */ say({ id: "mbzica53", defaultMessage: "Putting {image} into the virtual machine's startup script…" }, { image: input.image })), progress: 0.1 });
        for (let attempt = 0; ; attempt += 1) {
          const current = await ok<GcpInstance>(client, "GET", machine.id, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "hhr1n6w0", defaultMessage: "read the virtual machine" }));

          if (!labelled(current.labels, record.name)) throw new HostingError("invalid", say({ id: "ou6py12v", defaultMessage: "The virtual machine's label in Google Cloud was changed, so it may belong to something else now. Nothing was changed." }));
          const items = [...(current.metadata?.items ?? []).filter((item) => item.key !== "startup-script"), { key: "startup-script", value: script }];
          const path = project(client, `${machine.id}/setMetadata`);
          const response = await client.call<GcpOperation>("gcp-compute", "POST", path, { json: { fingerprint: current.metadata?.fingerprint, items } });

          // A stale fingerprint: someone changed the metadata meanwhile. Read it again, once.
          if ((response.status === 412 || response.status === 409) && attempt === 0) continue;
          if (!response.ok) throw gcpFailure(response, "POST", path, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "pmupw7pi", defaultMessage: "move the editor to the new version" }), { project: client.project, email: client.key.client_email });
          await waitOperation(ctx, client, response.body ?? {}, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "zu9zqof3", defaultMessage: "move the editor to the new version" }), {});
          break;
        }
        // Stop, then start: a stop shuts the machine down cleanly; a reset would cut off a publish in progress.
        input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor on Google Cloud is upgraded. */ say({ id: "p5mo2n7x", defaultMessage: "Stopping the virtual machine…" })), progress: 0.3 });
        await change(ctx, client, "POST", `${machine.id}/stop`, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "x817elf0", defaultMessage: "stop the virtual machine" }));
        input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor on Google Cloud is upgraded. */ say({ id: "b54uf5yp", defaultMessage: "Starting it again with the new version, on the same disk…" })), progress: 0.6 });
        await change(ctx, client, "POST", `${machine.id}/start`, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "d9lmx183", defaultMessage: "start the virtual machine" }));
        await waitRunning(ctx, client, machine.id);
      });
    },

    backup(ctx, record) {
      return guarded(async () => {
        const client = await gcpClient(ctx);
        const machine = record.resources.find((resource) => resource.kind === "machine");

        if (!machine) throw new HostingError("not-found", say({ id: "gmkhy26h", defaultMessage: "The editor's virtual machine isn't in this computer's record, so its disk can't be copied from here." }));
        const current = await ok<GcpInstance>(client, "GET", machine.id, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "hhr1n6w0", defaultMessage: "read the virtual machine" }));
        const disk = current.disks?.find((entry) => entry.boot)?.source;

        if (!disk) throw new HostingError("host", say({ id: "an6s1aym", defaultMessage: "Google Cloud didn't say which disk the virtual machine uses, so nothing was copied." }), "GET instance returned no boot disk");
        const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15).toLowerCase();
        const name = `${record.name}-${stamp}`;

        await change(ctx, client, "POST", "global/snapshots", /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "ijhpfne8", defaultMessage: "copy the editor's disk" }), {
          json: { name, description: recordComment(record.name), sourceDisk: `projects/${client.project}/${disk.slice(disk.indexOf("zones/"))}`, labels: { [GCP_LABEL]: record.name } },
          name,
          what: "snapshot",
        });
        return {
          kind: "snapshot",
          snapshot: name,
          // i18n: After Back up, for the hosted editor on Google Cloud. {name} is the copy's (snapshot's) name; “Compute Engine › Snapshots” is the Google Cloud console's menu; “Install” is the name of a page in the hosted editor.
          message: speak(say({ id: "khu1b0cc", defaultMessage: "Google Cloud copied the editor's disk as the snapshot “{name}”. It stays until you delete it (Compute Engine › Snapshots in the Google Cloud console) and costs a little each month for its size; removing the editor here leaves it. To keep a copy of your own, download a backup from the editor's Install page." }, { name })),
        };
      });
    },

    removal(ctx, record) {
      return guarded(async () => {
        const client = await gcpClient(ctx);
        const resources: RecordedResource[] = [];
        const skipped: Array<{ resource: RecordedResource; reason: string }> = [];
        /** The kinds left alone on purpose (not merely gone): what holds them stays too. */
        const kept = new Set<string>();
        const keep = (resource: RecordedResource, reason: Said): void => {
          skipped.push({ resource, reason: speak(reason) });
          kept.add(resource.kind);
        };
        const gone = (resource: RecordedResource): void => {
          skipped.push({ resource, reason: speak(ALREADY_GONE) });
        };
        const name = record.name;
        const description = recordComment(name);
        const ip = addressOf(record);
        const ours = (kind: string) => record.resources.find((resource) => resource.kind === kind);
        const leavingMachine = { value: false };
        const machine = ours("machine");
        const subnet = ours("subnet");
        const network = ours("network");

        const check = async (resource: RecordedResource): Promise<void> => {
          if (resource.kind === "dns-record") {
            const ids = splitRecordId(resource.id);
            const cfKey = await ctx.secret("cloudflare");

            if (!ids || !cfKey) return keep(resource, NO_CLOUDFLARE_KEY);
            const found = await readRecord(ctx, cfKey, ids.zoneId, ids.recordId);

            if (!found) return gone(resource);
            if (found.comment !== recordComment(name)) return keep(resource, NOTE_CHANGED);
            if (found.name !== resource.name || (ip && found.content !== ip)) return keep(resource, POINTS_ELSEWHERE);
            return void resources.push(resource);
          }
          const current = await find<GcpNamed & GcpInstance>(client, resource.id, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. {name} is the name of something made in Google Cloud, such as a network or a disk. */ say({ id: "b25n0ipe", defaultMessage: "read {name}" }, { name: resource.name }));

          if (!current) return gone(resource);
          if (current.name !== resource.name) return keep(resource, renamed(current.name ?? ""));
          if (resource.kind === "machine") {
            if (!labelled(current.labels, name)) return keep(resource, LABEL_CHANGED);
            leavingMachine.value = true;
          } else if (resource.kind === "disk") {
            if (!labelled(current.labels, name)) return keep(resource, LABEL_CHANGED);
            const others = (current.users ?? []).filter((user) => !(machine && leavingMachine.value && user.endsWith(`/${machine.id}`)));

            if (others.length) {
              return keep(
                resource,
                machine && others.some((user) => user.endsWith(`/${machine.id}`))
                  ? /* i18n: Why removing the hosted editor on Google Cloud leaves its disk alone. */ say({ id: "dsw2sv2m", defaultMessage: "The virtual machine that uses it was left alone, so its disk is too." })
                  : /* i18n: Why removing the hosted editor on Google Cloud leaves its disk alone. */ say({ id: "ldwznps6", defaultMessage: "Another virtual machine uses it now." })
              );
            }
          } else if (resource.kind === "address") {
            if (!labelled(current.labels, name)) return keep(resource, LABEL_CHANGED);
            const others = (current.users ?? []).filter((user) => !(machine && leavingMachine.value && user.endsWith(`/${machine.id}`)));

            if (others.length) {
              return keep(
                resource,
                machine && others.some((user) => user.endsWith(`/${machine.id}`))
                  ? /* i18n: Why removing the hosted editor on Google Cloud leaves its fixed address alone. */ say({ id: "dtv257vc", defaultMessage: "The virtual machine that uses it was left alone, so its address is too." })
                  : /* i18n: Why removing the hosted editor on Google Cloud leaves its fixed address alone. */ say({ id: "rjui8y9v", defaultMessage: "Something else uses it now." })
              );
            }
          } else if (resource.kind === "firewall-rule") {
            // i18n: Why removing the hosted editor on Google Cloud leaves its firewall rule alone.
            if (kept.has("machine")) return keep(resource, say({ id: "d15z4bk2", defaultMessage: "The virtual machine it lets the web in to was left alone, so this rule is too." }));
            if (current.description !== description) return keep(resource, DESCRIPTION_CHANGED);
            // i18n: Why removing the hosted editor on Google Cloud leaves its firewall rule alone.
            if (network && !current.network?.endsWith(`/${network.id}`)) return keep(resource, say({ id: "xysnqjzs", defaultMessage: "It belongs to another network now." }));
          } else if (resource.kind === "subnet") {
            // i18n: Why removing the hosted editor on Google Cloud leaves its subnet alone.
            if (kept.has("machine")) return keep(resource, say({ id: "gj5resem", defaultMessage: "The virtual machine in it was left alone, so the subnet is too." }));
            if (current.description !== description) return keep(resource, DESCRIPTION_CHANGED);
            const aggregated = await ok<{ items?: Record<string, { instances?: GcpInstance[] }> }>(client, "GET", "aggregated/instances", /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "k7250ek8", defaultMessage: "list the project's virtual machines" }));
            const strangers = Object.values(aggregated.items ?? {})
              .flatMap((scope) => scope.instances ?? [])
              .filter((instance) => (instance.networkInterfaces ?? []).some((nic) => nic.subnetwork?.endsWith(`/${resource.id}`)))
              .filter((instance) => !(leavingMachine.value && instance.name === machine?.name));

            if (strangers.length) {
              // i18n: One virtual machine in the hosted editor's subnet that this app didn't create, in a list of them. {name} is its name in Google Cloud.
              const things = strangers.map((instance) => say({ id: "cu6u3yy4", defaultMessage: "the virtual machine “{name}”" }, { name: instance.name ?? "" }));

              // i18n: Why removing the hosted editor on Google Cloud leaves its subnet alone. {things} lists the virtual machines this app didn't create (“the virtual machine “web-1””); {count} is how many there are.
              return keep(resource, say({ id: "pvwhakau", defaultMessage: "{count, plural, =1 {It now also holds {things}, which wasn't created here.} other {It now also holds {things}, which weren't created here.}}" }, { count: things.length, things: spokenList(things) }));
            }
          } else if (resource.kind === "network") {
            if (current.description !== description) return keep(resource, DESCRIPTION_CHANGED);
            // i18n: Why removing the hosted editor on Google Cloud leaves its network alone.
            if (kept.has("subnet") || kept.has("firewall-rule") || kept.has("machine")) return keep(resource, say({ id: "b7wry18i", defaultMessage: "Something in it was left alone, so the network is too: it can only go once everything in it is gone." }));
            const ourRule = ours("firewall-rule");
            const foreignSubnets = (current.subnetworks ?? []).filter((url) => !(subnet && url.endsWith(`/${subnet.id}`)));
            const firewalls = await ok<{ items?: Array<{ name?: string; network?: string }> }>(client, "GET", "global/firewalls", /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. */ say({ id: "qvbdbaum", defaultMessage: "list the project's firewall rules" }));
            const foreignRules = (firewalls.items ?? []).filter((rule) => rule.network?.endsWith(`/${resource.id}`) && rule.name !== ourRule?.name);
            const parts = [
              ...foreignSubnets.map((url) => /* i18n: One thing in the hosted editor's network that this app didn't create, in a list of them. {name} is its name in Google Cloud. */ say({ id: "v6bhhjpu", defaultMessage: "a subnet ({name})" }, { name: lastPart(url) })),
              ...foreignRules.map((rule) => /* i18n: One thing in the hosted editor's network that this app didn't create, in a list of them. {name} is its name in Google Cloud. */ say({ id: "ioq1r2mr", defaultMessage: "a firewall rule ({name})" }, { name: rule.name ?? "" })),
            ];

            if (parts.length) {
              // i18n: Why removing the hosted editor on Google Cloud leaves its network alone. {things} lists what this app didn't create (“a subnet (a) and a firewall rule (b)”); {count} is how many there are.
              return keep(resource, say({ id: "izdqnkol", defaultMessage: "{count, plural, =1 {It now also holds {things}, which wasn't created here; it can only go once that is gone.} other {It now also holds {things}, which weren't created here; it can only go once those are gone.}}" }, { count: parts.length, things: spokenList(parts) }));
            }
          } else return keep(resource, UNKNOWN_KIND);
          resources.push(resource);
        };

        // The machine first (whether its disk and address can go depends on it), the network last (it depends on everything in it).
        const order = ["machine", "disk", "address", "dns-record", "firewall-rule", "subnet", "network"];
        const checkOrder = [...record.resources].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));

        for (const resource of checkOrder) await check(resource);
        const positions = new Map(record.resources.map((resource, index) => [resource, index]));

        return {
          resources: resources.sort((a, b) => positions.get(a)! - positions.get(b)!),
          skipped,
          kept: [
            // i18n: A line under “Kept” when removing the hosted editor on Google Cloud. Back up is a button on the Online screen; “Compute Engine › Snapshots” is the Google Cloud console's menu.
            speak(say({ id: "fu7l3ux2", defaultMessage: "Copies of the editor's disk made with Back up (snapshots): they stay in the project until you delete them in Compute Engine › Snapshots" })),
            // i18n: A line under “Kept” when removing the hosted editor on Google Cloud. Compute Engine is Google's product's name.
            speak(say({ id: "fw1zdf18", defaultMessage: "The Compute Engine API stays on in the project" })),
          ],
        };
      });
    },

    remove(ctx, record, input) {
      return guarded(async () => {
        const client = await gcpClient(ctx);
        // Newest first, in an order Google accepts: nothing is deleted while something still uses it.
        const order = ["dns-record", "machine", "disk", "address", "firewall-rule", "subnet", "network"];
        const sorted = [...record.resources].reverse().sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
        /* i18n: A job's progress line while removing the hosted editor on Google Cloud, one for each kind of thing it
           deletes: the virtual machine, its disk, the fixed address, the firewall rule, the subnet and the network. */
        const WORDS = message({ id: "ted5qpkb", defaultMessage: "{kind, select, machine {Stopping and deleting the virtual machine (its disk goes with it)…} disk {Deleting the editor's disk…} address {Giving back the fixed address…} firewall_rule {Closing the web ports (the firewall rule)…} subnet {Deleting the subnet…} other {Deleting the network…}}" });
        const progressKinds = ["machine", "disk", "address", "firewall-rule", "subnet", "network"];

        for (const resource of sorted) {
          if (resource.kind === "dns-record") {
            const ids = splitRecordId(resource.id);
            const cfKey = await ctx.secret("cloudflare");

            input.onProgress({ detail: speak(/* i18n: A job's progress line while removing the hosted editor. {host} is one of its addresses (cms.example.com). */ say({ id: "axj1dscl", defaultMessage: "Deleting the DNS name {host} on Cloudflare…" }, { host: resource.name })) });
            if (ids && cfKey) await deleteRecord(ctx, cfKey, ids.zoneId, ids.recordId, resource.name);
          } else if (progressKinds.includes(resource.kind)) {
            input.onProgress({ detail: speak(say(WORDS, { kind: resource.kind.replace(/-/g, "_") })) });
            await remove(ctx, client, resource.id, /* i18n: A step, after “Google Cloud couldn't”: lower case, in the infinitive. {name} is the name of something made in Google Cloud, such as a network or a disk. */ say({ id: "rgkb7vei", defaultMessage: "delete {name}" }, { name: resource.name }));
          } else continue;
          await input.onRemoved(resource);
        }
      });
    },
  };
}
