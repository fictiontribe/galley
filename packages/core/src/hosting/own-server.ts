/**
 * "Any server with Docker": no account and no API. The plan is the files —
 * the editor and Caddy in one compose project (or behind a Caddy the server's
 * editors share), a Caddyfile and an .env — and the steps: three DNS names
 * pointing at the server, then `docker compose up -d`. Nothing is created
 * anywhere by this app, so there is nothing for it to remove; `check` hands
 * the site over once the install answers at its address.
 */
import { PRODUCT } from "../brand";
import { recipeFiles, type RecipeProxy } from "./recipe";
import type { CostEstimate, EditorAddresses, EditorHost, HostedEditorRecord, ManualStep, RecipeFile } from "./types";
import { speak } from "../messages/language";
import { say } from "../messages/said";

/**
 * What a small server costs, from the providers' own pages (read 2026-11-23):
 * DigitalOcean's Basic Droplet with 2 GiB, 1 vCPU, 50 GiB disk is $12.00 a
 * month with its IPv4 address included; Hetzner's CPX12 (1 vCPU, 2 GB) is
 * from €9.99 a month before VAT. Said in the language of the request asking.
 */
export function ownServerCost(): CostEstimate {
  return {
    monthly: 12,
    currency: "USD",
    lines: [
      { label: speak(/* i18n: A line of what a hosted editor on a server of the person's own costs a month; its price follows. DigitalOcean is a company, Basic Droplet its product. */ say({ id: "c28tfzoh", defaultMessage: "A server with 2 GB of memory (for example DigitalOcean's Basic Droplet: 1 CPU, 50 GB disk, address included)" })), amount: 12 },
      { label: speak(/* i18n: A line of what a hosted editor costs a month (free). Caddy is a program; Let's Encrypt is the free service that issues the certificates. */ say({ id: "kw0lacgk", defaultMessage: "HTTPS certificates (Caddy gets them from Let's Encrypt)" })), amount: 0 },
    ],
    // i18n: Under the cost of a hosted editor on a server of the person's own. {digitalOcean} and {hetzner} are monthly prices. DigitalOcean and Hetzner are companies; CPX12 is a product's name.
    note: speak(say({ id: "v7gxdz63", defaultMessage: "What a small server costs: {digitalOcean, number, ::currency/USD} a month at DigitalOcean, or from {hetzner, number, ::currency/EUR} a month before VAT for Hetzner's CPX12 (1 CPU, 2 GB). On a server you already have, nothing more." }, { digitalOcean: 12, hetzner: 9.99 })),
    source: "https://www.digitalocean.com/pricing/droplets",
    checked: "2026-11-23",
  };
}

function proxyOf(options: Record<string, string> | undefined): RecipeProxy {
  return options?.proxy === "shared-proxy" ? "shared-proxy" : "caddy";
}

function steps(addresses: EditorAddresses, proxy: RecipeProxy, name: string): ManualStep[] {
  const names = [addresses.editor, addresses.preview, addresses.live];

  return [
    {
      // i18n: A step to put a hosted editor on a server of the person's own: its title. The three addresses are the editor's, its preview's and its live comparison's.
      title: speak(say({ id: "ldd0rphf", defaultMessage: "Point the three addresses at the server" })),
      // i18n: Under the step “Point the three addresses at the server”. {editor}, {preview} and {live} are the three addresses (cms.example.com…). A, AAAA: kinds of DNS record. “DNS only” is Cloudflare's own setting: use its words in Cloudflare's dashboard. Caddy is a program.
      detail: speak(say({ id: "g1d4blya", defaultMessage: "At the company that holds your domain, add an A record (and an AAAA record, if the server has an IPv6 address) for each of {editor}, {preview}, {live}, with the server's address. If the domain is on Cloudflare, set them to “DNS only”: Caddy makes the certificates itself." }, { ...addresses })),
      // Text to copy as it is: a DNS record line, its placeholder in English like the record's own words.
      copy: names.map((host) => `${host}.  A  <the server's IPv4 address>`).join("\n"),
    },
    {
      // i18n: A step to put a hosted editor on a server of the person's own: its title.
      title: speak(say({ id: "yj3vz9h9", defaultMessage: "Copy the files to the server" })),
      detail:
        proxy === "shared-proxy"
          ? speak(/* i18n: Under the step “Copy the files to the server”, when the server's editors share one Caddy. compose.yaml, .env, proxy/ and sites/ are names of files and folders; {name} is the hosted editor's short name (“acme-editor”). */ say({ id: "r34s53pt", defaultMessage: "Put compose.yaml and .env in a folder of their own (one folder per editor). The first time on this server, also start the shared Caddy from proxy/ and put {name}.caddy in its sites/ folder." }, { name }))
          : speak(/* i18n: Under the step “Copy the files to the server”. compose.yaml, Caddyfile and .env are names of files; Docker is a program. */ say({ id: "ubiqnhf2", defaultMessage: "Put compose.yaml, Caddyfile and .env in a folder of their own on the server. It needs Docker, with ports 80 and 443 open to the internet." })),
    },
    {
      // i18n: A step to put a hosted editor on a server of the person's own: its title.
      title: speak(say({ id: "q7gzrv70", defaultMessage: "Start it" })),
      // i18n: Under the step “Start it”: the command to run follows.
      detail: speak(say({ id: "nzf8qxvi", defaultMessage: "In that folder, start the editor. The first start downloads it and takes a minute or two." })),
      copy: "docker compose up -d",
    },
    {
      // i18n: The last step to put a hosted editor on a server of the person's own: its title. Check is a button on the Online screen.
      title: speak(say({ id: "ycyoq3of", defaultMessage: "Then come back and choose Check" })),
      // i18n: Under the step “Then come back and choose Check”. {editor} is the hosted editor's address (cms.example.com). “First run” is the name of its one-time setup page.
      detail: speak(say({ id: "czx08vmb", defaultMessage: "Once {editor} answers, the site is handed over and you get the first-run link." }, { editor: addresses.editor })),
    },
  ];
}

function filesFor(record: Pick<HostedEditorRecord, "name" | "addresses" | "image" | "environment">, proxy: RecipeProxy): RecipeFile[] {
  return recipeFiles({ name: record.name, addresses: record.addresses, image: record.image, proxy, ...(record.environment?.GALLEY_SETUP_TOKEN_SHA256 ? { setupTokenSha256: record.environment.GALLEY_SETUP_TOKEN_SHA256 } : {}) });
}

// i18n: The name of a place the hosted editor can run: a server of the person's own with Docker (a program). Shown in the list of hosts and in sentences such as “On {host}”.
export const OWN_SERVER_NAME = say({ id: "tgsab45w", defaultMessage: "Any server with Docker" });

/** The host's name, in the language of the request asking. */
function ownServerName(): string {
  return speak(OWN_SERVER_NAME);
}

export function createOwnServerHost(): EditorHost {
  return {
    id: "own-server",
    get name() {
      return ownServerName();
    },
    apis: {},
    // A getter: said in the language of the request reading it.
    get info(): EditorHost["info"] {
      return {
        id: "own-server",
        name: ownServerName(),
        // i18n: What the host “Any server with Docker” is, in the list of hosts. Caddy is a program that gets the HTTPS certificates.
        summary: speak(say({ id: "tnpmnda7", defaultMessage: "Writes the files to run the editor on any server of yours with Docker, with HTTPS from Caddy. Nothing is created on an account; you start it there." })),
        kind: "self-run",
        credentials: [],
        cost: ownServerCost(),
        options: [
          {
            key: "proxy",
            // i18n: A choice when putting the editor on a server of the person's own: what stands in front of it and gets its HTTPS certificates.
            label: speak(say({ id: "mxnrh8s8", defaultMessage: "In front of the editor" })),
            // i18n: Under the choice “In front of the editor”. Caddy is a program.
            help: speak(say({ id: "v1ocshvq", defaultMessage: "Caddy gets the HTTPS certificates. With several editors on one server, they share one Caddy." })),
            choices: [
              { value: "caddy", label: speak(/* i18n: An answer to “In front of the editor”, with its note. Caddy is a program. */ say({ id: "setesl1c", defaultMessage: "Its own Caddy" })), note: speak(/* i18n: The note under the answer “Its own Caddy”. */ say({ id: "sv6g7e8u", defaultMessage: "The simplest: one editor on the server" })) },
              { value: "shared-proxy", label: speak(/* i18n: An answer to “In front of the editor”, with its note. Caddy is a program. */ say({ id: "mmn2jhz3", defaultMessage: "A Caddy shared by this server's editors" })), note: speak(/* i18n: The note under the answer “A Caddy shared by this server's editors”. */ say({ id: "z06ef3dd", defaultMessage: "For several editors on one server, each with its own disk" })) },
            ],
            default: "caddy",
          },
        ],
        docsUrl: "https://caddyserver.com/docs/caddyfile/directives/reverse_proxy",
      };
    },

    async inspect() {
      return { accounts: [], regions: [], domains: [], gaps: [] };
    },

    async plan(_ctx, request, input) {
      const proxy = proxyOf(request.options);
      const record = { name: request.name, addresses: input.addresses, image: input.image, ...(input.environment ? { environment: input.environment } : {}) };

      return { resources: [], cost: ownServerCost(), steps: steps(input.addresses, proxy, request.name), files: filesFor(record, proxy), problems: [] };
    },

    async create(_ctx, input) {
      input.onProgress({ detail: speak(/* i18n: How putting the editor on a server of the person's own ends: the files are made, nothing is started. {product} is the editor's name. */ say({ id: "i8j5vnx5", defaultMessage: "The files are ready. Start them on your server; {product} hands the site over once it answers." }, { product: PRODUCT.name })), progress: 1 });
    },

    async pending(_ctx, record) {
      const proxy = proxyOf(record.options);

      return { steps: steps(record.addresses, proxy, record.name), files: filesFor(record, proxy) };
    },

    async backup(_ctx, record) {
      return {
        kind: "page",
        url: `https://${record.addresses.editor}/install`,
        // i18n: After Back up, for a hosted editor on a server of the person's own. “Install” is the name of a page in that editor; a Docker volume is the disk Docker keeps for it.
        message: speak(say({ id: "etr9e7tr", defaultMessage: "Backups of an editor on your own server are downloaded from its Install page. To copy its whole disk, back up the Docker volume on the server." })),
      };
    },

    async removal() {
      return { resources: [], skipped: [] };
    },

    async remove(_ctx, _record, input) {
      input.onProgress({ detail: speak(/* i18n: Removing a hosted editor on a server of the person's own: nothing was made on any host's account. */ say({ id: "htsa849x", defaultMessage: "Nothing was created on an account, so there is nothing to delete there." })), progress: 1 });
    },
  };
}

