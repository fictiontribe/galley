/**
 * The deploy feature's decisions, kept pure so they can be tested without a
 * browser: what the status line says, where the guided setup is, and what a
 * failure means for the next step. Copy follows brand/voice.md: "online",
 * "live", "address", "access key" — never deploy, token, build or artifact.
 */
import type { DeployConfig, DeployDomainConfig, DeployStatus, DeployTargetInfo, Deployment, FileChange, GalleyErrorShape, Job } from "@galley/core/types";
import { relativeTime, saidAsDate } from "@/lib/format";
import { currentIntl } from "@/lib/intl";

// ─────────────────────────────────────────────────────────────── addresses

/** "https://lowfield.pages.dev/" → "lowfield.pages.dev". */
export function hostOf(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

/** All custom domains on a site (`domains`, falling back to legacy `domain`), deduplicated in order. */
export function configuredDomains(config: DeployConfig | null | undefined): DeployDomainConfig[] {
  if (!config) return [];
  const raw = [...(config.domains ?? []), ...(config.domain ? [config.domain] : [])];
  const seen = new Set<string>();
  const out: DeployDomainConfig[] = [];

  for (const item of raw) {
    if (!item?.hostname || seen.has(item.hostname)) continue;
    seen.add(item.hostname);
    out.push(item);
  }
  return out;
}

/** Recent deployments for the Online screen, merging `/deployments` with `status.deployments` without duplicates. */
export function deploymentItems(status: DeployStatus | null | undefined, listed: readonly Deployment[] | undefined): Deployment[] {
  const seen = new Set<string>();
  const out: Deployment[] = [];

  for (const item of [...(listed ?? []), ...(status?.deployments ?? [])]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/** Whether `item` is the deployment currently live on the site. */
export function isCurrentLive(item: Deployment, status: DeployStatus | null | undefined): boolean {
  return Boolean(status?.production && status.production.id === item.id);
}

/** Whether "Make live" should be offered on `item`. */
export function canPromoteDeployment(item: Deployment, status: DeployStatus | null | undefined, mayPromote: boolean): boolean {
  if (!mayPromote || !status?.canPromote) return false;
  if (status.job?.state === "running") return false;
  return !isCurrentLive(item, status);
}

// ─────────────────────────────────────────────────────────────── settings left waiting

/**
 * The site's online settings (host, account, name, live address) live in its
 * galley.config.json so that everyone who works on the site shares them;
 * setting up writes them there as a change like any other. The end of the
 * setup says so, and offers to publish just that file, rather than leaving a
 * change for the person to find in Proof later. Null when it isn't waiting.
 */
export function onlineSettingsWaiting(files: readonly FileChange[]): { path: string; title: string; body: string; button: string; message: string } | null {
  const change = files.find((file) => /(^|\/)galley\.config\.json$/.test(file.path));
  if (!change) return null;
  const intl = currentIntl();
  return {
    path: change.path,
    // i18n: Heading at the end of putting a site online: its online settings (host, address) were saved as a change in Proof, the screen of changes waiting to be published.
    title: intl.formatMessage({ id: "p68kyo7r", defaultMessage: "The site’s online settings are a change waiting in Proof" }),
    // i18n: Under “The site’s online settings are a change waiting in Proof”, beside the button Publish the settings.
    body: intl.formatMessage({ id: "mt4vx6f1", defaultMessage: "Where it is online is kept with the site, so anyone else who works on it uses the same host and address. Publish the settings to keep them; nothing else goes with them." }),
    // i18n: Button at the end of putting a site online: publishes only the online settings change. Short.
    button: intl.formatMessage({ id: "qj4gva28", defaultMessage: "Publish the settings" }),
    // i18n: The note saved with the version that publishes a site's online settings; it shows in Version history. Online is the screen where the site's host and address are set.
    message: intl.formatMessage({ id: "b52m86x0", defaultMessage: "Online settings" }),
  };
}

// ─────────────────────────────────────────────────────────────── status line

export type StatusTone = "neutral" | "success" | "warning" | "danger" | "busy";

export interface StatusLine {
  text: string;
  tone: StatusTone;
  /** The one action that belongs beside it. */
  action: { label: string; kind: "setup" | "put-live" | "details" } | null;
  /** The live address, when there is one to link. */
  href?: string;
}

/** The newest deploy job worth talking about: running, or finished in the last 10 minutes. */
export function currentJob(status: DeployStatus | null | undefined, live: Job | null | undefined): Job | null {
  const job = live ?? status?.job ?? null;
  return job && job.kind === "deploy" ? job : null;
}

/** The status bar's button that puts the published version live. */
function putLiveAction(): StatusLine["action"] {
  return {
    // i18n: Status bar button beside the line saying the published version isn't live yet: puts it on the live site. Short.
    label: currentIntl().formatMessage({ id: "n0zeppj4", defaultMessage: "Put live" }),
    kind: "put-live",
  };
}

export function statusLine(status: DeployStatus | null | undefined, job: Job | null, now: number = Date.now()): StatusLine {
  const intl = currentIntl();
  if (!status) return { text: /* i18n: Status bar line while Galley asks whether the site has a host and a live address. */ intl.formatMessage({ id: "ko5qi8ju", defaultMessage: "Checking whether the site is online…" }), tone: "neutral", action: null };
  if (job?.state === "running") return { text: job.detail && job.detail !== "Getting ready…" ? job.detail : job.label, tone: "busy", action: null };
  // A failure is news only until something newer succeeds.
  const production = status.production;
  const failedAfter = job?.state === "error" && (!production || (job.finishedAt ?? 0) > Date.parse(production.createdAt));
  if (failedAfter) {
    return {
      text: job.label.startsWith("Making")
        ? /* i18n: Status bar line after making a preview link failed. */ intl.formatMessage({ id: "gf5i3x98", defaultMessage: "Couldn’t make the preview link" })
        : /* i18n: Status bar line after putting the site online failed. */ intl.formatMessage({ id: "dfsx0gbf", defaultMessage: "Couldn’t put the site online" }),
      tone: "danger",
      action: { label: /* i18n: Status bar button beside a failure: shows what went wrong. Short. */ intl.formatMessage({ id: "kejhgtvc", defaultMessage: "Details" }), kind: "details" },
    };
  }
  if (!status.config) {
    // i18n: Status bar button when the site has no host yet: opens the guided setup. Short.
    const setup = intl.formatMessage({ id: "hkbohu7i", defaultMessage: "Put this site online" });
    return { text: /* i18n: Status bar line when the site has no host yet. */ intl.formatMessage({ id: "ww2ef1ld", defaultMessage: "Not online yet" }), tone: "neutral", action: { label: setup, kind: "setup" } };
  }
  if (!production) return { text: /* i18n: Status bar line when the site has a host but nothing has been put live there yet. */ intl.formatMessage({ id: "bda8if8u", defaultMessage: "Not live yet" }), tone: "neutral", action: putLiveAction() };
  if (status.behind !== null && status.behind > 0) {
    return {
      // i18n: Status bar line: how many published versions the live site is behind. {count} is that number.
      text: intl.formatMessage({ id: "acmhrdzr", defaultMessage: "{count, plural, one {# published version not live yet} other {# published versions not live yet}}" }, { count: status.behind }),
      tone: "warning",
      action: putLiveAction(),
      href: production.url,
    };
  }
  const values = { host: hostOf(production.url), when: relativeTime(production.createdAt, now) };
  return {
    text: saidAsDate(production.createdAt, now)
      ? /* i18n: Status bar line when the site is up to date. {host} is its live address (lowfield.pages.dev); {when} is the date and time it was last put live. */ intl.formatMessage({ id: "dvpqdmny", defaultMessage: "Live at {host} · updated {when}" }, values)
      : /* i18n: Status bar line when the site is up to date. {host} is its live address (lowfield.pages.dev); {when} is how long ago it was last put live (“3 min ago”, “yesterday”). */ intl.formatMessage({ id: "t9lox54a", defaultMessage: "Live at {host} · updated {when}" }, values),
    tone: "success",
    action: null,
    href: production.url,
  };
}

// ─────────────────────────────────────────────────────────────── guided setup

export type SetupStep = "host" | "key" | "account" | "name" | "working" | "done" | "failed";
export type SetupIntent = "production" | "preview";

export interface SetupState {
  step: SetupStep;
  intent: SetupIntent;
  target: string | null;
  account: string | null;
  project: string;
  /** Accounts the key can use; empty means it can't list them and the id is typed. */
  accounts: Array<{ id: string; name: string }> | null;
  jobId: string | null;
  /** Where a failure sends the person back to. */
  retryStep: SetupStep | null;
}

export type SetupAction =
  | { type: "reset"; state: SetupState }
  /** Selecting, without moving on. */
  | { type: "pick-host"; target: string }
  | { type: "pick-account"; account: string }
  /** Continue from a step. */
  | { type: "host"; target: string; keyStored: boolean; skipKey?: boolean }
  | { type: "key-saved" }
  | { type: "accounts"; accounts: Array<{ id: string; name: string }> }
  | { type: "account"; account: string }
  | { type: "project"; project: string }
  | { type: "started"; jobId: string }
  | { type: "finished"; job: Job }
  | { type: "failed"; back: SetupStep | null }
  | { type: "back" }
  | { type: "go"; step: SetupStep };

const ORDER: SetupStep[] = ["host", "key", "account", "name"];

/** Where setup starts: at the host, unless the site already has one (then straight to what's missing). */
export function initialSetup(status: DeployStatus | null | undefined, intent: SetupIntent = "production"): SetupState {
  const config = status?.config;
  return {
    step: config ? "name" : "host",
    intent,
    target: config?.target ?? null,
    account: config?.account ?? null,
    project: config?.project ?? status?.suggestedProject ?? "",
    accounts: null,
    jobId: null,
    retryStep: null,
  };
}

export function setupReducer(state: SetupState, action: SetupAction): SetupState {
  switch (action.type) {
    case "reset":
      return action.state;
    case "pick-host":
      return { ...state, target: action.target };
    case "pick-account":
      return { ...state, account: action.account };
    case "host":
      // A different host forgets the account picked for the last one.
      return { ...state, target: action.target, account: state.target === action.target || state.target === null ? state.account : null, accounts: null, step: action.skipKey ? "account" : "key" };
    case "key-saved":
      return { ...state, step: "account" };
    case "accounts": {
      const only = action.accounts.length === 1 ? action.accounts[0]!.id : null;
      const keep = action.accounts.some((entry) => entry.id === state.account) ? state.account : null;
      return { ...state, accounts: action.accounts, account: keep ?? only };
    }
    case "account":
      return { ...state, account: action.account.trim(), step: "name" };
    case "project":
      return { ...state, project: action.project };
    case "started":
      return { ...state, jobId: action.jobId, step: "working", retryStep: null };
    case "finished":
      if (action.job.id !== state.jobId || action.job.state === "running") return state;
      return action.job.state === "done" ? { ...state, step: "done" } : { ...state, step: "failed", retryStep: nextStepForJob(action.job) };
    case "failed":
      return { ...state, step: "failed", retryStep: action.back };
    case "back": {
      const at = ORDER.indexOf(state.step);
      if (state.step === "failed") return { ...state, step: state.retryStep ?? "name" };
      return at > 0 ? { ...state, step: ORDER[at - 1]! } : state;
    }
    case "go":
      return { ...state, step: action.step };
  }
}

/** Whether the person may press the step's main button. */
export function canContinue(state: SetupState, check: { available: boolean } | null): boolean {
  if (state.step === "host") return state.target !== null;
  if (state.step === "account") return Boolean(state.account?.trim());
  if (state.step === "name") return Boolean(state.target && state.account && state.project && check?.available);
  return true;
}

// ─────────────────────────────────────────────────────────────── failures

export interface Failure {
  title: string;
  body: string;
  /** Where to send the person to fix it; null when trying again is the fix. */
  back: SetupStep | null;
}

/**
 * An error from the deploy routes, in plain words, with where it sends the
 * person. The engine already writes the sentence; this decides the next step
 * and covers what only the browser can know (the app itself out of reach).
 */
export function failureFor(error: { offline?: boolean; shape?: GalleyErrorShape } | GalleyErrorShape, host = "the host"): Failure {
  const offline = "offline" in error && error.offline;
  const shape: GalleyErrorShape = "shape" in error && error.shape ? error.shape : (error as GalleyErrorShape);
  const intl = currentIntl();
  if (offline) {
    return {
      // i18n: Error title when this Galley app (running on the person's computer or a server) stops answering while putting the site online.
      title: intl.formatMessage({ id: "wlenqjoj", defaultMessage: "Can’t reach this app" }),
      // i18n: Under “Can’t reach this app”, while putting the site online.
      body: intl.formatMessage({ id: "hingef7n", defaultMessage: "The app isn’t answering. Check that it’s still running, then try again. Nothing was changed." }),
      back: null,
    };
  }
  const message = shape.message ?? "";
  if (/access key/i.test(message) && /(didn.t accept|first|can.t see)/i.test(message)) return { title: /* i18n: Error title when the host refused or can't see the access key pasted while putting the site online. */ intl.formatMessage({ id: "eil2vm6l", defaultMessage: "Check the access key" }), body: message, back: "key" };
  if (shape.code === "forbidden" || /Permissions|scope/i.test(message)) return { title: /* i18n: Error title when the host's access key lacks a permission Galley needs to put the site online. */ intl.formatMessage({ id: "kgtnchiw", defaultMessage: "The access key is missing a permission" }), body: message, back: "key" };
  if (shape.code === "conflict" || /name/i.test(message) && shape.code === "invalid") return { title: /* i18n: Error title when the project name typed while putting the site online is taken or not allowed by the host. */ intl.formatMessage({ id: "ydr6rmka", defaultMessage: "That name can’t be used" }), body: message, back: "name" };
  if (/workers\.dev address|account ID|team/i.test(message) && shape.code === "unconfigured") return { title: /* i18n: Error title when the account (or team) on the host has to be set up further before the site can go online there. */ intl.formatMessage({ id: "ovpx26y7", defaultMessage: "The account needs one more step" }), body: message, back: "account" };
  if (shape.code === "busy") return { title: /* i18n: Error title when putting the site online is already under way. */ intl.formatMessage({ id: "rpbw3png", defaultMessage: "Already working on it" }), body: message, back: null };
  return {
    // i18n: Error title when putting the site online failed for another reason.
    title: intl.formatMessage({ id: "rcsud3ua", defaultMessage: "Couldn’t put the site online" }),
    body: message || /* i18n: Under “Couldn’t put the site online” when the host gave no reason. */ intl.formatMessage({ id: "jvpu5f2c", defaultMessage: "Nothing on the live site changed. Try again." }),
    back: null,
  };
}

/** A failed deploy job sends the person back to the step that can fix it, or nowhere (try again). */
export function nextStepForJob(job: Job): SetupStep | null {
  const detail = job.detail ?? "";
  if (/access key/i.test(detail)) return "key";
  if (/can.t be used|Choose a different name/i.test(detail)) return "name";
  if (/workers\.dev address|account/i.test(detail) && !/build/i.test(detail)) return "account";
  return null;
}

/** A failed job's headline, by what kind of trouble it was. */
export function jobFailureTitle(job: Job): string {
  const detail = job.detail ?? "";
  const intl = currentIntl();
  if (/build stopped/i.test(detail)) return /* i18n: Heading of a failed attempt to put the site online: the site's own build stopped with an error. Above the host's explanation. */ intl.formatMessage({ id: "umv78ae7", defaultMessage: "The site couldn’t be built" });
  if (/files|takes at most|takes files up to|takes up to/i.test(detail) && /Nothing was uploaded/.test(detail)) return /* i18n: Heading of a failed attempt to put the site online: the site has more or bigger files than the host takes. Above the host's explanation. */ intl.formatMessage({ id: "b8foug9c", defaultMessage: "The site is too big for this host" });
  if (/can.t reach|took too long/i.test(detail)) return /* i18n: Heading of a failed attempt to put the site online: the host (Cloudflare, Vercel) couldn't be reached or took too long. Above the explanation. */ intl.formatMessage({ id: "sfzgpdo5", defaultMessage: "Couldn’t reach the host" });
  if (/Nothing has been published/i.test(detail)) return /* i18n: Heading when Put live finds no published version to put on the live site. Above the explanation. */ intl.formatMessage({ id: "r4cy4und", defaultMessage: "Nothing to put live yet" });
  if (/access key/i.test(detail)) return /* i18n: Heading of a failed attempt to put the site online because of the host's access key. Above the host's explanation. */ intl.formatMessage({ id: "ylpuvj1r", defaultMessage: "The access key needs attention" });
  return job.label.startsWith("Making")
    ? /* i18n: Heading after making a preview link failed. Above the host's explanation. */ intl.formatMessage({ id: "r01qenhy", defaultMessage: "Couldn’t make the preview link" })
    : /* i18n: Heading after putting the site online failed. Above the host's explanation. */ intl.formatMessage({ id: "rbgtb74u", defaultMessage: "Couldn’t put the site online" });
}

// ─────────────────────────────────────────────────────────────── progress

export interface ProgressStep {
  label: string;
  state: "done" | "current" | "todo";
}

/** The three plain steps the person sees: building, uploading, live. */
export function progressSteps(job: Job | null, intent: SetupIntent): ProgressStep[] {
  const intl = currentIntl();
  const labels = [
    /* i18n: First of three progress steps while putting the site online or making a preview link. */ intl.formatMessage({ id: "j17kdj3z", defaultMessage: "Building the site" }),
    /* i18n: Second of three progress steps while putting the site online or making a preview link. */ intl.formatMessage({ id: "n2j6cd0h", defaultMessage: "Uploading the files" }),
    intent === "preview"
      ? /* i18n: Last of three progress steps while making a preview link: the link works. */ intl.formatMessage({ id: "hp8bsfvx", defaultMessage: "Preview ready" })
      : /* i18n: Last of three progress steps while putting the site online: the site is live. Short. */ intl.formatMessage({ id: "e4yvgxuf", defaultMessage: "Live" }),
  ];
  const progress = job?.state === "done" ? 1 : (job?.progress ?? 0);
  const at = job?.state === "done" ? 3 : progress >= 0.95 ? 2 : progress >= 0.4 ? 1 : 0;
  return labels.map((label, index) => ({ label, state: index < at ? "done" : index === at ? "current" : "todo" }));
}

/** The host named in a target id, for copy that has to name it before targets load. */
export function targetName(targets: DeployTargetInfo[] | undefined, id: string | null | undefined): string {
  return targets?.find((target) => target.id === id)?.name ?? (id === "vercel" ? "Vercel" : "Cloudflare");
}

/**
 * A site that is online through a host doesn't need a git remote to be live:
 * "saved here, they stay here" would contradict the deploy note under the
 * Publish dialog's result. Only that sentence changes; every other outcome is
 * shown as it is.
 */
export function onlineOutcome<T extends { kind: string; title: string; body: string }>(outcome: T, online: boolean): T {
  if (!online || outcome.kind !== "saved-local") return outcome;
  return {
    ...outcome,
    // i18n: Title of the Publish dialog's result on a site that is online: the changes were published. Short.
    title: currentIntl().formatMessage({ id: "zxclby52", defaultMessage: "Published" }),
    body: outcome.body.replace(/ This site isn’t set up to send versions to a host, so they stay here\.$/, ""),
  };
}
