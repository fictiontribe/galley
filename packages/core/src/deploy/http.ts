/**
 * Talking to a host's REST API with plain `fetch`: a timeout per request, a
 * few patient retries when the host says "slow down" or has a passing
 * failure, and network failures turned into "this computer can't reach X".
 * Nothing here logs; callers scrub whatever they show.
 */
import { DeployError } from "./errors";
import type { DeployContext } from "./types";
import { say, type Said } from "../messages/said";

/**
 * What a request to a host was doing, said inside its refusal: “Cloudflare couldn't …”, “Vercel didn't let the access
 * key …”. Each is a message of its own, an action in the form that completes those sentences.
 */
export const DOING = {
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  workersDevAddress: say({ id: "v0ru111e", defaultMessage: "read the account's workers.dev address" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare). A Worker is Cloudflare's name for the site's program there.
  lookUpWorker: say({ id: "xtdzmi7v", defaultMessage: "look up the Worker" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare). A Worker is Cloudflare's name for the site's program there.
  workerVersions: say({ id: "ilg4n9en", defaultMessage: "look up the Worker's versions" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare). A Worker is Cloudflare's name for the site's program there.
  workerDomains: say({ id: "sxou9n02", defaultMessage: "list the account's Worker domains" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  checkAddress: say({ id: "q4q5hxml", defaultMessage: "check the address" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  listAccounts: say({ id: "m3xxkdfg", defaultMessage: "list your accounts" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare). A Worker is Cloudflare's name for the site's program there.
  createWorker: say({ id: "ofvs4z19", defaultMessage: "create the Worker" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  attachAddress: say({ id: "qhybpbno", defaultMessage: "attach the address" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  stopAddress: say({ id: "omy21qw1", defaultMessage: "stop using the address" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  startUpload: say({ id: "rqq620y1", defaultMessage: "start the upload" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  takeFiles: say({ id: "o1ajhtf7", defaultMessage: "take the site's files" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  putLive: say({ id: "wy38hnci", defaultMessage: "put the site live" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  makePreview: say({ id: "g1p8hyyj", defaultMessage: "make the preview" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare). A Worker is Cloudflare's name for the site's program there.
  listWorkerVersions: say({ id: "m4a711di", defaultMessage: "list the Worker's versions" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare). A Worker is Cloudflare's name for the site's program there.
  listWorkerDeployments: say({ id: "ui40a7em", defaultMessage: "list the Worker's deployments" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  makeVersionLive: say({ id: "s2yoa383", defaultMessage: "make that version live" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  readAccount: say({ id: "leqb6xpu", defaultMessage: "read your account" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  listTeams: say({ id: "wy0h8l9e", defaultMessage: "list your teams" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare). The project is the site's place on Vercel.
  lookUpProject: say({ id: "v72bh5cz", defaultMessage: "look up the project" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare). The project is the site's place on Vercel.
  createProject: say({ id: "trgn28o2", defaultMessage: "create the project" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  lookUpAddress: say({ id: "potplvzd", defaultMessage: "look up the address" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  readDns: say({ id: "tf9rbgh8", defaultMessage: "read the address's DNS" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  addAddress: say({ id: "gik6zh9x", defaultMessage: "add the address" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  verifyAddress: say({ id: "q8jvs6ad", defaultMessage: "verify the address" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare).
  uploadState: say({ id: "n03oo367", defaultMessage: "say how the upload is going" }),
  // i18n: An action, completing “… couldn't …” and “… didn't let the access key …” (said of a host, such as Cloudflare). The project is the site's place on Vercel.
  listDeployments: say({ id: "h0vhm1uk", defaultMessage: "list the project's deployments" }),
} satisfies Record<string, Said>;

/** What `fetch` accepts as a body. */
export type RequestBody = NonNullable<RequestInit["body"]>;

export const REQUEST_TIMEOUT_MS = 60_000;
const RETRIES = 3;

export interface HostResponse<T = unknown> {
  status: number;
  ok: boolean;
  /** Parsed JSON, or null when the body wasn't JSON. */
  body: T | null;
  /** The raw body text (bounded), for details. */
  text: string;
  headers: Headers;
}

export interface HostRequest {
  method?: string;
  /** Path under the API origin, or an absolute URL. */
  path: string;
  query?: Record<string, string | undefined>;
  headers?: Record<string, string>;
  body?: RequestBody | null;
  /** Bearer value; defaults to the context's access key. */
  bearer?: string;
  timeoutMs?: number;
  /** Retry 429 and 5xx answers (safe for idempotent requests). Default: true for GET. */
  retry?: boolean;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);

    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

export function urlFor(ctx: DeployContext, path: string, query?: Record<string, string | undefined>): string {
  const url = /^https?:\/\//.test(path) ? new URL(path) : new URL(path.replace(/^\/+/, ""), ctx.apiBase.endsWith("/") ? ctx.apiBase : `${ctx.apiBase}/`);

  for (const [key, value] of Object.entries(query ?? {})) if (value !== undefined && value !== "") url.searchParams.set(key, value);
  return url.toString();
}

export async function hostRequest<T = unknown>(ctx: DeployContext, hostName: string, request: HostRequest): Promise<HostResponse<T>> {
  const method = request.method ?? "GET";
  const retry = request.retry ?? method === "GET";
  const url = urlFor(ctx, request.path, request.query);

  for (let attempt = 0; ; attempt += 1) {
    const timeout = AbortSignal.timeout(request.timeoutMs ?? REQUEST_TIMEOUT_MS);
    const signal = ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout;
    let response: Response;

    try {
      response = await ctx.fetch(url, {
        method,
        headers: { authorization: `Bearer ${request.bearer ?? ctx.token}`, accept: "application/json", ...request.headers },
        ...(request.body !== undefined ? { body: request.body } : {}),
        signal,
      });
    } catch (error) {
      if (ctx.signal?.aborted) throw new DeployError("host", say({ id: "u5c4n9a2", defaultMessage: "Putting the site online was stopped." }));
      if (attempt < RETRIES && retry) {
        await wait(500 * 2 ** attempt, ctx.signal);
        continue;
      }
      const timedOut = timeout.aborted;

      throw new DeployError(
        "offline",
        timedOut
          ? say({ id: "me34j9eb", defaultMessage: "{hostName} took too long to answer. Check your internet connection and try again. Nothing on the live site changed." }, { hostName })
          : say({ id: "cl31b160", defaultMessage: "This computer can't reach {hostName}. Check your internet connection and try again. Nothing on the live site changed." }, { hostName }),
        `${method} ${new URL(url).host}${new URL(url).pathname}: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`
      );
    }
    const text = (await response.text().catch(() => "")).slice(0, 64 * 1024);
    let body: T | null = null;

    try {
      body = text ? (JSON.parse(text) as T) : null;
    } catch {
      body = null;
    }
    const transient = response.status === 429 || response.status >= 500;

    if (transient && attempt < RETRIES && (retry || response.status === 429)) {
      const after = Number(response.headers.get("retry-after"));

      await wait(Number.isFinite(after) && after > 0 ? Math.min(after, 30) * 1000 : 800 * 2 ** attempt, ctx.signal);
      continue;
    }
    return { status: response.status, ok: response.ok, body, text, headers: response.headers };
  }
}

/** A short, bounded description of a host's answer for "Technical details". */
export function describeResponse(method: string, path: string, response: HostResponse): string {
  return `${method} ${path} → ${response.status}\n${response.text.slice(0, 2000)}`;
}
