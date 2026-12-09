/**
 * "Cloudflare in front of a computer of yours". Cloudflare's own container
 * product can't hold an install: its disk starts fresh after every sleep,
 * restart or update (developers.cloudflare.com/containers/platform-details/,
 * read 2026-11-23). What works today: a Cloudflare Tunnel to a computer the
 * person runs, which dials out to Cloudflare, so no port is opened.
 *
 * With the stored Cloudflare key, `create` makes (create-remote-tunnel-api,
 * read 2026-11-23):
 *   1. POST /accounts/:a/cfd_tunnel { name, config_src: "cloudflare" }
 *   2. PUT  /accounts/:a/cfd_tunnel/:id/configurations — the three names to
 *      http://editor:4400, then the catch-all every ingress list must end with
 *   3. POST /zones/:z/dns_records × 3 — proxied CNAMEs to
 *      <tunnel id>.cfargotunnel.com, each with a comment naming the install
 * and the person starts the editor and the connector with the files it hands
 * over (the connector's key fetched fresh from GET …/cfd_tunnel/:id/token,
 * never stored). Removing deletes the DNS records (deleting a tunnel leaves
 * them behind), clears the tunnel's connections, then the tunnel.
 *
 * Cloudflare's free certificate covers a domain and the names one level below
 * it, so an address deeper than that is refused in the plan.
 */
import { PRODUCT } from "../brand";
import { depthBelow } from "./addresses";
import { canReadDns, cf, cfFailure, cfRaw, checkCloudflareKey, CLOUDFLARE_API, createRecord, deleteRecord, dnsGap, dnsLack, dnsRefusal, listAccounts, listZones, readRecord, recordResourceId, recordsNamed, splitRecordId, tunnelGap, tunnelLack, tunnelRefusal, ZONE_LIST_LACK, zoneFor, zoneListGap, type CfZone } from "./cloudflare-api";
import { HostingError } from "./errors";
import { INSTALL_PORT, recipeFiles } from "./recipe";
import { recordComment } from "./tag";
import type { CostEstimate, EditorAddresses, EditorHost, EditorHostAccount, EditorHostContext, EditorHostGap, HostedEditorRecord, PlanProblem, RecordedResource, ManualStep } from "./types";
import { speak } from "../messages/language";
import { say, type Said } from "../messages/said";
import { ALREADY_GONE, NOTE_CHANGED, POINTS_ELSEWHERE, renamed, UNKNOWN_KIND } from "./left-alone";

// i18n: The name of a place the hosted editor can run: on the person's own computer, reached through Cloudflare (a company). Shown in the list of hosts and in sentences such as “On {host}”.
export const CLOUDFLARE_HOST_NAME = say({ id: "qzdk5d6x", defaultMessage: "Cloudflare, in front of a computer of yours" });

/** What the Cloudflare host costs, in the language of the request asking. */
export function cloudflareCost(): CostEstimate {
  return {
    monthly: 0,
    currency: "USD",
    lines: [
      { label: speak(/* i18n: A line of what a hosted editor behind Cloudflare costs a month (free). Cloudflare Tunnel is Cloudflare's product's name. */ say({ id: "ngrgzato", defaultMessage: "Cloudflare Tunnel (every account includes 1,000 at no cost)" })), amount: 0 },
      { label: speak(/* i18n: A line of what a hosted editor behind Cloudflare costs a month (free): the editor's, its preview's and its live comparison's addresses. */ say({ id: "qgnqxac4", defaultMessage: "Three DNS names on your domain" })), amount: 0 },
    ],
    // i18n: Under the cost of a hosted editor behind Cloudflare, which runs on the person's own computer.
    note: speak(say({ id: "wwlkfyn9", defaultMessage: "Cloudflare charges nothing for this. The editor runs on a computer of yours, so what that computer costs is yours: nothing more on one you already have." })),
    source: "https://developers.cloudflare.com/tunnel/features/tunnels-for-platforms/",
    checked: "2026-11-23",
  };
}

const tunnelPath = (account: string, id?: string) => `accounts/${encodeURIComponent(account)}/cfd_tunnel${id ? `/${encodeURIComponent(id)}` : ""}`;

async function keyOf(ctx: EditorHostContext): Promise<string> {
  const key = await ctx.secret("cloudflare");

  if (!key) throw new HostingError("no-key", say({ id: "c4jpoc2p", defaultMessage: "Add a Cloudflare access key first. Paste it in the setup, or start the app with CLOUDFLARE_API_TOKEN set." }));
  return key;
}

/** The account's name for a sentence, or its id when the key can't list accounts. */
async function accountName(ctx: EditorHostContext, key: string, account: string): Promise<string> {
  const accounts = await listAccounts(ctx, key).catch(() => null);

  return accounts?.find((entry) => entry.id === account)?.name ?? account;
}

/**
 * What the key reaches and may do. `needTunnel`: the Cloudflare host (a
 * missing permission stops it); otherwise Fly.io asking only about DNS (a
 * missing permission means the names are added by hand).
 */
export async function inspectCloudflare(ctx: EditorHostContext, key: string, needTunnel: boolean): Promise<EditorHostAccount> {
  await checkCloudflareKey(ctx, key);
  const gaps: EditorHostGap[] = [];
  const [listed, zones] = await Promise.all([listAccounts(ctx, key), listZones(ctx, key)]);

  if (zones === null) gaps.push(zoneListGap(needTunnel));
  const accounts = listed ?? [];

  // A key without Account Settings › Read still names its accounts through its domains.
  for (const zone of zones ?? []) {
    if (zone.account?.id && !accounts.some((account) => account.id === zone.account!.id)) accounts.push({ id: zone.account.id, name: zone.account.name?.trim() || zone.account.id });
  }
  const domains: Array<{ id: string; name: string }> = [];

  for (const zone of (zones ?? []).slice(0, 25)) {
    if (await canReadDns(ctx, key, zone.id)) domains.push({ id: zone.id, name: zone.name });
  }
  if (zones && zones.length > 0 && domains.length === 0) gaps.push(dnsGap(zones.length === 1 ? zones[0]!.name : null, needTunnel));
  if (needTunnel) {
    for (const account of accounts) {
      const response = await cfRaw<unknown[]>(ctx, key, "GET", tunnelPath(account.id), { query: { per_page: "1", is_deleted: "false" } });

      if (response.status === 403) gaps.push(tunnelGap(account.name));
      else if (!response.ok || response.body?.success === false) throw cfFailure(response, "GET", tunnelPath(account.id), /* i18n: A step, after “Cloudflare couldn't”: lower case, in the infinitive. */ say({ id: "fibf3er3", defaultMessage: "list the account's tunnels" }));
    }
    if (accounts.length > 0 && !gaps.some((gap) => gap.blocking)) {
      gaps.push({
        // i18n: A note on the hosted editor's connect step, under what the Cloudflare key can do. “Account › Cloudflare Tunnel › Edit” and “Zone › DNS › Edit” are permissions' names on Cloudflare's screens: keep them as Cloudflare writes them.
        what: speak(say({ id: "hy1d7a6f", defaultMessage: "Cloudflare lets an app check only that a key may read tunnels and DNS records, not that it may also make them (Account › Cloudflare Tunnel › Edit, Zone › DNS › Edit)." })),
        // i18n: Follows “Cloudflare lets an app check only that a key may read tunnels and DNS records, not that it may also make them…”.
        where: speak(say({ id: "mkno1oa7", defaultMessage: "If the key may only read them, creating stops at its first step and says which permission to add; nothing is left half-made." })),
        url: "https://dash.cloudflare.com/profile/api-tokens",
        blocking: false,
      });
    }
  }
  return { accounts, regions: [], domains, gaps };
}

/** A problem with the three names: what is wrong (an error's sentence when creating), and the fix a plan shows with it. */
interface ZoneProblem {
  readonly message: Said;
  readonly fix: Said;
}

/** The zone all three names are in, and the first problem with them. */
export function zoneProblem(zones: CfZone[] | null, addresses: EditorAddresses): { zone: CfZone; problem: null } | { zone: CfZone | null; problem: ZoneProblem } {
  if (zones === null) return { zone: null, problem: { message: ZONE_LIST_LACK.what, fix: ZONE_LIST_LACK.where } };
  const zone = zoneFor(zones, addresses.editor);

  if (!zone) {
    return {
      zone: null,
      problem: {
        // i18n: {host} is the editor's web address, such as cms.example.com.
        message: say({ id: "a38tpvs1", defaultMessage: "{host} isn't on a domain this Cloudflare key can see." }, { host: addresses.editor }),
        // i18n: “Any server with Docker” is the name of another choice on the same screen.
        fix: say({ id: "mlrubldx", defaultMessage: "Add the domain to Cloudflare (or include it in the key's Zone Resources), or choose “Any server with Docker”." }),
      },
    };
  }
  for (const host of [addresses.editor, addresses.preview, addresses.live]) {
    const depth = depthBelow(host, zone.name);

    if (depth < 0) {
      return {
        zone,
        problem: {
          // i18n: {host} is a web address, such as cms-preview.example.com; {zone} its domain, such as example.com.
          message: say({ id: "xmrwk60a", defaultMessage: "{host} isn't on {zone}, like the editor's address: all three need the same domain." }, { host, zone: zone.name }),
          fix: say({ id: "sp1a0z2a", defaultMessage: "Use names on the same domain, like cms.example.com, cms-preview.example.com and cms-live.example.com." }),
        },
      };
    }
    if (depth > 1) {
      return {
        zone,
        problem: {
          // i18n: {host} is a web address, such as a.cms.example.com; {zone} its domain, such as example.com.
          message: say({ id: "jfoxjlpg", defaultMessage: "{host} is more than one level below {zone}, and Cloudflare's free certificate covers only one level (like cms.{zone})." }, { host, zone: zone.name }),
          // i18n: {zone} is a domain, such as example.com; {price} is the least Cloudflare's Advanced Certificate costs a month, in whole dollars.
          fix: say({ id: "rhahnd3i", defaultMessage: "Use names one level below {zone}, like cms.{zone} — or order an Advanced Certificate for these names on Cloudflare (from {price, number, ::currency/USD precision-integer} a month)." }, { zone: zone.name, price: 10 }),
        },
      };
    }
  }
  return { zone, problem: null };
}

function tunnelSteps(addresses: EditorAddresses): ManualStep[] {
  return [
    {
      // i18n: A step to run a hosted editor behind Cloudflare on the person's own computer: its title. Docker is a program.
      title: speak(say({ id: "qla2w239", defaultMessage: "Copy the files to a computer with Docker" })),
      // i18n: Under the step “Copy the files to a computer with Docker”. A NAS is a storage box on a home or office network; the connector is Cloudflare's program that links the computer to Cloudflare.
      detail: speak(say({ id: "zobgz31s", defaultMessage: "Any computer that stays on: a small server, a spare machine, a NAS. It needs no open ports: the connector dials out to Cloudflare." })),
    },
    {
      // i18n: A step to run a hosted editor behind Cloudflare: its title.
      title: speak(say({ id: "x04xn9p1", defaultMessage: "Start it" })),
      // i18n: Under the step “Start it” for a hosted editor behind Cloudflare: the command to run follows. The connector is Cloudflare's program that links the computer to Cloudflare.
      detail: speak(say({ id: "b97tpase", defaultMessage: "In the folder with the files, start the editor and the connector. The first start downloads them and takes a minute or two." })),
      copy: "docker compose up -d",
    },
    {
      // i18n: The last step to run a hosted editor behind Cloudflare: its title. Check is a button on the Online screen.
      title: speak(say({ id: "qlhk46g5", defaultMessage: "Then come back and choose Check" })),
      // i18n: Under the step “Then come back and choose Check”. {editor} is the hosted editor's address (cms.example.com). “First run” is the name of its one-time setup page.
      detail: speak(say({ id: "dqwb17nd", defaultMessage: "Once {editor} answers, the site is handed over and you get the first-run link." }, { editor: addresses.editor })),
    },
  ];
}

export function createCloudflareEditorHost(): EditorHost {
  return {
    id: "cloudflare",
    name: "Cloudflare",
    apis: { cloudflare: CLOUDFLARE_API },
    // A getter: said in the language of the request reading it.
    get info(): EditorHost["info"] {
      return {
        id: "cloudflare",
        name: speak(CLOUDFLARE_HOST_NAME),
        // i18n: What the host “Cloudflare, in front of a computer of yours” is, in the list of hosts. Docker is a program; a tunnel is Cloudflare's link to the computer.
        summary: speak(say({ id: "pbimuszl", defaultMessage: "Runs the editor on any computer of yours with Docker and reaches it at your own addresses through Cloudflare, with no ports opened. A tunnel and three DNS names are created on your Cloudflare account." })),
        kind: "self-run",
        credentials: [
          {
            secret: "cloudflare",
            // i18n: The name of the key the hosted editor's setup asks for, for the host behind Cloudflare.
            label: speak(say({ id: "rdnkze5j", defaultMessage: "Cloudflare access key" })),
            // i18n: Under the field for the Cloudflare access key. “API token” is Cloudflare's own name for it.
            help: speak(say({ id: "l4kk0d4j", defaultMessage: "Cloudflare calls it an API token. It lets this app create the tunnel and the three DNS names. It's kept on this computer only." })),
            docsUrl: "https://developers.cloudflare.com/fundamentals/api/get-started/create-token/",
            // Cloudflare's own names for the permissions, as its screens show them.
            permissions: ["Account › Cloudflare Tunnel › Edit", "Zone › DNS › Edit", "Zone › Zone › Read"],
            required: true,
          },
        ],
        cost: cloudflareCost(),
        options: [],
        docsUrl: "https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel-api/",
      };
    },

    async inspect(ctx) {
      return inspectCloudflare(ctx, await keyOf(ctx), true);
    },

    async plan(ctx, request, input) {
      const key = await keyOf(ctx);
      const problems: PlanProblem[] = [];
      const { zone, problem } = zoneProblem(await listZones(ctx, key), input.addresses);

      if (!request.account) problems.push({ message: /* i18n: A problem in the plan for a hosted editor behind Cloudflare: no Cloudflare account was chosen. */ say({ id: "cwweowhk", defaultMessage: "Choose the Cloudflare account the tunnel goes in." }) });
      if (problem) problems.push({ message: problem.message, fix: problem.fix });
      const names = [input.addresses.editor, input.addresses.preview, input.addresses.live];

      if (zone && !problem) {
        if (!(await canReadDns(ctx, key, zone.id))) problems.push({ message: dnsLack(zone.name).what, fix: dnsLack(zone.name).where });
        else {
          for (const host of names) {
            if ((await recordsNamed(ctx, key, zone.id, host)).length > 0) {
              problems.push({
                // i18n: A problem in the plan. {host} is one of the hosted editor's addresses (cms.example.com).
                message: say({ id: "sqax1m7x", defaultMessage: "There's already a DNS record for {host} on Cloudflare." }, { host }),
                // i18n: How to fix “There's already a DNS record for … on Cloudflare.”
                fix: say({ id: "ce3vsaug", defaultMessage: "Choose another address, or delete that record on Cloudflare first." }),
              });
            }
          }
        }
      }
      if (request.account) {
        const response = await cfRaw<Array<{ name?: string; deleted_at?: string | null }>>(ctx, key, "GET", tunnelPath(request.account), { query: { name: request.name, is_deleted: "false" } });

        if (response.status === 403) problems.push({ message: tunnelLack(await accountName(ctx, key, request.account)).what, fix: tunnelLack(request.account).where });
        else if (!response.ok || response.body?.success === false) throw cfFailure(response, "GET", tunnelPath(request.account), /* i18n: A step, after “Cloudflare couldn't”: lower case, in the infinitive. */ say({ id: "fibf3er3", defaultMessage: "list the account's tunnels" }));
        else if ((response.body?.result ?? []).some((tunnel) => tunnel.name === request.name && !tunnel.deleted_at)) {
          problems.push({
            // i18n: A problem in the plan. {name} is the hosted editor's short name (“acme-editor”); a tunnel is Cloudflare's link to the person's computer.
            message: say({ id: "vjjtaev8", defaultMessage: "There's already a tunnel called “{name}” in this Cloudflare account." }, { name: request.name }),
            // i18n: How to fix a name that is already taken on the host.
            fix: say({ id: "wwienis4", defaultMessage: "Choose another name." }),
          });
        }
      }
      const resources: RecordedResource[] = [
        { kind: "tunnel", id: "", name: request.name, detail: /* i18n: What the plan will create on Cloudflare: the tunnel. {port} is a port number; keep the address “http://editor:{port}” as it is. */ say({ id: "zyjhbo7q", defaultMessage: "A Cloudflare Tunnel sending the three names to the editor (http://editor:{port} on your computer)" }, { port: String(INSTALL_PORT) }) },
        ...names.map((host) => ({ kind: "dns-record", id: "", name: host, detail: /* i18n: What the plan will create on Cloudflare: a DNS name. {host} is one of the hosted editor's addresses (cms.example.com). */ say({ id: "z8cps79m", defaultMessage: "{host} → the tunnel, through Cloudflare" }, { host }) })),
      ];
      const files = recipeFiles({ name: request.name, addresses: input.addresses, image: input.image, proxy: "tunnel", ...(input.environment?.GALLEY_SETUP_TOKEN_SHA256 ? { setupTokenSha256: input.environment.GALLEY_SETUP_TOKEN_SHA256 } : {}) });

      return { resources, cost: cloudflareCost(), steps: tunnelSteps(input.addresses), files, problems };
    },

    async create(ctx, input) {
      const key = await keyOf(ctx);
      const { request, plan } = input;
      const account = request.account;
      const { zone, problem } = zoneProblem(await listZones(ctx, key), plan.addresses);

      if (problem) throw new HostingError("invalid", problem.message);
      input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor is put online behind Cloudflare. */ say({ id: "jfb6vqfv", defaultMessage: "Creating the tunnel on Cloudflare…" })), progress: 0.1 });
      const created = await cfRaw<{ id?: string; name?: string }>(ctx, key, "POST", tunnelPath(account), { json: { name: request.name, config_src: "cloudflare" } });

      if (created.status === 403) throw new HostingError("permission", tunnelRefusal(await accountName(ctx, key, account)));
      if (!created.ok || created.body?.success === false) throw cfFailure(created, "POST", tunnelPath(account), /* i18n: A step, after “Cloudflare couldn't”: lower case, in the infinitive. */ say({ id: "vdiyubw5", defaultMessage: "create the tunnel" }));
      const tunnelId = created.body?.result?.id;

      if (!tunnelId) throw new HostingError("host", say({ id: "gz1ruxsp", defaultMessage: "Cloudflare didn't say which tunnel it made. Try again." }), "POST cfd_tunnel returned no id");
      await input.onResource({ kind: "tunnel", id: tunnelId, name: request.name, detail: /* i18n: What was created on Cloudflare, as the removal lists it later. {account} is the Cloudflare account's id. */ say({ id: "zsqy7etv", defaultMessage: "Cloudflare Tunnel in account {account}" }, { account }) });
      input.onProgress({ detail: speak(/* i18n: A job's progress line while the hosted editor is put online behind Cloudflare: its three addresses are routed through the tunnel. */ say({ id: "xh3qlj3f", defaultMessage: "Sending the three names through the tunnel…" })), progress: 0.3 });
      const names = [plan.addresses.editor, plan.addresses.preview, plan.addresses.live];

      await cf(ctx, key, "PUT", `${tunnelPath(account, tunnelId)}/configurations`, /* i18n: A step, after “Cloudflare couldn't”: lower case, in the infinitive. */ say({ id: "zvj3o0pj", defaultMessage: "set where the tunnel sends the three names" }), {
        json: { config: { ingress: [...names.map((hostname) => ({ hostname, service: `http://editor:${INSTALL_PORT}` })), { service: "http_status:404" }] } },
        permission: tunnelRefusal(await accountName(ctx, key, account)),
      });
      for (const [index, host] of names.entries()) {
        input.onProgress({ detail: speak(/* i18n: A job's progress line. {host} is one of the hosted editor's addresses (cms.example.com). */ say({ id: "q0r7x0li", defaultMessage: "Adding the DNS name {host}…" }, { host })), progress: 0.45 + index * 0.15 });
        const record = await createRecord(ctx, key, zone, { name: host, content: `${tunnelId}.cfargotunnel.com`, proxied: true, comment: recordComment(request.name) });

        await input.onResource({ kind: "dns-record", id: recordResourceId(zone.id, record.id), name: host, detail: /* i18n: What was created on Cloudflare, as the removal lists it later. {host} is one of the hosted editor's addresses; {zone} its domain (example.com). */ say({ id: "b6bm8xvh", defaultMessage: "{host} → the tunnel, on {zone}" }, { host, zone: zone.name }) });
      }
      input.onProgress({ detail: speak(/* i18n: How putting the editor online behind Cloudflare ends: nothing runs until the person starts the files. {product} is the editor's name. */ say({ id: "r061ksh8", defaultMessage: "The tunnel is ready. Start the files on your computer; {product} hands the site over once it answers." }, { product: PRODUCT.name })), progress: 1 });
    },

    async pending(ctx, record) {
      const key = await keyOf(ctx);
      const tunnel = record.resources.find((resource) => resource.kind === "tunnel");
      let tunnelToken: string | undefined;

      if (tunnel) tunnelToken = (await cf<string>(ctx, key, "GET", `${tunnelPath(record.account, tunnel.id)}/token`, /* i18n: A step, after “Cloudflare couldn't”: lower case, in the infinitive. */ say({ id: "r0b42dz5", defaultMessage: "read the connector's key" }))) ?? undefined;
      const files = recipeFiles({
        name: record.name,
        addresses: record.addresses,
        image: record.image,
        proxy: "tunnel",
        ...(tunnelToken ? { tunnelToken } : {}),
        ...(record.environment?.GALLEY_SETUP_TOKEN_SHA256 ? { setupTokenSha256: record.environment.GALLEY_SETUP_TOKEN_SHA256 } : {}),
      });

      return { steps: tunnelSteps(record.addresses), files };
    },

    async backup(_ctx, record) {
      return {
        kind: "page",
        url: `https://${record.addresses.editor}/install`,
        // i18n: After Back up, for a hosted editor behind Cloudflare on the person's own computer. “Install” is the name of a page in that editor; a Docker volume is the disk Docker keeps for it.
        message: speak(say({ id: "cdtta5fn", defaultMessage: "Backups of an editor on your own computer are downloaded from its Install page. To copy its whole disk, back up the Docker volume there." })),
      };
    },

    async removal(ctx, record) {
      const key = await keyOf(ctx);
      const resources: RecordedResource[] = [];
      const skipped: Array<{ resource: RecordedResource; reason: string }> = [];
      const tunnelId = record.resources.find((resource) => resource.kind === "tunnel")?.id;

      for (const resource of record.resources) {
        if (resource.kind === "tunnel") {
          const response = await cfRaw<{ name?: string; deleted_at?: string | null }>(ctx, key, "GET", tunnelPath(record.account, resource.id));

          if (response.status === 404 || response.body?.result?.deleted_at) skipped.push({ resource, reason: speak(ALREADY_GONE) });
          else if (!response.ok || response.body?.success === false) throw cfFailure(response, "GET", tunnelPath(record.account, resource.id), /* i18n: A step, after “Cloudflare couldn't”: lower case, in the infinitive. */ say({ id: "o615z2cx", defaultMessage: "read the tunnel" }));
          else if (response.body?.result?.name !== resource.name) skipped.push({ resource, reason: speak(renamed(response.body?.result?.name ?? "")) });
          else resources.push(resource);
        } else if (resource.kind === "dns-record") {
          const ids = splitRecordId(resource.id);
          const found = ids ? await readRecord(ctx, key, ids.zoneId, ids.recordId) : null;

          if (!found) skipped.push({ resource, reason: speak(ALREADY_GONE) });
          else if (found.comment !== recordComment(record.name)) skipped.push({ resource, reason: speak(NOTE_CHANGED) });
          else if (found.content !== `${tunnelId}.cfargotunnel.com` || found.name !== resource.name) skipped.push({ resource, reason: speak(POINTS_ELSEWHERE) });
          else resources.push(resource);
        } else {
          skipped.push({ resource, reason: speak(UNKNOWN_KIND) });
        }
      }
      return { resources, skipped };
    },

    async remove(ctx, record, input) {
      const key = await keyOf(ctx);
      const newestFirst = [...record.resources].reverse();

      for (const resource of newestFirst) {
        input.onProgress({
          detail:
            resource.kind === "tunnel"
              ? speak(/* i18n: A job's progress line while removing a hosted editor behind Cloudflare. */ say({ id: "rtwmzeaq", defaultMessage: "Deleting the tunnel…" }))
              : speak(/* i18n: A job's progress line while removing a hosted editor. {host} is one of its addresses (cms.example.com). */ say({ id: "iocnqnk0", defaultMessage: "Deleting the DNS name {host}…" }, { host: resource.name })),
        });
        if (resource.kind === "dns-record") {
          const ids = splitRecordId(resource.id);

          if (ids) await deleteRecord(ctx, key, ids.zoneId, ids.recordId, resource.name);
        } else if (resource.kind === "tunnel") {
          // A tunnel can only be deleted with no connections left.
          const connections = await cfRaw<unknown>(ctx, key, "DELETE", `${tunnelPath(record.account, resource.id)}/connections`);

          if (!connections.ok && connections.status !== 404) throw cfFailure(connections, "DELETE", `${tunnelPath(record.account, resource.id)}/connections`, /* i18n: A step, after “Cloudflare couldn't”: lower case, in the infinitive. */ say({ id: "odppcrr9", defaultMessage: "disconnect the tunnel" }));
          const response = await cfRaw<unknown>(ctx, key, "DELETE", tunnelPath(record.account, resource.id));

          if (response.status !== 404 && (!response.ok || response.body?.success === false)) {
            const failure = cfFailure(response, "DELETE", tunnelPath(record.account, resource.id), /* i18n: A step, after “Cloudflare couldn't”: lower case, in the infinitive. */ say({ id: "au9atq9x", defaultMessage: "delete the tunnel" }));

            throw response.status === 400 || response.status === 409
              ? new HostingError("host", say({ id: "g2sy103m", defaultMessage: "Cloudflare won't delete the tunnel while the editor's computer is still connected to it. Stop it there first (docker compose down), then remove again." }), failure.detail)
              : failure;
          }
        }
        await input.onRemoved(resource);
      }
    },
  };
}
